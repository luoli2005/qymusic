import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readSync, openSync, closeSync, renameSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const bundleId = 'com.qymusic.desktop';
const macApp = /^(?:拾频|QY Music|栖音)(?: \d+)?\.app$/u;
const macImage = /^(?:拾频|QY-Music|栖音)-(\d+\.\d+\.\d+)-mac-(arm64|x64)(?: \d+)?\.dmg$/u;
const stat = path => lstatSync(path, { throwIfNoEntry: false });

// Enter only real output directories; never follow a symlink into an installed app or user data.
export function outputDirectory(root, parts = [], create = false) {
  let path = root;
  for (const part of ['', ...parts]) {
    if (part) path = join(path, part);
    if (!stat(path) && create) mkdirSync(path);
    if (!stat(path)?.isDirectory()) {
      if (create) throw Error('构建输出路径不是常规目录：' + path);
      return;
    }
  }
  return path;
}

export function macBundleVersion(app) {
  if (!stat(app)?.isDirectory() || !stat(join(app,'Contents'))?.isDirectory()) return;
  const plist = join(app,'Contents','Info.plist');
  if (!stat(plist)?.isFile()) return;
  try {
    const read = key => execFileSync('/usr/bin/plutil', ['-extract',key,'raw','-o','-',plist], { encoding:'utf8', stdio:['ignore','pipe','pipe'] }).trim();
    if (read('CFBundleIdentifier') === bundleId) return read('CFBundleShortVersionString');
  } catch { /* Unreadable metadata cannot establish ownership. */ }
}

export function macImageVersion(file) {
  const mount = mkdtempSync(join(tmpdir(), 'shipin-image-check-'));
  let attached = false;
  try {
    execFileSync('/usr/bin/hdiutil', ['attach','-quiet','-readonly','-nobrowse','-noautoopen','-mountpoint',mount,file], { stdio:'ignore' });
    attached = true;
    const apps = readdirSync(mount).filter(name => macApp.test(name));
    if (apps.length === 1) return macBundleVersion(join(mount,apps[0]));
  } catch { /* Preserve disk images of unknown origin. */ }
  finally {
    if (attached) execFileSync('/usr/bin/hdiutil', ['detach','-quiet',mount], {stdio:'ignore'});
    rmdirSync(mount);
  }
}

function superseded(version, latest) {
  // Restrict destructive cleanup to released three-component versions.
  return /^\d+\.\d+\.\d+$/.test(version) && /^\d+\.\d+\.\d+$/.test(latest)
    && version.localeCompare(latest, 'en', {numeric:true}) <= 0;
}

export function pruneMacOutput(root, arch, version, currentApp, currentImage, inspectImage = macImageVersion, inspectBundle = macBundleVersion) {
  for (const parts of [[], ['make','darwin',arch], ['mac-'+arch], ['拾频-darwin-'+arch]]) {
    const dir = outputDirectory(root, parts);
    if (!dir) continue;
    for (const entry of readdirSync(dir,{withFileTypes:true})) {
      const path = join(dir,entry.name);
      if (path === currentApp || path === currentImage) continue;
      if (entry.isDirectory() && macApp.test(entry.name) && superseded(inspectBundle(path),version)) {
        rmSync(path,{recursive:true});
      }
      const match = entry.name.match(macImage);
      if (entry.isFile() && match?.[2] === arch && superseded(match[1],version) && inspectImage(path) === match[1]) {
        rmSync(path);
      }
    }
    if (parts[0] === 'mac-'+arch && readdirSync(dir).length === 0) rmdirSync(dir);
  }
}

// Publish the app and its installer as one set. Leave recoverable backups in
// the output directory if the OS refuses to restore a locked file on rollback.
export function publishRelease(output, artifacts, move = renameSync) {
  for (const {to, owns} of artifacts) {
    if (stat(to) && !owns(to)) throw Error('目标文件无法确认属于拾频：'+to);
  }
  const backup = mkdtempSync(join(output,'.shipin-previous-'));
  const changed = [];
  try {
    for (const {from,to} of artifacts) {
      const prior = stat(to) ? join(backup,String(changed.length)) : undefined;
      if (prior) move(to,prior);
      const entry = {to,prior,installed:false};
      changed.push(entry);
      move(from,to);
      entry.installed = true;
    }
  } catch (error) {
    for (const {to,prior,installed} of changed.reverse()) {
      if (installed) rmSync(to,{recursive:true});
      if (prior) move(prior,to);
    }
    rmdirSync(backup);
    throw error;
  }
  rmSync(backup,{recursive:true});
}

export async function fileDigest(file, algorithm) {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function squirrelRelease(dir, version) {
  const releases = join(dir,'RELEASES');
  if (!stat(releases)?.isFile()) return;
  const records = readFileSync(releases,'utf8').trim().split(/\r?\n/);
  for (const record of records) {
    const match = record.match(/^([\da-f]{40})\s+(Shipin-(\d+\.\d+\.\d+)-full\.nupkg)\s+(\d+)$/i);
    if (!match || (version && match[3] !== version)) continue;
    const file = join(dir,match[2]);
    if (!stat(file)?.isFile() || stat(file).size !== Number(match[4]) || await fileDigest(file,'sha1') !== match[1].toLowerCase()) continue;
    const setup = join(dir,`拾频-${match[3]} Setup.exe`);
    if (!stat(setup)?.isFile()) continue;
    const header = Buffer.alloc(2);
    const fd = openSync(setup,'r');
    try { readSync(fd,header,0,2,0); } finally { closeSync(fd); }
    if (header.toString() === 'MZ') return {version:match[3], file, setup, releases};
  }
}

export function pruneWindowsOutput(previous, version) {
  if (previous && previous.version !== version && superseded(previous.version,version)) {
    rmSync(previous.setup,{force:true});
    rmSync(previous.file,{force:true});
  }
}
