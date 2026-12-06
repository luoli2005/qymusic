import { useEffect, useRef, useState } from 'react';
import type { FolderAction, MusicFolder } from '../shared/desktop';
import { getPlayer } from './player';
import { cleanError } from './panels';
import './music-folders.css';

export function MusicFolders({visible}:{visible:boolean}) {
  const [folders,setFolders]=useState<MusicFolder[]>([]);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [confirm,setConfirm]=useState('');
  const serial=useRef(0);
  async function apply(action:FolderAction) {
    if (!window.desktop?.musicFolders) return;
    const request=++serial.current;
    setBusy(true);setNotice('');setConfirm('');
    try {
      const result=await window.desktop.musicFolders(action);
      if(request!==serial.current)return;
      getPlayer().reconcileFolders(result.tracks,result.missing);
      setFolders(result.folders);
      if(action.action==='cancel')setNotice('扫描已取消');
    } catch(error) { if(request===serial.current)setNotice(cleanError(error)); }
    finally { if(request===serial.current)setBusy(false); }
  }
  useEffect(()=>{void apply({action:'list'});return ()=>{serial.current++;};},[]);
  if(!visible || !window.desktop?.musicFolders)return null;
  return <section className="music-folders" aria-label="音乐文件夹">
    <header><h2>音乐文件夹</h2>
      {busy ? <button className="quiet" onClick={()=>void apply({action:'cancel'})}>取消扫描</button>
        : <button className="quiet" onClick={()=>void apply({action:'add'})}>添加文件夹</button>}
    </header>
    {busy && <small role="status">正在读取文件夹…</small>}
    {notice && <p role="status">{notice}</p>}
    {folders.map(folder=><div className="folder-source" key={folder.id}>
      <div className="folder-heading"><div><strong>{folder.name}</strong><small title={folder.path}>{folder.path}</small></div>
        <span>{folder.offline ? '来源离线或无法读取' : folder.count+' 首'}</span></div>
      <div className="folder-actions">
        <button disabled={busy} onClick={()=>void apply({action:'scan',id:folder.id})}>重新扫描</button>
        <button disabled={busy} onClick={()=>void apply({action:'exclude',id:folder.id})}>排除子文件夹</button>
        <button disabled={busy} onClick={()=>setConfirm(folder.id)}>移除来源</button>
      </div>
      {folder.excluded.map(relative=><div className="folder-exclusion" key={relative}><span>已排除 · {relative}</span>
        <button disabled={busy} aria-label={'重新包含 '+relative} onClick={()=>void apply({action:'include',id:folder.id,relative})}>重新包含</button></div>)}
      {confirm===folder.id && <div className="folder-exclusion"><span>移除此文件夹的读取授权？</span>
        <button onClick={()=>setConfirm('')}>取消</button>
        <button onClick={()=>void apply({action:'remove',id:folder.id})}>确认移除</button></div>}
    </div>)}
  </section>;
}
