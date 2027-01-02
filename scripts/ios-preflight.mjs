// Static packaging checks, runnable on Windows and Mac. This is deliberately
// not a substitute for Xcode compilation, signing or physical-device testing.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { iosPlugins, projectRoot } from './ios-sync.mjs';
import { loadEnv } from 'vite';
import { nativeBuildConfiguration } from './ios-configure-native.mjs';

// These parsers are declared dependencies of the pinned Capacitor CLI.
const require = createRequire(import.meta.url);
const cliRequire = createRequire(require.resolve('@capacitor/cli/package.json'));
const plist = cliRequire('plist');
const xcode = cliRequire('xcode');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const unquote = value => typeof value === 'string' ? value.replace(/^"|"$/g, '') : value;
const sameSet = (a = [], b = []) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const billing = /revenuecat|purchases-capacitor|RookProPaywall|subscriptionBilling|StoreKit/i;

function filesIn(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const filename = path.join(dir, entry.name);
    return entry.isDirectory() ? filesIn(filename) : [filename];
  });
}

export function inspectIOSProject({ rootDir = projectRoot, requireSynced = false } = {}) {
  const errors = [];
  let checks = 0;
  const check = (valid, message) => { checks++; if (!valid) errors.push(message); };
  const text = filename => fs.readFileSync(path.join(rootDir, filename), 'utf8');
  const json = filename => JSON.parse(text(filename));
  const parsePlist = filename => plist.parse(text(filename));
  const safe = (label, callback) => {
    try { callback(); } catch (error) { errors.push(`${label}: ${error.message}`); }
  };
  let config;
  let pkg;
  safe('Public iOS environment', () => {
    if (!fs.existsSync(path.join(rootDir, '.env.ios'))) return;
    const source = text('.env.ios');
    const allowed = new Set(['VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT', 'VITE_ROOK_ACCOUNT_SYNC_ROLLOUT',
      'VITE_ROOK_GOOGLE_IOS_CLIENT_ID', 'VITE_ROOK_GOOGLE_WEB_CLIENT_ID', 'VITE_ROOK_NATIVE_API_ORIGIN',
      'VITE_ROOK_FIREBASE_API_KEY', 'VITE_ROOK_FIREBASE_AUTH_DOMAIN', 'VITE_ROOK_FIREBASE_PROJECT_ID',
      'VITE_ROOK_FIREBASE_APP_ID', 'VITE_ROOK_FIREBASE_STORAGE_BUCKET', 'VITE_ROOK_FIREBASE_MESSAGING_SENDER_ID']);
    allowed.add('VITE_ROOK_APPLE_SIGN_IN_ROLLOUT');
    allowed.add('VITE_ROOK_EMAIL_PASSWORD_ROLLOUT');
    allowed.add('VITE_ROOK_APPLE_TEAM_ID');
    check([...source.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].every(match => allowed.has(match[1])),
      '.env.ios may contain only the reviewed public application metadata.');
    check(!/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|sk-proj-[A-Za-z0-9_-]{20,}/.test(source),
      'A server credential must not be stored in public iOS configuration.');
  });
  safe('Capacitor configuration', () => {
    config = json('capacitor.config.json');
    pkg = json('package.json');
    check(config.appId === 'com.rookstrength.rook' && config.appName === 'ROOK', 'Unexpected ROOK app identity.');
    check(config.webDir === 'dist-ios', 'iOS must use its separate dist-ios bundle.');
    check(!config.server, 'A release candidate must bundle local assets, without a server/live-reload override.');
    check(config.ios?.scheme === 'ROOK' && config.ios?.contentInset === 'never', 'Shared scheme or safe-area ownership changed.');
    check(config.ios?.webContentsDebuggingEnabled !== true, 'Release WebView debugging must not be forced on.');
    check(config.ios?.loggingBehavior === 'debug', 'Native logs must be disabled outside Debug builds.');
    check(sameSet(config.includePlugins, Object.values(iosPlugins)), 'Native plugin allowlist changed.');
    check(!config.ios?.includePlugins && !config.ios?.allowNavigation && !config.allowNavigation, 'Unexpected native navigation/plugin override.');
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    check(!billing.test(Object.keys(deps).join(' ')), 'Billing SDK dependency found.');
    check(['@capacitor/core', '@capacitor/ios', '@capacitor/cli'].every(name => deps[name] === '8.5.2'), 'Capacitor core/CLI/iOS versions must match the reviewed 8.5.2 foundation.');
    check(Object.values(iosPlugins).every(name => /^8\./.test(deps[name] || '')), 'Expected Capacitor 8 plugins are missing.');
  });
  safe('Xcode target', () => {
    const project = xcode.project(path.join(rootDir, 'ios/App/App.xcodeproj/project.pbxproj'));
    project.parseSync();
    const objects = project.hash.project.objects;
    const targetEntry = Object.entries(objects.PBXNativeTarget).find(([, value]) => value.isa === 'PBXNativeTarget' && unquote(value.name) === 'App');
    check(Boolean(targetEntry), 'App native target missing.');
    if (!targetEntry) return;
    const [targetId, target] = targetEntry;
    const configurations = objects.XCConfigurationList[target.buildConfigurationList].buildConfigurations
      .map(ref => objects.XCBuildConfiguration[ref.value]);
    check(sameSet(configurations.map(entry => unquote(entry.name)), ['Debug', 'Release']), 'Debug/Release configurations missing.');
    for (const entry of configurations) {
      const settings = entry.buildSettings;
      check(unquote(settings.PRODUCT_BUNDLE_IDENTIFIER) === config?.appId, `${entry.name} bundle ID differs from Capacitor.`);
      check(unquote(settings.MARKETING_VERSION) === pkg?.version, `${entry.name} version differs from package.json.`);
      check(Number(settings.CURRENT_PROJECT_VERSION) >= 1, `${entry.name} build number missing.`);
      check(unquote(settings.INFOPLIST_FILE) === 'App/Info.plist', `${entry.name} uses a different Info.plist.`);
      check(unquote(settings.CODE_SIGN_ENTITLEMENTS) === 'App/ROOK.entitlements', `${entry.name} uses different signing entitlements.`);
      check(Number(settings.IPHONEOS_DEPLOYMENT_TARGET) >= 15, `${entry.name} deployment target is below Capacitor 8 minimum.`);
      if (unquote(entry.name) === 'Release') {
        check(!entry.baseConfigurationReference && !/DEBUG/.test(settings.SWIFT_ACTIVE_COMPILATION_CONDITIONS || ''), 'Release inherits Debug configuration.');
      }
    }
    const resources = target.buildPhases.flatMap(ref => objects.PBXResourcesBuildPhase?.[ref.value]?.files || [])
      .map(ref => objects.PBXBuildFile[ref.value]?.fileRef)
      .map(ref => unquote(objects.PBXFileReference[ref]?.path));
    for (const file of ['PrivacyInfo.xcprivacy', 'Assets.xcassets', 'public', 'capacitor.config.json'])
      check(resources.includes(file), `${file} is not in the App target's resource phase.`);
    const sources = target.buildPhases.flatMap(ref => objects.PBXSourcesBuildPhase?.[ref.value]?.files || [])
      .map(ref => objects.PBXBuildFile[ref.value]?.fileRef)
      .map(ref => unquote(objects.PBXFileReference[ref]?.path));
    for (const file of ['RookNativeAuthPlugin.swift', 'RookBridgeViewController.swift'])
      check(sources.includes(file), `${file} is not compiled by the App target.`);
    const google = target.packageProductDependencies.map(ref => ({ id: ref.value, ...objects.XCSwiftPackageProductDependency[ref.value] }))
      .find(product => unquote(product.productName) === 'GoogleSignIn');
    const googlePackage = objects.XCRemoteSwiftPackageReference?.[google?.package];
    check(unquote(googlePackage?.repositoryURL) === 'https://github.com/google/GoogleSignIn-iOS'
      && googlePackage?.requirement?.kind === 'exactVersion' && googlePackage.requirement.version === '9.2.0',
      'The App must use the reviewed official GoogleSignIn 9.2.0 Swift package.');
    const linked = target.buildPhases.flatMap(ref => objects.PBXFrameworksBuildPhase?.[ref.value]?.files || [])
      .map(ref => objects.PBXBuildFile[ref.value]?.productRef);
    check(Boolean(google && linked.includes(google.id)), 'GoogleSignIn is not linked in the App framework phase.');
    check(text('ios/App/App/RookBridgeViewController.swift').includes('registerPluginInstance(RookNativeAuthPlugin())')
      && text('ios/App/App/SceneDelegate.swift').includes('RookBridgeViewController()'), 'The local native sign-in bridge is not registered.');
    const scheme = text('ios/App/App.xcodeproj/xcshareddata/xcschemes/ROOK.xcscheme');
    check(scheme.includes(`BlueprintIdentifier="${targetId}"`) && /<ArchiveAction buildConfiguration="Release"/.test(scheme), 'Shared ROOK scheme must archive the App target in Release.');
    check(!billing.test(text('ios/App/App.xcodeproj/project.pbxproj')), 'Billing reference found in Xcode project.');
  });
  safe('Permissions and privacy manifest', () => {
    const info = parsePlist('ios/App/App/Info.plist');
    check(info.CFBundleDisplayName === 'ROOK' && info.CFBundleIdentifier === '$(PRODUCT_BUNDLE_IDENTIFIER)', 'Info.plist identity is inconsistent.');
    check(!info.NSAppTransportSecurity, 'Unexpected App Transport Security exception.');
    check(info.UIRequiredDeviceCapabilities?.includes('arm64'), 'Expected modern iOS architecture declaration.');
    const native = nativeBuildConfiguration(loadEnv('ios', rootDir, 'VITE_'));
    const entitlements = parsePlist('ios/App/App/ROOK.entitlements');
    check(info.RookAppleSignInEnabled === native.appleEnabled, 'Native and JavaScript Apple rollout differ. Run npm run ios:sync.');
    check(native.appleEnabled ? info.RookAppleTeamID === native.appleTeamId
      && sameSet(entitlements['com.apple.developer.applesignin'], ['Default'])
      : !entitlements['com.apple.developer.applesignin'] && !info.RookAppleTeamID,
      'Apple signing capability does not match the configured rollout.');
    check((info.GIDClientID || '') === native.clientId && (info.GIDServerClientID || '') === native.serverClientId,
      'Native and JavaScript Google client IDs differ. Run npm run ios:sync.');
    if (native.configured)
      check(info.CFBundleURLTypes?.some(type => type.CFBundleURLName === 'ROOK Google sign-in'
        && sameSet(type.CFBundleURLSchemes, [native.reversedClientId])), 'The native Google callback scheme does not match its iOS client.');
    else check(!info.CFBundleURLTypes?.some(type => type.CFBundleURLName === 'ROOK Google sign-in'), 'An unconfigured Google callback scheme must not be bundled.');
    for (const permission of ['NSCameraUsageDescription', 'NSPhotoLibraryUsageDescription', 'NSPhotoLibraryAddUsageDescription'])
      check(typeof info[permission] === 'string' && info[permission].length > 20, `${permission} is missing a useful explanation.`);
    const privacy = parsePlist('ios/App/App/PrivacyInfo.xcprivacy');
    check(privacy.NSPrivacyTracking === false && privacy.NSPrivacyTrackingDomains?.length === 0, 'Unexpected tracking declaration.');
    check(privacy.NSPrivacyAccessedAPITypes?.some(entry => entry.NSPrivacyAccessedAPIType === 'NSPrivacyAccessedAPICategoryFileTimestamp'
      && entry.NSPrivacyAccessedAPITypeReasons?.includes('C617.1')), 'Filesystem timestamp privacy reason C617.1 missing.');
  });
  safe('Swift package portability', () => {
    const source = text('ios/App/CapApp-SPM/Package.swift');
    check(!billing.test(source), 'Billing SDK reference found in Swift package.');
    check(source.includes('url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.5.2"'), 'Swift Capacitor version is not pinned to 8.5.2.');
    const packages = [...source.matchAll(/\.package\(name: "([^"]+)", path: "([^"]+)"\)/g)];
    check(sameSet(packages.map(match => match[1]), Object.keys(iosPlugins)), 'Swift plugin list differs from the allowlist.');
    for (const [, name, location] of packages)
      check(location === `../../../node_modules/${iosPlugins[name]}`, `Non-portable Swift dependency: ${name}. Run npm run ios:sync.`);
  });
  safe('Native assets', () => {
    const assetRoot = 'ios/App/App/Assets.xcassets';
    for (const set of ['AppIcon.appiconset', 'Splash.imageset']) {
      for (const image of json(`${assetRoot}/${set}/Contents.json`).images) {
        if (!image.filename) continue;
        const bytes = fs.readFileSync(path.join(rootDir, assetRoot, set, image.filename));
        const original = fs.readFileSync(path.join(rootDir, 'assets/native-visual-provenance', set, image.filename));
        check(hash(bytes) === hash(original), `Native artwork differs from the preserved provenance master: ${image.filename}`);
        if (set === 'AppIcon.appiconset')
          check(bytes.subarray(1, 4).toString() === 'PNG' && bytes.readUInt32BE(16) === 1024 && bytes.readUInt32BE(20) === 1024 && bytes[25] === 2,
            'App icon must be an opaque 1024px RGB PNG.');
      }
    }
  });
  if (requireSynced) safe('Synced native bundle', () => {
    const generated = json('ios/App/App/capacitor.config.json');
    const { packageClassList, ...generatedConfig } = generated;
    check(JSON.stringify(generatedConfig) === JSON.stringify(config), 'Native configuration is stale. Run npm run ios:sync.');
    check(sameSet(packageClassList, ['AppPlugin', 'CAPBrowserPlugin', 'FilesystemPlugin', 'HapticsPlugin', 'SharePlugin', 'StatusBarPlugin']), 'Unexpected native plugin class list.');
    const distDir = path.join(rootDir, 'dist-ios');
    const publicDir = path.join(rootDir, 'ios/App/App/public');
    check(fs.existsSync(path.join(distDir, 'index.html')), 'Build the local iOS web bundle first.');
    const sourceFiles = filesIn(distDir);
    for (const filename of sourceFiles) {
      const relative = path.relative(distDir, filename);
      const dest = path.join(publicDir, relative);
      if (!fs.existsSync(dest) || hash(fs.readFileSync(dest)) !== hash(fs.readFileSync(filename)))
        errors.push(`Native bundle is stale or missing: ${relative}. Run npm run ios:sync.`);
    }
    checks++;
    for (const filename of filesIn(publicDir)) {
      const relative = path.relative(publicDir, filename).replaceAll('\\', '/');
      check(!/(?:^|\/)(?:\.env(?:\.|$)|.*\.(?:p12|mobileprovision)$)/i.test(relative), `Sensitive file must not be bundled: ${relative}`);
      // Capacitor adds these empty/loader files in addition to dist assets.
      check(fs.existsSync(path.join(distDir, relative)) || ['capacitor.js', 'capacitor.js.map', 'capacitor-sw.js', 'cordova.js', 'cordova_plugins.js'].includes(relative), `Unexpected old or unreviewed bundled file: ${relative}`);
      if (/\.(?:js|json|html|css|map|webmanifest)$/.test(filename)) {
        const content = fs.readFileSync(filename, 'utf8');
        check(!billing.test(content), `Billing code found in native bundle: ${relative}`);
        check(!/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|sk-proj-[A-Za-z0-9_-]{20,}/.test(content), `Server credential found in native bundle: ${relative}`);
      }
    }
  });
  return {
    checks, errors,
    limitations: [
      'Static packaging checks only: Xcode compilation, signing and physical iPhone QA are not verified here.',
      'Apple Developer registration, team and signing for the confirmed bundle ID are still required.',
      'Google/Apple adapters and AI routing are implemented; Apple activation needs the owner Apple Developer account and Firebase provider configuration. Native Xcode/device verification remains required.',
      'Public privacy policy/support, App Store privacy disclosures and existing visual-provenance exceptions must be resolved before submission.',
    ],
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = inspectIOSProject({ requireSynced: process.argv.includes('--synced') });
  console.log(`${result.errors.length ? 'FAIL' : 'PASS'}: ${result.checks} iOS packaging checks (${process.argv.includes('--synced') ? 'synced bundle' : 'source project'}).`);
  for (const error of result.errors) console.error(`- ${error}`);
  for (const limitation of result.limitations) console.log(`Pending: ${limitation}`);
  if (result.errors.length) process.exitCode = 1;
}
