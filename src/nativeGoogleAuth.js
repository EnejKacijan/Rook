import { registerPlugin } from '@capacitor/core';
import { rookPlatform } from './platform.js';
import { ACTIVE_PROFILE_SLOT_KEY, PROFILE_SWITCHING_KEY, PROFILE_SWITCH_JOURNAL_KEY } from './profileSlotKeys.js';
import { PRIMARY_KEY, JOURNAL_KEY } from './localStateStorage.js';

const NativeAuth = registerPlugin('RookNativeAuth');
const oauthClient = /^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;
let nativeSignInBusy = false;
const failure = (code, message) => Object.assign(new Error(message), { code });

export function nativeGoogleConfiguration(env = import.meta.env || {}) {
  const clientId = env.VITE_ROOK_GOOGLE_IOS_CLIENT_ID || '';
  const serverClientId = env.VITE_ROOK_GOOGLE_WEB_CLIENT_ID || '';
  const projectNumber = String(env.VITE_ROOK_FIREBASE_APP_ID || '').split(':')[1];
  return {
    clientId, serverClientId,
    valid: oauthClient.test(clientId) && oauthClient.test(serverClientId)
      && /^\d+$/.test(projectNumber || '')
      && clientId.startsWith(`${projectNumber}-`) && serverClientId.startsWith(`${projectNumber}-`),
  };
}

export function nativeGoogleAvailable({ platform = rookPlatform, env = import.meta.env || {} } = {}) {
  return platform.isIOSNative && env.VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT === 'true'
    && platform.hasPlugin('RookNativeAuth') && nativeGoogleConfiguration(env).valid;
}

export function nativeAppleAvailable({ platform = rookPlatform, env = import.meta.env || {} } = {}) {
  return platform.isIOSNative && env.VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT === 'true'
    && env.VITE_ROOK_APPLE_SIGN_IN_ROLLOUT === 'true'
    && /^[A-Z0-9]{10}$/.test(env.VITE_ROOK_APPLE_TEAM_ID || '') && platform.hasPlugin('RookNativeAuth');
}

// Observe identity only. Logging a set during sign-in is harmless; replacing
// the local profile, changing namespaces or starting restore is not.
export function nativeAuthScope(storage = globalThis.localStorage) {
  if (!storage || storage.getItem(PROFILE_SWITCHING_KEY) === 'true'
    || storage.getItem(PROFILE_SWITCH_JOURNAL_KEY) || storage.getItem(JOURNAL_KEY))
    throw failure('auth-failed', 'Your profile is changing. Finish that action before signing in.');
  const raw = storage.getItem(PRIMARY_KEY);
  const profileId = raw ? JSON.parse(raw).profile?.id : null;
  return JSON.stringify([storage.getItem(ACTIVE_PROFILE_SLOT_KEY), profileId]);
}

// Keep the canonical Firebase session and anonymous-link/collision semantics.
// Only provider UI differs: Google SDK / AuthenticationServices replace popups.
export function nativeGoogleAuthApi(authApi, auth, {
  platform = rookPlatform, env = import.meta.env || {}, plugin = NativeAuth, scope = nativeAuthScope,
} = {}) {
  if (!platform.isNative) return authApi;
  const obtain = async (provider, apply) => {
    const apple = provider?.providerId === 'apple.com';
    if (apple ? !nativeAppleAvailable({ platform, env }) : provider?.providerId !== 'google.com' || !nativeGoogleAvailable({ platform, env }))
      throw failure('auth/operation-not-allowed', 'This sign-in method is not configured for this iOS build. Your local data is unchanged.');
    if (nativeSignInBusy) throw failure('auth/cancelled-popup-request', 'Finish the current sign-in first.');
    nativeSignInBusy = true;
    try {
      const originalUser = auth.currentUser;
      const originalUid = originalUser?.uid ?? null;
      const originalScope = scope();
      const current = () => scope() === originalScope && (auth.currentUser?.uid ?? null) === originalUid;
      const assertCurrent = () => {
        if (!current()) throw failure('auth-failed', 'Your account or profile changed. Sign in again to continue.');
      };
      const expected = nativeGoogleConfiguration(env);
      const configured = await plugin.configuration();
      assertCurrent();
      if (apple ? configured.appleEnabled !== true || configured.appleTeamId !== env.VITE_ROOK_APPLE_TEAM_ID
        : configured.clientId !== expected.clientId || configured.serverClientId !== expected.serverClientId)
        throw failure('auth/operation-not-allowed', 'This iOS sign-in configuration needs to be synced again.');
      const result = await (apple ? plugin.signInWithApple() : plugin.signIn());
      assertCurrent();
      if (typeof result.idToken !== 'string' || !result.idToken || result.idToken.length > 16384)
        throw failure('auth/invalid-credential', 'Sign-in did not return a usable credential.');
      // ROOK JS never persists/logs this provider token or sends it directly to
      // AI. The Google SDK manages its own Keychain; Firebase owns the session.
      let credential;
      if (apple) {
        if (typeof result.rawNonce !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(result.rawNonce))
          throw failure('auth/invalid-credential', 'Apple sign-in could not be verified.');
        credential = new authApi.OAuthProvider('apple.com').credential({ idToken: result.idToken, rawNonce: result.rawNonce });
      } else credential = authApi.GoogleAuthProvider.credential(result.idToken);
      const applied = await apply(credential, originalUser, result.authorizationCode);
      if (scope() !== originalScope || auth.currentUser?.uid !== applied.user?.uid)
        throw failure('auth-failed', 'Your account or profile changed. Reopen the profile to continue.');
      return applied;
    } catch (error) {
      if (error?.code === 'native-auth-cancelled')
        throw failure('auth/popup-closed-by-user', 'Sign-in cancelled.');
      throw error;
    } finally { nativeSignInBusy = false; }
  };
  return {
    ...authApi,
    signInWithPopup(target, provider) {
      if (target !== auth) return Promise.reject(failure('auth-failed', 'Account namespace mismatch.'));
      return obtain(provider, credential => authApi.signInWithCredential(auth, credential));
    },
    reauthenticateWithPopup(user,provider){
      if(!user||user!==auth.currentUser)return Promise.reject(failure('auth-failed','Verify the same account.'));
      return obtain(provider,async(credential,original,code)=>{
        const result=await authApi.reauthenticateWithCredential(original,credential);
        return {...result,appleCode:code};
      });
    },
    linkWithPopup(user, provider) {
      if (!user || user !== auth.currentUser || !user.isAnonymous)
        return Promise.reject(failure('auth-failed', 'The local account changed before linking.'));
      return obtain(provider, (credential, original) => authApi.linkWithCredential(original, credential));
    },
    async signOut(target) {
      if (target !== auth) throw failure('auth-failed', 'Account namespace mismatch.');
      await authApi.signOut(auth);
      // Firebase is authoritative. Never undo its sign-out if SDK cleanup fails.
      try { await plugin.signOut(); } catch { /* Next explicit native sign-in starts with a fresh chooser. */ }
    },
  };
}
