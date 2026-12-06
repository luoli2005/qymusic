import {useEffect, useState} from 'react';
import {isLyricFont, lyricFontAsset, systemLyricFont, type InstalledLyricFont, type LyricFontAsset} from '../shared/lyricFont';
import './lyric-font-picker.css';

const sans = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
const serif = '"Songti SC", "STSong", "SimSun", Georgia, serif';
type LoadedFace = {face: FontFace; readers: number; ready: Promise<FontFace>};
const faces = new Map<string, LoadedFace>();

let systemFamilyNumber = 0;
function acquireFont(id: string) {
  let entry = faces.get(id);
  if (!entry) {
    const hash = lyricFontAsset.exec(id)?.[1];
    const system = systemLyricFont.exec(id)?.[1];
    if (!hash && !system) throw Error('无效的字体标识');
    const face = hash ? new FontFace('ShipinLyric_'+hash, 'url("qyfont://local/'+hash+'")')
      : new FontFace('ShipinSystem_'+(++systemFamilyNumber), 'local('+JSON.stringify(system)+')');
    const created = {face, readers:0, ready:face.load()};
    faces.set(id,created);
    void created.ready.catch(()=>{ if (faces.get(id)===created) faces.delete(id); });
    entry = created;
  }
  const selected=entry;
  selected.readers++;
  return {
    ready: selected.ready.then(face => {
      if (selected.readers) document.fonts.add(face);
      return '"' + face.family + '", ' + sans;
    }),
    release() {
      if (--selected.readers === 0) {
        document.fonts.delete(selected.face);
        if (faces.get(id)===selected) faces.delete(id);
      }
    },
  };
}

function useFontChoice(value: string) {
  const id = lyricFontAsset.test(value) || systemLyricFont.test(value) ? value : '';
  const [loaded, setLoaded] = useState<{id:string; family?:string}>();
  useEffect(() => {
    if (!id) return;
    let active = true;
    let font = acquireFont(id);
    function resolve(current: ReturnType<typeof acquireFont>) {
      void current.ready.then(family => {
        if (active && current===font) setLoaded({id,family});
      }).catch(() => {
        if (active && current===font) setLoaded({id});
      });
    }
    resolve(font);
    const bridge=window.desktop ?? window.lyricWindow;
    const stop=bridge?.onLyricFontAdded?.(asset=>{
      if (asset.id !== id) return;
      font.release(); font=acquireFont(id); resolve(font);
    });
    return () => { active=false; stop?.(); font.release(); };
  }, [id]);
  const result=loaded?.id===id?loaded:undefined;
  return {family:value==='sans'?sans:value==='serif'?serif:result?.family, missing:!!result && !result.family};
}

/** Undefined lets the current stage keep its own typography. */
export function useLyricFont(value = 'stage'): string | undefined {
  return useFontChoice(value).family;
}

function SystemFontList({items,value,apply,close}: {items:InstalledLyricFont[]; value:string; apply:(v:string)=>void; close:()=>void}) {
  const [search,setSearch]=useState('');
  const [selected,select]=useState(systemLyricFont.exec(value)?.[1] ?? '');
  const needle=search.trim().toLocaleLowerCase();
  const filtered=items.filter(font=>[font.family,font.fullName,font.postscriptName].some(text=>text.toLocaleLowerCase().includes(needle)));
  const chosen=filtered.find(font=>font.postscriptName===selected);
  return <div className="lyric-system-fonts">
    <input type="search" aria-label="搜索系统字体" placeholder="搜索名称或字体家族" value={search} autoFocus onChange={e=>setSearch(e.target.value)}/>
    {filtered.length ? <select aria-label="已安装系统字体" size={5} value={chosen?.postscriptName ?? ''}
      onChange={e=>select(e.target.value)}>
      {filtered.map(font=><option key={font.postscriptName} value={font.postscriptName}>{font.fullName}</option>)}
    </select> : <small role="status">没有匹配的系统字体</small>}
    <div><button type="button" disabled={!chosen} onClick={()=>{if(chosen)apply('system:'+chosen.postscriptName);}}>使用此字体</button>
      <button type="button" onClick={close}>取消</button></div>
  </div>;
}

export function LyricFontPicker({value,onChange}: {value:string; onChange:(value:string)=>void}) {
  const [fonts,setFonts] = useState<LyricFontAsset[]>([]);
  const [installed,setInstalled] = useState<InstalledLyricFont[] | null>(null);
  const [reading,setReading] = useState(false);
  const choice=useFontChoice(value);
  const [listed,setListed] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(()=>{
    const api=window.desktop;
    if (!api?.listLyricFonts) return;
    let active=true;
    const add=(font:LyricFontAsset)=>setFonts(previous=>previous.some(f=>f.id===font.id)?previous:[...previous,font]);
    const stop=api.onLyricFontAdded(add);
    void api.listLyricFonts().then(result=>{
      if (!active) return;
      setFonts(previous=>[...new Map([...result,...previous].map(f=>[f.id,f])).values()]); setListed(true);
    }).catch(()=>{if(active)setError('读取本机字体列表失败。');});
    return ()=>{active=false;stop();};
  },[]);
  async function pick() {
    if (!window.desktop?.pickLyricFont || busy) return;
    setError('');setBusy(true);
    try {
      const font=await window.desktop.pickLyricFont();
      if (font) {
        setFonts(previous=>previous.some(f=>f.id===font.id)?previous:[...previous,font]);
        onChange(font.id);
      }
    } catch (e) {
      const message=e instanceof Error?e.message:'';
      setError(message.match(/(?:请选择|所选文件|字体文件|读取时字体|字体格式|系统的字体解码器)[^\n]*$/)?.[0] ?? '字体导入失败，请重新选择文件。');
    } finally {setBusy(false);}
  }
  async function listSystem() {
    if (!window.desktop?.listInstalledLyricFonts || reading) return;
    setReading(true);setError('');
    try {
      const list=await window.desktop.listInstalledLyricFonts();
      const known=new Map(list.filter(f=>systemLyricFont.test('system:'+f.postscriptName)).map(f=>[f.postscriptName,f]));
      if (!known.size) {
        setError('系统未提供可选择的字体，可使用「导入字体」选择文件。');
        return;
      }
      setInstalled([...known.values()].sort((a,b)=>a.fullName.localeCompare(b.fullName)));
    } catch { setError('无法读取系统字体，请重试或使用「导入字体」选择文件。'); }
    finally { setReading(false); }
  }
  const safe = isLyricFont(value)?value:'stage';
  const system=systemLyricFont.exec(safe)?.[1];
  const missing = lyricFontAsset.test(safe) && !fonts.some(f=>f.id===safe);
  return <div className="lyric-font-picker">
    <label>歌词字体<select aria-label="歌词字体" value={safe} onChange={e=>onChange(e.target.value)}>
      <option value="stage">跟随舞台</option><option value="sans">无衬线</option><option value="serif">衬线</option>
      {system && <option value={safe}>系统 · {system}{choice.missing ? '（本机缺失）' : ''}</option>}
      {fonts.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
      {missing && <option value={safe}>{listed?'本机缺少此字体 · 跟随舞台':'读取本机字体…'}</option>}
    </select></label>
    {window.desktop?.listInstalledLyricFonts && <button type="button" disabled={reading} aria-expanded={installed!==null} onClick={()=>installed?setInstalled(null):void listSystem()}>{reading?'正在读取…':'系统字体'}</button>}
    {window.desktop?.pickLyricFont && <button type="button" disabled={busy} onClick={pick}>{busy?'正在导入…':'导入字体'}</button>}
    {installed && <SystemFontList items={installed} value={safe} apply={v=>{onChange(v);setInstalled(null);}} close={()=>setInstalled(null)}/>}
    {choice.missing && <small role="status">本机无法使用此字体，歌词已跟随舞台。</small>}
    {error && <small role="alert">{error}</small>}
  </div>;
}
