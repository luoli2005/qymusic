import React, {useEffect, useRef, useState} from 'react';
import type {PlaylistFilePreview} from '../shared/desktop';
import {Modal, cleanError} from './panels';
import {getPlayer, usePlayer} from './player';

type Format = 'json' | 'm3u' | 'm3u8';

export function PlaylistFileDialog({mode, page, onClose, onFinish}: {
  mode: 'import' | 'export'; page: string; onClose(): void; onFinish(page: string, message: string): void;
}) {
  const {playlists, library, favorites} = usePlayer();
  const [preview, setPreview] = useState<PlaylistFilePreview | null>(null);
  const [destination, setDestination] = useState(''), [name, setName] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const list = playlists.find(l => l.id === page);
  const trackIds = page === 'favorites' ? favorites : list?.trackIds ?? [];
  const ids = new Set(trackIds), rows = library.filter(t => ids.has(t.id));
  const localCount = rows.filter(t => t.origin === 'local').length;
  const onlineCount = rows.filter(t => t.origin === 'qq' || t.origin === 'netease').length;
  const [format, setFormat] = useState<Format>(rows.length && localCount === rows.length ? 'm3u8' : 'json');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); } catch (e) { if (mounted.current) setError(cleanError(e)); }
    finally { if (mounted.current) setBusy(false); }
  }
  async function open() {
    if (!window.desktop || !await getPlayer().save()) throw Error('暂时无法读取本机曲库');
    const file = await window.desktop.openPlaylistFile();
    if (!file || !mounted.current) return;
    setPreview(file); setName(file.name);
    setDestination(file.favorite ? 'favorites' : list?.id ?? '');
  }
  async function save() {
    if (!window.desktop || !await getPlayer().save()) throw Error('暂时无法读取本机曲库');
    const result = await window.desktop.savePlaylistFile({id:page,format});
    if (result && mounted.current) onFinish(page, '已导出 '+result.exported+' 首'+(result.skipped ? '，略过 '+result.skipped+' 首' : ''));
  }
  function confirm() {
    if (!preview) return;
    const result = getPlayer().importPlaylistFile(name, destination, preview.tracks);
    onFinish(result.id, '已加入 '+result.added+' 首'+
      (preview.tracks.length - result.added - result.missing > 0 ? '，目标中已有 '+(preview.tracks.length-result.added-result.missing)+' 首' : '')+
      (result.missing ? '，本地文件已移出 '+result.missing+' 首' : ''));
  }
  const matched = preview?.tracks.filter(t => t.origin === 'local').length ?? 0;
  const supported = localCount + (format === 'json' ? onlineCount : 0);
  return <Modal title={mode === 'import' ? '导入歌单文件' : '导出歌单文件'} onClose={onClose}>
    {mode === 'import' ? <>
      <p>可打开 Folia v1 JSON、M3U 和 M3U8。本地录音会在已添加的曲库中匹配。</p>
      <button className="quiet" disabled={busy} onClick={() => void run(open)}>{preview ? '重新选择文件' : '选择歌单文件…'}</button>
      {preview && <>
        <p role="status">{preview.name} · 共 {preview.total} 条，可导入 {preview.tracks.length} 首（本地 {matched} 首）
          {preview.duplicates > 0 && '，文件内重复 '+preview.duplicates+' 条'}</p>
        {Object.keys(preview.issues).length > 0 && <details><summary>
          {Object.entries(preview.issues).map(([reason,count]) => reason+' '+count+' 条').join('，')}
        </summary><ul>{preview.examples.map((item,i) => <li key={i}>{item.name} · {item.reason}</li>)}</ul>
          <p>有缺失或冲突时，可以先将对应文件加入本地曲库，再重新选择歌单文件。</p></details>}
        <label>导入到<select value={destination} onChange={e => setDestination(e.target.value)}>
          <option value="">新建歌单</option><option value="favorites">我的收藏</option>
          {playlists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></label>
        {!destination && <label>新歌单名称<input maxLength={70} value={name} onChange={e => setName(e.target.value)}/></label>}
        {!!destination && <p>按文件顺序追加新曲目，已有歌曲保留原顺序。</p>}
      </>}
      {error && <p role="alert">{error}</p>}
      <footer><button className="quiet" onClick={onClose}>取消</button>
        <button className="primary" disabled={busy || !preview || !name.trim() || (!!preview.total && !preview.tracks.length)}
          onClick={() => void run(async () => confirm())}>确认导入</button></footer>
    </> : <>
      <p>{page === 'favorites' ? '我的收藏' : list?.name} · {trackIds.length} 首</p>
      <label>文件格式<select value={format} onChange={e => setFormat(e.target.value as Format)}>
        <option value="json">Folia 歌单 JSON（跨来源）</option><option value="m3u8">M3U8（本地音频）</option><option value="m3u">M3U（本地音频）</option>
      </select></label>
      <p>{format === 'json' ? '保存 QQ、网易云录音 ID 及本地文件匹配信息。' : '以 UTF-8 保存本地音频路径。优先使用相对路径，Windows 跨盘时保留盘符。'}
        {trackIds.length > supported && '此格式将略过 '+(trackIds.length-supported)+' 首。'}</p>
      {error && <p role="alert">{error}</p>}
      <footer><button className="quiet" onClick={onClose}>取消</button>
        <button className="primary" disabled={busy || (trackIds.length > 0 && !supported)} onClick={() => void run(save)}>选择保存位置…</button></footer>
    </>}
  </Modal>;
}
