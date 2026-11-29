import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const platform = process.argv[2] || process.platform;
if (platform !== process.platform) throw new Error('请在目标操作系统运行 Electron Forge make。');
const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('@electron-forge/cli/package.json')), 'dist/electron-forge-make.js');
const run = (command, args, env = process.env) => execFileSync(command, args, { stdio: 'inherit', env });
const arch = process.arch;
const flags = [cli, '--platform', platform, '--arch', arch];
if (platform !== 'darwin') {
  run(process.execPath, flags);
} else {
  // File-provider-managed project folders may add extended attributes to signed bundles.
  const scratch = mkdtempSync(join(tmpdir(), 'shipin-forge-'));
  const output = resolve('out');
  mkdirSync(output, { recursive: true });
  const staging = mkdtempSync(join(output, '.shipin-delivery-'));
  try {
    run(process.execPath, flags, { ...process.env, SHIPIN_FORGE_OUT: scratch });
    const packaged = readdirSync(scratch).find(name => name.endsWith('-darwin-' + arch));
    const image = readdirSync(join(scratch, 'make'), { recursive: true })
      .find(name => typeof name === 'string' && name.endsWith('.dmg'));
    if (!packaged || !image) throw new Error('Forge 未生成 Mac 应用与磁盘映像。');
    const bundleName = '拾频.app';
    const staged = join(staging, bundleName);
    run('ditto', ['--norsrc', '--noextattr', join(scratch, packaged, bundleName), staged]);
    run('xattr', ['-dr', 'com.apple.FinderInfo', staged]);
    run('codesign', ['--verify', '--deep', staged]);
    const disk = join(staging, basename(image));
    copyFileSync(join(scratch, 'make', image), disk);
    run('hdiutil', ['verify', disk]);
    const target = join(output, packaged);
    mkdirSync(target, { recursive: true });
    const app = join(target, bundleName);
    const previous = join(staging, 'previous.app');
    if (existsSync(app)) renameSync(app, previous);
    try { renameSync(staged, app); }
    catch (error) { if (existsSync(previous)) renameSync(previous, app); throw error; }
    const makerDir = join(output, 'make', 'darwin', arch);
    mkdirSync(makerDir, { recursive: true });
    const installer = join(makerDir, '拾频-' + require('../package.json').version + '-mac-' + arch + '.dmg');
    renameSync(disk, installer);
    console.log(app, '\n' + installer);
  } finally {
    rmSync(staging, { recursive: true, force: true });
    rmSync(scratch, { recursive: true, force: true });
  }
}
