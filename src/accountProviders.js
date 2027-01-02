import { rookPlatform } from './platform.js';
import { nativeAppleAvailable, nativeGoogleAvailable } from './nativeGoogleAuth.js';

export const GOOGLE_ACCOUNT_PROVIDER = 'google.com';
export const APPLE_ACCOUNT_PROVIDER = 'apple.com';
export const accountProviderName = id => id === APPLE_ACCOUNT_PROVIDER ? 'Apple' : id==='password'?'Email':'Google';
export function emailPasswordAvailable({platform=rookPlatform,env=import.meta.env||{}}={}){
  return env.VITE_ROOK_EMAIL_PASSWORD_ROLLOUT==='true'&&(!platform.isNative||env.VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT==='true');
}

export function createAccountProvider(authApi, id = GOOGLE_ACCOUNT_PROVIDER) {
  if (id === GOOGLE_ACCOUNT_PROVIDER) {
    const provider = new authApi.GoogleAuthProvider();
    provider.setCustomParameters?.({ prompt: 'select_account' });
    return provider;
  }
  if (id === APPLE_ACCOUNT_PROVIDER) {
    const provider = new authApi.OAuthProvider(APPLE_ACCOUNT_PROVIDER);
    provider.addScope('email');
    return provider;
  }
  throw new Error('This sign-in method is not supported.');
}

export function availableAccountProviders({ platform = rookPlatform, env = import.meta.env || {} } = {}) {
  const providers = [];
  if (!platform.isNative || (nativeAppleAvailable({ platform, env }) && nativeGoogleAvailable({ platform, env }))) providers.push(GOOGLE_ACCOUNT_PROVIDER);
  const webApple = !platform.isNative && env.VITE_ROOK_WEB_APPLE_SIGN_IN_ROLLOUT === 'true'
    && /^[A-Z0-9]{10}$/.test(env.VITE_ROOK_APPLE_TEAM_ID || '') && /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(env.VITE_ROOK_APPLE_SERVICE_ID || '');
  if (nativeAppleAvailable({ platform, env }) || webApple) providers.push(APPLE_ACCOUNT_PROVIDER);
  if (emailPasswordAvailable({platform,env})) providers.push('password');
  return providers;
}
