import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { projectRoot } from './ios-sync.mjs';

const require = createRequire(import.meta.url);
const plist = createRequire(require.resolve('@capacitor/cli/package.json'))('plist');
const oauthClient = /^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;
export function nativeBuildConfiguration(env) {
  const clientId = env.VITE_ROOK_GOOGLE_IOS_CLIENT_ID || '';
  const serverClientId = env.VITE_ROOK_GOOGLE_WEB_CLIENT_ID || '';
  const enabled = env.VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT === 'true';
  const appleEnabled = env.VITE_ROOK_APPLE_SIGN_IN_ROLLOUT === 'true';
  const appleTeamId = env.VITE_ROOK_APPLE_TEAM_ID || '';
  if (appleEnabled && (!enabled || !/^[A-Z0-9]{10}$/.test(appleTeamId)))
    throw new Error('Apple sign-in needs the confirmed Apple Developer Team ID and native account rollout.');
  const projectNumber = String(env.VITE_ROOK_FIREBASE_APP_ID || '').split(':')[1];
  const configured = oauthClient.test(clientId) && oauthClient.test(serverClientId)
    && /^\d+$/.test(projectNumber || '')
    && clientId.startsWith(`${projectNumber}-`) && serverClientId.startsWith(`${projectNumber}-`);
  if ((enabled || clientId || serverClientId) && !configured)
    throw new Error('Native Google sign-in needs valid iOS and web OAuth clients from the configured Firebase project.');
  if (enabled && (env.VITE_ROOK_ACCOUNT_SYNC_ROLLOUT !== 'true' || env.VITE_ROOK_FIREBASE_PROJECT_ID !== 'rook-1d2c8'
    || !env.VITE_ROOK_FIREBASE_API_KEY || !env.VITE_ROOK_FIREBASE_AUTH_DOMAIN))
    throw new Error('The reviewed Firebase web configuration is also required for native sign-in.');
  if (env.VITE_ROOK_NATIVE_API_ORIGIN && env.VITE_ROOK_NATIVE_API_ORIGIN !== 'https://rook-training.netlify.app')
    throw new Error('Native AI requests must use the reviewed HTTPS ROOK origin.');
  return { enabled, configured, clientId, serverClientId, appleEnabled, appleTeamId,
    reversedClientId: configured ? clientId.split('.').reverse().join('.') : null };
}

export function configureNativeInfo({ rootDir = projectRoot, env = loadEnv('ios', rootDir, 'VITE_') } = {}) {
  const config = nativeBuildConfiguration(env);
  const filename = path.join(rootDir, 'ios/App/App/Info.plist');
  const info = plist.parse(fs.readFileSync(filename, 'utf8'));
  const entitlementsFile = path.join(rootDir,'ios/App/App/ROOK.entitlements');
  const entitlements = fs.existsSync(entitlementsFile) ? plist.parse(fs.readFileSync(entitlementsFile,'utf8')) : {};
  info.RookAppleSignInEnabled = config.appleEnabled;
  if(config.appleEnabled) {
    info.RookAppleTeamID = config.appleTeamId;
    entitlements['com.apple.developer.applesignin'] = ['Default'];
  } else {
    delete info.RookAppleTeamID;
    delete entitlements['com.apple.developer.applesignin'];
  }
  const unrelated = (info.CFBundleURLTypes || []).filter(type => type.CFBundleURLName !== 'ROOK Google sign-in');
  if (config.configured) {
    info.GIDClientID = config.clientId;
    info.GIDServerClientID = config.serverClientId;
    info.CFBundleURLTypes = [...unrelated, { CFBundleURLName: 'ROOK Google sign-in', CFBundleURLSchemes: [config.reversedClientId] }];
  } else {
    delete info.GIDClientID; delete info.GIDServerClientID;
    if (unrelated.length) info.CFBundleURLTypes = unrelated; else delete info.CFBundleURLTypes;
  }
  fs.writeFileSync(filename, `${plist.build(info)}\n`);
  fs.writeFileSync(entitlementsFile, `${plist.build(entitlements)}\n`);
  return config;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = configureNativeInfo();
  console.log(`Native Google configuration: ${config.configured ? 'configured' : 'awaiting registered OAuth clients'}; rollout ${config.enabled ? 'enabled' : 'held'}.`);
}
