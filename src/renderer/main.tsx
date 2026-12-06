import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Icon, ToolButton } from "./icons";
import { getPlayer, usePlayer, type Track } from "./player";
import { Verification } from "./player/Verification";
import { AudioEffectsPanel } from "./AudioEffectsPanel";
import {
  demos,
  defaultTheme,
  heroArt,
  originLabel,
  readTheme,
  time,
  type Theme,
} from "./content";
import {
  AddMusic,
  cleanError,
  Cover,
  Modal,
  Preferences,
  type Bookmark,
  type Shared,
} from "./panels";
import "./style.css";
import { CatalogSearch } from "./CatalogSearch";
import { PlaylistFileDialog } from "./PlaylistFileDialog";
import { PlaylistDestination } from "./LibrarySelection";
import { platformSongId } from "./player/controller";
import { describeQQQuality, qqQualityLabel } from "./player/quality";
import { isQQQualityPreference } from "../shared/playback";
import { SleepTimer } from './SleepTimer';
import { DesktopLyricsPublisher } from "./DesktopLyricsPublisher";
import { DesktopLyricsControls, DesktopLyricsSettingsButton } from "./DesktopLyricsControls";
import { Stage } from "./LyricsStage";
import { LyricsWorkspace } from "./lyric-editor/Workspace";
import { AccountLibrary } from "./account/AccountLibrary";
import { readableAccent } from "./player/coverColor";
import { useCoverColor } from "./useCoverColor";
import { localLyrics } from "./player/folder-tracks";
import { MusicFolders } from "./MusicFolders";
import { QueuePanel } from "./QueuePanel";
import { browseCollections, resolveTrackIds, type BrowseActions } from "./collection-views/model";
import { PlaylistShelf } from "./collection-views/PlaylistShelf";
import { LibraryWall } from "./collection-views/LibraryWall";
import { PlaybackWall } from "./collection-views/PlaybackWall";

function readSaved<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
const orderLabel = {
  sequence: "顺序播放",
  "repeat-all": "列表循环",
  "repeat-one": "单曲循环",
  shuffle: "随机播放",
};
type Page =
  | "home"
  | "library"
  | "favorites"
  | "demo"
  | "local"
  | "qq"
  | "netease"
  | string;
type Confirm = { title: string; body: string; action: () => void };
function App() {
  const p = usePlayer();
  const currentId = p.current?.id;
  const provider = p.current?.origin;
  const artworkId = p.current && (provider === "netease" || provider === "qq") ? platformSongId(p.current) : null;
  const hasArtwork = Boolean(p.current?.artwork);
  useEffect(() => {
    const desktop = window.desktop;
    if (!desktop?.getTrackArtwork || !artworkId || hasArtwork || (provider !== "netease" && provider !== "qq")) return;
    let cancelled = false;
    desktop.getTrackArtwork({ provider, id: artworkId }).then(artwork => {
      if (!artwork || cancelled) return;
      const player = getPlayer();
      const latest = player.getSnapshot().current;
      if (latest && latest.id === currentId && !latest.artwork) player.addTracks([{ ...latest, artwork }]);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [artworkId, currentId, provider, hasArtwork]);
  const [page, go] = useState<Page>("home"),
    [query, search] = useState("");
  const [catalogSeed, setCatalogSeed] = useState("");
  const [searchOrigin, setSearchOrigin] = useState("all");
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [visibleCount, setVisibleCount] = useState(250);
  useEffect(() => setVisibleCount(250), [page, query, searchOrigin]);
  const [dialog, setDialog] = useState(""),
    [stage, setStage] = useState(false),
    [showQueue, setQueuePanel] = useState(false);
  const [shelfOpen, setShelfOpen] = useState(false);
  const [shelfTucked, setShelfTucked] = useState(false);
  const shelfVisible = shelfOpen && !shelfTucked;
  const shelfOpener = useRef<HTMLElement | null>(null);
  const shelfFocus = useRef<HTMLElement | null>(null);
  const openShelf = useCallback((opener?: HTMLElement) => {
    shelfOpener.current = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setQueuePanel(false);
    setShelfTucked(false);
    setShelfOpen(true);
  }, []);
  const closeShelf = useCallback(() => {
    setShelfOpen(false);
    requestAnimationFrame(() => shelfOpener.current?.focus({ preventScroll: true }));
  }, []);
  const [desktopLyricsOpen, setDesktopLyricsOpen] = useState(false);
  useEffect(() => {
    const desktop = window.desktop;
    if (!desktop?.onDesktopLyricsVisible) return;
    let received = false;
    const stopVisibility = desktop.onDesktopLyricsVisible(value => { received = true; setDesktopLyricsOpen(value); });
    void desktop.desktopLyricsOptions().then(value => { if (!received) setDesktopLyricsOpen(value.open); }).catch(() => {});
    const stopControls = desktop.onDesktopLyricsAction(action => {
      if (action === "toggle") getPlayer().togglePlayback();
      else if (action === "next") getPlayer().next();
      else if (action === "settings") setDialog("desktop-lyrics");
    });
    return () => { received = true; stopVisibility(); stopControls(); };
  }, []);
  function toggleDesktopLyrics() {
    void window.desktop?.setDesktopLyricsOpen(!desktopLyricsOpen).catch(() => notify("桌面歌词窗口未能打开"));
  }
  const [fullscreen, setFullscreen] = useState(false);
  const [rowAction, row] = useState<Track | null>(null),
    [name, setName] = useState(""),
    [nameMode, setNameMode] = useState("create");
  const [afterCreate, assignAfter] = useState<string[]>([]),
    [confirm, ask] = useState<Confirm | null>(null);
  useEffect(() => {
    if (!shelfVisible || dialog || confirm) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body && shelfFocus.current?.isConnected) {
        shelfFocus.current.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [shelfVisible, dialog, confirm]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(() =>
    readSaved("qiyin-bookmarks", []),
  );
  const [theme, updateTheme] = useState<Theme>(() =>
    readTheme(readSaved("qiyin-theme", defaultTheme)),
  );
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    if (theme.mode !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme.mode]);
  const appearance = theme.mode === "system" ? (systemDark ? "dark" : "light") : theme.mode;
  const [message, msg] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [lyricSubject, setLyricSubject] = useState<Track | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const viewRef = useRef<HTMLElement>(null);
  const close = () => {
    setDialog("");
    row(null);
    ask(null);
  };
  const notify = useCallback((s: string) => {
    msg(s);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => msg(""), 4000);
  }, []);
  useEffect(() => {
    if (!readSaved("qiyin-demo-loaded", false)) {
      p.addTracks(demos);
      localStorage.setItem("qiyin-demo-loaded", "true");
    }
  }, []);
  const toggleFullscreen = () => {
    const root = document.documentElement;
    const change = document.fullscreenElement === root
      ? document.exitFullscreen()
      : root.requestFullscreen();
    void change.catch(() => notify("当前窗口无法切换全屏"));
  };
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === document.documentElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  useEffect(() => {
    if (!stage && fullscreen && document.fullscreenElement === document.documentElement) {
      void document.exitFullscreen().catch(() => notify("当前窗口无法退出全屏"));
    }
  }, [stage, fullscreen, notify]);
  useEffect(() => {
    localStorage.setItem("qiyin-theme", JSON.stringify(theme));
  }, [theme]);
  useEffect(() => {
    localStorage.setItem("qiyin-bookmarks", JSON.stringify(bookmarks));
  }, [bookmarks]);
  const change = (v: Page) => {
    go(v);
    setCatalogSeed("");
    setSearchOrigin("all");
    search("");
    setQueuePanel(false);
    if (!shelfTucked) setShelfOpen(false);
    viewRef.current?.scrollTo({ top: 0 });
  };
  const playlist = p.playlists.find((pl) => pl.id === page);
  const isProvider = page === "qq" || page === "netease";
  const libraryById = React.useMemo(
    () => new Map(p.library.map((t) => [t.id, t])),
    [p.library],
  );
  const selectedIds = React.useMemo(
    () => Array.from(selection ?? []).filter((id) => libraryById.has(id)),
    [selection, libraryById],
  );
  const featured = React.useMemo(() => resolveTrackIds(demos.map(track => track.id), libraryById), [libraryById]);
  const collections = React.useMemo(() => browseCollections(p.library, libraryById, p.playlists, p.favorites, featured),
    [p.library, libraryById, p.playlists, p.favorites, featured]);
  const browseActions: BrowseActions = React.useMemo(() => ({
    currentId,
    play: p.playTrack,
    next: track => {
      if (track.id === currentId) return;
      p.enqueueNext(track);
      notify(currentId ? "已设为下一首" : "已加入待播队列");
    },
    enqueue: track => {
      if (getPlayer().getSnapshot().queue.some(queued => queued.id === track.id)) {
        notify("这首歌已在队列中");
        return;
      }
      p.enqueue(track);
      notify("已加入队尾");
    },
    more: track => { row(track); setDialog("track"); },
  }), [currentId, p.playTrack, p.enqueueNext, p.enqueue, notify]);
  const playing = p.current || featured[0] || p.library[0] || null;
  const cover = useCoverColor(theme.followCover ? playing?.artwork : undefined);
  const coverAccent = React.useMemo(() => cover.color ? readableAccent(cover.color, appearance) : null,
    [cover.color, appearance]);
  const rows = playlist
    ? resolveTrackIds(playlist.trackIds, libraryById)
    : page === "favorites"
      ? p.library.filter((t) => p.favorites.includes(t.id))
      : page === "demo"
        ? featured
        : page === "local" || isProvider
          ? p.library.filter((t) => t.origin === page && !t.folderMissing)
          : p.library;
  const searchRows = query.trim()
    ? p.library.filter((t) =>
        (searchOrigin === "all" || t.origin === searchOrigin) &&
        [t.title, t.artist, t.album, originLabel[t.origin]]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
    : rows;
  const catalog = page === "catalog" && !query.trim();
  const wall = !query.trim() && (page === "library-wall" || page === "queue-wall" || page === "explore-wall");
  const home = page === "home" && !query.trim();
  const selectionRows = home ? searchRows.slice(0, 6) : searchRows;
  const allInViewSelected = !!selection && selectionRows.length > 0 && selectionRows.every((t) => selection.has(t.id));
  function selectRows(ids: string[], checked: boolean) {
    setSelection((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
  const title = query.trim()
    ? "搜索结果"
    : playlist?.name ||
      (
        {
          home: "聆听",
          "library-wall": "资料库墙",
          "queue-wall": "队列墙",
          "explore-wall": "探索墙",
          catalog: "在线搜歌",
          favorites: "我的收藏",
          library: "全部歌曲",
          demo: "夜航电台",
          local: "本地音乐",
          qq: "QQ 音乐",
          netease: "网易云音乐",
        } as Record<string, string>
      )[page] ||
      "我的歌单";
  const play = () => {
    if (p.current) {
      p.togglePlayback();
    } else if (playing) {
      p.playTrack(playing, featured.length ? featured : rows);
    }
  };
  const appAudio = p.playbackMethod === "platform-stream" || p.playbackMethod === "qq-engine" ||
    playing?.origin === "demo" ||
    playing?.origin === "local" ||
    !!playing?.localFileId;
  const seekable = !!p.current && (appAudio || p.providerStatus === "observed") &&
    !(p.playbackMethod === "qq-engine" && (p.providerStatus === "preview" || p.providerStatus === "awaiting"));
  const qqOnline = p.current?.origin === "qq" && !p.current.localFileId;
  const qqOutput = qqOnline && p.actualOrigin === "qq" && (p.playbackMethod === "platform-stream" || p.playbackMethod === "qq-engine")
    ? describeQQQuality(p) : null;
  const quality = qqOnline ? qqOutput?.format : p.playbackMethod && p.playbackMethod !== "platform-page"
    ? [p.codec, p.bitrate ? Math.round(p.bitrate / 1000) + " kbps" : ""].filter(Boolean).join(" · ")
    : "";
  const playbackLabel = {
    "qq-engine": "应用内 · QQ 官方引擎", "platform-stream": "应用内播放",
    "platform-page": "平台播放器", local: "本机播放", demo: "本机播放",
  };
  const audioDescription = p.playbackMethod
    ? [playbackLabel[p.playbackMethod], quality || "音质未报告", qqOutput?.verdict, p.providerStatus === "streaming" && "播放范围待核实"].filter(Boolean).join(" · ")
    : "";
  const statusLine =
    p.error ||
    p.storageError ||
    p.providerControlNotice ||
    (p.providerStatus === "preview"
      ? "平台仅提供试听 · 整曲队列已停在此处"
      : p.providerStatus === "manual"
        ? "请在官方页面操作 · 当前进度未验证"
        : p.providerStatus === "awaiting"
          ? "等待官方播放器开始"
          : p.providerStatus === "unverified-end"
            ? "播放已结束 · 整曲时长未确认"
            : "");
  const failedProvider = p.status === "error" && p.error && !p.current?.localFileId &&
    (provider === "qq" || provider === "netease") ? provider : null;
  const recoveryOnAccountPage = !!failedProvider && page === failedProvider && !query && !stage;
  const hasNextTrack = p.queue.length > 1 && (p.order !== "sequence" || p.queue.at(-1)?.id !== currentId);
  const recoveryActions = failedProvider && (
    <div className="recovery-actions">
      <button onClick={p.resume}>重试这首</button>
      {!recoveryOnAccountPage && <button onClick={() => {
        close();
        setStage(false);
        change(failedProvider);
      }}>{failedProvider === "qq" ? "管理 QQ 音乐账号" : "管理网易云音乐账号"}</button>}
      {hasNextTrack && <button onClick={p.next}>跳过这首</button>}
    </div>
  );
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (shelfVisible || e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!dialog) {
          setStage(false);
          searchRef.current?.focus();
        }
        return;
      }
      if (e.key === "Escape") {
        if (stage && document.fullscreenElement) return;
        if (stage) setStage(false);
        else if (showQueue) setQueuePanel(false);
        else if (query) { search(""); setSearchOrigin("all"); }
        else if (selection) setSelection(null);
        return;
      }
      if (
        !dialog &&
        !confirm &&
        !["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName) &&
        e.code === "Space"
      ) {
        e.preventDefault();
        play();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [dialog, stage, showQueue, shelfVisible, query, p, playing, confirm, selection]);
  const onboard = (
    items: Track[],
    newList?: string,
    source?: Shared,
    removeMissing = false,
  ) => {
    if (newList && source) {
      const id = p.syncImportedPlaylist(
        {
          provider: source.provider,
          id: source.id,
          url: source.url,
          totalTracks: source.totalTracks,
        },
        newList,
        items,
        removeMissing,
      );
      change(id);
      notify("已保存 " + items.length + " 首公开曲目");
      return;
    }
    p.addTracks(items);
    if (newList) {
      const id = p.createPlaylist(newList);
      p.addToPlaylist(
        id,
        items.map((t) => t.id),
      );
      change(id);
    } else if (playlist)
      p.addToPlaylist(
        playlist.id,
        items.map((t) => t.id),
      );
    else if (!isProvider) change("library");
    notify(
      newList
        ? "已导入「" + newList + "」中的 " + items.length + " 首曲目"
        : "已添加 " + items.length + " 首曲目",
    );
  };
  async function importFiles(bind?: Track) {
    try {
      if (!window.desktop) throw Error("请在 Mac 客户端中使用文件选择器");
      const picked = await window.desktop.pickAudioFiles();
      if (!picked.length) return;
      const tracks = picked.map((t) => ({
        ...t, ...localLyrics(libraryById.get(t.id), t),
        artist: t.artist || "未知艺人",
        origin: "local" as const, folderMissing: false, availability: undefined, unavailableReason: undefined,
      }));
      if (bind) {
        if (tracks.length !== 1) {
          notify("请为这首收藏选择一个对应的音频文件");
          return;
        }
        p.addTracks(tracks);
        p.bindLocalFile(bind.id, tracks[0].id);
        notify("已关联本地录音，播放时将标明实际来源");
      } else {
        onboard(tracks);
        if (!playlist) change("local");
      }
      close();
    } catch (e) {
      notify(cleanError(e));
    }
  }
  function create(trackIds: string[] = []) {
    assignAfter(trackIds);
    setNameMode("create");
    setName("");
    setDialog("name");
  }
  function submitName(e: React.FormEvent) {
    e.preventDefault();
    const v = name.trim();
    if (!v) return;
    if (nameMode === "rename" && playlist) {
      p.renamePlaylist(playlist.id, v);
      notify("歌单已重命名");
    } else {
      if (rowAction && afterCreate.includes(rowAction.id) && !libraryById.has(rowAction.id)) p.addTracks([rowAction]);
      const id = p.createPlaylist(v);
      const count = afterCreate.length ? p.addToPlaylist(id, afterCreate) : 0;
      if (afterCreate.length) setSelection(null);
      change(id);
      notify(count ? `已将 ${count} 首歌曲加入新歌单` : "歌单已创建");
    }
    close();
  }
  function lyrics(t: Track | null) {
    if (!t) return;
    setLyricSubject(t);
    row(null);
    setDialog("lyric-editor");
  }
  function nav(id: Page, label: string, icon: string, extra?: React.ReactNode) {
    return (
      <button
        className={"nav " + (page === id && !query ? "chosen" : "")}
        onClick={() => change(id)}
      >
        <Icon name={icon} size={18} />
        <span>{label}</span>
        {extra}
      </button>
    );
  }
  function listbutton(t: Track) {
    row(t);
    setDialog("track");
  }
  const libraryNav = (
    <div className="navgroup">
      <span className="grouptext">资料库</span>
      {nav("home", "聆听", "listen")}
      {nav("catalog", "在线搜歌", "search")}
      {nav("library", "全部歌曲", "library")}
      {nav("library-wall", "资料库墙", "wall")}
      {nav("favorites", "我的收藏", "heart")}
      {nav("local", "本地音乐", "folder")}
    </div>
  );
  const sourceNav = (
    <div className="navgroup">
      <span className="grouptext">音乐来源</span>
      {(["netease", "qq"] as const).map((id) => (
        <button
          key={id}
          className={"nav " + (page === id && !query ? "chosen" : "")}
          onClick={() => change(id)}
        >
          <i className={"source-icon " + id}>
            <Icon name={id === "qq" ? "note" : "disc"} size={14} />
          </i>
          <span>{originLabel[id]}</span>
        </button>
      ))}
    </div>
  );
  const playlistNav = (
    <div className="navgroup lists">
      <div className="grouprow">
        <span className="grouptext">歌单</span>
        <button className="textbutton" onClick={() => setDialog("playlist-file-import")}>导入歌单</button>
        <ToolButton
          name="add"
          label="新建歌单"
          size={14}
          onClick={() => create()}
        />
      </div>
      <button className="nav" onClick={event => openShelf(event.currentTarget)} aria-haspopup="dialog"><Icon name="shelf"/><span>歌单架</span></button>
      {nav("demo", "夜航电台", "playlist")}
      {p.playlists.map((pl) => (
        <React.Fragment key={pl.id}>
          {nav(pl.id, pl.name, "playlist")}
        </React.Fragment>
      ))}
    </div>
  );
  return (
    <div
      style={coverAccent ? {
        "--accent": `rgb(${coverAccent.join(" ")})`,
        "--accent-ink": appearance === "dark" ? "#111214" : "#fff",
        "--active-bg": "color-mix(in srgb, var(--accent) 10%, transparent)",
      } as React.CSSProperties : undefined}
      className={
        (coverAccent ? "shell cover-accent " : "shell ") +
        appearance +
        " " +
        theme.density +
        " accent-" +
        theme.accent +
        " " +
        (theme.motion ? "motion" : "still") +
        " font-" +
        theme.fontSize
      }
    >
      <aside className="sidebar" inert={shelfVisible || undefined}>
        <div className="windowdrag" />
        <div className="brand">
          <i className="record-mark" />
          <span>
            拾频<strong>SHIPIN</strong>
          </span>
        </div>
        <div className="side-scroll">
          {theme.sideOrder === "library" ? (
            <>
              {libraryNav}
              {sourceNav}
              {playlistNav}
            </>
          ) : (
            <>
              {playlistNav}
              {libraryNav}
              {sourceNav}
            </>
          )}
        </div>
        <div className="side-bottom">
          {window.desktop?.setDesktopLyricsOpen && <div className="lyric-window-nav"><button className="nav" onClick={toggleDesktopLyrics} aria-pressed={desktopLyricsOpen}>
            <Icon name="lyrics" /><span>桌面歌词</span>
          </button><DesktopLyricsSettingsButton show={() => setDialog("desktop-lyrics")}/></div>}
          <button className="nav" onClick={() => setDialog("verify")}>
            <Icon name="clock" />
            <span>播放记录</span>
          </button>
          <button className="nav" onClick={() => setDialog("theme")}>
            <Icon name="settings" />
            <span>外观设置</span>
          </button>
        </div>
      </aside>
      <div className="workspace" inert={shelfVisible || undefined}>
        <header className="topbar">
          <span className="crumb">
            <Icon name="disc" size={15} />
            <span>我的音乐</span>
            <i>/</i>
            <strong>{title}</strong>
          </span>
          <div className="search">
            <Icon name="search" size={15} />
            <input
              ref={searchRef}
              aria-label="搜索曲库"
              placeholder="搜索歌曲、艺人…"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                if (!e.target.value.trim()) setSearchOrigin("all");
              }}
            />
            {query ? (
              <button aria-label="清除搜索" onClick={() => { search(""); setSearchOrigin("all"); }}>
                <Icon name="close" size={13} />
              </button>
            ) : (
              <kbd>⌘ K</kbd>
            )}
          </div>
          <button className="add-top" onClick={() => setDialog("add")}>
            <Icon name="add" size={16} />
            添加音乐
          </button>
        </header>
        <main ref={viewRef} className="mainview">
          {wall && (page === "library-wall"
            ? <LibraryWall collections={collections} library={p.library} actions={browseActions} motion={theme.motion}/>
            : <PlaybackWall player={p} collections={collections} actions={browseActions} motion={theme.motion}
                mode={page === "queue-wall" ? "queue" : "explore"} onMode={mode => change(mode + "-wall")}/>)}
          {catalog && <CatalogSearch seed={catalogSeed} player={p} library={libraryById} notify={notify}
            assign={track => { row(track); setDialog("assign"); }}/>}
          {home && (
            <>
              <div className="pagehead">
                <h1>聆听</h1>
                <button className="textbutton explore-wall-link" onClick={() => change("explore-wall")}><Icon name="wall" size={15}/>封面探索</button>
              </div>
              <section
                className="hero"
                style={{ backgroundImage: "url(" + heroArt + ")" }}
                aria-label="夜航电台精选歌单"
              >
                <div className="hero-shade" />
                <div className="hero-content">
                  <div className="eyebrow">
                    <span className="mini-wave">
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                    原创选集 <b>／</b> VOL. 01
                  </div>
                  <h2>夜航电台</h2>
                  <div className="hero-sub">Night Signals</div>
                  <div className="hero-actions">
                    <button
                      className="primary"
                      disabled={!featured.length}
                      onClick={() => {
                        if (featured[0]) p.playTrack(featured[0], featured);
                      }}
                    >
                      <Icon name="play" size={16} />
                      播放选集
                    </button>
                    <button
                      className="hero-link"
                      onClick={() => change("demo")}
                    >
                      查看歌单 <Icon name="chevron" size={14} />
                    </button>
                  </div>
                </div>
                <span className="count-plate">
                  <Icon name="disc" size={14} />
                  {featured.length} 首 · 原创器乐
                </span>
              </section>
            </>
          )}
          {!home && !catalog && !wall && (
            <header className="collectionhead">
              {page === "demo" && !query ? (
                <img
                  className="collection-art"
                  src={heroArt}
                  alt="夜航电台封面"
                />
              ) : (
                <span className={"collection-icon " + (isProvider ? page : "")}>
                  <Icon
                    name={
                      query
                        ? "search"
                        : page === "favorites"
                          ? "heart"
                          : playlist
                            ? "playlist"
                            : isProvider
                              ? "note"
                              : "library"
                    }
                    size={31}
                  />
                </span>
              )}
              <div>
                <span className="grouptext">
                  {query
                    ? "曲库搜索"
                    : playlist || page === "demo"
                      ? "我的歌单"
                      : isProvider
                        ? "音乐来源"
                        : "资料库"}
                </span>
                <h1>{title}</h1>
                <p>
                  {searchRows.length}{" "}
                  {isProvider && !query ? "首已在本机曲库" : "首歌曲"}
                  {page === "demo" ? " · 拾频录音室" : ""}
                </p>
              </div>
              {query.trim() && <button className="textbutton" onClick={() => {
                const term = query.trim(); change("catalog"); setCatalogSeed(term);
              }}>去平台搜「{query.trim().slice(0, 18)}」<Icon name="chevron" size={14}/></button>}
              {(playlist || page === "favorites") && !query && (
                <button className="textbutton" onClick={() => setDialog("playlist-file-export")}>导出歌单</button>
              )}
              {playlist && (
                <ToolButton
                  name="more"
                  label="管理歌单"
                  onClick={() => setDialog("manage")}
                />
              )}
            </header>
          )}
          <MusicFolders visible={page === "local" && !query}/>
          {(page === "qq" || page === "netease") && !query && (
            <>
              {recoveryOnAccountPage && <div className="account-playback-error" role="status">
                <span>{p.error}</span>{recoveryActions}
              </div>}
              <AccountLibrary
                provider={page}
                playlists={p.playlists}
                onOpen={change}
              />
            </>
          )}
          {!catalog && !wall && (!isProvider || query || searchRows.length > 0 || selection) && (
            <>
              <div className="sectionhead">
                <div>
                  <h2>
                    {home
                      ? "我的曲库"
                      : query
                        ? "匹配的曲目"
                        : isProvider
                          ? "已添加到曲库"
                          : "曲目列表"}
                  </h2>
                  {home && <span className="counter">{rows.length}</span>}
                </div>
                {home ? (
                  <button
                    className="textbutton"
                    onClick={() => change("library")}
                  >
                    查看全部 <Icon name="chevron" size={14} />
                  </button>
                ) : (
                  <div className="list-tools">
                    {searchRows.length > 0 && !selection && (
                      <button className="textbutton" onClick={() => setSelection(new Set())}>多选</button>
                    )}
                    {searchRows.length > 0 && !selection && (
                      <button
                        className="quiet smallbtn"
                        onClick={() => p.playTrack(searchRows[0], searchRows)}
                      >
                        <Icon name="play" size={12} />
                        顺序播放
                      </button>
                    )}
                    <button
                      className="textbutton"
                      onClick={() => setDialog("add")}
                    >
                      <Icon name="add" size={15} />
                      添加
                    </button>
                  </div>
                )}
              </div>
              {query.trim() && (
                <label className="search-source-filter">来源
                  <select aria-label="筛选搜索来源" value={searchOrigin} onChange={(event) => setSearchOrigin(event.target.value)}>
                    <option value="all">全部来源</option>
                    {Object.entries(originLabel).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              )}
              {selection && (
                <div className="library-selection" role="group" aria-label="批量选择歌曲">
                  <strong aria-live="polite">已选 {selectedIds.length} 首</strong>
                  {selectionRows.length > 0 && <button className="textbutton" onClick={() =>
                    selectRows(selectionRows.map((track) => track.id), !allInViewSelected)
                  }>{allInViewSelected ? "取消选择这" : "全选这"} {selectionRows.length} 首</button>}
                  <button className="quiet smallbtn" disabled={!selectedIds.length} onClick={() => setDialog("batch-assign")}>
                    <Icon name="playlist" size={14} />加入歌单
                  </button>
                  <button className="textbutton" onClick={() => setSelection(null)}>取消多选</button>
                </div>
              )}
              {searchRows.length ? (
                <>
                  <div className="tracklist" role="table" aria-label="歌曲列表">
                    <div className="trackhead rowgrid" role="row">
                      <span>{selection ? "选择" : "#"}</span>
                      <span>歌曲 / 艺人</span>
                      <span className="albumcol">专辑</span>
                      <span>来源</span>
                      <span className="durcol">
                        <Icon name="clock" size={13} />
                      </span>
                      <span />
                    </div>
                    {searchRows
                      .slice(0, home ? 6 : visibleCount)
                      .map((t, i) => {
                        const active = p.current?.id === t.id;
                        return (
                          <div
                            className={
                              "trackrow rowgrid " + (active ? "current " : "") + (selection?.has(t.id) ? "is-selected" : "")
                            }
                            key={t.id}
                            role="row"
                          >
                            {selection ? (
                              <input className="track-check" type="checkbox" checked={selection.has(t.id)}
                                aria-label={`选择 ${t.title} · ${t.artist} · ${originLabel[t.origin]}`}
                                onChange={(event) => selectRows([t.id], event.target.checked)} />
                            ) : <button
                              className="indexbtn"
                              aria-label={"播放 " + t.title}
                              onClick={() =>
                                active
                                  ? p.togglePlayback()
                                  : p.playTrack(t, searchRows)
                              }
                            >
                              <span>
                                {active && p.status === "playing" ? (
                                  <Icon name="wave" size={15} />
                                ) : (
                                  String(i + 1).padStart(2, "0")
                                )}
                              </span>
                              <i>
                                <Icon
                                  name={
                                    active && p.status === "playing"
                                      ? "pause"
                                      : "play"
                                  }
                                  size={14}
                                />
                              </i>
                            </button>}
                            <button
                              className="songcell"
                              aria-pressed={selection ? selection.has(t.id) : undefined}
                              onClick={() =>
                                selection ? selectRows([t.id], !selection.has(t.id)) : active
                                  ? p.togglePlayback()
                                  : p.playTrack(t, searchRows)
                              }
                            >
                              <Cover track={t} />
                              <span>
                                <strong>{t.title}</strong>
                                <small>{t.artist}{t.folderMissing && " · 文件夹来源不可用"}</small>
                              </span>
                            </button>
                            <span className="albumcol albumname">
                              {t.album || "—"}
                            </span>
                            <span>
                              <i className={"source-pill " + t.origin}>
                                <b />
                                {originLabel[t.origin]}
                              </i>
                            </span>
                            <span className="durcol">
                              {t.duration ? time(t.duration) : "—"}
                            </span>
                            {selection ? <span /> : <ToolButton
                              name="more"
                              label={t.title + "的更多操作"}
                              onClick={() => listbutton(t)}
                            />}
                          </div>
                        );
                      })}
                  </div>
                  {!home && visibleCount < searchRows.length && (
                    <button
                      className="quiet load-tracks"
                      onClick={() => setVisibleCount((n) => n + 250)}
                    >
                      加载更多曲目（已显示 {visibleCount} / {searchRows.length}
                      ）
                    </button>
                  )}
                </>
              ) : (
                <div className="empty">
                  <Icon
                    name={
                      query ? "search" : page === "favorites" ? "heart" : "disc"
                    }
                    size={32}
                  />
                  <h3>
                    {query
                      ? "没有找到匹配的歌曲"
                      : page === "favorites"
                        ? "收藏还空着"
                        : "还没有歌曲"}
                  </h3>
                  <p>
                    {query
                      ? "换一个歌名或艺人试试。"
                      : page === "favorites"
                        ? "点播放栏的爱心，就能在这里找到它。"
                        : "从本机文件或平台分享链接添加音乐。"}
                  </p>
                  {!query && page !== "favorites" && (
                    <button
                      className="quiet"
                      onClick={() =>
                        page === "local" ? void importFiles() : setDialog("add")
                      }
                    >
                      添加音乐
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {isProvider && !query && bookmarks.some((b) => b.origin === page) && (
            <section className="bookmarks">
              <h3>平台歌单链接</h3>
              {bookmarks
                .filter((b) => b.origin === page)
                .map((b) => (
                  <div key={b.url}>
                    <button
                      className="textbutton"
                      onClick={() => {
                        p.pause();
                        window.desktop
                          ?.openProvider({ url: b.url })
                          .catch((e) => notify(cleanError(e)));
                      }}
                    >
                      <Icon name="link" />
                      {b.name}
                    </button>
                    <ToolButton
                      name="trash"
                      label="移除歌单链接"
                      onClick={() =>
                        setBookmarks((prev) =>
                          prev.filter((it) => it.url !== b.url),
                        )
                      }
                    />
                  </div>
                ))}
            </section>
          )}
        </main>
      </div>
      {showQueue && <div className="queue-host" inert={shelfVisible || undefined}><QueuePanel player={p} onClose={() => setQueuePanel(false)} onOpenWall={() => change("queue-wall")}/></div>}
      <footer className="playerbar" inert={shelfVisible || undefined}>
        <div className="playing-meta">
          <button
            className="cover-open"
            onClick={() => playing && setStage(true)}
            title="进入沉浸播放"
          >
            <Cover track={playing} size="medium" />
          </button>
          <span>
            <strong>{playing?.title || "尚未选择歌曲"}</strong>
            <small>
              {playing?.artist || "拾频"}
              {p.current &&
              p.actualOrigin &&
              (p.current.origin === "qq" || p.current.origin === "netease")
                ? " · " + originLabel[p.actualOrigin]
                : ""}
            </small>
            {p.current && audioDescription && <small className="audio-quality" title={audioDescription}>{audioDescription}</small>}
          </span>
          {playing && (
            <ToolButton
              name="heart"
              label={
                p.favorites.includes(playing.id) ? "取消收藏" : "收藏当前歌曲"
              }
              active={p.favorites.includes(playing.id)}
              onClick={() => p.toggleFavorite(playing.id)}
            />
          )}
        </div>
        <div className="transport">
          <div className="controls">
            <ToolButton
              name="shuffle"
              label="随机播放"
              active={p.order === "shuffle"}
              size={15}
              onClick={() =>
                p.setOrder(p.order === "shuffle" ? "sequence" : "shuffle")
              }
            />
            <ToolButton
              name="prev"
              label="上一首"
              onClick={p.previous}
              size={17}
            />
            <button
              className="mainplay"
              aria-label={p.status === "playing" ? "暂停" : "播放"}
              onClick={play}
              disabled={!playing}
            >
              <Icon
                name={p.status === "playing" ? "pause" : "play"}
                size={20}
              />
            </button>
            <ToolButton name="next" label="下一首" onClick={p.next} size={17} />
            <ToolButton
              name="repeat"
              label={orderLabel[p.order] + "，切换循环模式"}
              active={p.order === "repeat-one" || p.order === "repeat-all"}
              size={15}
              onClick={() => {
                const n =
                  p.order === "repeat-all"
                    ? "repeat-one"
                    : p.order === "repeat-one"
                      ? "sequence"
                      : "repeat-all";
                p.setOrder(n);
                notify(orderLabel[n]);
              }}
            />
          </div>
          <div className="progress">
            <time>{time(p.position)}</time>
            <input
              aria-label="播放进度"
              type="range"
              min={0}
              max={Math.max(p.duration || playing?.duration || 0, 1)}
              step=".1"
              value={p.position}
              disabled={!seekable}
              style={
                {
                  "--fill":
                    (100 * p.position) /
                      (p.duration || playing?.duration || 1) +
                    "%",
                } as React.CSSProperties
              }
              onChange={(e) => p.seek(Number(e.target.value))}
            />
            <time>{time(p.duration || playing?.duration)}</time>
          </div>
        </div>
        <div className="sidecontrols">
          <SleepTimer open={dialog === "sleep"} show={() => setDialog("sleep")} close={close} notify={notify}/>
          <button className="quality-control" aria-haspopup="dialog" onClick={() => setDialog("qq-quality")}>QQ 音质</button>
          <button className="quality-control fx-launch" aria-label="音效" aria-haspopup="dialog" onClick={() => setDialog("effects")}>音效</button>
          <ToolButton
            name={p.volume ? "vol" : "mute"}
            label={
              !appAudio ? "等待可播放的音频" : p.volume ? "静音" : "开启声音"
            }
            disabled={!appAudio}
            onClick={() => p.setVolume(p.volume ? 0 : 0.7)}
            size={17}
          />
          <input
            disabled={!appAudio}
            title={appAudio ? "音量" : "等待可播放的音频"}
            className="volslider"
            aria-label="音量"
            type="range"
            min="0"
            max="1"
            step=".01"
            value={p.volume}
            style={{ "--fill": p.volume * 100 + "%" } as React.CSSProperties}
            onChange={(e) => p.setVolume(Number(e.target.value))}
          />
          <i />
          <ToolButton
            name="queue"
            active={showQueue}
            label="播放队列"
            onClick={() => setQueuePanel(!showQueue)}
          />
          <ToolButton
            name="lyrics"
            label="歌词与沉浸播放"
            disabled={!playing}
            onClick={() => setStage(true)}
          />
        </div>
      </footer>
      {(message || (statusLine && !recoveryOnAccountPage)) && (!failedProvider || (!dialog && !confirm)) && (
        <div
          className={"notice " + (statusLine && !message ? "persistent" : "")}
          role="status"
        >
          {message || statusLine}
          {!message && recoveryActions}
          {!message &&
            p.providerStatus === "preview" &&
            p.previewConsentRequired && (
              <button onClick={p.listenPreview}>试听</button>
            )}
          {statusLine &&
            !message &&
            !failedProvider &&
            ((p.error && hasNextTrack) ||
              p.providerStatus === "preview" ||
              p.providerStatus === "unverified-end") && (
              <button onClick={p.next}>跳过</button>
            )}
        </div>
      )}
      {desktopLyricsOpen && <DesktopLyricsPublisher player={p} theme={theme} accent={coverAccent ? `rgb(${coverAccent.join(" ")})` : undefined} />}
      {stage && playing && (
        <Stage
          key={playing.id}
          p={p}
          shelfOpen={shelfVisible} onOpenShelf={openShelf}
          track={p.current || playing}
          theme={theme}
          desktopLyrics={window.desktop?.setDesktopLyricsOpen && <><button onClick={toggleDesktopLyrics} aria-pressed={desktopLyricsOpen}>桌面歌词</button>
            <DesktopLyricsSettingsButton show={() => setDialog("desktop-lyrics")}/></>}
          appearance={() => setDialog("theme")}
          effects={() => setDialog("effects")}
          onSceneSettingsChange={patch => updateTheme(t => ({ ...t, ...patch }))}
          onViewChange={visualStage => updateTheme(t => ({ ...t, visualStage }))}
          toggleTranslation={() => updateTheme(t => ({ ...t, translatedLyrics: !t.translatedLyrics }))}
          seekable={seekable}
          fullscreen={fullscreen}
          toggleFullscreen={document.fullscreenEnabled ? toggleFullscreen : undefined}
          close={() => setStage(false)}
          lyrics={() => lyrics(p.current || playing)}
          play={play}
        />
      )}
      {shelfOpen && <div className="shelf-host" data-immersive={stage} inert={!!dialog || !!confirm || undefined}
        onFocusCapture={e => { shelfFocus.current = e.target; }}>
        <PlaylistShelf collections={collections} actions={browseActions} motion={theme.motion} onClose={closeShelf}
          tucked={shelfTucked} onTuckedChange={setShelfTucked}/>
      </div>}
      {dialog === "add" && (
        <AddMusic
          player={p}
          onClose={close}
          onLocal={() => importFiles()}
          onTracks={onboard}
          onBookmark={(b) => {
            setBookmarks((prev) => [...prev.filter((x) => x.url !== b.url), b]);
            change(b.origin);
            notify("已保存平台歌单链接");
          }}
        />
      )}
      {dialog === "qq-quality" && (
        <Modal title="QQ 音乐音质" onClose={close}>
          <label>
            首选音质
            <select value={p.qqQualityPreference} aria-describedby="qq-quality-hint" onChange={(event) => {
              const value = event.currentTarget.value;
              if (isQQQualityPreference(value)) p.setQQQualityPreference(value);
            }}>
              <option value="auto">自动</option>
              <option value="320">优先 320 kbps</option>
              <option value="lossless">优先无损</option>
            </select>
          </label>
          <p className="quality-hint" id="qq-quality-hint">下次开始播放 QQ 音乐时生效。首选音质不可用时，尝试播放平台提供的其他音质。</p>
          {qqOnline && (
            <div className="quality-current" aria-live="polite">
              <strong>{p.current?.title}</strong>
              {p.requestedQQQuality && <p>本次首选 · {qqQualityLabel[p.requestedQQQuality]}</p>}
              {qqOutput ? <>
                <p>实际音质 · {qqOutput.format || "未报告"}</p>
                {qqOutput.verdict && <p>{qqOutput.verdict}</p>}
              </> : <p>歌曲开始播放后显示实际音质。</p>}
            </div>
          )}
        </Modal>
      )}
      {dialog === "desktop-lyrics" && <DesktopLyricsControls open={desktopLyricsOpen} toggle={toggleDesktopLyrics} close={close}/>}
      {dialog === "theme" && (
        <Preferences
          player={p}
          theme={theme}
          previewTrack={playing}
          coverStatus={cover.loading ? "loading" : cover.color ? "ready" : "unavailable"}
          onTheme={updateTheme}
          onClose={close}
          notify={notify}
        />
      )}
      {dialog === "verify" && <Verification onClose={close} />}
      {dialog === "effects" && <AudioEffectsPanel player={p} close={close}/>}
      {dialog === "track" && rowAction && (
        <Modal title={rowAction.title} onClose={close}>
          <div className="detail-head">
            <Cover track={rowAction} size="medium" />
            <div>
              <strong>{rowAction.artist}</strong>
              <small>
                {originLabel[rowAction.origin]}
                {rowAction.localFileId ? " · 关联本地录音" : ""}
              </small>
            </div>
          </div>
          <div className="menu-actions">
            <button
              onClick={() => {
                p.toggleFavorite(rowAction.id);
                close();
              }}
            >
              <Icon name="heart" />
              {p.favorites.includes(rowAction.id) ? "取消收藏" : "加入我的收藏"}
            </button>
            <button disabled={rowAction.id === currentId} onClick={() => {
              p.enqueueNext(rowAction);
              notify(currentId ? "已设为下一首" : "已加入待播队列");
              close();
            }}>
              <Icon name="next"/>下一首播放
            </button>
            <button
              onClick={() => {
                p.enqueue(rowAction);
                notify("已加入播放队列");
                close();
              }}
            >
              <Icon name="queue" />
              加入播放队列
            </button>
            <button onClick={() => setDialog("assign")}>
              <Icon name="playlist" />
              加入歌单
            </button>
            <button
              onClick={() => {
                lyrics(rowAction);
              }}
            >
              <Icon name="lyrics" />
              编辑 / 导入歌词
            </button>
            {(rowAction.origin === "qq" || rowAction.origin === "netease") && (
              <>
                <button onClick={() => void importFiles(rowAction)}>
                  <Icon name="folder" />
                  关联本机的同一录音
                </button>
                {rowAction.localFileId && (
                  <button
                    onClick={() => {
                      p.bindLocalFile(rowAction.id, null);
                      close();
                    }}
                  >
                    解除本地关联
                  </button>
                )}
              </>
            )}
            {playlist && !shelfVisible && (
              <>
                <button
                  disabled={playlist.trackIds[0] === rowAction.id}
                  onClick={() => {
                    p.reorderPlaylist(playlist.id, rowAction.id, -1);
                    close();
                  }}
                >
                  <Icon name="up" />
                  在歌单中上移
                </button>
                <button
                  disabled={playlist.trackIds.at(-1) === rowAction.id}
                  onClick={() => {
                    p.reorderPlaylist(playlist.id, rowAction.id, 1);
                    close();
                  }}
                >
                  <Icon name="down" />
                  在歌单中下移
                </button>
              </>
            )}
            {playlist && !shelfVisible && (
              <button
                onClick={() => {
                  p.removeFromPlaylist(playlist.id, [rowAction.id]);
                  close();
                }}
              >
                <Icon name="trash" />
                从此歌单移除
              </button>
            )}
            <button
              className="danger"
              onClick={() => {
                const t = rowAction;
                setDialog("");
                ask({
                  title: "从曲库移除？",
                  body:
                    "「" +
                    t.title +
                    "」将从曲库、队列和歌单中移除，磁盘文件会保留。",
                  action: () => p.removeTrack(t.id),
                });
              }}
            >
              <Icon name="trash" />
              从曲库移除
            </button>
          </div>
        </Modal>
      )}
      {(dialog === "batch-assign" || (dialog === "assign" && rowAction)) && (
        <PlaylistDestination playlists={p.playlists}
          count={dialog === "batch-assign" ? selectedIds.length : 1}
          onClose={close}
          onChoose={(id) => {
            const ids = dialog === "batch-assign" ? selectedIds : [rowAction!.id];
            if (dialog === "assign" && rowAction && !libraryById.has(rowAction.id)) p.addTracks([rowAction]);
            const added = p.addToPlaylist(id, ids);
            const title = p.playlists.find((item) => item.id === id)?.name;
            notify(added ? `已向「${title}」加入 ${added} 首歌曲` : "所选歌曲已在歌单中");
            if (dialog === "batch-assign") setSelection(null);
            close();
          }}
          onCreate={() => create(dialog === "batch-assign" ? selectedIds : [rowAction!.id])}
        />
      )}
      {(dialog === "playlist-file-import" || dialog === "playlist-file-export") &&
        <PlaylistFileDialog mode={dialog === "playlist-file-import" ? "import" : "export"} page={page} onClose={close}
          onFinish={(id, message) => { close(); change(id); notify(message); }}/> }
      {dialog === "name" && (
        <Modal
          title={nameMode === "rename" ? "重命名歌单" : "新建歌单"}
          onClose={close}
        >
          <form onSubmit={submitName}>
            <label>
              歌单名称
              <input
                data-autofocus
                maxLength={70}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="给歌单起个名字"
              />
            </label>
            <footer>
              <button type="button" className="quiet" onClick={close}>
                取消
              </button>
              <button className="primary" disabled={!name.trim()}>
                保存
              </button>
            </footer>
          </form>
        </Modal>
      )}
      {dialog === "manage" && playlist && (
        <Modal title="管理歌单" onClose={close}>
          <div className="menu-actions">
            <button
              onClick={() => {
                setNameMode("rename");
                setName(playlist.name);
                setDialog("name");
              }}
            >
              重命名歌单
            </button>
            <button
              className="danger"
              onClick={() => {
                setDialog("");
                ask({
                  title: "删除这张歌单？",
                  body: "「" + playlist.name + "」中的曲目仍保留在曲库。",
                  action: () => {
                    p.deletePlaylist(playlist.id);
                    change("library");
                  },
                });
              }}
            >
              删除歌单
            </button>
          </div>
        </Modal>
      )}
      {confirm && (
        <Modal title={confirm.title} onClose={close}>
          <p>{confirm.body}</p>
          <footer>
            <button className="quiet" onClick={close}>
              取消
            </button>
            <button
              className="primary"
              onClick={() => {
                confirm.action();
                close();
              }}
            >
              确认移除
            </button>
          </footer>
        </Modal>
      )}
      {dialog === "lyric-editor" && lyricSubject && <LyricsWorkspace key={"lyric-editor:" + lyricSubject.id}
        track={libraryById.get(lyricSubject.id) ?? lyricSubject} player={p} notify={notify} close={close}/>}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
