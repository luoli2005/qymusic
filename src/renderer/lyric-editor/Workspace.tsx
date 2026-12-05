import { useCallback, useEffect, useRef, useState } from 'react';
import { currentLyric, lyricDelayMs, lyricPositionAt, lyricSeekPosition, type LyricLine } from '../../shared/lyrics';
import { Modal, type Player } from '../panels';
import { getPlayer, type Track } from '../player';
import { useLyrics } from '../useLyrics';
import { TimedLyricText } from '../stage-lyrics';
import { compileLines, readLyricFile, recordingLyricsPatch, retime, splitWords, writeLyricFile, type Draft, type DraftLine, type DraftWord } from './document';
import './workspace.css';

type Props = { track: Track; player: Player; close: () => void; notify: (message: string) => void };
type Source = ReturnType<typeof useLyrics>;
function seconds(value: number) { return value.toFixed(3); }

export function LyricsWorkspace(props: Props) {
  const source = useLyrics(props.track);
  const original = useLyrics({ ...props.track, lyrics: undefined });
  if (source.status === 'loading') return <Modal title="编辑歌词" onClose={props.close}><p role="status">正在读取本曲歌词…</p></Modal>;
  return <Editor {...props} original={original} initial={source}/>;
}

function recovered(key: string, baseline: Draft): Draft {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return baseline;
    const d = JSON.parse(raw);
    const time = (n: unknown) => n == null || typeof n === 'number' && Number.isFinite(n);
    if (typeof d.original === 'boolean' && Array.isArray(d.lines) && d.lines.every((l: DraftLine) =>
      l && typeof l.text === 'string' && time(l.time) && (!l.translation || typeof l.translation === 'string') &&
      (!l.words || Array.isArray(l.words) && l.words.every(w => w && typeof w.text === 'string' && time(w.time) && time(w.endTime))))) return d;
  } catch { /* A partial local draft must not block editing this song. */ }
  return baseline;
}

function Editor({ track, player: p, close, notify, initial, original }: Props & { initial: Source; original: Source }) {
  const [baseline] = useState<Draft>(() => ({ lines: initial.lines, original: false }));
  const key = 'shipin-lyric-draft.v1.' + track.id;
  const [history, setHistory] = useState(() => ({ past: [] as Draft[], draft: recovered(key, baseline), future: [] as Draft[] }));
  const { draft } = history;
  const dirty = draft !== baseline;
  const [selected, select] = useState(0), index = Math.max(0, Math.min(selected, draft.lines.length - 1));
  const line = draft.lines[index];
  const [parts, setParts] = useState<string | null>(null);
  const [preview, setPreview] = useState<LyricLine[] | null>(null);
  const [previewAt, setPreviewAt] = useState<number | null>(null);
  const [problem, error] = useState('');
  const [discard, askDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [wasRecovered] = useState(() => dirty);
  const fileInput = useRef<HTMLInputElement>(null);
  const guard = useRef(dirty);
  guard.current = dirty;
  const suppressed = useRef(false);
  const platform = track.origin === 'qq' || track.origin === 'netease';
  const stampAvailable = p.current?.id === track.id && (p.status === 'playing' || p.status === 'paused') && !!p.playbackMethod;
  const delay = lyricDelayMs(track.lyricDelayMs);
  const liveRead = useCallback(() => {
    const player = getPlayer(), state = player.getSnapshot();
    if (state.current?.id !== track.id || !state.playbackMethod || !['playing','paused'].includes(state.status)) return null;
    const raw = state.playbackMethod === 'qq-engine' || state.playbackMethod === 'platform-page' ? state.position : player.readPlaybackPosition();
    return Math.max(0, lyricPositionAt(raw, delay));
  }, [track.id, delay]);
  const now = stampAvailable ? liveRead() : null;
  const livePreview = useCallback(() => previewAt ?? liveRead() ?? 0, [previewAt, liveRead]);
  const clearBackup = () => { try { localStorage.removeItem(key); } catch { /* Private browser storage. */ } };
  useEffect(() => {
    if (!dirty) { clearBackup(); return; }
    function backup() {
      if (suppressed.current) return;
      try { localStorage.setItem(key, JSON.stringify(draft)); }
      catch { error('未能备份草稿，请保存到本曲或导出 JSON'); }
    }
    const timer = window.setTimeout(backup, 350);
    window.addEventListener('pagehide', backup);
    return () => { clearTimeout(timer); window.removeEventListener('pagehide', backup); };
  }, [draft, dirty, key]);

  function change(next: Draft) {
    setHistory(s => ({ past: [...s.past.slice(-49), s.draft], draft: next, future: [] }));
    setPreview(null); error('');
  }
  function editLine(next: DraftLine) {
    change({ lines: draft.lines.map((l, i) => i === index ? next : l), original: false });
  }
  function editWord(i: number, patch: Partial<DraftWord>) {
    if (!line?.words) return;
    const words = line.words.map((w, j) => i === j ? {...w, ...patch} : w);
    editLine({...line, words, ...(patch.text !== undefined && {text: words.map(w => w.text).join('')})});
  }
  function shiftHistory(undo: boolean) {
    setHistory(s => {
      if (undo && s.past.length) return { past:s.past.slice(0,-1), draft:s.past.at(-1)!, future:[s.draft,...s.future] };
      if (!undo && s.future.length) return { past:[...s.past,s.draft], draft:s.future[0], future:s.future.slice(1) };
      return s;
    });
    setParts(null); setPreview(null); error('');
  }
  function stamp(fn: (value: number) => void) {
    const t = liveRead();
    if (t == null) { error('请先播放正在编辑的这首歌'); return; }
    fn(Number(seconds(t)));
  }
  function guarded(fn: () => void) {
    try { fn(); error(''); } catch (e) { error(e instanceof Error ? e.message : '歌词格式无效'); }
  }
  async function save() {
    if (saving) return;
    try {
      const lines = draft.original ? undefined : compileLines(draft.lines);
      const controller = getPlayer();
      const update = recordingLyricsPatch(controller.getSnapshot().library, track.id, lines);
      setSaving(true); controller.addTracks([update]);
      if (!await controller.save()) throw new Error('未能写入曲库，草稿仍然保留');
      suppressed.current = true; clearBackup(); notify(draft.original ? '已恢复本曲原始歌词' : '已保存本曲歌词'); close();
    } catch (e) { error(e instanceof Error ? e.message : '保存失败'); }
    finally { setSaving(false); }
  }
  function exportFile(format: 'json' | 'lrc') {
    guarded(() => {
      const text = writeLyricFile(compileLines(draft.lines), format);
      const href = URL.createObjectURL(new Blob([text], {type: format==='json' ? 'application/json' : 'text/plain;charset=utf-8'}));
      const link = document.createElement('a'); link.href = href;
      link.download = track.title.replace(/[\\/:*?"<>|\x00-\x1F]/g,'_').slice(0,100) + (format==='json' ? '.shipin.json' : '.lrc');
      link.click(); setTimeout(() => URL.revokeObjectURL(href), 5000);
    });
  }
  const restoreReady = !platform || original.status==='ready' || original.status==='instrumental';
  const needOriginal = !!track.lyrics?.length || dirty || (!draft.lines.length && original.lines.length > 0);
  const previewIndex = preview ? currentLyric(preview, livePreview()) : -1;
  return <Modal title="编辑歌词" wide onClose={() => guard.current ? askDiscard(true) : close()}>
    <div className="lyric-editor">
      <div className="lyedit-song"><strong>{track.title}</strong><span>{track.artist}</span><small>{initial.source || '本地歌词'}{dirty && ' · 未保存'}</small></div>
      <div className="lyedit-toolbar">
        <button onClick={() => fileInput.current?.click()}>导入歌词</button>
        <button onClick={() => exportFile('json')} title="保留译文、逐词起止和停顿">导出 JSON</button>
        <button onClick={() => exportFile('lrc')} title="仅导出原文和行时间">导出逐行 LRC</button>
        <button disabled={!history.past.length} onClick={() => shiftHistory(true)}>撤销</button>
        <button disabled={!history.future.length} onClick={() => shiftHistory(false)}>重做</button>
        <input ref={fileInput} hidden type="file" aria-label="导入歌词文件" accept=".lrc,.json" onChange={async e => {
          const f = e.currentTarget.files?.[0]; e.currentTarget.value=''; if (!f) return;
          try { if (f.size > 2e6) throw new Error('歌词文件超过 2 MB');
            const lines = readLyricFile(f.name, await f.text()); change({lines, original:false}); select(0); setParts(null);
          } catch (ex) { error(ex instanceof Error ? ex.message : '文件读取失败'); }
        }}/>
      </div>
      <div className="lyedit-transport">
        <button onClick={() => {
          if (getPlayer().getSnapshot().current?.id === track.id) p.togglePlayback();
          else p.playTrack(track);
        }}>{p.current?.id===track.id && p.status==='playing' ? '暂停本曲' : '播放本曲'}</button>
        <time>{now == null ? '等待本曲播放' : seconds(now) + ' 秒'}</time>
        {p.current && p.current.id !== track.id && <small>正在播放另一首歌，点「播放本曲」后可打点。</small>}
        {now != null && p.playbackMethod === 'qq-engine' && <small>QQ 引擎报告位置</small>}
        {delay!==0 && <small>已计入本曲歌词校准</small>}
        <button disabled={!line || line.time == null || !stampAvailable} onClick={() => {
          if (line?.time!=null) { const t=lyricSeekPosition(line.time,delay,p.duration); if(t!=null) p.seek(t); }
        }}>定位本句</button>
      </div>
      <div className="lyedit-grid">
        <section className="lyedit-list" aria-label="歌词行">
          <div className="lyedit-list-head"><strong>歌词行 · {draft.lines.length}</strong><button onClick={() => {
            const at = line ? index+1 : 0; const lines=[...draft.lines]; lines.splice(at,0,{time:null,text:''});
            change({lines,original:false}); select(at); setParts(null);
          }}>新增一句</button></div>
          <div className="lyedit-rows">{draft.lines.map((l,i)=><button key={i} aria-current={i===index}
            onClick={()=>{select(i); setParts(null);}}><time>{l.time == null ? '—' : seconds(l.time)}</time><span>{l.text || '空白行'}</span></button>)}</div>
        </section>
        <section className="lyedit-detail" aria-label="选中行编辑">
          {line ? <>
            <div className="lyedit-time"><label>行开始（秒）<input type="number" step=".001" min="0" value={line.time??''}
              onChange={e=>editLine(retime(line, Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : null))}/></label>
              <button disabled={!stampAvailable} onClick={()=>stamp(t=>editLine(retime(line,t)))}>打行时间</button>
              <button onClick={()=>{change({lines:draft.lines.filter((_,i)=>i!==index),original:false});setParts(null);}}>删除本句</button></div>
            <label>原词<textarea rows={2} value={line.text} onChange={e=>{editLine({...line,text:e.target.value,words:undefined});setParts(null);}}/></label>
            {!!line.words?.length && <small>改写原词会清除本行词时间。修改单个词可保留时间。</small>}
            <label>译文<textarea rows={2} value={line.translation??''} onChange={e=>editLine({...line,translation:e.target.value})}/></label>
            <div className="lyedit-word-actions"><button disabled={!line.text} onClick={()=>setParts(line.words?.map(w=>w.text).join('|') ?? line.text)}>手工分词</button>
              {!!line.words?.length && <button onClick={()=>{editLine({...line,words:undefined});setParts(null);}}>清除分词</button>}</div>
            {parts!==null && <div className="lyedit-split"><label>用 | 分隔各词，保留原有空格<textarea rows={2} value={parts} onChange={e=>setParts(e.target.value)}/></label>
              <button onClick={()=>guarded(()=>{editLine(splitWords(line,parts.split('|')));setParts(null);})}>应用分词</button></div>}
            {!!line.words?.length && <div className="lyedit-words" aria-label="逐词时间">
              <div className="lyedit-word-head"><span>词</span><span>开始（秒）</span><span>结束（秒）</span></div>
              {line.words.map((w,i)=><div className="lyedit-word" key={i}>
                <input aria-label={'第'+(i+1)+'个词'} value={w.text} onChange={e=>editWord(i,{text:e.target.value})}/>
                {(['time','endTime'] as const).map((k)=><div key={k}><input aria-label={'第'+(i+1)+'词'+(k==='time'?'开始':'结束')} type="number" min="0" step=".001" value={w[k]??''}
                  onChange={e=>editWord(i,{[k]: Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : null})}/>
                  <button disabled={!stampAvailable} aria-label={'记录第'+(i+1)+'词'+(k==='time'?'起点':'终点')} onClick={()=>stamp(t=>editWord(i,{[k]:t}))}>打点</button></div>)}
              </div>)}
            </div>}
          </> : <p>新增一句，或导入本地歌词文件。</p>}
        </section>
      </div>
      <div className="lyedit-actions">
        <button onClick={()=>guarded(()=>{if(preview) {setPreview(null);return;}setPreview(compileLines(draft.lines));setPreviewAt(stampAvailable?null:line?.time??0);})}>{preview?'收起预览':'预览草稿'}</button>
        <button disabled={!needOriginal || !restoreReady || draft.original} onClick={()=>{change({lines:original.lines,original:true});select(0);setParts(null);}}>
          {platform ? '恢复平台原词' : '移除本地歌词'}</button>
        <button className="primary" disabled={!dirty||saving} onClick={()=>void save()}>保存到本曲</button>
      </div>
      {(platform && !restoreReady) && <p>平台原词{original.status==='loading'?'读取中':'暂时不可用'} {original.retry && <button onClick={original.retry}>重新读取</button>}</p>}
      {preview && <div className="lyedit-preview" aria-label="草稿同步预览">
        <label>预览位置（秒）<input type="number" min="0" step=".001" value={previewAt??Number(seconds(now??0))} onChange={e=>setPreviewAt(Math.max(0,e.target.valueAsNumber||0))}/></label>
        {stampAvailable && <button onClick={()=>setPreviewAt(null)} aria-pressed={previewAt===null}>跟随本曲</button>}
        {preview[previewIndex] ? <div><TimedLyricText line={preview[previewIndex]} readPosition={livePreview} playing={previewAt===null && stampAvailable && p.status==='playing'}/>
          <small>{preview[previewIndex].translation}</small></div> : <div>前奏</div>}
      </div>}
      {wasRecovered && !problem && <small>已恢复这首歌上次未保存的草稿。</small>}
      {problem && <p role="alert" className="error-text">{problem}</p>}
      {discard && <div className="lyedit-discard" role="alert"><span>本曲还有未保存的修改。</span>
        <button onClick={()=>askDiscard(false)}>继续编辑</button><button onClick={()=>{suppressed.current=true;clearBackup();close();}}>放弃修改</button></div>}
    </div>
  </Modal>;
}
