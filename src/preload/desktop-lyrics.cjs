'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const channels=require('../shared/channels.cjs');
contextBridge.exposeInMainWorld('lyricWindow',{
  onFrame(callback) {
    const listener = (_event, frame) => callback(frame);
    ipcRenderer.on(channels.desktopLyricsFrame, listener);
    ipcRenderer.send(channels.desktopLyricsAction, 'ready');
    return () => ipcRenderer.removeListener(channels.desktopLyricsFrame, listener);
  },
  action(value) {if (['close','show','toggle','next'].includes(value)) ipcRenderer.send(channels.desktopLyricsAction,value);},
});
