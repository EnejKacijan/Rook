// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inspectIOSProject } from '../scripts/ios-preflight.mjs';
import { normalizeIOSPluginPaths, projectRoot } from '../scripts/ios-sync.mjs';
import { configureNativeInfo } from '../scripts/ios-configure-native.mjs';

let fixture;
const filename = relative => path.join(fixture, relative);
const write = (relative, content) => {
  fs.mkdirSync(path.dirname(filename(relative)), { recursive: true });
  fs.writeFileSync(filename(relative), content);
};
const editJSON = (relative, edit) => {
  const value = JSON.parse(fs.readFileSync(filename(relative), 'utf8'));
  edit(value);
  write(relative, JSON.stringify(value));
};
const inspect = () => inspectIOSProject({ rootDir: fixture, requireSynced: true });
const errors = () => inspect().errors.join('\n');

beforeEach(() => {
  fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-ios-packaging-'));
  for (const relative of [
    'capacitor.config.json', 'package.json', 'ios/App/App.xcodeproj/project.pbxproj',
    'ios/App/App.xcodeproj/xcshareddata/xcschemes/ROOK.xcscheme',
    'ios/App/App/Info.plist', 'ios/App/App/PrivacyInfo.xcprivacy',
    'ios/App/App/RookBridgeViewController.swift', 'ios/App/App/RookNativeAuthPlugin.swift', 'ios/App/App/SceneDelegate.swift',
    'ios/App/CapApp-SPM/Package.swift', 'ios/App/App/Assets.xcassets',
    'assets/native-visual-provenance',
  ]) {
    fs.mkdirSync(path.dirname(filename(relative)), { recursive: true });
    fs.cpSync(path.join(projectRoot, relative), filename(relative), { recursive: true });
  }
  // Fixtures must not depend on the developer's real public OAuth metadata.
  configureNativeInfo({ rootDir: fixture, env: {} });
  const config = JSON.parse(fs.readFileSync(filename('capacitor.config.json'), 'utf8'));
  write('ios/App/App/capacitor.config.json', JSON.stringify({ ...config, packageClassList:
    ['AppPlugin', 'CAPBrowserPlugin', 'FilesystemPlugin', 'HapticsPlugin', 'SharePlugin', 'StatusBarPlugin'] }));
  for (const dir of ['dist-ios', 'ios/App/App/public']) {
    write(`${dir}/index.html`, '<!doctype html><main>ROOK fixture</main>');
    write(`${dir}/assets/app.js`, 'console.log("Offline workout");');
  }
});
afterEach(() => {
  // The only deletion target is the unique mkdtemp directory owned by this test.
  if (fixture && path.dirname(fixture) === os.tmpdir() && path.basename(fixture).startsWith('rook-ios-packaging-'))
    fs.rmSync(fixture, { recursive: true, force: true });
});

describe('iOS packaging safety', () => {
  it('accepts the portable free-access project while explicitly retaining native release blockers', () => {
    const result = inspect();
    expect(result.errors).toEqual([]);
    expect(result.limitations.join(' ')).toMatch(/Xcode compilation, signing and physical iPhone/);
    expect(result.limitations.join(' ')).toContain('Apple Developer registration');
  });
  it('rejects a live-reload server accidentally retained in a production candidate', () => {
    editJSON('capacitor.config.json', config => { config.server = { url: 'http://192.0.2.1:4291', cleartext: true }; });
    expect(errors()).toContain('without a server/live-reload override');
  });
  it('rejects adding server-only settings to the public portable iOS configuration',()=>{
    write('.env.ios','OPENAI_API_KEY=synthetic-not-a-real-key\n');
    expect(errors()).toContain('.env.ios may contain only the reviewed public application metadata');
  });
  it('rejects a restored billing dependency even if no paywall is visible', () => {
    editJSON('package.json', pkg => { pkg.dependencies['@revenuecat/purchases-capacitor'] = '12.0.0'; });
    expect(errors()).toContain('Billing SDK dependency found');
  });
  it('rejects a billing plugin restored only in the native Swift package', () => {
    fs.appendFileSync(filename('ios/App/CapApp-SPM/Package.swift'), '\n// RevenuecatPurchasesCapacitor');
    expect(errors()).toContain('Billing SDK reference found in Swift package');
  });
  it('requires the privacy manifest to belong to the App resource build phase', () => {
    const file = 'ios/App/App.xcodeproj/project.pbxproj';
    write(file, fs.readFileSync(filename(file), 'utf8').replace(/^\s*A16C001F0000000000000002 \/\* PrivacyInfo\.xcprivacy in Resources \*\/,\r?\n/m, ''));
    expect(errors()).toContain("PrivacyInfo.xcprivacy is not in the App target's resource phase");
  });
  it('rejects debug WebView access in Release', () => {
    editJSON('capacitor.config.json', config => { config.ios.webContentsDebuggingEnabled = true; });
    expect(errors()).toContain('Release WebView debugging must not be forced on');
  });
  it('detects a web build that has not been copied to the native project', () => {
    write('dist-ios/assets/app.js', 'console.log("New build");');
    expect(errors()).toContain('Native bundle is stale or missing: assets');
  });
  it('rejects stale native plugin registration', () => {
    editJSON('ios/App/App/capacitor.config.json', config => { config.packageClassList.push('PurchasesPlugin'); });
    expect(errors()).toContain('Unexpected native plugin class list');
  });
  it('detects a server credential copied into bundled JavaScript', () => {
    const content = `const accidentalCredential = "${'sk-' + 'proj-'}${'synthetic'.repeat(5)}";`;
    write('dist-ios/assets/app.js', content);
    write('ios/App/App/public/assets/app.js', content);
    expect(errors()).toContain('Server credential found in native bundle');
  });
  it('rejects leftover files from an older native bundle', () => {
    write('ios/App/App/public/assets/old-paywall.js', 'console.log("Old bundle");');
    expect(errors()).toContain('Unexpected old or unreviewed bundled file');
  });
  it('detects restored artwork changing without its provenance master', () => {
    fs.appendFileSync(filename('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'), 'changed');
    expect(errors()).toContain('Native artwork differs from the preserved provenance master');
  });
  it('requires both native build identities to match the Capacitor app', () => {
    const file = 'ios/App/App.xcodeproj/project.pbxproj';
    write(file, fs.readFileSync(filename(file), 'utf8').replace('PRODUCT_BUNDLE_IDENTIFIER = com.rookstrength.rook;', 'PRODUCT_BUNDLE_IDENTIFIER = com.rookstrength.review;'));
    expect(errors()).toContain('bundle ID differs from Capacitor');
  });
  it('repairs only equivalent junction-backed plugin paths, idempotently', () => {
    const externalDir = filename('linked-dependencies/app');
    fs.mkdirSync(externalDir, { recursive: true });
    const installedDir = filename('node_modules/@capacitor/app');
    fs.mkdirSync(path.dirname(installedDir), { recursive: true });
    fs.symlinkSync(externalDir, installedDir, process.platform === 'win32' ? 'junction' : 'dir');
    const packageFile = 'ios/App/CapApp-SPM/Package.swift';
    write(packageFile, fs.readFileSync(filename(packageFile), 'utf8').replace('path: "../../../node_modules/@capacitor/app"', 'path: "../../../linked-dependencies/app"'));
    expect(errors()).toContain('Non-portable Swift dependency: CapacitorApp');
    expect(normalizeIOSPluginPaths(fixture)).toBe(1);
    expect(normalizeIOSPluginPaths(fixture)).toBe(0);
    expect(inspect().errors).toEqual([]);
  });
  it('never rewrites a plugin that actually belongs to a different dependency', () => {
    fs.mkdirSync(filename('wrong-dependency'), { recursive: true });
    fs.mkdirSync(filename('node_modules/@capacitor/app'), { recursive: true });
    const packageFile = 'ios/App/CapApp-SPM/Package.swift';
    write(packageFile, fs.readFileSync(filename(packageFile), 'utf8').replace('path: "../../../node_modules/@capacitor/app"', 'path: "../../../wrong-dependency"'));
    const before = fs.readFileSync(filename(packageFile), 'utf8');
    expect(() => normalizeIOSPluginPaths(fixture)).toThrow('Refusing to rewrite a different native dependency');
    expect(fs.readFileSync(filename(packageFile), 'utf8')).toBe(before);
  });
});
