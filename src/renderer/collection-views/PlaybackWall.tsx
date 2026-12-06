import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import type { Track } from "../../shared/media";
import { originLabel, time } from "../content";
import { Icon } from "../icons";
import { Cover, type Player } from "../panels";
import type { BrowseActions, BrowseCollection } from "./model";
import { adjacentPoster, boundCamera, centerOf, exploreField, locatePoster, queueField, queuePosition, sectionOverview, visiblePosters } from "./poster-layout";
import type { Direction, Point, PosterSeat } from "./poster-layout";
import "./playback-wall.css";

type Mode = "queue" | "explore";
interface WallProps {
  player: Player; collections: BrowseCollection[]; actions: BrowseActions;
  mode: Mode; onMode: (mode: Mode) => void; motion: boolean;
}
const labels = { played: "已播", current: "当前", upcoming: "待播" };
const zooms = [0.65, 0.8, 1, 1.2, 1.45];
const origin: Point = { x: 1, y: 1 };
type Choice = { groupId: string; id: string; spot: Point };

const Poster = memo(function Poster({ track, seat, selected, current, caption, pitch, prefix, onSelect, onPlay, onMore }:
  { track: Track; seat: PosterSeat; selected: boolean; current: boolean; caption: string; pitch: number; prefix: string;
    onSelect: (seat: PosterSeat) => void; onPlay: (seat: PosterSeat) => void; onMore: (seat: PosterSeat) => void }) {
  return <button id={prefix + seat.key} type="button" role="option" aria-selected={selected} aria-current={current || undefined}
    tabIndex={-1} className={'playback-poster' + (selected ? ' is-selected' : '') + (seat.size > 1 ? ' is-large' : '')}
    data-track-id={track.id} data-section={seat.group} data-index={seat.index}
    aria-label={[caption, track.title, track.artist].filter(Boolean).join(" · ")}
    style={{ left: seat.x * pitch, top: seat.y * pitch, width: seat.size * pitch - 6, height: seat.size * pitch - 6 }}
    onClick={() => onSelect(seat)} onDoubleClick={() => onPlay(seat)}
    onContextMenu={e => { e.preventDefault(); onMore(seat); }}>
    <Cover track={track}/>
    <span className="playback-poster-tag">{current && <Icon name="wave" size={13}/>}{caption}</span>
    <span className="playback-poster-title">{track.title}<small>{track.artist}</small></span>
  </button>;
});

type SceneProps = Omit<WallProps, "player"> & { player: Pick<Player, "queue" | "current" | "status" | "pause" | "resume"> };

export function PlaybackWall({ player, onMode, ...props }: WallProps) {
  const { queue, current, status, pause, resume } = player;
  const transport = useMemo(() => ({ queue, current, status, pause, resume }), [queue, current, status, pause, resume]);
  const onModeRef = useRef(onMode);
  onModeRef.current = onMode;
  const changeMode = useCallback((mode: Mode) => onModeRef.current(mode), []);
  return <PosterScene key={props.mode} {...props} onMode={changeMode} player={transport}/>;
}

const PosterScene = memo(function PosterScene({ player, collections, actions, mode, onMode, motion }: SceneProps) {
  const isQueue = mode === "queue";
  const wallId = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 540, h: 280 });
  const [zoom, setZoom] = useState(2);
  const groups = useMemo((): BrowseCollection[] => isQueue
    ? [{ id: "queue", name: "播放队列", subtitle: "", tracks: player.queue }]
    : collections.filter(c => c.tracks.length > 0), [isQueue, player.queue, collections]);
  const field = useMemo(() => isQueue ? queueField(player.queue.length) : exploreField(groups),
    [isQueue, player.queue.length, groups]);
  const currentIndex = useMemo(() => player.queue.findIndex(t => t.id === player.current?.id),
    [player.queue, player.current?.id]);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [camera, setCamera] = useState<Point | null>(null);
  const [dragging, setDragging] = useState(false);
  const [animatePan, setAnimatePan] = useState(false);
  const selection = useMemo(() => {
    if (choice) {
      const g = groups.findIndex(group => group.id === choice.groupId);
      if (g >= 0) {
        const idx = groups[g].tracks.findIndex(track => track.id === choice.id);
        if (idx >= 0) return locatePoster(field, g, idx, choice.spot);
      }
    }
    return locatePoster(field, 0, isQueue && currentIndex >= 0 ? currentIndex : 0, origin);
  }, [groups, field, choice, isQueue, currentIndex]);

  const selectedTracks = selection ? groups[selection.group].tracks : [];
  const selected = selection && selectedTracks[selection.index];
  const choiceRemoved = !!choice && (choice.id !== selected?.id || choice.groupId !== groups[selection?.group ?? -1]?.id);
  useEffect(() => {
    if (choiceRemoved) {
      setChoice(null);
      setCamera(null);
      setAnimatePan(false);
    }
  }, [choiceRemoved]);
  const pitch = Math.max(83, Math.min(138, size.w / 5.7)) * zooms[zoom];
  const start = !isQueue && field.lots[0] ? sectionOverview(field.lots[0], size.w / pitch, size.h / pitch) :
    (selection ? centerOf(selection) : origin);
  const center = camera ? boundCamera(field, camera) : start;
  const seats = useMemo(() => visiblePosters(field, center, size.w / pitch + 1.4, size.h / pitch + 1.4),
    [field, center.x, center.y, size, pitch]);
  const selectedVisible = !!selection && seats.some(seat => seat.key === selection.key);
  const sectionIndex = Math.max(0, field.lots.findIndex(l => center.x <= l.left + l.columns * 3 + 0.45));
  const hasPosters = field.lots.length > 0;
  const writable = { center, field, pitch };
  const live = useRef(writable);
  live.current = writable;
  const drag = useRef<{ id: number; start: Point; center: Point; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      setSize(previous => previous.w === w && previous.h === h ? previous : { w, h });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasPosters]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    let accum = 0;
    const scroll = (e: WheelEvent) => {
      e.preventDefault();
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      if (e.ctrlKey || e.metaKey) {
        accum += e.deltaY * scale;
        if (Math.abs(accum) >= 22) {
          const direction = Math.sign(accum);
          setZoom(z => Math.max(0, Math.min(zooms.length - 1, z - direction)));
          accum = 0;
        }
        return;
      }
      const { center, pitch, field } = live.current;
      const horizontal = e.shiftKey && !e.deltaX;
      setAnimatePan(false);
      setCamera(before => {
        const last = before ?? center;
        return boundCamera(field, { x: last.x + (horizontal ? e.deltaY : e.deltaX) * scale / pitch,
          y: last.y + (horizontal ? 0 : e.deltaY) * scale / pitch });
      });
    };
    el.addEventListener("wheel", scroll, { passive: false });
    return () => el.removeEventListener("wheel", scroll);
  }, [hasPosters]);

  const choose = (seat: PosterSeat, locate = false) => {
    const group = groups[seat.group], track = group?.tracks[seat.index];
    if (!track) return;
    const spot = centerOf(seat);
    setChoice({ groupId: group.id, id: track.id, spot });
    if (locate) { setAnimatePan(true); setCamera(spot); }
    else setCamera(before => before ?? center);
    viewport.current?.focus({ preventScroll: true });
  };
  function playSeat(seat: PosterSeat) {
    const tracks = groups[seat.group].tracks, track = tracks[seat.index];
    if (isQueue && track.id === player.current?.id) {
      if (player.status !== "playing" && player.status !== "loading") player.resume();
    } else actions.play(track, tracks);
  }
  function pointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary) return;
    setAnimatePan(false);
    suppressClick.current = false;
    drag.current = { id: e.pointerId, start: { x: e.clientX, y: e.clientY }, center, moved: false };
  }
  function pointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.start.x, dy = e.clientY - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) {
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus({ preventScroll: true });
      d.moved = true;
      setDragging(true);
    }
    setCamera(boundCamera(field, { x: d.center.x - dx / pitch, y: d.center.y - dy / pitch }));
  }
  function stopDrag(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return;
    suppressClick.current = drag.current.moved;
    drag.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }
  function goSection(index: number) {
    const seat = locatePoster(field, index, 0, center);
    const section = field.lots.find(l => l.group === index);
    if (seat && section) {
      choose(seat);
      setAnimatePan(true);
      setCamera(sectionOverview(section, size.w / pitch, size.h / pitch));
    }
  }
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.metaKey || e.ctrlKey || !selection) return;
    let target: PosterSeat | undefined;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      const start = selectedVisible ? selection : seats.reduce((nearest, seat) => {
        const a = centerOf(nearest), b = centerOf(seat);
        return Math.hypot(center.x - a.x, center.y - a.y) < Math.hypot(center.x - b.x, center.y - b.y) ? nearest : seat;
      }, seats[0] ?? selection);
      target = selectedVisible ? adjacentPoster(field, start, e.key as Direction) : start;
    } else if (e.key === "Enter") {
      if (e.shiftKey && selected) actions.enqueue(selected);
      else playSeat(selection);
    } else if (e.key === "Home" || e.key === "End") {
      target = locatePoster(field, selection.group, e.key === "Home" ? 0 : selectedTracks.length - 1, center);
    } else if (!isQueue && (e.key === "PageUp" || e.key === "PageDown")) {
      goSection(Math.min(groups.length - 1, Math.max(0, sectionIndex + (e.key === "PageDown" ? 1 : -1))));
    } else return;
    e.preventDefault(); e.stopPropagation();
    if (target) choose(target, true);
  }
  const playing = isQueue && selected?.id === player.current?.id && player.status === "playing";
  const isCurrent = selected?.id === player.current?.id;
  const showCurrent = isQueue && currentIndex >= 0;
  return <section className="playback-wall" data-mode={mode} data-motion={motion} aria-label={isQueue ? "队列海报墙" : "探索海报墙"}>
    <header className="playback-wall-header">
      <div><h1>{isQueue ? "队列海报墙" : "探索海报墙"}</h1>
        <p>{isQueue ? player.queue.length + " 首曲目" : groups.length + " 个本机分区"}
          {showCurrent && " · 当前第 " + (currentIndex + 1) + " 首"}</p></div>
      <div className="playback-wall-tabs" role="group" aria-label="海报墙来源">
        <button aria-pressed={isQueue} onClick={() => onMode("queue")}><Icon name="queue" size={15}/>队列</button>
        <button aria-pressed={!isQueue} onClick={() => onMode("explore")}><Icon name="disc" size={15}/>探索</button>
      </div>
    </header>
    {selection && selected ? <>
      <div className="playback-wall-case">
        <div className="playback-wall-tools">
          {isQueue ? <button disabled={!showCurrent} onClick={() => {
            const seat = locatePoster(field, 0, currentIndex, center);
            if (seat) choose(seat, true);
          }}><Icon name="orbit" size={15}/>定位当前曲</button>
          : <label className="playback-wall-finder"><Icon name="library" size={15}/>
            <select aria-label="探索墙分区" value={sectionIndex} onChange={e => goSection(Number(e.target.value))}>
              {groups.map((group, i) => <option value={i} key={group.id}>{group.name} · {group.tracks.length} 首</option>)}
            </select></label>}
          <div className="playback-wall-zoom" role="group" aria-label="海报缩放">
            <button aria-label="缩小海报" disabled={zoom === 0} onClick={() => setZoom(z => z - 1)}>−</button>
            <span>{Math.round(zooms[zoom] * 100)}%</span>
            <button aria-label="放大海报" disabled={zoom === zooms.length - 1} onClick={() => setZoom(z => z + 1)}>＋</button>
          </div>
        </div>
        <div className="playback-wall-viewport" ref={viewport} role="listbox" tabIndex={0}
          aria-label={isQueue ? "队列海报，方向键选择，回车播放" : "探索海报，方向键选择，回车播放"}
          aria-activedescendant={selectedVisible ? wallId + selection.key : undefined}
          data-dragging={dragging} data-pan={animatePan && !dragging} onKeyDown={onKey}
          onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={stopDrag} onPointerCancel={stopDrag}
          onPointerLeave={e => { if (drag.current && !drag.current.moved) stopDrag(e); }}
          onClickCapture={e => { if (suppressClick.current) { e.preventDefault(); e.stopPropagation(); } }}
          onDragStart={e => e.preventDefault()}>
          <div className="playback-wall-world" style={{ transform: 'translate3d(' +
            (size.w / 2 - center.x * pitch) + 'px,' + (size.h / 2 - center.y * pitch) + 'px,0)' }}>
            {!isQueue && field.lots.filter(l => l.left < center.x + size.w / pitch / 2 && l.left + l.columns * 3 > center.x - size.w / pitch / 2).map(l =>
              <div className="playback-wall-lot" key={l.group} style={{ left: l.left * pitch, top: 0, width: l.columns * 3 * pitch - 6, height: l.top * pitch - 5 }}>
                <b>{groups[l.group].name}</b><span>{groups[l.group].subtitle}</span></div>)}
            {seats.map(seat => {
              const track = groups[seat.group].tracks[seat.index];
              const state = queuePosition(seat.index, currentIndex);
              const active = isQueue && state === "current";
              const caption = isQueue ? (seat.index + 1) + " · " + labels[state] : originLabel[track.origin];
              return <Poster key={seat.key} prefix={wallId} seat={seat} pitch={pitch} track={track} selected={selection.key === seat.key}
                current={active} caption={caption} onSelect={choose} onPlay={playSeat}
                onMore={s => { choose(s); actions.more(track); }}/>;
            })}
          </div>
        </div>
      </div>
      <div className="playback-wall-detail">
        <Cover track={selected} size="medium"/>
        <div className="playback-wall-byline"><strong>{selected.title}</strong><small>{selected.artist} · {originLabel[selected.origin]}
          {selected.duration ? " · " + time(selected.duration) : ""}</small></div>
        <button className="playback-wall-play" onClick={() => playing ? player.pause() : playSeat(selection)}>
          <Icon name={playing ? "pause" : "play"} size={14}/>{playing ? "暂停" : (isQueue && isCurrent && player.status === "paused" ? "继续播放" : "播放")}</button>
        <button className="playback-wall-next" disabled={isCurrent} onClick={() => actions.next(selected)}
          aria-label={"下一首播放 " + selected.title} title="下一首播放"><Icon name="next" size={16}/></button>
        <button aria-label={"更多操作 " + selected.title} title="更多操作" onClick={() => actions.more(selected)}><Icon name="more" size={18}/></button>
      </div>
    </> : <div className="playback-wall-empty"><Icon name={isQueue ? "queue" : "disc"} size={32}/>
      <h2>{isQueue ? "队列为空" : "这里还没有曲目"}</h2>
      <p>{isQueue ? "打开探索墙，从一个分区选择歌曲。" : "导入本机音乐或同步歌单后，即可在这里浏览。"}</p>
      {isQueue && <button className="quiet" onClick={() => onMode("explore")}>打开探索墙</button>}
    </div>}
  </section>;
});
