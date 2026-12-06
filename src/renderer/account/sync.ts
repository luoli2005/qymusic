import type {
  AccountPlaylist,
  MusicProvider,
  PlaylistSyncResult,
} from "../../shared/desktop.d.ts";
import type { PlayerController } from "../player/controller.ts";
import { sharedTrack } from "../player/platformTrack.ts";

type Bridge = Pick<
  NonNullable<Window["desktop"]>,
  | "openProviderLogin"
  | "finishProviderLogin"
  | "syncLibrary"
  | "syncPlaylist"
  | "cancelLibrarySync"
>;
type Library = Pick<PlayerController, "getSnapshot" | "syncImportedPlaylist">;
type Phase =
  | "idle"
  | "checking"
  | "signed-out"
  | "login"
  | "importing"
  | "ready"
  | "unavailable"
  | "stopping"
  | "stopped";
export type AccountRow = AccountPlaylist & {
  progress: "pending" | "reading" | "saved" | "partial" | "failed";
  received?: number;
  detail?: string;
};
interface Snapshot {
  phase: Phase;
  account?: string;
  message: string;
  rows: AccountRow[];
  catalogueComplete: boolean;
}

const initial: Snapshot = {
  phase: "idle",
  message: "",
  rows: [],
  catalogueComplete: false,
};

export class AccountSync {
  private provider: MusicProvider;
  private api?: Bridge;
  private library: Library;
  private state: Snapshot = initial;
  private listeners = new Set<() => void>();
  private generation = 0;
  private active?: Promise<void>;
  private lastChecked = 0;
  private loginUntil = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private loginInterval: number;

  constructor(
    provider: MusicProvider,
    api: Bridge | undefined,
    library: Library,
    loginInterval = 9000,
  ) {
    this.provider = provider;
    this.api = api;
    this.library = library;
    this.loginInterval = loginInterval;
  }

  snapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private update(fields: Partial<Snapshot>) {
    this.state = { ...this.state, ...fields };
    this.listeners.forEach((fn) => fn());
  }

  private endPolling() {
    this.loginUntil = 0;
    clearTimeout(this.timer);
  }

  visit = () => {
    if (
      this.state.phase === "idle" ||
      (this.state.phase !== "stopped" && Date.now() - this.lastChecked > 300000)
    ) {
      void this.refresh();
    }
  };

  returned = async (reason: "focus" | "closed" = "focus") => {
    if (!this.loginUntil) return;
    if (reason === "closed") {
      const generation = this.generation;
      this.endPolling();
      // An in-flight guest check may have started just before the user finished signing in.
      if (this.active) {
        await this.active;
        if (generation !== this.generation || this.state.phase === "ready") return;
      }
    }
    await this.refresh();
  };

  login = async () => {
    if (this.active || this.loginUntil) return;
    if (!this.api) return this.refresh();
    const generation = this.generation;
    this.loginUntil = Date.now() + 600000;
    this.update({
      ...initial,
      phase: "login",
      message: "请在平台窗口完成登录。拾频会自动读取你的歌单。",
    });
    try {
      if (!(await this.api.openProviderLogin(this.provider))) throw Error();
    } catch {
      if (generation !== this.generation || !this.loginUntil) return;
      this.endPolling();
      this.update({
        phase: "unavailable",
        message: "登录窗口未能打开，请重试。",
      });
      return;
    }
    if (generation === this.generation && this.loginUntil) await this.refresh();
  };

  stop = async () => {
    const wasLoggingIn = !!this.loginUntil;
    this.endPolling();
    const generation = ++this.generation;
    this.update({ phase: "stopping", message: "正在停止同步…" });
    // Wait for the previous reader to close before allowing another run on this partition.
    const stopping = Promise.allSettled([
      this.api?.cancelLibrarySync(this.provider),
      wasLoggingIn && this.api?.finishProviderLogin(this.provider),
      this.active,
    ]).then(() => {});
    this.active = stopping;
    await stopping;
    if (generation === this.generation) {
      this.active = undefined;
      this.update({
        phase: "stopped",
        rows: this.state.rows.filter(
          (row) => row.progress !== "pending" && row.progress !== "reading",
        ),
        message: "已停止。已经同步的歌单可继续打开。",
      });
    }
  };

  refresh = (): Promise<void> => {
    if (this.active) return this.active;
    clearTimeout(this.timer);
    const generation = this.generation;
    const task = this.read(generation)
      .catch(() => {
        if (generation === this.generation) {
          this.failedCheck("未能读取平台歌单，请检查网络后重试。");
        }
      })
      .finally(() => {
        if (generation !== this.generation) return;
        this.active = undefined;
        if (!this.loginUntil) return;
        if (Date.now() >= this.loginUntil) {
          this.endPolling();
          this.update({
            phase: "signed-out",
            message: "等待登录超时。已完成登录可点「重新检测」。",
          });
        } else {
          this.timer = setTimeout(
            () => void this.refresh(),
            this.loginInterval,
          );
        }
      });
    this.active = task;
    return task;
  };

  private failedCheck(message: string, signedOut = false) {
    if (this.loginUntil) {
      this.update({
        phase: "login",
        message: signedOut
          ? "正在等待平台确认登录，完成后会自动同步。"
          : message,
      });
    } else {
      this.update({
        ...initial,
        phase: signedOut ? "signed-out" : "unavailable",
        message,
      });
    }
  }

  private async read(generation: number) {
    const api = this.api;
    if (!api) {
      this.update({
        ...initial,
        phase: "unavailable",
        message: "请在拾频 Mac 客户端中同步账号歌单。",
      });
      return;
    }
    if (!this.loginUntil)
      this.update({
        ...initial,
        phase: "checking",
        message: "正在读取账号的歌单目录…",
      });
    const catalog = await api.syncLibrary(this.provider);
    if (generation !== this.generation) return;
    this.lastChecked = Date.now();
    if (catalog.status !== "ready") {
      this.failedCheck(
        catalog.message || "未能读取账号歌单。",
        catalog.status === "login-required",
      );
      return;
    }
    const wasLoggingIn = !!this.loginUntil;
    this.endPolling();
    const entries = [
      ...new Map(
        catalog.playlists
          .filter((list) => list.provider === this.provider)
          .map((list) => [list.id, list]),
      ).values(),
    ];
    this.update({
      phase: "importing",
      account: catalog.account?.name,
      catalogueComplete: catalog.complete,
      message: catalog.message || "",
      rows: entries.map((entry) => ({ ...entry, progress: "pending" })),
    });
    if (wasLoggingIn)
      await api.finishProviderLogin(this.provider).catch(() => false);

    for (const entry of entries) {
      if (generation !== this.generation) return;
      this.setRow(entry.id, { progress: "reading" });
      try {
        const result = await api.syncPlaylist(entry);
        if (generation !== this.generation) return;
        if (result.status === "login-required") {
          this.failedCheck(
            "平台登录已失效。请重新登录，已同步的歌单保存在本机。",
            true,
          );
          return;
        }
        this.save(entry, result);
      } catch {
        if (generation !== this.generation) return;
        this.setRow(entry.id, {
          progress: "failed",
          detail: "读取失败，可重新同步。",
        });
      }
    }
    if (generation === this.generation) this.update({ phase: "ready" });
  }

  private save(entry: AccountPlaylist, result: PlaylistSyncResult) {
    const tracks = [
      ...new Map(
        result.tracks
          .filter((track) => track.provider === this.provider)
          .map((song) => [song.id, sharedTrack(song)]),
      ).values(),
    ];
    const total = result.totalTracks ?? entry.trackCount;
    const partial =
      !result.complete || (total !== undefined && total > tracks.length);
    if (result.status !== "ready" || (!tracks.length && partial)) {
      this.setRow(entry.id, {
        progress: "failed",
        detail: result.message || "平台未返回可同步的曲目。",
      });
      return;
    }
    const previous = this.library
      .getSnapshot()
      .playlists.find(
        (p) => p.origin?.provider === this.provider && p.origin.id === entry.id,
      );
    this.library.syncImportedPlaylist(
      {
        provider: this.provider,
        id: entry.id,
        url: entry.url,
        totalTracks: total,
        partial,
        accountSyncedAt: Date.now(),
        sourceTitle: entry.title,
      },
      entry.title,
      tracks,
      !!previous?.origin?.accountSyncedAt,
    );
    this.setRow(entry.id, {
      progress: partial ? "partial" : "saved",
      received: tracks.length,
      trackCount: total,
      detail: partial ? result.message || "平台只返回了部分曲目。" : undefined,
    });
  }

  private setRow(id: string, patch: Partial<AccountRow>) {
    this.update({
      rows: this.state.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  }
}
