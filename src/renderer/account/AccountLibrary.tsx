import { useEffect, useSyncExternalStore } from "react";
import type { MusicProvider } from "../../shared/desktop";
import { Icon } from "../icons";
import { getPlayer } from "../player";
import type { Playlist } from "../../shared/media";
import { AccountSync, type AccountRow } from "./sync";
import "./account.css";

const accounts = new Map<MusicProvider, AccountSync>();

function forProvider(provider: MusicProvider) {
  let sync = accounts.get(provider);
  if (!sync) {
    sync = new AccountSync(provider, window.desktop, getPlayer());
    accounts.set(provider, sync);
    window.desktop?.onProviderReturn((source, reason) => {
      if (source === provider) accounts.get(provider)?.returned(reason);
    });
  }
  return sync;
}

const kinds = {
  liked: "我喜欢",
  created: "自建歌单",
  collected: "收藏歌单",
  unknown: "其他歌单",
};
function rowStatus(row: AccountRow, localCount?: number) {
  const count = row.trackCount === undefined ? "" : " / " + row.trackCount;
  switch (row.progress) {
    case "pending":
      return "等待同步";
    case "reading":
      return "正在读取…";
    case "saved":
      return row.received + " 首 · 已同步";
    case "partial":
      if (localCount !== undefined && localCount !== row.received)
        return `本机 ${localCount} 首 · 本次核对 ${row.received}${count} 首`;
      return row.received + count + " 首 · 部分同步";
    case "failed":
      return "未能同步";
  }
}

export function AccountLibrary({
  provider,
  playlists,
  onOpen,
}: {
  provider: MusicProvider;
  playlists: Playlist[];
  onOpen: (id: string) => void;
}) {
  const sync = forProvider(provider);
  const state = useSyncExternalStore(sync.subscribe, sync.snapshot);
  useEffect(() => {
    sync.visit();
  }, [sync]);
  const saved = playlists.filter(
    (list) => list.origin?.provider === provider && list.origin.accountSyncedAt,
  );
  const localLists = new Map(saved.map((list) => [list.origin!.id, list]));
  const completed = state.rows.filter((r) =>
    ["saved", "partial", "failed"].includes(r.progress),
  ).length;
  const savedCount = state.rows.filter((r) => r.progress === "saved").length;
  const partial = state.rows.filter((r) => r.progress === "partial").length;
  const failed = state.rows.filter((r) => r.progress === "failed").length;
  const busy = ["idle", "checking", "login", "importing", "stopping"].includes(
    state.phase,
  );
  const needsLogin =
    state.phase === "signed-out" || state.phase === "unavailable";
  const status =
    state.phase === "importing"
      ? "正在同步歌单 " + completed + " / " + state.rows.length
      : state.phase === "ready"
        ? state.rows.length
          ? [
              savedCount + " 张已同步",
              partial ? partial + " 张部分同步" : "",
              failed ? failed + " 张读取失败" : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : state.catalogueComplete
            ? "账号里还没有歌单"
            : "平台尚未返回歌单"
        : state.phase === "signed-out"
          ? "登录后即可同步喜欢、自建和收藏的歌单。"
          : state.message;
  return (
    <section className="account-library" aria-label="账号歌单">
      <div className="account-heading">
        <div>
          <h2>账号歌单</h2>
          <p role="status">
            {state.account && <strong>{state.account} · </strong>}
            {status || "正在检测登录状态…"}
          </p>
        </div>
        <div className="account-actions">
          {needsLogin && (
            <button className="primary" onClick={() => void sync.login()}>
              <Icon name="import" size={15} />
              登录并同步歌单
            </button>
          )}
          {busy ? (
            <button
              className="textbutton"
              disabled={state.phase === "stopping"}
              onClick={() => void sync.stop()}
            >
              停止
            </button>
          ) : (
            <button
              className={needsLogin ? "textbutton" : "quiet"}
              onClick={() => void sync.refresh()}
            >
              {needsLogin ? "重新检测" : "重新同步"}
            </button>
          )}
        </div>
      </div>
      {state.phase === "ready" &&
        (!state.catalogueComplete || state.message) && (
          <p className="account-note">
            {state.message || "平台仅返回部分歌单。可稍后重新同步。"}
          </p>
        )}
      {state.phase === "signed-out" && state.message.includes("失效") && (
        <p className="account-note">{state.message}</p>
      )}
      {Object.entries(kinds).map(([kind, label]) => {
        const rows = state.rows.filter((row) => row.kind === kind);
        if (!rows.length) return null;
        return (
          <div className="account-group" key={kind}>
            <h3>
              {label} <span>{rows.length}</span>
            </h3>
            <div className="account-grid">
              {rows.map((row) => {
                const local = localLists.get(row.id);
                return (
                  <button
                    className="account-list"
                    key={row.id}
                    disabled={!local}
                    onClick={() => local && onOpen(local.id)}
                    aria-label={(local ? "打开歌单 " : "歌单 ") + row.title}
                  >
                    <span className={"account-cover " + provider}>
                      <Icon
                        name={kind === "liked" ? "heart" : "playlist"}
                        size={20}
                      />
                    </span>
                    <span className="account-list-label">
                      <strong>{row.title}</strong>
                      <small>{rowStatus(row, local?.trackIds.length)}</small>
                      {row.detail && (
                        <small className="account-detail">{row.detail}</small>
                      )}
                    </span>
                    {local && <Icon name="chevron" size={13} />}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {!state.rows.length && saved.length > 0 && (
        <div className="account-group">
          <h3>
            本机已同步 <span>{saved.length}</span>
          </h3>
          <div className="account-grid">
            {saved.map((list) => (
              <button
                className="account-list"
                key={list.id}
                onClick={() => onOpen(list.id)}
              >
                <span className={"account-cover " + provider}>
                  <Icon name="playlist" size={20} />
                </span>
                <span className="account-list-label">
                  <strong>{list.name}</strong>
                  <small>{list.trackIds.length} 首 · 本地记录</small>
                </span>
                <Icon name="chevron" size={13} />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
