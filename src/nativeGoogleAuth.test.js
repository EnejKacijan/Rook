import { afterEach, describe, expect, it, vi } from 'vitest';
import { nativeAuthScope, nativeGoogleAuthApi, nativeGoogleAvailable } from './nativeGoogleAuth.js';
import { PRIMARY_KEY } from './localStateStorage.js';
import { PROFILE_SWITCHING_KEY } from './profileSlotKeys.js';

const env = {
  VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT: 'true', VITE_ROOK_FIREBASE_APP_ID: '1:123456:web:synthetic',
  VITE_ROOK_GOOGLE_IOS_CLIENT_ID: '123456-ios.apps.googleusercontent.com',
  VITE_ROOK_GOOGLE_WEB_CLIENT_ID: '123456-web.apps.googleusercontent.com',
};
const platform = { isNative: true, isIOSNative: true, hasPlugin: name => name === 'RookNativeAuth' };
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function setup(user = null) {
  const auth = { currentUser: user };
  const authApi = {
    GoogleAuthProvider: class {
      providerId = 'google.com';
      static credential = vi.fn(token => ({ providerId: 'google.com', idToken: token }));
    },
    signInWithPopup: vi.fn(), linkWithPopup: vi.fn(),
    signInWithCredential: vi.fn(async () => ({ user: auth.currentUser = { uid: 'google-user', isAnonymous: false } })),
    linkWithCredential: vi.fn(async original => ({ user: auth.currentUser = { ...original, isAnonymous: false } })),
    signOut: vi.fn(async () => { auth.currentUser = null; }),
  };
  const plugin = {
    configuration: vi.fn(async () => ({ clientId: env.VITE_ROOK_GOOGLE_IOS_CLIENT_ID, serverClientId: env.VITE_ROOK_GOOGLE_WEB_CLIENT_ID })),
    signIn: vi.fn(async () => ({ idToken: 'synthetic-google-token' })), signOut: vi.fn(async () => {}),
  };
  let scope = 'profile-a';
  const api = nativeGoogleAuthApi(authApi, auth, { env, platform, plugin, scope: () => scope });
  return { api, auth, authApi, plugin, provider: new authApi.GoogleAuthProvider(), changeScope: value => { scope = value; } };
}
afterEach(() => vi.unstubAllEnvs());

describe('native Google credential boundary', () => {
  it('keeps the existing web SDK untouched', () => {
    const x = setup();
    expect(nativeGoogleAuthApi(x.authApi, x.auth, { platform: { isNative: false } })).toBe(x.authApi);
  });
  it('requires explicit iOS rollout, plugin and same-project public client IDs', () => {
    expect(nativeGoogleAvailable({ platform, env })).toBe(true);
    expect(nativeGoogleAvailable({ platform, env: { ...env, VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT: 'false' } })).toBe(false);
    expect(nativeGoogleAvailable({ platform: { ...platform, isIOSNative: false }, env })).toBe(false);
    expect(nativeGoogleAvailable({ platform: { ...platform, hasPlugin: () => false }, env })).toBe(false);
    expect(nativeGoogleAvailable({ platform, env: { ...env, VITE_ROOK_GOOGLE_IOS_CLIENT_ID: '999999-wrong.apps.googleusercontent.com' } })).toBe(false);
  });
  it('exchanges the native credential in the current Firebase namespace without a popup', async () => {
    const x = setup();
    expect(await x.api.signInWithPopup(x.auth, x.provider)).toMatchObject({ user: { uid: 'google-user' } });
    expect(x.authApi.signInWithCredential).toHaveBeenCalledWith(x.auth, { providerId: 'google.com', idToken: 'synthetic-google-token' });
    expect(x.authApi.signInWithPopup).not.toHaveBeenCalled();
    expect(x.authApi.linkWithCredential).not.toHaveBeenCalled();
  });
  it('links the existing anonymous UID and preserves credential collisions for the canonical recovery UI', async () => {
    const original = { uid: 'local-uid', isAnonymous: true };
    const x = setup(original);
    expect(await x.api.linkWithPopup(original, x.provider)).toMatchObject({ user: { uid: 'local-uid', isAnonymous: false } });
    expect(x.authApi.linkWithCredential).toHaveBeenCalledWith(original, expect.anything());
    expect(x.authApi.signInWithCredential).not.toHaveBeenCalled();
    const collision = setup(original);
    collision.authApi.linkWithCredential.mockRejectedValueOnce(Object.assign(new Error('Existing account'), { code: 'auth/credential-already-in-use' }));
    await expect(collision.api.linkWithPopup(original, collision.provider)).rejects.toMatchObject({ code: 'auth/credential-already-in-use' });
    expect(collision.auth.currentUser).toBe(original);
    expect(collision.authApi.signInWithCredential).not.toHaveBeenCalled();
  });
  it('maps native cancellation to the existing quiet-cancel contract', async () => {
    const x = setup();
    x.plugin.signIn.mockRejectedValueOnce({ code: 'native-auth-cancelled' });
    await expect(x.api.signInWithPopup(x.auth, x.provider)).rejects.toMatchObject({ code: 'auth/popup-closed-by-user' });
    expect(x.authApi.signInWithCredential).not.toHaveBeenCalled();
  });
  it('refuses mismatched packaged configuration before opening Google UI', async () => {
    const x = setup();
    x.plugin.configuration.mockResolvedValueOnce({ clientId: 'old-client', serverClientId: 'old-server' });
    await expect(x.api.signInWithPopup(x.auth, x.provider)).rejects.toMatchObject({ code: 'auth/operation-not-allowed' });
    expect(x.plugin.signIn).not.toHaveBeenCalled();
  });
  it.each(['profile', 'identity'])('discards a late native token after a %s change', async type => {
    const x = setup(); const waiting = deferred();
    x.plugin.signIn.mockImplementationOnce(async () => {
      if (type === 'profile') x.changeScope('profile-b'); else x.auth.currentUser = { uid: 'other' };
      return waiting.promise;
    });
    const pending = x.api.signInWithPopup(x.auth, x.provider);
    const assertion = expect(pending).rejects.toMatchObject({ code: 'auth-failed' });
    await vi.waitFor(() => expect(x.plugin.signIn).toHaveBeenCalled());
    waiting.resolve({ idToken: 'stale-token' }); await assertion;
    expect(x.authApi.signInWithCredential).not.toHaveBeenCalled();
  });
  it('serializes native provider UI across different Firebase namespaces', async () => {
    const a = setup(), b = setup(), waiting = deferred();
    a.plugin.signIn.mockReturnValueOnce(waiting.promise);
    const pending = a.api.signInWithPopup(a.auth, a.provider);
    await vi.waitFor(() => expect(a.plugin.signIn).toHaveBeenCalled());
    await expect(b.api.signInWithPopup(b.auth, b.provider)).rejects.toMatchObject({ code: 'auth/cancelled-popup-request' });
    expect(b.plugin.signIn).not.toHaveBeenCalled();
    waiting.resolve({ idToken: 'current-token' }); await pending;
    await expect(b.api.signInWithPopup(b.auth, b.provider)).resolves.toMatchObject({ user: { uid: 'google-user' } });
  });
  it('rejects wrong namespaces, unsupported providers and missing native credentials', async () => {
    const x = setup();
    await expect(x.api.signInWithPopup({}, x.provider)).rejects.toMatchObject({ code: 'auth-failed' });
    await expect(x.api.signInWithPopup(x.auth, { providerId: 'unsupported' })).rejects.toMatchObject({ code: 'auth/operation-not-allowed' });
    x.plugin.signIn.mockResolvedValueOnce({});
    await expect(x.api.signInWithPopup(x.auth, x.provider)).rejects.toMatchObject({ code: 'auth/invalid-credential' });
    expect(x.authApi.signInWithCredential).not.toHaveBeenCalled();
  });
  it('keeps Firebase sign-out authoritative if native keychain cleanup fails', async () => {
    const x = setup({ uid: 'google-user', isAnonymous: false });
    x.plugin.signOut.mockRejectedValueOnce(new Error('SDK unavailable'));
    await x.api.signOut(x.auth);
    expect(x.auth.currentUser).toBeNull();
    expect(x.authApi.signOut).toHaveBeenCalledOnce();
  });
  it('detects profile replacement and blocks native sign-in during restore', () => {
    localStorage.setItem(PRIMARY_KEY, JSON.stringify({ profile: { id: 'one' } }));
    const before = nativeAuthScope();
    localStorage.setItem(PRIMARY_KEY, JSON.stringify({ profile: { id: 'two' } }));
    expect(nativeAuthScope()).not.toBe(before);
    localStorage.setItem(PROFILE_SWITCHING_KEY, 'true');
    expect(() => nativeAuthScope()).toThrow(/profile is changing/);
  });
});
