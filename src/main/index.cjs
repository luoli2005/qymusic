const channels = require('../shared/channels.cjs');
const { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } = require('electron');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { audioTypes, backgroundTypes, openLibrary } = require('./storage.cjs');
const { serveMedia, serveBundledAudio } = require('./media.cjs');
const { registerFolderHandlers } = require('./folder-handlers.cjs');
const { registerProviderHandlers } = require('./providers.cjs');
const { registerLibraryHandlers } = require('./sync-library.cjs');
const { createStreams } = require('./streams.cjs');
const { resolveQQAudio } = require('./audio-qq.cjs');
const { getTrackArtwork, getArtworkThumbnail } = require('./artwork.cjs');
const { searchCatalog } = require('./catalog-search.cjs');
const { getPlatformLyrics } = require('./lyrics.cjs');
const { createQQEngine } = require('./qq-engine.cjs');
const { restrictAppPermissions } = require('./app-permissions.cjs');
const { createDesktopLyrics } = require('./desktop-lyrics.cjs');
const { registerLyricFonts } = require('./lyric-fonts.cjs');
const { createInstalledFontAccess } = require('./installed-lyric-fonts.cjs');
const { createSleepTimer } = require('./sleep-timer.cjs');

protocol.registerSchemesAsPrivileged([
  { scheme: 'qyapp', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'qystream', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'qymedia', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'qyfont', privileges: { standard: true, secure: true, corsEnabled: true } },
]);

// Keep the existing SQLite library and Electron login partitions after renaming the product.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const profile = path.join(app.getPath('appData'), 'QY Music');
  require('node:fs').mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
}
if (process.platform === 'win32') {
  app.setAppUserModelId('com.qymusic.desktop');
  if (require('electron-squirrel-startup')) app.quit();
}

const appOrigin = 'qyapp://app';
const installedFontAccess = createInstalledFontAccess();
const rendererRoot = path.join(__dirname, '..', 'renderer');
let mainWindow;
let library;
let qqEngine;
let desktopLyrics;

function trustedSender(event) {
  const frame = event.senderFrame;
  return event.sender === mainWindow?.webContents && frame && !frame.parent && frame.url.startsWith(appOrigin + '/');
}

const localIPC = {
  handle(name, handler) {
    ipcMain.handle(name, (event, ...args) => {
      if (!trustedSender(event)) throw new Error('该页面不能调用桌面功能');
      return handler(event, ...args);
    });
  },
};

async function serveApp(request) {
  const url = new URL(request.url);
  if (url.hostname !== 'app' || !['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 403 });
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return new Response(null, { status: 400 });
  }
  const target = path.resolve(rendererRoot, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!target.startsWith(rendererRoot + path.sep)) return new Response(null, { status: 403 });
  try {
    if (target.startsWith(path.join(rendererRoot, 'audio') + path.sep) && audioTypes.has(path.extname(target).slice(1))) {
      return await serveBundledAudio(request, target);
    }
    const file = await net.fetch(pathToFileURL(target).href, { method: request.method, headers: request.headers });
    const headers = new Headers(file.headers);
    headers.set('Content-Security-Policy', [
      "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
      "font-src 'self' qyfont://local", "img-src 'self' data: blob: qymedia: https:", "media-src 'self' qymedia: qystream: blob: https:",
      "connect-src 'self' https: qymedia: blob:", "frame-src 'none'", "object-src 'none'", "base-uri 'none'",
    ].join('; '));
    return new Response(file.body, { status: file.status, headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1210, height: 810, minWidth: 840, minHeight: 580, show: false,
    ...(process.platform === 'darwin' ? {
      titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 16 },
    } : {}),
    title: '拾频', backgroundColor: '#181916',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.webContents.on('did-start-navigation', (_event, details) => {
    if (details.isMainFrame && !details.isSameDocument) { qqEngine?.close(); desktopLyrics?.close(); }
  });
  mainWindow.webContents.on('render-process-gone', () => { qqEngine?.close(); desktopLyrics?.close(); });
  mainWindow.on('closed', () => { qqEngine?.close(); desktopLyrics?.close(); mainWindow = null; });
  mainWindow.loadURL(appOrigin + '/index.html');
}

function installHandlers() {
  localIPC.handle(channels.installedLyricFonts, event => installedFontAccess.list(event.sender));
  registerLyricFonts({ipc:localIPC,dialog,main:()=>mainWindow,fonts:library.lyricFonts,windows:()=>BrowserWindow.getAllWindows()});
  require('./playlist-file-io.cjs').registerPlaylistFiles({ ipc: localIPC, dialog, window: () => mainWindow, library });
  const sleep = createSleepTimer({
    notify: event => {
      const contents = mainWindow?.webContents;
      if (contents && !contents.isDestroyed()) contents.send(channels.sleepTimerExpired, event);
    },
    quit: () => app.quit(),
  });
  const powerMonitor = require('electron').powerMonitor;
  powerMonitor.on('resume', sleep.onResume);
  app.once('before-quit', () => { powerMonitor.off('resume', sleep.onResume); sleep.close(); });
  localIPC.handle(channels.sleepTimer, (_event, input) => sleep.configure(input));
  localIPC.handle(channels.sleepTimerSaved, (_event, id, saved) => sleep.finishQuit(id, saved));
  desktopLyrics = createDesktopLyrics({BrowserWindow,screen:require('electron').screen,ipcMain,localIPC,
    main:()=>mainWindow,trustedSender,profile:app.getPath('userData')});
  localIPC.handle(channels.stagePickBackground, async () => {
    const picked = await dialog.showOpenDialog(mainWindow, { title: '选择舞台背景', properties: ['openFile'],
      filters: [{ name: '图片或视频', extensions: [...backgroundTypes.keys()] }] });
    return picked.canceled || !picked.filePaths[0] ? null : library.grantBackground(picked.filePaths[0]);
  });
  registerFolderHandlers(localIPC, library.folders, async (title, defaultPath) => {
    const result = await dialog.showOpenDialog(mainWindow, {title, defaultPath, properties:['openDirectory']});
    return result.canceled ? undefined : result.filePaths[0];
  });
  localIPC.handle(channels.musicPickFiles, async () => {
    const selection = await dialog.showOpenDialog(mainWindow, {
      title: '选择音乐文件',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '音频文件', extensions: [...audioTypes.keys()] }],
    });
    if (selection.canceled) return [];
    const tracks = [];
    for (const filePath of selection.filePaths) {
      const track = await library.readPickedTrack(filePath);
      if (track) tracks.push(track);
    }
    return tracks;
  });
  localIPC.handle(channels.musicReplayGain, (_event, id) => library.readLocalReplayGain(id));
  localIPC.handle(channels.musicSystemInfo, () => ({ platform: process.platform, version: app.getVersion() }));
  localIPC.handle(channels.musicExport, async (_event, report) => {
    if (typeof report !== 'string' || Buffer.byteLength(report) > 16 * 1024 * 1024) {
      throw new Error('导出内容大小或格式无效');
    }
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '导出播放记录', defaultPath: 'QY-Music-report.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return false;
    await writeFile(result.filePath, report, { encoding: 'utf8', mode: 0o600 });
    return true;
  });
  ipcMain.on(channels.musicLibraryRead, (event) => {
    event.returnValue = trustedSender(event) ? library.load() : null;
  });
  localIPC.handle(channels.musicLibraryWrite, (_event, json) => library.save(json));
  const sync = registerLibraryHandlers({ ipcMain: localIPC, BrowserWindow, loadLibraryState: () => library.load() });
  app.once('before-quit', sync.close);
  registerProviderHandlers({ ipcMain: localIPC, BrowserWindow, shell, parentWindow: () => mainWindow, invalidateSync: sync.invalidate });
}

app.whenReady().then(() => {
  library = openLibrary(path.join(app.getPath('userData'), 'library.sqlite'));
  protocol.handle('qyapp', serveApp);
  protocol.handle('qyfont', library.lyricFonts.serve);
  protocol.handle('qymedia', (request) => serveMedia(request, library));
  restrictAppPermissions(session.defaultSession, () => mainWindow?.webContents, appOrigin, installedFontAccess.allows);
  const providerSession = provider => session.fromPartition('persist:qymusic-provider-' + provider);
  const streams = createStreams(provider => (url, options) => providerSession(provider).fetch(url, options), {
    qq:(track,fetchPage) => resolveQQAudio(track,fetchPage,providerSession('qq').cookies),
  });
  protocol.handle('qystream', streams.serve);
  localIPC.handle(channels.musicResolveAudio, (_event, input) => streams.resolve(input));
  localIPC.handle(channels.musicArtwork, (_event, input) => getTrackArtwork(input, (url, options) => net.fetch(url, options)));
  localIPC.handle(channels.musicArtworkThumbnail, (_event, input) => getArtworkThumbnail(input, (url, options) => net.fetch(url, options)));
  localIPC.handle(channels.musicSearch, (_event, input) => searchCatalog(input, (url, options) => net.fetch(url, options)));
  localIPC.handle(channels.musicLyrics, (_event, input) => getPlatformLyrics(input, (url, options) => net.fetch(url, options)));
  qqEngine = createQQEngine({ BrowserWindow, emit: event => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channels.providerPlayback, event);
  } });
  localIPC.handle(channels.musicQqEngineOpen, (_event, input) => qqEngine.open(input));
  localIPC.handle(channels.musicQqEngineControl, (_event, input) => qqEngine.control(input));
  app.once('before-quit', qqEngine.close);
  app.once('before-quit', streams.close);
  installHandlers();
  createWindow();
  app.on('activate', () => { if (!mainWindow) createWindow(); });
}).catch((error) => {
  dialog.showErrorBox('拾频无法启动', error.message);
  app.quit();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('will-quit', () => library?.close());
