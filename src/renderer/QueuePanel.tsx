import { useMemo, useRef, useState } from "react";
import { originLabel } from "./content";
import { Icon, ToolButton } from "./icons";
import { Cover, type Player } from "./panels";
import { pendingStart } from "./player/queue";
import "./queue-panel.css";

export function QueuePanel({ player, onClose, onOpenWall }: { player: Player; onClose: () => void; onOpenWall: () => void }) {
  const { queue, current, nextUpIds, playTrack, enqueueNext, movePending, removeFromQueue } = player;
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [confirmFor, setConfirmFor] = useState<string>();
  const first = useMemo(() => pendingStart(queue, current?.id), [queue, current?.id]);
  const count = queue.length - first;
  const words = query.trim().toLocaleLowerCase();
  const rows = useMemo(() => {
    const tokens = words.split(/\s+/).filter(Boolean);
    return queue.flatMap((track, i) => {
      if (tokens.length) {
        const text = [track.title, track.artist, track.album, track.origin, originLabel[track.origin]].join(" ").toLocaleLowerCase();
        if (!tokens.every(token => text.includes(token))) return [];
      }
      const active = current?.id === track.id;
      return [<div className={"queueitem" + (active ? " selected" : "")} key={track.id}>
        <button onClick={() => playTrack(track, queue)} aria-current={active ? "true" : undefined}>
          <Cover track={track}/><span><strong>{track.title}</strong>
            <small>{i + 1}. {track.artist} · {originLabel[track.origin]}{nextUpIds[0] === track.id && " · 下一首"}</small>
          </span>
        </button>
        <ToolButton name="next" label={"下一首播放 " + track.title} disabled={active || nextUpIds[0] === track.id}
          size={14} onClick={() => enqueueNext(track)}/>
        <ToolButton name="up" label={"前移 " + track.title} disabled={i <= first} size={14} onClick={() => movePending(track.id, -1)}/>
        <ToolButton name="down" label={"后移 " + track.title} disabled={i < first || i === queue.length - 1}
          size={14} onClick={() => movePending(track.id, 1)}/>
        <ToolButton name="close" label={"从队列移除 " + track.title} size={14} onClick={() => removeFromQueue(track.id)}/>
      </div>];
    });
  }, [queue, current?.id, nextUpIds, first, words, playTrack, enqueueNext, movePending, removeFromQueue]);
  return <aside className="queuepanel" aria-label="播放队列">
    <header><h2>播放队列 <small>{words ? rows.length + " / " : ""}{queue.length}</small></h2>
      <button className="textbutton" onClick={onOpenWall}><Icon name="wall" size={14}/>队列墙</button>
      <ToolButton name="close" label="关闭队列" onClick={onClose}/>
    </header>
    <div className="queue-crossfade">
      <label title="在曲终前叠入下一首，可预载的音源支持此效果"><input type="checkbox" checked={player.crossfadeEnabled} onChange={e => player.setCrossfadeEnabled(e.target.checked)}/>交叉淡化</label>
      <label>过渡时长 <select aria-label="交叉淡化时长" value={player.crossfadeSeconds}
        onChange={e => player.setCrossfadeSeconds(Number(e.target.value))}>
        {Array.from({length:12}, (_, i) => <option value={i + 1} key={i}>{i + 1} 秒</option>)}
      </select></label>
    </div>
    {queue.length > 0 && <>
      <div className="queue-search"><Icon name="search" size={15}/>
        <input ref={input} type="search" aria-label="查找队列曲目" placeholder="查找曲名、艺人、专辑或来源"
          value={query} onChange={e => { setQuery(e.target.value); setConfirmFor(undefined); }}
          onKeyDown={e => {
            if (e.key === "Escape" && query) { e.preventDefault(); e.stopPropagation(); setQuery(""); }
          }}/>
        {query && <ToolButton name="close" label="清除队列查找" size={13}
          onClick={() => { setQuery(""); input.current?.focus(); }}/>}
      </div>
      <div className="queue-edit">
        <button className="quiet" disabled={count < 2} title="重排当前曲目之后的条目，保留播放模式"
          onClick={() => { player.shufflePending(); setConfirmFor(undefined); }}><Icon name="shuffle" size={14}/>打乱待播</button>
        <button className="textbutton" disabled={!count} onClick={() => setConfirmFor(current?.id)}>清空待播</button>
      </div>
      {current && confirmFor === current.id && count > 0 && <div className="queue-confirm">
        <span>移除当前曲目之后的全部 {count} 首？</span>
        <button className="quiet" onClick={() => setConfirmFor(undefined)}>取消</button>
        <button className="quiet" onClick={() => { player.clearPending(); setConfirmFor(undefined); }}>确认清空</button>
      </div>}
    </>}
    {rows.length ? rows : <p className="muted">{words ? "队列中没有匹配的曲目。" : "播放一首歌，或从曲目菜单加入队列。"}</p>}
  </aside>;
}
