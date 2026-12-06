const channels = require('../shared/channels.cjs');
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  sleepTimer: input => ipcRenderer.invoke(channels.sleepTimer, input),
  finishSleepQuit: (id, saved) => ipcRenderer.invoke(channels.sleepTimerSaved, id, saved),
  onSleepTimerExpired: callback => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on(channels.sleepTimerExpired, listener);
    return () => ipcRenderer.removeListener(channels.sleepTimerExpired, listener);
  },
  setDesktopLyricsOpen: (open) => ipcRenderer.invoke(channels.desktopLyricsOpen, open),
  desktopLyricsOptions: (patch) => ipcRenderer.invoke(channels.desktopLyricsOptions, patch),
  publishDesktopLyrics: (frame) => ipcRenderer.send(channels.desktopLyricsFrame, frame),
  onDesktopLyricsVisible: (callback) => {
    const listener = (_event, visible) => callback(visible);
    ipcRenderer.on(channels.desktopLyricsVisible, listener);
    return () => ipcRenderer.removeListener(channels.desktopLyricsVisible, listener);
  },
  onDesktopLyricsAction: (callback) => {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on(channels.desktopLyricsAction, listener);
    return () => ipcRenderer.removeListener(channels.desktopLyricsAction, listener);
  },
  pickStageBackground: () => ipcRenderer.invoke(channels.stagePickBackground),
  pickLyricFont: () => ipcRenderer.invoke(channels.lyricFontPick),
  listLyricFonts: () => ipcRenderer.invoke(channels.lyricFontsList),
  listInstalledLyricFonts: () => navigator.userActivation.isActive ? ipcRenderer.invoke(channels.installedLyricFonts) :
    Promise.reject(Error('请点击系统字体按钮。')),
  onLyricFontAdded: callback => {
    const listener = (_event,font) => callback(font);
    ipcRenderer.on(channels.lyricFontAdded,listener);
    return () => ipcRenderer.removeListener(channels.lyricFontAdded,listener);
  },
  musicFolders: input => ipcRenderer.invoke(channels.musicFolders,input),
  pickAudioFiles: () => ipcRenderer.invoke(channels.musicPickFiles),
  readLocalReplayGain: (id) => ipcRenderer.invoke(channels.musicReplayGain, id),
  systemInfo: () => ipcRenderer.invoke(channels.musicSystemInfo),
  openPlaylistFile: () => ipcRenderer.invoke(channels.playlistOpenFile),
  savePlaylistFile: (input) => ipcRenderer.invoke(channels.playlistSaveFile, input),
  exportReport: (report) => ipcRenderer.invoke(channels.musicExport, report),
  loadLibraryState: () => ipcRenderer.sendSync(channels.musicLibraryRead),
  saveLibraryState: (json) => ipcRenderer.invoke(channels.musicLibraryWrite, json),
  resolvePlatformAudio: (input) => ipcRenderer.invoke(channels.musicResolveAudio, input),
  getTrackArtwork: (input) => ipcRenderer.invoke(channels.musicArtwork, input),
  getArtworkThumbnail: (url) => ipcRenderer.invoke(channels.musicArtworkThumbnail, url),
  searchCatalog: (input) => ipcRenderer.invoke(channels.musicSearch, input),
  getPlatformLyrics: (input) => ipcRenderer.invoke(channels.musicLyrics, input),
  openQQEngine: (input) => ipcRenderer.invoke(channels.musicQqEngineOpen, input),
  controlQQEngine: (input) => ipcRenderer.invoke(channels.musicQqEngineControl, input),
  parseShare: (input) => ipcRenderer.invoke(channels.providerParseShare, input),
  openProvider: (track) => ipcRenderer.invoke(channels.providerOpen, track),
  openProviderHome: (provider) => ipcRenderer.invoke(channels.providerHome, provider),
  openProviderLogin: (provider) => ipcRenderer.invoke(channels.providerLogin, provider),
  finishProviderLogin: (provider) => ipcRenderer.invoke(channels.providerFinishLogin, provider),
  syncLibrary: (provider) => ipcRenderer.invoke(channels.librarySync, provider),
  syncPlaylist: (playlist) => ipcRenderer.invoke(channels.librarySyncPlaylist, playlist),
  cancelLibrarySync: (provider) => ipcRenderer.invoke(channels.libraryCancel, provider),
  onProviderReturn: (callback) => {
    const listener = (_event, provider, reason) => callback(provider, reason);
    ipcRenderer.on(channels.providerReturn, listener);
    return () => ipcRenderer.removeListener(channels.providerReturn, listener);
  },
  controlProvider: (command) => ipcRenderer.invoke(channels.providerControl, command),
  onProviderPlayback: (callback) => {
    const listener = (_event, update) => callback(update);
    ipcRenderer.on(channels.providerPlayback, listener);
    return () => ipcRenderer.removeListener(channels.providerPlayback, listener);
  },
});
