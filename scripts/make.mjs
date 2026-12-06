import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, lstatSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { macBundleVersion, macImageVersion, outputDirectory, pruneMacOutput, pruneWindowsOutput, publishRelease, squirrelRelease } from './release-output.mjs';

const platform = process.argv[2] || process.platform;
if (platform !== process.platform) throw new Error('请在目标操作系统运行 Electron Forge make。');
const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('@electron-forge/cli/package.json')), 'dist/electron-forge-make.js');
const run = (command, args, env = process.env) => execFileSync(command, args, { stdio: 'inherit', env });
const arch = process.arch;
const version = require('../package.json').version;
const output = outputDirectory(resolve('out'), [], true);

// A failed make must leave the previous installable release in place. On macOS,
// build outside file-provider folders so Finder attributes cannot spoil the signature.
const staging = mkdtempSync(join(output,'.shipin-delivery-'));
const scratch = platform === 'darwin' ? mkdtempSync(join(tmpdir(),'shipin-forge-')) : join(staging,'forge');
try {
  run(process.execPath,[cli,'--platform',platform,'--arch',arch],{...process.env,SHIPIN_FORGE_OUT:scratch});
  if (platform === 'darwin') publishMac();
  else if (platform === 'win32') await publishWindows();
  else throw Error('支持的构建系统为 macOS 和 Windows。');
} finally {
  rmSync(staging,{recursive:true,force:true});
  if (platform === 'darwin') rmSync(scratch,{recursive:true,force:true});
}

function publishMac() {
  const packaged = '拾频-darwin-'+arch;
  const image = readdirSync(join(scratch,'make'),{recursive:true}).find(name=>name.endsWith('.dmg'));
  if (!image) throw Error('Forge 未生成 Mac 磁盘映像。');
  const staged = join(staging,'拾频.app');
  run('ditto',['--norsrc','--noextattr',join(scratch,packaged,'拾频.app'),staged]);
  run('xattr',['-dr','com.apple.FinderInfo',staged]);
  run('codesign',['--verify','--deep',staged]);
  const disk = join(staging,basename(image));
  copyFileSync(join(scratch,'make',image),disk);
  run('hdiutil',['verify',disk]);
  if (macBundleVersion(staged) !== version || macImageVersion(disk) !== version) throw Error('DMG 或应用版本与本次构建不一致。');
  const app = join(outputDirectory(output,[packaged],true),'拾频.app');
  const installer = join(outputDirectory(output,['make','darwin',arch],true),`拾频-${version}-mac-${arch}.dmg`);
  publishRelease(output,[
    {from:disk,to:installer,owns:path=>lstatSync(path).isFile() && macImageVersion(path) === version},
    {from:staged,to:app,owns:macBundleVersion},
  ]);
  pruneMacOutput(output,arch,version,app,installer);
  console.log(app,'\n'+installer);
}

async function publishWindows() {
  const packaged = '拾频-win32-'+arch;
  const stagedApp = join(scratch,packaged);
  const isShipinDirectory = dir => {
    const exe = join(dir,'拾频.exe');
    if (!lstatSync(dir,{throwIfNoEntry:false})?.isDirectory()
        || !lstatSync(exe,{throwIfNoEntry:false})?.isFile()
        || !lstatSync(join(dir,'resources'),{throwIfNoEntry:false})?.isDirectory()
        || !lstatSync(join(dir,'resources','app.asar'),{throwIfNoEntry:false})?.isFile()) return false;
    // Ask Windows for the identity stamped by Electron Packager. Don't run the executable.
    const product = execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); (Get-Item -LiteralPath $env:SHIPIN_CHECK_EXE).VersionInfo.ProductName'],
    {encoding:'utf8',env:{...process.env,SHIPIN_CHECK_EXE:exe}}).trim();
    return product === '拾频';
  };
  const made = await squirrelRelease(join(scratch,'make','squirrel.windows',arch),version);
  if (!made || !isShipinDirectory(stagedApp)) throw Error('Forge 未生成匹配版本的 Windows 应用与完整安装包。');
  const target = outputDirectory(output,['make','squirrel.windows',arch],true);
  const previous = await squirrelRelease(target);
  if (existsSync(join(target,'RELEASES')) && !previous) throw Error('无法确认现有 RELEASES 属于拾频。');
  const managed = previous ? [previous.setup,previous.file,previous.releases] : [];
  const artifacts = [made.file,made.setup,made.releases].map(file=>({
    from:file,to:join(target,basename(file)),owns:path=>managed.includes(path),
  }));
  artifacts.push({from:stagedApp,to:join(output,packaged),owns:isShipinDirectory});
  publishRelease(output,artifacts);
  pruneWindowsOutput(previous,version);
  console.log(join(target,basename(made.setup)));
}
