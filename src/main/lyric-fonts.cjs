'use strict';
const {open} = require('node:fs/promises');
const {constants} = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const channels = require('../shared/channels.cjs');

const fontTypes = new Map([['ttf','font/ttf'],['otf','font/otf'],['woff','font/woff'],['woff2','font/woff2']]);
const maxFileSize = 64 * 1024 * 1024;
const maxDecodedSize = 96 * 1024 * 1024;
const hashPattern = /^[a-f0-9]{64}$/;
const sfnt = code => code === 0x00010000 || code === 0x74727565 || code === 0x4f54544f;

function fontType(bytes, ext) {
  if (!fontTypes.has(ext) || bytes.length < 12 || bytes.length > maxFileSize) return;
  const magic = bytes.readUInt32BE(0);
  if (ext === 'ttf' || ext === 'otf') {
    if (!sfnt(magic) || (magic === 0x4f54544f) !== (ext === 'otf')) return;
    const count = bytes.readUInt16BE(4);
    if (!count || count > 4095 || 12 + count * 16 > bytes.length) return;
    const tables = new Set();
    for (let i=0; i<count; i++) {
      const at = 12+i*16, name = bytes.toString('latin1',at,at+4);
      const offset = bytes.readUInt32BE(at+8), length = bytes.readUInt32BE(at+12);
      if (tables.has(name) || offset < 12+count*16 || offset+length > bytes.length) return;
      tables.add(name);
    }
    if (!['cmap','head','name','maxp'].every(key=>tables.has(key))) return;
  } else {
    const woff2 = ext === 'woff2', header = woff2 ? 48 : 44;
    if (bytes.length <= header || magic !== (woff2 ? 0x774f4632 : 0x774f4646) || !sfnt(bytes.readUInt32BE(4))) return;
    const count = bytes.readUInt16BE(12), decoded = bytes.readUInt32BE(16);
    if (bytes.readUInt32BE(8)!==bytes.length || bytes.readUInt16BE(14)!==0 || !count || count>4095 ||
        decoded<12+16*count || decoded>maxDecodedSize) return;
    if (woff2) {
      const compressed=bytes.readUInt32BE(20);
      if (!compressed || compressed>bytes.length-header) return;
    } else {
      if (header+count*20>bytes.length) return;
      for (let i=0;i<count;i++) {
        const at=header+i*20, offset=bytes.readUInt32BE(at+4), length=bytes.readUInt32BE(at+8);
        if (offset<header+count*20 || length>bytes.readUInt32BE(at+12) || offset+length>bytes.length) return;
      }
    }
  }
  return fontTypes.get(ext);
}

async function readSelectedFont(filename) {
  const ext = path.extname(filename).slice(1).toLowerCase();
  if (!fontTypes.has(ext)) throw Error('请选择 TTF、OTF、WOFF 或 WOFF2 字体。');
  const file = await open(filename, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size<12) throw Error('所选文件没有有效的字体数据。');
    if (info.size>maxFileSize) throw Error('字体文件超过 64 MiB。');
    const bytes = Buffer.alloc(info.size);
    let position = 0;
    while (position<bytes.length) {
      const {bytesRead} = await file.read(bytes,position,bytes.length-position,position);
      if (!bytesRead) throw Error('读取时字体文件已改变，请重新选择。');
      position+=bytesRead;
    }
    const after = await file.stat();
    if (after.size !== info.size || after.mtimeMs !== info.mtimeMs) throw Error('读取时字体文件已改变，请重新选择。');
    const mime = fontType(bytes,ext);
    if (!mime) throw Error('字体格式与文件内容不符，或字体数据已损坏。');
    const hash = createHash('sha256').update(bytes).digest('hex');
    const name = path.basename(filename,path.extname(filename)).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,110) || '本机字体';
    return {hash,id:'font:'+hash,name,mime,bytes};
  } finally { await file.close(); }
}

function createLyricFonts(db) {
  db.exec('CREATE TABLE IF NOT EXISTS lyric_fonts (hash TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL)');
  const label = db.prepare('SELECT name FROM lyric_fonts WHERE hash=?');
  const rows = db.prepare('SELECT hash,name FROM lyric_fonts ORDER BY rowid');
  const get = db.prepare('SELECT mime,bytes FROM lyric_fonts WHERE hash=?');
  const put = db.prepare('INSERT OR IGNORE INTO lyric_fonts(hash,name,mime,bytes) VALUES(?,?,?,?)');
  const pending = new Map();
  async function importFile(filename, validate) {
    const font = await readSelectedFont(filename);
    const known = label.get(font.hash);
    if (known) return {id:font.id,name:known.name};
    const inFlight = pending.get(font.hash);
    if (inFlight) return inFlight.promise;
    const promise = Promise.resolve().then(async()=>{
      if (!await validate('qyfont://local/'+font.hash)) throw Error('系统的字体解码器无法打开此字体。');
      put.run(font.hash,font.name,font.mime,font.bytes);
      return {id:font.id,name:font.name};
    }).finally(()=>pending.delete(font.hash));
    pending.set(font.hash,{font,promise});
    return promise;
  }
  function serve(request) {
    if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
    const url = new URL(request.url), key=url.pathname.slice(1);
    const origin=request.headers.get('origin');
    if (origin && origin !== 'qyapp://app') return new Response(null,{status:403});
    if (url.protocol!=='qyfont:' || url.host!=='local' || url.username || url.password || !hashPattern.test(key) || url.search || url.hash)
      return new Response(null,{status:404});
    const item=pending.get(key)?.font ?? get.get(key);
    if (!item) return new Response(null,{status:404});
    return new Response(request.method==='HEAD'?null:item.bytes,{headers:{'Content-Type':item.mime,'Content-Length':String(item.bytes.length),
      'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Access-Control-Allow-Origin':'qyapp://app'}});
  }
  return {importFile,serve,list:()=>rows.all().map(r=>({id:'font:'+r.hash,name:r.name}))};
}

function registerLyricFonts({ipc, dialog, main, fonts, windows}) {
  ipc.handle(channels.lyricFontsList,()=>fonts.list());
  ipc.handle(channels.lyricFontPick,async event=>{
    const picked=await dialog.showOpenDialog(main(),{title:'导入歌词字体',properties:['openFile'],
      filters:[{name:'字体文件',extensions:[...fontTypes.keys()]}]});
    if (picked.canceled || !picked.filePaths[0]) return null;
    const result=await fonts.importFile(picked.filePaths[0],async url=>{
      // OTS in the actual lyric renderer validates the complete font, including compressed outlines.
      const source=JSON.stringify('url("'+url+'")');
      return event.sender.executeJavaScript('new FontFace("ShipinFontValidation",'+source+').load().then(()=>true,()=>false)');
    });
    for (const win of windows()) {
      if (!win.isDestroyed() && /^qyapp:\/\/app\/(?:index|desktop-lyrics)\.html$/.test(win.webContents.getURL()))
        win.webContents.send(channels.lyricFontAdded,result);
    }
    return result;
  });
}

module.exports={createLyricFonts,registerLyricFonts,fontType,maxFileSize};
