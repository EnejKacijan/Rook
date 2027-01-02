// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, expect, it } from 'vitest';
import { configureNativeInfo, nativeBuildConfiguration } from '../scripts/ios-configure-native.mjs';
import { loadEnv } from 'vite';

const require = createRequire(import.meta.url);
const plist = createRequire(require.resolve('@capacitor/cli/package.json'))('plist');
const env = {
  VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT: 'true', VITE_ROOK_ACCOUNT_SYNC_ROLLOUT: 'true',
  VITE_ROOK_FIREBASE_PROJECT_ID: 'rook-1d2c8', VITE_ROOK_FIREBASE_APP_ID: '1:123456:web:synthetic',
  VITE_ROOK_FIREBASE_API_KEY: 'synthetic-public-key', VITE_ROOK_FIREBASE_AUTH_DOMAIN: 'synthetic.firebaseapp.com',
  VITE_ROOK_GOOGLE_IOS_CLIENT_ID: '123456-ios.apps.googleusercontent.com', VITE_ROOK_GOOGLE_WEB_CLIENT_ID: '123456-web.apps.googleusercontent.com',
};
let fixture;
afterEach(() => {
  if (fixture && path.dirname(fixture) === os.tmpdir() && path.basename(fixture).startsWith('rook-ios-config-'))
    fs.rmSync(fixture, { recursive: true, force: true });
  fixture = null;
});
it('builds a disabled local project without fake OAuth IDs or invalid callback schemes', () => {
  expect(nativeBuildConfiguration({})).toMatchObject({ configured: false, enabled: false, reversedClientId: null });
});
it('accepts only same-project OAuth clients alongside the reviewed Firebase config', () => {
  expect(nativeBuildConfiguration(env)).toMatchObject({ configured: true, enabled: true, reversedClientId: 'com.googleusercontent.apps.123456-ios' });
  expect(() => nativeBuildConfiguration({ ...env, VITE_ROOK_GOOGLE_IOS_CLIENT_ID: '' })).toThrow(/valid iOS and web OAuth/);
  expect(() => nativeBuildConfiguration({ ...env, VITE_ROOK_GOOGLE_WEB_CLIENT_ID: '999999-other.apps.googleusercontent.com' })).toThrow(/valid iOS and web OAuth/);
  expect(() => nativeBuildConfiguration({ ...env, VITE_ROOK_FIREBASE_PROJECT_ID: 'another-project' })).toThrow(/reviewed Firebase/);
  expect(() => nativeBuildConfiguration({ ...env, VITE_ROOK_ACCOUNT_SYNC_ROLLOUT: 'false' })).toThrow(/reviewed Firebase/);
});
it('does not permit an unreviewed host even if it is HTTPS', () => {
  expect(() => nativeBuildConfiguration({ ...env, VITE_ROOK_NATIVE_API_ORIGIN: 'https://example.test' })).toThrow(/reviewed HTTPS/);
});
it('owns only its Google Info.plist keys and callback, preserving unrelated app configuration', () => {
  fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-ios-config-'));
  const file = path.join(fixture, 'ios/App/App/Info.plist');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const unrelated = { CFBundleURLName: 'Other owned integration', CFBundleURLSchemes: ['other-owned'] };
  fs.writeFileSync(file, plist.build({ CFBundleDisplayName: 'ROOK', NSCameraUsageDescription: 'Existing photo permission', CFBundleURLTypes: [unrelated] }));
  configureNativeInfo({ rootDir: fixture, env });
  let info = plist.parse(fs.readFileSync(file, 'utf8'));
  expect(info.GIDClientID).toBe(env.VITE_ROOK_GOOGLE_IOS_CLIENT_ID);
  expect(info.CFBundleURLTypes).toEqual([unrelated, { CFBundleURLName: 'ROOK Google sign-in', CFBundleURLSchemes: ['com.googleusercontent.apps.123456-ios'] }]);
  const before = fs.readFileSync(file, 'utf8'); configureNativeInfo({ rootDir: fixture, env });
  expect(fs.readFileSync(file, 'utf8')).toBe(before);
  configureNativeInfo({ rootDir: fixture, env: {} }); info = plist.parse(fs.readFileSync(file, 'utf8'));
  expect(info.CFBundleURLTypes).toEqual([unrelated]); expect(info).not.toHaveProperty('GIDClientID');
  expect(info.NSCameraUsageDescription).toBe('Existing photo permission');
});
it('loads native rollout/configuration only in iOS mode, leaving existing web builds unchanged',()=>{
  fixture=fs.mkdtempSync(path.join(os.tmpdir(),'rook-ios-config-'));
  fs.writeFileSync(path.join(fixture,'.env.ios'),'VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT=true\nVITE_ROOK_GOOGLE_IOS_CLIENT_ID=123456-ios.apps.googleusercontent.com\n');
  expect(loadEnv('ios',fixture,'VITE_').VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT).toBe('true');
  expect(loadEnv('production',fixture,'VITE_')).not.toHaveProperty('VITE_ROOK_GOOGLE_IOS_CLIENT_ID');
  expect(loadEnv('development',fixture,'VITE_')).not.toHaveProperty('VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT');
});
it('holds Apple without a confirmed owner Team ID and writes only its own capability when activated',()=>{
  expect(()=>nativeBuildConfiguration({...env,VITE_ROOK_APPLE_SIGN_IN_ROLLOUT:'true'})).toThrow(/Apple Developer Team ID/);
  fixture=fs.mkdtempSync(path.join(os.tmpdir(),'rook-ios-config-'));
  const dir=path.join(fixture,'ios/App/App');fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'Info.plist'),plist.build({CFBundleDisplayName:'ROOK'}));
  fs.writeFileSync(path.join(dir,'ROOK.entitlements'),plist.build({'existing-owned-capability':true}));
  configureNativeInfo({rootDir:fixture,env:{...env,VITE_ROOK_APPLE_SIGN_IN_ROLLOUT:'true',VITE_ROOK_APPLE_TEAM_ID:'ABC123DE45'}});
  let info=plist.parse(fs.readFileSync(path.join(dir,'Info.plist'),'utf8'));
  let entitlements=plist.parse(fs.readFileSync(path.join(dir,'ROOK.entitlements'),'utf8'));
  expect(info.RookAppleSignInEnabled).toBe(true);expect(info.RookAppleTeamID).toBe('ABC123DE45');
  expect(entitlements['com.apple.developer.applesignin']).toEqual(['Default']);expect(entitlements['existing-owned-capability']).toBe(true);
  configureNativeInfo({rootDir:fixture,env});
  info=plist.parse(fs.readFileSync(path.join(dir,'Info.plist'),'utf8'));
  entitlements=plist.parse(fs.readFileSync(path.join(dir,'ROOK.entitlements'),'utf8'));
  expect(info.RookAppleSignInEnabled).toBe(false);expect(info).not.toHaveProperty('RookAppleTeamID');
  expect(entitlements).toEqual({'existing-owned-capability':true});
});
