import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Track } from "../../shared/media";
import { originLabel, time } from "../content";
import { Icon, ToolButton } from "../icons";
import type { BrowseActions, BrowseCollection } from "./model";
import { archiveGroupId, filterWall, metadataShelves, readyForScope, type ArchiveGroup, type LibrarySection, type WallCard } from "./libraryModel";
import { LibraryWallField, type FieldMemory } from "./LibraryWallField";
import "./library-wall.css";

const sections: Record<LibrarySection,string> = {collections:"歌单",albums:"专辑",artists:"艺人",tracks:"歌曲"};
type Route = {section:LibrarySection; groupId?:string};
interface Location extends Route {
  key:number;
  filter:string;
  detailId?:string;
  field:FieldMemory;
}
function location(route:Route, key:number):Location {
  return {...route,key, filter:"", field:{offset:{x:0,y:0},cell:{col:0,row:0}}};
}
function preferences():{density:number; tile:boolean; section:LibrarySection} {
  try {
    const pref = JSON.parse(localStorage.getItem("shipin-library-wall") || "{}");
    return {density:[132,168,212].includes(pref?.density) ? pref.density : 168, tile:pref?.tile !== false,
      section:Object.hasOwn(sections,String(pref?.section)) ? pref.section : "collections"};
  } catch { return {density:168, tile:true, section:"collections"}; }
}

export interface LibraryWallProps {
  collections:BrowseCollection[];
  library:Track[];
  actions:BrowseActions;
  motion:boolean;
}

export function LibraryWall({collections, library, actions, motion}:LibraryWallProps) {
  const [prefs, setPrefs] = useState(preferences);
  const serial = useRef(0);
  const [history,setHistory] = useState<Location[]>(() => [location({section:prefs.section},0)]);
  const current = history[history.length-1];
  const albums = useMemo(() => metadataShelves(library,"albums",originLabel),[library]);
  const artists = useMemo(() => metadataShelves(library,"artists",originLabel),[library]);
  const groups = current.section === "albums" ? albums : current.section === "artists" ? artists : collections;
  const group = current.groupId ? groups.find(g => g.id === current.groupId) : undefined;
  const canBack = history.length>1;
  function back() { if (canBack) setHistory(history.slice(0,-1)); }

  // A library refresh may remove a playlist or the last member of an artist group.
  useLayoutEffect(() => {
    if (current.groupId && !group) setHistory(h => h.length>1 ? h.slice(0,-1) : [location({section:current.section},++serial.current)]);
  }, [current.groupId,group,current.section]);
  function save(next:typeof prefs) {
    setPrefs(next);
    try { localStorage.setItem("shipin-library-wall",JSON.stringify(next)); } catch { /* Keep this window's settings. */ }
  }
  function changeSection(section:LibrarySection) {
    if (section===current.section && !current.groupId) return;
    save({...prefs,section});
    setHistory([location({section},++serial.current)]);
  }
  function openGroup(section:LibrarySection, groupId:string) {
    if (current.section===section && current.groupId===groupId) return;
    setHistory(h => [...h,location({section,groupId},++serial.current)]);
  }
  const tracks = group?.tracks ?? (current.section==="tracks" ? library : undefined);
  const allCards = useMemo<WallCard[]>(() => tracks ? tracks.map(track => ({
    id:track.id,title:track.title,subtitle:track.artist,artwork:track.artwork,track,
  })) : groups.map(collection => ({
    id:collection.id,title:collection.name,subtitle:collection.subtitle,artwork:collection.artwork,collection,
  })), [tracks,groups]);
  return <section className="library-wall" aria-label="资料库墙" data-motion={motion}>
    <header className="lw-heading">
      <h1>资料库墙</h1>
      <nav aria-label="资料库墙分类">{(Object.keys(sections) as LibrarySection[]).map(section =>
        <button key={section} type="button" aria-pressed={current.section===section} onClick={() => changeSection(section)}>{sections[section]}</button>
      )}</nav>
    </header>
    <Layer key={current.key} entry={current} allCards={allCards} group={group} canBack={canBack} shouldFocus={serial.current>0}
      back={back} openGroup={openGroup} actions={actions} tile={prefs.tile} density={prefs.density}
      changeDensity={density => save({...prefs,density})} changeTile={() => save({...prefs,tile:!prefs.tile})}/>
  </section>;
}

interface LayerProps {
  entry:Location; allCards:WallCard[]; group?:BrowseCollection; canBack:boolean; shouldFocus:boolean;
  back():void; openGroup(section:LibrarySection,id:string):void; actions:BrowseActions;
  tile:boolean; density:number; changeDensity(value:number):void; changeTile():void;
}
function Layer({entry, allCards, group, canBack, shouldFocus, back,openGroup,actions,tile,density,changeDensity,changeTile}:LayerProps) {
  const [query,setQuery] = useState(entry.filter);
  const [detailId,setDetailId] = useState(entry.detailId);
  const input = useRef<HTMLInputElement>(null);
  const cards = useMemo(() => filterWall(allCards,query,originLabel), [allCards,query]);
  const scope = useMemo(() => cards.flatMap(card => card.track && readyForScope(card.track) ? [card.track] : []), [cards]);
  const detail = useMemo(() => cards.find(c => c.track && c.id===detailId)?.track,[cards,detailId]);
  const changed = query.trim().length>0;
  const isTracks = !!entry.groupId || entry.section==="tracks";
  function selectDetail(id?:string) { entry.detailId=id; setDetailId(id); }
  function updateQuery(value:string) { entry.filter=value; setQuery(value); }
  function play(track:Track) { if (readyForScope(track)) actions.play(track,scope); }
  function destination(track:Track | undefined, section:ArchiveGroup) {
    const id = track && archiveGroupId(track,section);
    if (id) openGroup(section,id);
  }
  function escape(): boolean {
    if (detail) { selectDetail(); return true; }
    if (changed) { updateQuery(""); return true; }
    if (canBack) { back(); return true; }
    return false;
  }
  return <>
    <div className="lw-tools">
      <div className="lw-crumb">
        {canBack && <button className="lw-return" title="返回上一层" aria-label="返回上一层" onClick={back}><Icon name="chevron" size={17}/></button>}
        <h2 title={group?.name}>{group?.name ?? "全部"+sections[entry.section]}</h2>
        <span aria-label="项目数">{changed ? cards.length+" / "+allCards.length : allCards.length}</span>
      </div>
      <label className="lw-filter"><Icon name="search" size={15}/>
        <input type="search" ref={input} aria-label="筛选当前墙面" placeholder={isTracks ? "筛选当前曲目" : "筛选"+sections[entry.section]}
          value={query} onChange={e => updateQuery(e.target.value)} onKeyDown={e => {
            if (e.nativeEvent.isComposing) return;
            if (e.key==="Escape") { e.preventDefault(); e.stopPropagation(); if (query) updateQuery(""); else input.current?.closest(".library-wall")?.querySelector<HTMLElement>(".lw-field")?.focus(); }
          }}/>
      </label>
      <select aria-label="海报尺寸" title="海报尺寸" value={density} onChange={e => changeDensity(+e.target.value)}>
        <option value={132}>小海报</option><option value={168}>中海报</option><option value={212}>大海报</option>
      </select>
    </div>
    <LibraryWallField cards={cards} memory={entry.field} density={density} tile={tile && !changed} currentId={actions.currentId}
      shouldFocus={shouldFocus} onEscape={escape}
      onOpen={(card, viaKey) => {
        if (card.track) {
          if (viaKey && detail?.id===card.id) play(card.track);
          else selectDetail(card.id);
        } else if (card.collection) openGroup(entry.section,card.collection.id);
      }} onPlay={card => {if (card.track) play(card.track);}}
      onEnqueue={card => {if (card.track && readyForScope(card.track)) actions.enqueue(card.track);}}
      onDestination={(card,artist) => destination(card.track,artist?"artists":"albums")}
      onMenu={card => {if (card.track) actions.more(card.track);}}
      onType={key => {input.current?.focus(); if (key) updateQuery(query+key);}}/>
    {detail && <section className="lw-detail" aria-label="曲目详情" onKeyDown={e => {
      if (e.key==="Escape") {e.preventDefault(); e.stopPropagation(); selectDetail(); e.currentTarget.closest(".library-wall")?.querySelector<HTMLElement>(".lw-field")?.focus();}
    }}>
      <div className="lw-detail-text">
        <h3>{detail.title}</h3>
        <p>{detail.artist && <button title="打开艺人墙" onClick={() => destination(detail,"artists")}>{detail.artist}</button>}
          {detail.album && <button title="打开专辑墙" onClick={() => destination(detail,"albums")}>{detail.album}</button>}
          <span>{originLabel[detail.origin]}{detail.duration ? " · "+time(detail.duration) : ""}</span>
          {!readyForScope(detail) && <span>{detail.folderMissing ? "文件夹来源不可用" : detail.availability==="preview" ? "仅试听" : "暂不可播"}</span>}
        </p>
      </div>
      <div className="lw-detail-actions">
        <ToolButton name="play" label={"播放 "+detail.title} disabled={!readyForScope(detail)} onClick={() => play(detail)}/>
        <ToolButton name="next" label="下一首播放" disabled={!readyForScope(detail) || actions.currentId===detail.id} onClick={() => actions.next(detail)}/>
        <ToolButton name="queue" label="加入队尾" disabled={!readyForScope(detail)} onClick={() => actions.enqueue(detail)}/>
        <ToolButton name="more" label="更多曲目操作" onClick={() => actions.more(detail)}/>
        <ToolButton name="close" label="收起曲目详情" onClick={() => {selectDetail(); input.current?.closest(".library-wall")?.querySelector<HTMLElement>(".lw-field")?.focus();}}/>
      </div>
    </section>}
    <footer className="lw-footer">
      <button type="button" className="lw-tiling" disabled={changed} aria-pressed={tile && !changed} onClick={changeTile}
        title="拖动浏览重复铺排的封面。筛选时仅列出每项一次。"><span aria-hidden="true">∞</span>{changed ? "筛选结果" : "无限平铺"}</button>
      <span className="lw-hint">{isTracks ? "单击查看详情 · 双击播放" : "拖动浏览 · 单击打开"}</span>
      {isTracks && <button type="button" className="lw-play-scope" disabled={!scope.length} onClick={() => actions.play(scope[0],scope)}>
        <Icon name="play" size={13}/>{changed ? "播放筛选结果" : "播放全部"}
      </button>}
    </footer>
  </>;
}
