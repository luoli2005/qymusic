import { useEffect, useState } from 'react';
import type { MusicProvider, PlatformSong } from '../shared/desktop';
import { Icon } from './icons';
import { Cover, type Player } from './panels';
import { originLabel, time } from './content';
import { sharedTrack } from './player/platformTrack';
import type { Track } from './player';
import './catalog-search.css';

const providers = ['qq', 'netease'] as const;

function Results({provider, query, player, library, assign, notify}: {
  provider: MusicProvider; query: string; player: Player; library: Map<string, Track>;
  assign: (track: Track) => void; notify: (text: string) => void;
}) {
  const [rows, setRows] = useState<PlatformSong[]>([]);
  const [page, setPage] = useState(1);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState<'loading' | 'more' | 'end' | 'error'>('loading');
  useEffect(() => {
    let active = true;
    const search = window.desktop?.searchCatalog;
    if (!search) { setStatus('error'); return; }
    search({provider, query, page}).then(result => {
      if (!active) return;
      setRows(previous => {
        const seen = new Set(previous.map(song => song.id));
        return [...previous, ...result.songs.filter(song => {
          if (seen.has(song.id)) return false;
          seen.add(song.id);
          return true;
        })];
      });
      setStatus(result.more ? 'more' : 'end');
    }).catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [query, provider, page, attempt]);
  return <section className="catalog-results" aria-label={originLabel[provider] + '搜索结果'}>
    <header><i className={'source-icon ' + provider}><Icon name={provider === 'qq' ? 'note' : 'disc'} size={15}/></i>
      <h2>{originLabel[provider]}</h2>{rows.length > 0 && <small>已显示 {rows.length} 首</small>}</header>
    <ul>{rows.map(song => {
      const track = library.get(provider + ':' + song.id) || sharedTrack(song);
      const isPlaying = player.current?.id === track.id && player.status === 'playing';
      const queued = player.queue.some(item => item.id === track.id);
      return <li key={song.id}>
        <button className="catalog-song" aria-label={(isPlaying ? '暂停 ' : '播放 ') + song.title + ' · ' + (song.artist || '未知艺人')}
          onClick={() => isPlaying ? player.pause() : player.playTrack(track)}>
          <Cover track={track}/><span><strong>{song.title}</strong><small>{song.artist || '未知艺人'}{song.album && ' · ' + song.album}</small></span>
        </button>
        <time>{song.duration ? time(song.duration) : '—'}</time>
        <button title={queued ? '已在队列' : '加入队列'} aria-label={(queued ? '已在队列 ' : '加入队列 ') + song.title}
          disabled={queued} onClick={() => { player.enqueue(track); notify('已加入播放队列'); }}><Icon name={queued ? 'check' : 'queue'} size={17}/></button>
        <button title="下一首播放" aria-label={'下一首播放 ' + song.title}
          disabled={player.current?.id === track.id || player.nextUpIds[0] === track.id}
          onClick={() => { player.enqueueNext(track); notify('已设为下一首播放'); }}><Icon name="next" size={16}/></button>
        <button title="加入歌单" aria-label={'加入歌单 ' + song.title} onClick={() => assign(track)}><Icon name="playlist" size={17}/></button>
      </li>;
    })}</ul>
    {status === 'loading' && <p role="status">正在搜索…</p>}
    {status === 'end' && !rows.length && <p role="status">没有找到相关歌曲</p>}
    {status === 'error' && <p role="status">暂时无法读取{originLabel[provider]}结果 <button className="textbutton" onClick={() => {setStatus('loading'); retry(n => n + 1);}}>重试</button></p>}
    {status === 'more' && <button className="catalog-more" onClick={() => {setStatus('loading'); setPage(n => n + 1);}}>更多{originLabel[provider]}结果 <Icon name="down" size={14}/></button>}
  </section>;
}

export function CatalogSearch({seed, player, library, assign, notify}: {
  seed: string; player: Player; library: Map<string, Track>; assign: (t: Track) => void; notify: (text: string) => void;
}) {
  const [draft, setDraft] = useState(seed);
  const [request, setRequest] = useState({query:seed.trim(), revision:0});
  const [source, setSource] = useState<'all' | MusicProvider>('all');
  return <section className="catalog-page" aria-label="在线搜歌">
    <h1>在线搜歌</h1>
    <form className="catalog-form" onSubmit={event => { event.preventDefault(); if (draft.trim()) setRequest(prev => ({query:draft.trim(),revision:prev.revision + 1})); }}>
      <label className="catalog-input"><Icon name="search" size={18}/><input type="search" aria-label="在线搜索歌名或艺人" placeholder="输入歌名或艺人" maxLength={128} value={draft} onChange={event => setDraft(event.target.value)} /></label>
      <select aria-label="在线搜索平台" value={source} onChange={event => setSource(event.target.value as typeof source)}>
        <option value="all">两个平台</option><option value="qq">QQ 音乐</option><option value="netease">网易云音乐</option>
      </select>
      <button className="catalog-submit" type="submit" disabled={!draft.trim()}>搜索</button>
    </form>
    {request.query ? <div className="catalog-groups">{providers.filter(id => source === 'all' || source === id).map(id => <Results key={id + ':' + request.revision} query={request.query}
      provider={id} player={player} library={library} assign={assign} notify={notify}/>)}</div> :
      <p className="catalog-hint">搜索 QQ 音乐和网易云音乐，把找到的歌加入同一张歌单。</p>}
  </section>;
}
