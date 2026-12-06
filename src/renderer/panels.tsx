import { TypographyControls } from "./lyric-typography/TypographyControls";
import { StageBackgroundSettings } from "./StageBackground";
import React, { useEffect, useId, useRef, useState } from "react";
import { Icon, ToolButton } from "./icons";
import {
  originLabel,
  time,
  type Theme,
} from "./content";
import { usePlayer, type Track } from "./player";
import { LyricCalibration } from "./LyricCalibration";
import { ThemePresets } from "./ThemePresets";
import { readTrackStage } from "../shared/stage";
import { sharedTrack } from "./player/platformTrack";

export type Player = ReturnType<typeof usePlayer>;
export type Provider = "netease" | "qq";
export type Shared = {
  provider: Provider;
  kind: "song" | "playlist";
  id: string;
  url: string;
  title?: string;
  artist?: string;
  artwork?: string;
  duration?: number;
  totalTracks?: number;
  tracks?: Shared[];
};
export type Bookmark = {
  url: string;
  id: string;
  name: string;
  origin: Provider;
};
export function Cover({
  track,
  size = "small",
}: {
  track?: Track | null;
  size?: "small" | "medium" | "large";
}) {
  const [failed, setFailed] = useState<string>();
  return (
    <span className={"cover " + size + " cover-" + (track?.origin || "demo")}>
      {track?.artwork && track.artwork !== failed ? (
        <img src={track.artwork} alt="" draggable="false" loading={size === "small" ? "lazy" : "eager"}
          referrerPolicy="no-referrer" onError={() => setFailed(track.artwork)}/>
      ) : (
        <Icon
          name={
            track?.origin === "qq"
              ? "note"
              : track?.origin === "netease"
                ? "disc"
                : "wave"
          }
          size={size === "large" ? 68 : 19}
        />
      )}
    </span>
  );
}
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const heading = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    const first = dialog?.querySelector<HTMLElement>(
      '[data-autofocus], input:not([type="file"]),button',
    );
    first?.focus();
    function keys(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
      if (e.key === "Tab" && dialog) {
        const nodes = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled):not([type=file]),select,textarea,[tabindex="0"]',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (!nodes.length) return;
        if (e.shiftKey && document.activeElement === nodes[0]) {
          e.preventDefault();
          nodes.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
          e.preventDefault();
          nodes[0].focus();
        }
      }
    }
    document.addEventListener("keydown", keys, true);
    return () => {
      document.removeEventListener("keydown", keys, true);
      before?.focus();
    };
  }, []);
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        className={"modal" + (wide ? " wide" : "")}
      >
        <header>
          <h2 id={heading}>{title}</h2>
          <ToolButton name="close" label="关闭" onClick={onClose} />
        </header>
        {children}
      </div>
    </div>
  );
}
export function AddMusic({
  onClose,
  onLocal,
  onTracks,
  onBookmark,
  player,
}: {
  onClose: () => void;
  onLocal: () => Promise<void>;
  onTracks: (
    tracks: Track[],
    name?: string,
    source?: Shared,
    removeMissing?: boolean,
  ) => void;
  player: Player;
  onBookmark: (item: Bookmark) => void;
}) {
  const [tab, T] = useState<"link" | "file">("link");
  const [removeMissing, allowRemoval] = useState(false);
  const [input, I] = useState(""),
    [data, D] = useState<Shared | null>(null),
    [title, A] = useState(""),
    [artist, B] = useState(""),
    [err, E] = useState(""),
    [busy, W] = useState(false);
  const previous =
    data?.kind === "playlist"
      ? player.playlists.find(
          (pl) =>
            pl.origin?.provider === data.provider && pl.origin?.id === data.id,
        )
      : null;
  const snapshot = (data?.tracks || []).map((t) => t.provider + ":" + t.id);
  const prior = previous?.origin?.sourceTrackIds || [];
  const missing = (previous?.trackIds || []).filter(
    (id) =>
      prior.includes(id) &&
      !snapshot.includes(id) &&
      !previous?.origin?.manualTrackIds?.includes(id),
  ).length;
  const added = snapshot.filter(
    (id) =>
      !previous?.trackIds.includes(id) &&
      !previous?.origin?.excludedTrackIds?.includes(id),
  ).length;
  const partial =
    data?.totalTracks !== undefined && snapshot.length < data.totalTracks;
  async function resolve() {
    if (!input.trim()) return;
    E("");
    W(true);
    try {
      if (!window.desktop) throw new Error("请在 Mac 客户端中添加平台链接");
      const item = (await window.desktop.parseShare(input.trim())) as Shared;
      D(item);
      A(item.title || "");
      B(item.artist || "");
    } catch (e) {
      E(cleanError(e));
    } finally {
      W(false);
    }
  }
  function save() {
    if (!data) return;
    if (data.kind === "playlist") {
      if (data.tracks?.length) {
        onTracks(
          data.tracks.map((s) => sharedTrack(s)),
          title || "导入的歌单",
          data,
          !!previous && !partial && removeMissing,
        );
      } else {
        onBookmark({
          url: data.url,
          id: data.id,
          name: title.trim() || originLabel[data.provider] + "歌单",
          origin: data.provider,
        });
      }
    } else {
      onTracks([sharedTrack(data, title, artist)]);
    }
    onClose();
  }
  return (
    <Modal title="添加音乐" onClose={onClose}>
      <div className="tabgroup">
        <button
          className={tab === "link" ? "selected" : ""}
          onClick={() => T("link")}
        >
          <Icon name="link" />
          平台链接
        </button>
        <button
          className={tab === "file" ? "selected" : ""}
          onClick={() => T("file")}
        >
          <Icon name="folder" />
          本地文件
        </button>
      </div>
      {tab === "file" ? (
        <div className="filedrop">
          <Icon name="folder" size={38} />
          <h3>导入本机音频</h3>
          <p>选择音乐文件，保存曲目信息和本机播放位置。</p>
          <button className="primary" onClick={onLocal}>
            选择音乐文件
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            data ? save() : void resolve();
          }}
        >
          <label>
            网易云音乐或 QQ 音乐分享链接
            <textarea
              data-autofocus
              rows={3}
              maxLength={6000}
              value={input}
              onChange={(e) => {
                I(e.target.value);
                D(null);
                E("");
              }}
              placeholder="粘贴歌曲或歌单的分享文本"
              disabled={busy}
            />
          </label>
          {data && (
            <>
              <div className="identified">
                <Icon name="check" size={15} />
                {originLabel[data.provider]} ·{" "}
                {data.kind === "song"
                  ? "单曲"
                  : data.tracks?.length
                    ? "公开页面列出 " +
                      data.tracks.length +
                      (data.totalTracks ? " / " + data.totalTracks : "") +
                      " 首"
                    : "歌单链接，可在平台页面查看"}
              </div>
              {previous && (
                <div className="import-review">
                  <strong>更新已有歌单「{previous.name}」</strong>
                  <p>
                    新增 {added} 首，{missing}{" "}
                    首上次收录的歌曲未出现在本次公开列表中。
                  </p>
                  {missing > 0 && !partial && (
                    <label>
                      <input
                        type="checkbox"
                        checked={removeMissing}
                        onChange={(e) => allowRemoval(e.target.checked)}
                      />
                      从本歌单移除本次缺少的原来源条目
                    </label>
                  )}
                </div>
              )}
              <label>
                {data.kind === "song" ? "歌曲名称" : "歌单名称"}
                <input
                  value={previous?.name || title}
                  readOnly={!!previous}
                  onChange={(e) => A(e.target.value)}
                  placeholder={
                    data.kind === "song" ? "填写这首歌的名字" : "给歌单命名"
                  }
                />
              </label>
              {data.kind === "song" && (
                <label>
                  艺人
                  <input
                    value={artist}
                    onChange={(e) => B(e.target.value)}
                    placeholder="可选"
                  />
                </label>
              )}
            </>
          )}
          {err && (
            <p role="alert" className="error-text">
              {err}
            </p>
          )}
          <footer>
            <button className="quiet" type="button" onClick={onClose}>
              取消
            </button>
            <button className="primary" disabled={!input.trim() || busy}>
              {busy
                ? "识别中…"
                : data
                  ? data.kind === "playlist" && !data.tracks?.length
                    ? "保存歌单链接"
                    : previous
                      ? "更新歌单"
                      : "添加至曲库"
                  : "识别链接"}
            </button>
          </footer>
        </form>
      )}
    </Modal>
  );
}
export function cleanError(err: unknown) {
  return String(err instanceof Error ? err.message : err)
    .replace(/^Error invoking remote method '[^']+':\s*/, "")
    .replace(/^Error:\s*/, "");
}
function Choice({
  a,
  v,
  set,
}: {
  a: readonly (readonly [string, string])[];
  v: string;
  set: (s: string) => void;
}) {
  return (
    <div className="choice">
      {a.map(([k, l]) => (
        <button
          type="button"
          key={k}
          className={k === v ? "selected" : ""}
          aria-pressed={k === v}
          onClick={() => set(k)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
export function Preferences({
  player,
  theme,
  previewTrack,
  coverStatus,
  onTheme,
  onClose,
  notify,
}: {
  player: Player;
  theme: Theme;
  previewTrack: Track | null;
  coverStatus: "loading" | "ready" | "unavailable";
  onTheme: (t: Theme) => void;
  onClose: () => void;
  notify: (v: string) => void;
}) {
  const set = <K extends keyof Theme>(k: K, v: Theme[K]) =>
    onTheme({ ...theme, [k]: v });
  const accentNames = { peach: "珊瑚", mint: "薄荷", violet: "丁香" };
  const manualName = accentNames[theme.accent];
  const previewLabel = !theme.followCover ? manualName : coverStatus === "ready" ? "当前封面取色"
    : coverStatus === "loading" ? "正在读取封面" : "未取得封面颜色，使用" + manualName;
  return (
    <Modal title="外观设置" onClose={onClose} wide>
      <div className="prefscroll">
        <div className="prefrow">
          <span>外观</span>
          <Choice
            a={[
              ["system", "跟随系统"],
              ["dark", "深色"],
              ["light", "浅色"],
            ]}
            v={theme.mode}
            set={(v) => set("mode", v as Theme["mode"])}
          />
        </div>
        <div className="prefrow">
          <span>强调色</span>
          <div className="accent-options">
            <button className="cover-color-option" aria-pressed={theme.followCover}
              onClick={() => set("followCover", !theme.followCover)}>跟随封面</button>
            <div className="swatches">
              {(["peach", "mint", "violet"] as const).map((s, i) => (
                <button
                  key={s}
                  aria-label={accentNames[s]}
                  aria-pressed={!theme.followCover && theme.accent === s}
                  style={{ background: ["#eea38c", "#8fd5bd", "#b8a4e8"][i] }}
                  onClick={() => onTheme({ ...theme, accent: s, followCover: false })}
                >
                  {!theme.followCover && theme.accent === s && <Icon name="check" size={15} />}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="accent-preview" aria-label="强调色预览">
          <Cover track={previewTrack} />
          <div><strong>{previewTrack?.title || "强调色预览"}</strong><small>{previewLabel}</small></div>
          <i aria-hidden="true" />
        </div>
        <div className="prefrow">
          <span>列表间距</span>
          <Choice
            a={[
              ["comfortable", "舒适"],
              ["compact", "紧凑"],
            ]}
            v={theme.density}
            set={(v) => set("density", v as Theme["density"])}
          />
        </div>
        <div className="prefrow">
          <span>界面字号</span>
          <Choice
            a={[
              ["normal", "标准"],
              ["large", "大"],
            ]}
            v={theme.fontSize}
            set={(v) => set("fontSize", v as Theme["fontSize"])}
          />
        </div>
        <div className="prefrow">
          <span>侧栏顺序</span>
          <Choice
            a={[
              ["library", "曲库优先"],
              ["playlists", "歌单优先"],
            ]}
            v={theme.sideOrder}
            set={(v) => set("sideOrder", v as Theme["sideOrder"])}
          />
        </div>
        <div className="prefrow">
          <span>沉浸布局</span>
          <Choice
            a={[
              ["side", "封面并排"],
              ["center", "居中歌词"],
              ["cinema", "影院歌词"],
            ]}
            v={theme.stage}
            set={(v) => set("stage", v as Theme["stage"])}
          />
        </div>
        <TypographyControls theme={theme} track={previewTrack} onChange={values => onTheme({...theme, ...values})}/>
        <div className="prefrow lyric-global-pref">
          <label htmlFor="global-lyric-delay">全局歌词校准</label>
          <LyricCalibration player={player}/>
        </div>
        <div className="prefrow">
          <span>译文显示范围</span>
          <Choice
            a={[["current", "仅当前句"], ["next", "当前和下句"], ["all", "全部歌词"]]}
            v={theme.translationScope}
            set={(v) => set("translationScope", v as Theme["translationScope"])}
          />
        </div>
        <div className="prefrow">
          <span>正在唱的词</span>
          <div className="lyric-ink-options">
            <button aria-pressed={theme.lyricHighlight === null}
              onClick={() => set("lyricHighlight", null)}>跟随舞台</button>
            <button aria-pressed={theme.lyricHighlight !== null}
              onClick={() => set("lyricHighlight", theme.lyricHighlight ?? "#ffbc86")}>自选颜色</button>
            <input aria-label="自选歌词高亮色" type="color" value={theme.lyricHighlight ?? "#ffbc86"}
              onChange={e => set("lyricHighlight", e.target.value)}/>
          </div>
        </div>
        <div className="prefrow">
          <span>当前词柔光</span>
          <button className={"switch " + (theme.lyricGlow ? "on" : "")} role="switch"
            aria-label="当前词柔光" aria-checked={theme.lyricGlow} onClick={() => set("lyricGlow", !theme.lyricGlow)}><i/></button>
        </div>
        <div className="prefrow">
          <span>歌词背景</span>
          <Choice
            a={[
              ["cover", "封面柔光"],
              ["paper", "暖纸"],
              ["night", "夜幕"],
            ]}
            v={theme.stagePalette}
            set={(v) => set("stagePalette", v as Theme["stagePalette"])}
          />
        </div>
        <div className="prefrow">
          <span>播放动效</span>
          <button
            className={"switch " + (theme.motion ? "on" : "")}
            role="switch"
            aria-label="播放动效"
            aria-checked={theme.motion}
            onClick={() => set("motion", !theme.motion)}
          >
            <i />
          </button>
        </div>
        {readTrackStage(previewTrack?.stageScene) && <p className="track-stage-pref-note">
          这首歌的舞台已固定。主题预设保存和应用全局外观。
        </p>}
        <StageBackgroundSettings settings={theme} cover={previewTrack?.artwork} onChange={patch => onTheme({...theme, ...patch})}/>
        <ThemePresets theme={theme} onTheme={onTheme} notify={notify}/>
      </div>
    </Modal>
  );
}
