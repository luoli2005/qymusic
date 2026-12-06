import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Icon, ToolButton } from "../icons";
import { originLabel, time } from "../content";
import { Cover } from "../panels";
import type { BrowseActions, BrowseCollection } from "./model";
import { defaultShelf, readShelfPreferences, shelfCardPose, shelfIndex, shelfWindow, type ShelfPreferences } from "./shelfLayout";
import "./shelf.css";

const storageKey = "shipin-playlist-shelf-v1";
const focusable = 'button:not(:disabled):not([tabindex="-1"]),select,input,[tabindex="0"]';
type Panel = 'covers' | 'tracks' | 'settings';
type Options = {
  collections: BrowseCollection[];
  actions: BrowseActions;
  motion: boolean;
  tucked: boolean;
  onTuckedChange(value: boolean): void;
  onClose(): void;
};

function Sleeve({ collection }: { collection: BrowseCollection }) {
  const [failed, setFailed] = useState<string>();
  const hue = Array.from(collection.id).reduce((n, ch) => (n * 31 + ch.codePointAt(0)!) % 360, 0);
  return <span className="shelf-sleeve" style={{ "--sleeve-hue": hue } as CSSProperties}>
    {collection.artwork && failed !== collection.artwork
      ? <img alt="" draggable={false} src={collection.artwork} referrerPolicy="no-referrer" onError={() => setFailed(collection.artwork)}/>
      : <span className="shelf-blank" aria-hidden="true"><span>{collection.name.trim().slice(0, 2)}</span></span>}
  </span>;
}

function ShelfSettings({ prefs, set }: { prefs: ShelfPreferences; set: (value: Partial<ShelfPreferences>) => void }) {
  const sliders = [
    ['size', '封面尺寸', 65, 145, '%'], ['x', '左右位置', -100, 100, '%'], ['y', '上下位置', -100, 100, '%'],
    ['depth', '前后景深', 0, 100, '%'], ['angle', '侧向角度', -30, 30, '°'],
  ] as const;
  return <div className="shelf-settings-body">
    <label>镜头<select value={prefs.camera} onChange={e => set({camera: e.target.value === 'static' ? 'static' : 'dynamic'})}>
      <option value="dynamic">跟随指针</option><option value="static">固定镜头</option>
    </select></label>
    <label>显示<select value={prefs.presence} onChange={e => set({presence: e.target.value === 'auto' ? 'auto' : 'always'})}>
      <option value="always">常驻</option><option value="auto">移出后自动收起</option>
    </select></label>
    {sliders.map(([key, label, min, max, unit]) => <label className="shelf-slider" key={key}>
      <span>{label}</span><input type="range" aria-label={label} min={min} max={max} value={prefs[key]}
        onChange={e => set({[key]: Number(e.target.value)})}/><output>{prefs[key]}{unit}</output>
    </label>)}
    <button className="shelf-reset" onClick={() => set({...defaultShelf, layout: prefs.layout, selectedId: prefs.selectedId})}>恢复歌单架默认设置</button>
  </div>;
}

function ShelfTracks({ collection, actions }: { collection: BrowseCollection; actions: BrowseActions }) {
  const [limit, setLimit] = useState(80);
  return <ol className="shelf-tracks" aria-label={collection.name + "的曲目"}>
    {collection.tracks.slice(0, limit).map((track, i) => <li key={track.id}
      data-current={track.id === actions.currentId}
      onContextMenu={event => { event.preventDefault(); if (track.id !== actions.currentId) actions.next(track); }}>
      <button className="shelf-track" aria-label={"播放 " + track.title}
        aria-current={track.id === actions.currentId ? "true" : undefined}
        onClick={() => actions.play(track, collection.tracks)}>
        <span className="shelf-number">{track.id === actions.currentId ? <Icon name="wave" size={13}/> : i + 1}</span>
        <Cover track={track}/><span className="shelf-track-copy"><strong>{track.title}</strong><small>{track.artist} · {originLabel[track.origin]}</small></span>
      </button>
      <span className="shelf-time">{time(track.duration)}</span>
      <ToolButton name="next" size={14} label={"下一首播放 " + track.title} disabled={track.id === actions.currentId} onClick={() => actions.next(track)}/>
      <ToolButton name="queue" size={14} label={"加入队尾 " + track.title} onClick={() => actions.enqueue(track)}/>
      <ToolButton name="more" size={15} label={"更多操作 " + track.title} onClick={() => actions.more(track)}/>
    </li>)}
    {!collection.tracks.length && <li className="shelf-empty">歌单中还没有歌曲</li>}
    {collection.tracks.length > limit && <li><button className="shelf-load" onClick={() => setLimit(n => n + 80)}>显示更多曲目（{limit} / {collection.tracks.length}）</button></li>}
  </ol>;
}

export function PlaylistShelf({ collections, actions, motion, tucked, onTuckedChange, onClose }: Options) {
  const [prefs, savePrefs] = useState(() => {
    try { return readShelfPreferences(JSON.parse(localStorage.getItem(storageKey) ?? 'null')); }
    catch { return defaultShelf; }
  });
  const [panel, setPanel] = useState<Panel>('covers');
  const root = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const pose = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ id: number; start: number; index: number; moved: boolean } | null>(null);
  const wheel = useRef({ remainder: 0, at: 0 });
  const suppressClick = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buttonFocus = useRef(false);
  const focusMode = useRef(false);
  const index = shelfIndex(collections, prefs.selectedId);
  const selected = collections[index];
  const horizontal = prefs.layout === 'stage';

  function set(values: Partial<ShelfPreferences>) {
    savePrefs(previous => ({ ...previous, ...values }));
  }
  function select(n: number) {
    const item = collections[Math.max(0, Math.min(collections.length - 1, n))];
    if (item && item.id !== selected?.id) set({selectedId: item.id});
  }
  function selectedButton() { return root.current?.querySelector<HTMLButtonElement>('.shelf-card[aria-current="true"]'); }
  function cancelTimer() { if (timer.current) clearTimeout(timer.current); timer.current = null; }
  function restoreFocus() { selectedButton()?.focus({preventScroll: true}); }
  function closePanel() {
    setPanel('covers');
    requestAnimationFrame(restoreFocus);
  }
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(prefs)); } catch { /* Storage can be unavailable for temporary sessions. */ }
  }, [prefs]);
  useEffect(() => {
    if (buttonFocus.current) { restoreFocus(); buttonFocus.current = false; }
  }, [selected?.id]);
  useLayoutEffect(() => {
    const before = document.activeElement;
    const element = root.current;
    (selectedButton() ?? element)?.focus({preventScroll: true});
    return () => { cancelTimer(); if (before instanceof HTMLElement && before.isConnected) before.focus({preventScroll: true}); };
  }, []);
  useLayoutEffect(() => {
    if (!tucked && panel === 'covers') restoreFocus();
  }, [tucked]);
  useLayoutEffect(() => {
    if (panel !== 'covers') root.current?.querySelector<HTMLButtonElement>('.shelf-subpanel .shelf-back')?.focus({preventScroll: true});
  }, [panel]);
  useEffect(() => {
    if (panel !== 'covers' || prefs.presence === 'always') cancelTimer();
  }, [panel, prefs.presence]);
  function maybeTuck(event: { relatedTarget: EventTarget | null }) {
    cancelTimer();
    if (event.relatedTarget instanceof Element && event.relatedTarget.closest('.shelf-subpanel,.shelf-dock')) return;
    if (prefs.presence === 'auto' && panel === 'covers' && !focusMode.current && !pointer.current) {
      timer.current = setTimeout(() => {
        if (root.current?.closest('[inert]')) return;
        const hadFocus = root.current?.contains(document.activeElement);
        onTuckedChange(true);
        if (hadFocus) requestAnimationFrame(() => {
          if (document.activeElement === document.body || root.current?.contains(document.activeElement)) {
            root.current?.querySelector<HTMLButtonElement>('.shelf-recall')?.focus({preventScroll: true});
          }
        });
      }, 1400);
    }
  }
  function reveal() {
    cancelTimer();
    onTuckedChange(false);
  }
  function openTracks() {
    if (!selected) return;
    cancelTimer();
    setPanel('tracks');
  }
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (root.current?.closest('[inert]')) return;
    focusMode.current = true;
    cancelTimer();
    const target = event.target as HTMLElement;
    if (event.key === 'Tab' && !tucked) {
      const nodes = Array.from(root.current?.querySelectorAll<HTMLElement>(focusable) ?? []).filter(el => el.getClientRects().length && !el.closest('[inert]'));
      if (nodes.length && (event.shiftKey ? target === nodes[0] : target === nodes.at(-1))) {
        event.preventDefault();
        (event.shiftKey ? nodes.at(-1) : nodes[0])?.focus();
      }
      return;
    }
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      if (panel !== 'covers') closePanel(); else onClose();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey || target.matches('input,select,textarea,[contenteditable=true]') || panel !== 'covers' || tucked) return;
    const prev = ['[','PageUp','ArrowLeft','ArrowUp'].includes(event.key);
    const next = [']','PageDown','ArrowRight','ArrowDown'].includes(event.key);
    if (prev || next || event.key === 'Home' || event.key === 'End') {
      event.stopPropagation();
      event.preventDefault();
      buttonFocus.current = true;
      select(prev ? index - 1 : next ? index + 1 : event.key === 'Home' ? 0 : collections.length - 1);
    }
  }
  function parallax(event: PointerEvent<HTMLDivElement>) {
    if (!motion || prefs.camera !== 'dynamic' || event.pointerType === 'touch' || !pose.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const dx = (event.clientX - bounds.left) / bounds.width - .5;
    const dy = (event.clientY - bounds.top) / bounds.height - .5;
    pose.current.style.setProperty('--shelf-pan-x', (-dy * 9).toFixed(2) + 'deg');
    pose.current.style.setProperty('--shelf-pan-y', (dx * 13).toFixed(2) + 'deg');
  }
  function resetParallax() {
    pose.current?.style.removeProperty('--shelf-pan-x');
    pose.current?.style.removeProperty('--shelf-pan-y');
  }
  function movePointer(event: PointerEvent<HTMLDivElement>) {
    parallax(event);
    const drag = pointer.current;
    if (!drag || drag.id !== event.pointerId) return;
    const delta = (horizontal ? event.clientX : event.clientY) - drag.start;
    if (!drag.moved && Math.abs(delta) < 8) return;
    if (!drag.moved) {
      drag.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      suppressClick.current = true;
    }
    const step = Math.round(delta / (horizontal ? 68 : 46));
    select(drag.index - step);
  }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (pointer.current?.id !== event.pointerId) return;
    pointer.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  useEffect(() => {
    const viewport = view.current;
    if (!viewport || panel !== 'covers' || tucked) return;
    const scroll = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 160 : 1;
      const amount = (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * unit;
      const state = wheel.current;
      if (event.timeStamp - state.at > 170 || Math.sign(state.remainder) !== Math.sign(amount)) state.remainder = 0;
      state.at = event.timeStamp;
      state.remainder += amount;
      if (Math.abs(state.remainder) >= 38) {
        const steps = Math.min(3, Math.floor(Math.abs(state.remainder) / 38)) * Math.sign(state.remainder);
        state.remainder %= 38;
        savePrefs(old => {
          const i = shelfIndex(collections, old.selectedId);
          const item = collections[Math.max(0, Math.min(collections.length - 1, i + steps))];
          return !item || old.selectedId === item.id ? old : {...old, selectedId: item.id};
        });
      }
    };
    viewport.addEventListener('wheel', scroll, {passive: false});
    return () => viewport.removeEventListener('wheel', scroll);
  }, [collections, panel, tucked]);
  const style = {
    '--shelf-size': prefs.size / 100,
    '--shelf-x': prefs.x * .28 + 'px',
    '--shelf-y': prefs.y * .23 + 'px',
  } as CSSProperties;
  return <div className="playlist-shelf-overlay" data-layout={prefs.layout} data-camera={prefs.camera}
    data-panel={panel} data-motion={motion} data-tucked={tucked} ref={root} tabIndex={-1}
    role={tucked ? "region" : "dialog"} aria-label="三维歌单架" aria-modal={tucked ? undefined : true} style={style} onKeyDown={keys}
    onPointerDownCapture={() => { focusMode.current = false; }}
    onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    {tucked ? <button className="shelf-recall" onPointerEnter={reveal} onClick={reveal}><Icon name="library" size={17}/>展开歌单架</button> : <>
      <section className="shelf-dock" onPointerEnter={cancelTimer} onPointerLeave={maybeTuck}>
        <header className="shelf-header">
          <h2><Icon name="library" size={17}/>歌单架</h2>
          <div className="shelf-layout" role="group" aria-label="歌单架布局">
            <button aria-label="侧栏竖架" title="侧栏竖架" aria-pressed={!horizontal} onClick={() => set({layout:'side'})}><span className="shelf-layout-icon shelf-icon-vertical"/></button>
            <button aria-label="舞台横架" title="舞台横架" aria-pressed={horizontal} onClick={() => set({layout:'stage'})}><span className="shelf-layout-icon shelf-icon-horizontal"/></button>
          </div>
          <ToolButton name="settings" label="歌单架设置" size={16} active={panel === 'settings'} onClick={() => panel === 'settings' ? closePanel() : setPanel('settings')}/>
          <ToolButton name="close" label="关闭歌单架" size={16} onClick={onClose}/>
        </header>
        <div className="shelf-view" ref={view} onPointerMove={movePointer} onPointerDown={event => {
          if (event.button !== 0 || panel !== 'covers') return;
          suppressClick.current = false;
          // Focus must not scroll a clipped, off-centre cover into view on pointer-down.
          // Keep a click on that cover even while the camera eases under the pointer.
          const card = (event.target as Element).closest<HTMLButtonElement>('.shelf-card');
          if (card) {
            event.preventDefault();
            card.focus({preventScroll: true});
            card.setPointerCapture(event.pointerId);
          }
          pointer.current = { id: event.pointerId, start: horizontal ? event.clientX : event.clientY, index, moved:false };
        }} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={event => { if (event.target === event.currentTarget) endDrag(event); }}
        onPointerLeave={event => { resetParallax(); if (!pointer.current?.moved) endDrag(event); }}
        onClickCapture={e => { if (suppressClick.current && e.detail > 0) { e.stopPropagation(); e.preventDefault(); suppressClick.current = false; } }}>
          <div className="shelf-rail" aria-hidden="true"/>
          <div ref={pose} className="shelf-camera"><div className="shelf-pose">
            {shelfWindow(collections, index).map(({item, index: cardIndex, offset}) =>
              <button key={item.id} className="shelf-card" tabIndex={offset === 0 ? 0 : -1}
                data-offset={offset} aria-label={(offset ? '定位歌单 ' : '查看歌单 ') + item.name}
                aria-current={offset === 0 ? "true" : undefined} style={shelfCardPose(offset, prefs)}
                onClick={() => {
                  if (offset === 0) { if (panel === 'tracks') closePanel(); else openTracks(); }
                  else { if (panel !== 'covers') closePanel(); buttonFocus.current = true; select(cardIndex); }
                }}>
                <Sleeve collection={item}/>
              </button>)}
          </div></div>
        </div>
        {selected ? <footer className="shelf-footer">
          <div className="shelf-caption" aria-live="polite" aria-atomic="true"><small>{selected.subtitle} · {selected.tracks.length} 首</small>
            <button className="shelf-title" onClick={openTracks} title={selected.name}>{selected.name}</button></div>
          <div className="shelf-controls">
            <ToolButton name="up" label="上一个歌单" disabled={index <= 0} size={15} onClick={() => select(index - 1)}/>
            <span className="shelf-counter">{index + 1} / {collections.length}</span>
            <ToolButton name="down" label="下一个歌单" disabled={index >= collections.length - 1} size={15} onClick={() => select(index + 1)}/>
            <button className="shelf-play-all" aria-label="播放整个歌单" title="播放整个歌单" disabled={!selected.tracks.length}
              onClick={() => actions.play(selected.tracks[0], selected.tracks)}><Icon name="play" size={14}/></button>
          </div>
        </footer> : <p className="shelf-empty">资料库中还没有歌单</p>}
      </section>
      {panel !== 'covers' && <section className="shelf-subpanel" key={panel} aria-label={panel === 'settings' ? '歌单架设置' : '歌单详情'}>
        <header>
          <button className="shelf-back" onClick={closePanel} aria-label="返回歌单架" title="返回歌单架"><Icon name="chevron" size={15}/></button>
          <div><small>{panel === 'settings' ? '歌单架' : (selected?.subtitle ?? '歌单')}</small>
          <h3>{panel === 'settings' ? '布局与镜头' : selected?.name}</h3></div>
          {panel === 'tracks' && <span className="shelf-total">{selected?.tracks.length ?? 0} 首</span>}
        </header>
        {panel === 'settings' ? <ShelfSettings prefs={prefs} set={set}/> : selected && <ShelfTracks key={selected.id} collection={selected} actions={actions}/>}
      </section>}
    </>}
  </div>;
}
