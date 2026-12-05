'use strict';

const path = require('node:path');
const {readFileSync, writeFileSync} = require('node:fs');
const channels = require('../shared/channels.cjs');

function fitOverlay(bounds, area) {
  const width = Math.min(area.width, Math.max(340, bounds?.width || 650));
  const height = Math.min(area.height, Math.max(115, bounds?.height || 156));
  const fit = (value, min, max) => Math.round(Math.max(min, Math.min(max, value)));
  const x = bounds?.x ?? area.x + (area.width - width) / 2;
  const y = bounds?.y ?? area.y + area.height - height - 48;
  return {width, height, x: fit(x, area.x, area.x + area.width - width), y: fit(y, area.y, area.y + area.height - height)};
}

function createDesktopLyrics({BrowserWindow, screen, ipcMain, localIPC, main, trustedSender, profile}) {
  const page = 'qyapp://app/desktop-lyrics.html';
  const geometry = path.join(profile, 'desktop-lyrics-bounds.json');
  let overlay = null;
  let frame = null;
  function sendMain(channel, value) {
    const content = main()?.webContents;
    if (content && !content.isDestroyed()) content.send(channel, value);
  }
  function open() {
    if (overlay) return true;
    const primary = main();
    if (!primary || primary.isDestroyed()) return false;
    let saved;
    try {
      const value = JSON.parse(readFileSync(geometry, 'utf8'));
      if (value && ['x','y','width','height'].every(k => Number.isSafeInteger(value[k])) && value.width > 0 && value.height > 0) saved = value;
    } catch { /* Use the default position when this display has no saved bounds. */ }
    const area = screen.getDisplayMatching(saved || primary.getBounds()).workArea;
    const win = new BrowserWindow({
      ...fitOverlay(saved, area), minWidth: 340, minHeight: 115, show: false,
      frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, fullscreenable: false,
      title: '拾频 · 桌面歌词', backgroundColor: '#00000000',
      webPreferences: {preload: path.join(__dirname, '..', 'preload', 'desktop-lyrics.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false},
    });
    overlay = win;
    if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, {visibleOnFullScreen: true, skipTransformProcessType: true});
    primary.webContents.setBackgroundThrottling(false);
    win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.once('ready-to-show', () => win.showInactive());
    win.once('close', () => {
      try { writeFileSync(geometry, JSON.stringify(win.getBounds()), {mode: 0o600}); }
      catch { /* The user can still close the window when a preference cannot be saved. */ }
    });
    win.once('closed', () => {
      overlay = null;
      frame = null;
      if (!primary.isDestroyed()) primary.webContents.setBackgroundThrottling(true);
      sendMain(channels.desktopLyricsVisible, false);
    });
    void win.loadURL(page).catch(() => { if (!win.isDestroyed()) win.close(); });
    sendMain(channels.desktopLyricsVisible, true);
    return true;
  }
  function close() { if (overlay && !overlay.isDestroyed()) overlay.close(); }
  localIPC.handle(channels.desktopLyricsOpen, (_event, visible) => {
    if (visible === true) return open();
    close();
    return false;
  });
  ipcMain.on(channels.desktopLyricsFrame, (event, next) => {
    if (!trustedSender(event) || !overlay || !next || typeof next !== 'object') return;
    frame = next;
    if (!overlay.webContents.isLoadingMainFrame()) overlay.webContents.send(channels.desktopLyricsFrame, frame);
  });
  ipcMain.on(channels.desktopLyricsAction, (event, action) => {
    if (!overlay || event.sender !== overlay.webContents || event.senderFrame?.url !== page || event.senderFrame.parent) return;
    if (action === 'ready' && frame) overlay.webContents.send(channels.desktopLyricsFrame, frame);
    else if (action === 'close') close();
    else if (action === 'show') {
      const win = main();
      if (win) { win.show(); win.focus(); }
    } else if (action === 'toggle' || action === 'next') sendMain(channels.desktopLyricsAction, action);
  });
  return {close};
}

module.exports = {createDesktopLyrics, fitOverlay};
