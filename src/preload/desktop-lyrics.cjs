'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const channels=require('../shared/channels.cjs');
contextBridge.exposeInMainWorld('lyricWindow',{
  onLyricFontAdded(callback) {
    const listener = (_event,font) => callback(font);
    ipcRenderer.on(channels.lyricFontAdded,listener);
    return () => ipcRenderer.removeListener(channels.lyricFontAdded,listener);
  },
  onFrame(callback) {
    const listener = (_event, frame) => callback(frame);
    ipcRenderer.on(channels.desktopLyricsFrame, listener);
    ipcRenderer.send(channels.desktopLyricsAction, 'ready');
    return () => ipcRenderer.removeListener(channels.desktopLyricsFrame, listener);
  },
  onOptions(callback) {
    const listener = (_event, options) => callback(options);
    ipcRenderer.on(channels.desktopLyricsOptions, listener);
    ipcRenderer.send(channels.desktopLyricsAction, 'ready');
    return () => ipcRenderer.removeListener(channels.desktopLyricsOptions, listener);
  },
  action(value) {if (['close','show','toggle','next','settings'].includes(value)) ipcRenderer.send(channels.desktopLyricsAction,value);},
});
