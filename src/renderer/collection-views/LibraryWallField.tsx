import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "../icons";
import { boundOffset, cellIndex, cellKey, type Cell, type Offset, type WallCard } from "./libraryModel";

export interface FieldMemory {
  offset: Offset;
  cell: Cell;
  cardId?: string;
  size?: {width:number; height:number};
}

function TileCover({card}: {card:WallCard}) {
  const [failed, setFailed] = useState<string>();
  return <span className="lw-poster">
    <span className="lw-imprint" aria-hidden="true"><Icon name={card.track ? "disc" : "library"} size={28}/></span>
    {card.artwork && card.artwork !== failed &&
      <img src={card.artwork} loading="lazy" draggable={false} referrerPolicy="no-referrer" alt="" onError={() => setFailed(card.artwork)}/>}
  </span>;
}

interface FieldProps {
  cards: WallCard[];
  memory: FieldMemory;
  density: number;
  tile: boolean;
  currentId?:string;
  shouldFocus: boolean;
  onOpen(card:WallCard, twice:boolean):void;
  onPlay(card:WallCard):void;
  onEnqueue(card:WallCard):void;
  onDestination(card:WallCard, artist:boolean):void;
  onMenu(card:WallCard):void;
  onType(key:string):void;
  onEscape():boolean;
}

export function LibraryWallField({cards, memory, density, tile, currentId, shouldFocus, onOpen, onPlay, onEnqueue, onDestination, onMenu, onType, onEscape}:FieldProps) {
  const field = useRef<HTMLDivElement>(null);
  const identifier = useId();
  const [size, setSize] = useState(memory.size ?? {width:600, height:340});
  const [offset, setOffset] = useState(memory.offset);
  const [cell, setCell] = useState(memory.cell);
  const [dragging, setDragging] = useState(false);
  const release = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => release.current?.abort(), []);
  const suppressClick = useRef(false);
  const columns = Math.max(2, Math.round(size.width / density));
  const width = size.width / columns;
  const height = Math.round(width * 1.08);
  const rows = Math.ceil(cards.length / columns);
  const tiled = tile && cards.length > 0;
  const camera = boundOffset(offset, rows, height, size.height, tiled);
  const view = useRef({camera,rows,height,port:size.height,tiled});
  view.current = {camera,rows,height,port:size.height,tiled};

  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    const measure = () => {
      memory.size = {width:Math.max(1,node.clientWidth),height:Math.max(1,node.clientHeight)};
      setSize(memory.size);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (shouldFocus) node.focus({preventScroll:true});
    return () => observer.disconnect();
  }, []);
  const pan = useCallback((x:number, y:number) => {
    const v = view.current;
    const next = boundOffset({x,y}, v.rows, v.height, v.port, v.tiled);
    v.camera = next;
    memory.offset = next;
    setOffset(next);
  }, [memory]);
  useEffect(() => {
    const node = field.current;
    if (!node) return;
    const wheel = (event:WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const {camera:position, port} = view.current;
      const factor = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? port : 1;
      pan(position.x + factor * (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX),
        position.y + factor * (event.shiftKey ? 0 : event.deltaY));
    };
    node.addEventListener("wheel",wheel,{passive:false});
    return () => node.removeEventListener("wheel",wheel);
  }, [pan]);

  function select(slot:Cell, reveal:boolean) {
    const index = cellIndex(slot,cards.length,columns,tiled);
    if (index < 0) return;
    setCell(slot);
    memory.cell = slot;
    memory.cardId = cards[index].id;
    if (reveal) {
      const x = slot.col * width, y = slot.row * height;
      const cx = Math.min(x, Math.max(camera.x, x + width - size.width));
      const cy = Math.min(y, Math.max(camera.y, y + height - size.height));
      pan(cx,cy);
      field.current?.focus({preventScroll:true});
    }
  }
  const oldColumns = useRef(columns);
  const oldCards = useRef(cards);
  useLayoutEffect(() => {
    const firstMeasure = oldColumns.current !== columns;
    if (firstMeasure || oldCards.current !== cards || memory.cardId && cellIndex(cell,cards.length,columns,tiled) >= 0 &&
        cards[cellIndex(cell,cards.length,columns,tiled)].id !== memory.cardId) {
      const index = cards.findIndex(card => card.id === memory.cardId);
      const next = Math.max(0,index);
      const position = {col:next % columns, row:Math.floor(next / columns)};
      setCell(position);
      memory.cell = position;
      memory.cardId = cards[next]?.id;
      // Keep a panned wall in place across metadata refreshes. Reframe on resize or if filtering removed the focused item.
      if (firstMeasure || index < 0) pan(0,Math.max(0,position.row * height - (size.height - height) / 2));
    }
    oldColumns.current = columns;
    oldCards.current = cards;
  }, [cards, columns, tiled]); // Camera moves alone preserve the selected occurrence.

  function handleKey(event:KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const index = cellIndex(cell,cards.length,columns,tiled);
    const card = cards[index];
    const stop = () => {event.preventDefault(); event.stopPropagation();};
    if (event.key === "Escape") { if (onEscape()) stop(); return; }
    if (event.key === "Enter" && card) {
      stop();
      if (event.repeat) return;
      if (event.altKey) onDestination(card,event.shiftKey);
      else if (event.shiftKey) onEnqueue(card);
      else onOpen(card,true);
      return;
    }
    if (!event.altKey && !event.shiftKey && cards.length) {
      let {col,row} = cell;
      switch (event.key) {
        case "ArrowRight": col++; break;
        case "ArrowLeft": col--; break;
        case "ArrowDown": row++; break;
        case "ArrowUp": row--; break;
        case "PageDown": row += Math.max(1, Math.floor(size.height / height)); break;
        case "PageUp": row -= Math.max(1, Math.floor(size.height / height)); break;
        case "Home": col=0; row=0; break;
        case "End": col=(cards.length-1)%columns; row=rows-1; break;
        default: col=NaN;
      }
      if (Number.isFinite(col)) {
        stop();
        if (!tiled) {
          row = Math.max(0, Math.min(rows-1,row));
          col = Math.max(0, Math.min(columns-1,cards.length-1-row*columns,col));
        }
        select({col,row},true);
        return;
      }
    }
    if (!event.altKey && event.key.length === 1 && event.key !== " ") { stop(); onType(event.key); }
    else if (event.key === "Process" || event.key === "Unidentified") onType("");
  }

  const tiles = [];
  const minCol = Math.floor(camera.x / width);
  const minRow = Math.floor(camera.y / height);
  const maxCol = Math.ceil((camera.x + size.width) / width);
  const maxRow = Math.ceil((camera.y + size.height) / height);
  const active = cellKey(cell);
  const focused = cards[cellIndex(cell,cards.length,columns,tiled)];
  for (let row=minRow; row<maxRow; row++) {
    for (let col=minCol; col<maxCol; col++) {
      const slot = {row,col};
      const index = cellIndex(slot,cards.length,columns,tiled);
      if (index < 0) continue;
      const card = cards[index];
      const key = cellKey(slot);
      const playing = !!card.track && card.id === currentId;
      tiles.push(<button type="button" id={identifier+key} key={key} data-wall-id={card.id} data-tone={index%5}
        className="lw-tile" data-active={active === key || undefined} data-playing={playing || undefined}
        style={{width, height, transform:"translate("+ (col*width-camera.x) +"px,"+ (row*height-camera.y) +"px)"}}
        tabIndex={-1} aria-label={(card.track ? "查看 " : "打开 ")+card.title}
        title={card.title+" · "+card.subtitle}
        onClick={() => {
          if (suppressClick.current) return;
          select(slot,false);
          field.current?.focus({preventScroll:true});
          onOpen(card,false);
        }}
        onDoubleClick={() => { if (!suppressClick.current && card.track) onPlay(card); }}
        onContextMenu={e => {if (card.track) { e.preventDefault(); select(slot,false); onMenu(card); }}}>
        <span className="lw-tile-face">
          <TileCover card={card}/>
          <span className="lw-mark">{playing ? <Icon name="wave" size={14}/> : card.collection ? card.collection.tracks.length+" 首" : null}</span>
          <span className="lw-tile-caption"><strong>{card.title}</strong><small>{card.subtitle}</small></span>
        </span>
      </button>);
    }
  }

  return <div className="lw-field" ref={field} role="group" tabIndex={0} aria-label="浏览封面，方向键选择，回车打开，Shift 加回车入队"
    aria-describedby={identifier+"-selection"} data-dragging={dragging || undefined} onKeyDown={handleKey}
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0 || !cards.length) return;
      release.current?.abort();
      const listeners = new AbortController();
      release.current = listeners;
      suppressClick.current = false;
      const startTarget = (e.target as HTMLElement).closest("button") ?? e.currentTarget;
      startTarget.setPointerCapture(e.pointerId);
      const pointer = e.pointerId, x = e.clientX, y = e.clientY, start = camera;
      function finish() {
        listeners.abort();
        setDragging(false);
      }
      window.addEventListener("pointermove",event => {
        if (event.pointerId !== pointer) return;
        if (!event.buttons && event.pointerType === "mouse") { finish(); return; }
        const dx = event.clientX-x, dy=event.clientY-y;
        if (!suppressClick.current && Math.hypot(dx,dy)<6) return;
        suppressClick.current = true;
        setDragging(true);
        pan(start.x-dx, start.y-dy);
      }, {signal:listeners.signal});
      for (const name of ["pointerup","pointercancel"] as const) {
        window.addEventListener(name,event => { if (event.pointerId===pointer) finish(); }, {signal:listeners.signal});
      }
      window.addEventListener("blur",finish,{signal:listeners.signal});
    }}>
    <span className="lw-screen-status" id={identifier+"-selection"} aria-live="polite">{focused && "已选 "+focused.title+"，"+focused.subtitle}</span>
    {tiles}
    {!cards.length && <div className="lw-empty"><Icon name="library" size={26}/>这里还没有符合条件的项目</div>}
  </div>;
}
