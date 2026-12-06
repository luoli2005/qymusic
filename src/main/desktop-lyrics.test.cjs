'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fitOverlay } = require('./desktop-lyrics.cjs');

test('desktop lyrics center on the current display and keep the saved position', () => {
  const area = {x: -1400, y: 30, width: 1400, height: 840};
  assert.deepEqual(fitOverlay(null, area), {x: -1025, y: 666, width: 650, height: 156});
  const moved = {x: -1234, y: 600, width: 820, height: 170};
  assert.deepEqual(fitOverlay(moved, area), moved);
});
test('a removed or resized display leaves the lyric window reachable', () => {
  const area = {x: 0, y: 20, width: 900, height: 600};
  assert.deepEqual(fitOverlay({x: 2000, y: -900, width: 4000, height: 50}, area),
    {x: 0, y: 20, width: 900, height: 115});
});

test('native overlay options restore legacy bounds and can be unlocked from the main window while closed or open', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { EventEmitter } = require('node:events');
  const { createDesktopLyrics } = require('./desktop-lyrics.cjs');
  const channels = require('../shared/channels.cjs');
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shipin-lyrics-'));
  t.after(() => fs.rmSync(profile, {recursive:true, force:true}));
  const bounds = {x:100, y:150, width:530, height:135};
  const prefs = path.join(profile, 'desktop-lyrics-bounds.json');
  fs.writeFileSync(prefs,JSON.stringify(bounds));
  function boot() {
    let win;
    class NativeWindow extends EventEmitter {
      constructor(config) {
        super();
        this.bounds = Object.fromEntries(Object.keys(bounds).map(key => [key, config[key]]));
        this.webContents = Object.assign(new EventEmitter(), {setWindowOpenHandler() {}, send() {}});
        this.focused = false;
        win = this;
      }
      setVisibleOnAllWorkspaces() {}
      setOpacity(value) { this.opacity = value; }
      setIgnoreMouseEvents(value) { this.ignoresMouse = value; }
      setFocusable(value) { this.focusable = value; }
      isFocused() { return this.focused; }
      blur() { this.focused = false; }
      getBounds() { return this.bounds; }
      isDestroyed() { return false; }
      close() { this.emit('close'); this.emit('closed'); }
      loadURL() { return Promise.resolve(); }
    }
    const handlers = new Map();
    const main = { isDestroyed: () => false, webContents: {isDestroyed: () => false, send() {}, setBackgroundThrottling() {}} };
    const runtime = createDesktopLyrics({BrowserWindow:NativeWindow, screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:1400,height:900}})},
      ipcMain:new EventEmitter(), localIPC:{handle:(key,fn)=>handlers.set(key,fn)}, main:()=>main, trustedSender:()=>false, profile});
    return {open:() => { handlers.get(channels.desktopLyricsOpen)({},true); return win; },
      options: patch => handlers.get(channels.desktopLyricsOptions)({},patch), close:runtime.close};
  }
  let runtime = boot();
  assert.deepEqual(runtime.options(), {opacity:100,clickThrough:false,open:false});
  const win = runtime.open();
  assert.deepEqual(win.bounds,bounds);
  win.focused = true;
  runtime.options({opacity:55,clickThrough:true});
  assert.deepEqual([win.opacity,win.ignoresMouse,win.focusable,win.focused],[.55,true,false,false]);
  assert.throws(() => runtime.options({opacity:0}), /无效/);
  assert.throws(() => runtime.options({clickThrough:'false'}), /无效/);
  win.bounds = {...bounds,x:200,width:610};
  win.emit('move'); runtime.close();
  runtime = boot();
  assert.deepEqual(runtime.options(),{opacity:55,clickThrough:true,open:false});
  let restored = runtime.open();
  assert.deepEqual(restored.bounds,win.bounds);
  assert.deepEqual([restored.opacity,restored.ignoresMouse,restored.focusable],[.55,true,false]);
  runtime.options({clickThrough:false});
  assert.deepEqual([restored.opacity,restored.ignoresMouse,restored.focusable],[.55,false,true]);
  runtime.close();
  runtime.options({opacity:75});
  runtime = boot(); restored = runtime.open();
  assert.deepEqual([restored.opacity,restored.ignoresMouse,restored.focusable],[.75,false,true]);
  runtime.close();
});
