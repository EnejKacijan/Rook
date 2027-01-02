import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const iosPlugins = {
  CapacitorApp: '@capacitor/app',
  CapacitorBrowser: '@capacitor/browser',
  CapacitorFilesystem: '@capacitor/filesystem',
  CapacitorHaptics: '@capacitor/haptics',
  CapacitorShare: '@capacitor/share',
  CapacitorStatusBar: '@capacitor/status-bar',
};
export const projectRoot = fileURLToPath(new URL('../', import.meta.url));

// Capacitor resolves a junction/symlink to its physical checkout on Windows.
// Keep the generated Swift package portable without modifying node_modules or
// any other checkout. Only equivalent, verified installed plugin paths qualify.
export function normalizeIOSPluginPaths(rootDir = projectRoot) {
  const packageDir = path.join(rootDir, 'ios/App/CapApp-SPM');
  const filename = path.join(packageDir, 'Package.swift');
  const source = fs.readFileSync(filename, 'utf8');
  let normalized = 0;
  const result = source.replace(/\.package\(name: "([^"]+)", path: "([^"]+)"\)/g, (line, name, actual) => {
    const plugin = iosPlugins[name];
    if (!plugin) throw new Error(`Unexpected native plugin: ${name}`);
    const expected = `../../../node_modules/${plugin}`;
    if (actual === expected) return line;
    if (fs.realpathSync(path.resolve(packageDir, actual)) !== fs.realpathSync(path.join(rootDir, 'node_modules', plugin)))
      throw new Error(`Refusing to rewrite a different native dependency: ${name}`);
    normalized++;
    return `.package(name: "${name}", path: "${expected}")`;
  });
  if (normalized) fs.writeFileSync(filename, result);
  return normalized;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const require = createRequire(import.meta.url);
  const cliDir = path.dirname(require.resolve('@capacitor/cli/package.json'));
  const child = spawnSync(process.execPath, [path.join(cliDir, 'bin/capacitor'), 'sync', 'ios'], {
    cwd: projectRoot, stdio: 'inherit',
  });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
  console.log(`Portable Swift plugin paths: ${normalizeIOSPluginPaths()} normalized.`);
}
