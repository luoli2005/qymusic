'use strict';

const path = require('node:path');
const {readFileSync, writeFileSync, renameSync, rmSync} = require('node:fs');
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
  let savedBounds;
  let options = {opacity: 100, clickThrough: false};
  let saveTimer;
  try {
    const value = JSON.parse(readFileSync(geometry, 'utf8'));
    if (value && ['x','y','width','height'].every(k => Number.isSafeInteger(value[k])) && value.width > 0 && value.height > 0)
      savedBounds = {x:value.x,y:value.y,width:value.width,height:value.height};
    if (Number.isInteger(value?.opacity) && value.opacity >= 20 && value.opacity <= 100) options.opacity = value.opacity;
    options.clickThrough = value?.clickThrough === true;
  } catch { /* First run or unreadable preferences. */ }
  function persist(next) {
    const temp = geometry + '.tmp';
    try {
      writeFileSync(temp, JSON.stringify({...savedBounds, ...next}), {mode: 0o600});
      renameSync(temp, geometry);
    } finally { rmSync(temp, {force:true}); }
  }
  function saveBounds(win) {
    clearTimeout(saveTimer);
    savedBounds = win.getBounds();
    try { persist(options); } catch { /* The window may still move or close on a read-only disk. */ }
  }
  function applyOptions(win, next, previous) {
    if (next.opacity !== previous?.opacity) win.setOpacity(next.opacity / 100);
    if (next.clickThrough !== previous?.clickThrough) {
      win.setIgnoreMouseEvents(next.clickThrough);
      win.setFocusable(!next.clickThrough);
      if (next.clickThrough && win.isFocused()) win.blur();
    }
  }
  function sendMain(channel, value) {
    const content = main()?.webContents;
    if (content && !content.isDestroyed()) content.send(channel, value);
  }
  function open() {
    if (overlay) return true;
    const primary = main();
    if (!primary || primary.isDestroyed()) return false;
    const area = screen.getDisplayMatching(savedBounds || primary.getBounds()).workArea;
    const win = new BrowserWindow({
      ...fitOverlay(savedBounds, area), minWidth: 340, minHeight: 115, show: false,
      frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, fullscreenable: false,
      title: '拾频 · 桌面歌词', backgroundColor: '#00000000',
      webPreferences: {preload: path.join(__dirname, '..', 'preload', 'desktop-lyrics.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false},
    });
    overlay = win;
    applyOptions(win, options);
    if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, {visibleOnFullScreen: true, skipTransformProcessType: true});
    primary.webContents.setBackgroundThrottling(false);
    win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.once('ready-to-show', () => win.showInactive());
    function moved() { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveBounds(win), 180); }
    win.on('move', moved);
    win.on('resize', moved);
    win.once('close', () => saveBounds(win));
    win.once('closed', () => {
      clearTimeout(saveTimer);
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
  localIPC.handle(channels.desktopLyricsOptions, (_event, patch) => {
    if (patch !== undefined) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
          Object.keys(patch).some(k => k !== 'opacity' && k !== 'clickThrough') ||
          ('opacity' in patch && (!Number.isInteger(patch.opacity) || patch.opacity < 20 || patch.opacity > 100)) ||
          ('clickThrough' in patch && typeof patch.clickThrough !== 'boolean')) throw Error('桌面歌词设置无效');
      const next = {...options, ...patch};
      if (overlay) savedBounds = overlay.getBounds();
      persist(next);
      if (overlay) {
        applyOptions(overlay, next, options);
        overlay.webContents.send(channels.desktopLyricsOptions, next);
      }
      options = next;
    }
    return {...options, open: !!overlay};
  });
  ipcMain.on(channels.desktopLyricsFrame, (event, next) => {
    if (!trustedSender(event) || !overlay || !next || typeof next !== 'object') return;
    frame = next;
    if (!overlay.webContents.isLoadingMainFrame()) overlay.webContents.send(channels.desktopLyricsFrame, frame);
  });
  ipcMain.on(channels.desktopLyricsAction, (event, action) => {
    if (!overlay || event.sender !== overlay.webContents || event.senderFrame?.url !== page || event.senderFrame.parent) return;
    if (action === 'ready') {
      overlay.webContents.send(channels.desktopLyricsOptions, options);
      if (frame) overlay.webContents.send(channels.desktopLyricsFrame, frame);
    }
    else if (action === 'close') close();
    else if (action === 'show' || action === 'settings') {
      const win = main();
      if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
      if (action === 'settings') sendMain(channels.desktopLyricsAction, action);
    } else if (action === 'toggle' || action === 'next') sendMain(channels.desktopLyricsAction, action);
  });
  return {close};
}

module.exports = {createDesktopLyrics, fitOverlay};
