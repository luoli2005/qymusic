import assert from "node:assert/strict";
import test from "node:test";
import { AccountSync } from "../account/sync.ts";
import { PlayerController } from "./controller.ts";

function catalog(provider, ids = ["1"]) {
  return {
    status: "ready",
    complete: true,
    account: { name: "听众" },
    playlists: ids.map((id) => ({
      id,
      kind: "created",
      title: provider + id,
      provider,
      url: "https://example.invalid/playlist/" + id,
    })),
  };
}
function songs(provider, ids, complete = true) {
  return {
    status: "ready",
    complete,
    tracks: ids.map((id) => ({
      kind: "song",
      provider,
      id,
      title: "曲目" + id,
      url: "https://example.invalid/song/" + id,
    })),
  };
}
function memoryPlayer() {
  let json;
  const storage = {
    read: () => json,
    write: (val) => {
      json = val;
    },
  };
  return {
    player: new PlayerController({ storage }),
    reopen: () => new PlayerController({ storage }),
  };
}
const loggedOut = { status: "login-required", complete: false, playlists: [] };
const bridge = {
  openProviderLogin: async () => true,
  finishProviderLogin: async () => true,
  cancelLibrarySync: async () => true,
  syncLibrary: async (p) => catalog(p),
  syncPlaylist: async (list) => songs(list.provider, ["01", "02"]),
};

test("a completed provider sign-in automatically syncs songs to persistent playlists once", async () => {
  const { player, reopen } = memoryPlayer();
  let logged = false,
    finish = 0,
    detail = 0;
  const sync = new AccountSync(
    "qq",
    {
      ...bridge,
      syncLibrary: async (p) => (logged ? catalog(p) : loggedOut),
      finishProviderLogin: async () => {
        finish++;
        return true;
      },
      syncPlaylist: async (item) => {
        detail++;
        return songs(item.provider, ["01", "02"]);
      },
    },
    player,
    10,
  );
  await sync.refresh();
  assert.equal(sync.snapshot().phase, "signed-out");
  await sync.login();
  assert.equal(sync.snapshot().phase, "login");
  logged = true;
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error("login poll timed out")),
      2000,
    );
    const unsub = sync.subscribe(() => {
      if (sync.snapshot().phase === "ready") {
        clearTimeout(timeout);
        unsub();
        resolve();
      }
    });
  });
  sync.returned();
  sync.visit();
  assert.equal(finish, 1);
  assert.equal(detail, 1);
  const saved = reopen().getSnapshot();
  assert.deepEqual(saved.playlists[0].trackIds, ["qq:01", "qq:02"]);
  assert.ok(saved.playlists[0].origin.accountSyncedAt);
  assert.equal(saved.library[0].platformId, "01");
});

test("refresh after partial results, local edits and renaming handles unknown totals safely", async () => {
  const { player, reopen } = memoryPlayer();
  const info = catalog("netease");
  let response = songs("netease", ["1", "2", "3"]);
  const api = {
    ...bridge,
    syncLibrary: async () => info,
    syncPlaylist: async () => response,
  };
  const sync = new AccountSync("netease", api, player);
  await sync.refresh();
  const { id } = player.getSnapshot().playlists[0];
  player.addTracks([
    { id: "local", origin: "local", artist: "Art", title: "Manual" },
  ]);
  player.addToPlaylist(id, ["local"]);
  player.removeFromPlaylist(id, ["netease:1"]);
  response = songs("netease", ["4"], false);
  await sync.refresh();
  assert.equal(sync.snapshot().rows[0].progress, "partial");
  assert.deepEqual(player.getSnapshot().playlists[0].trackIds, [
    "netease:2",
    "netease:3",
    "local",
    "netease:4",
  ]);
  const reopened = reopen();
  assert.equal(reopened.getSnapshot().playlists[0].origin.partial, true);
  const next = new AccountSync("netease", api, reopened);
  response = songs("netease", ["1", "3"]);
  info.playlists[0].title = "最新的歌单名";
  await next.refresh();
  assert.equal(reopened.getSnapshot().playlists[0].name, "最新的歌单名");
  assert.deepEqual(reopened.getSnapshot().playlists[0].trackIds, [
    "netease:3",
    "local",
  ]);
  reopened.renamePlaylist(id, "我的标题");
  response = songs("netease", []);
  await next.refresh();
  assert.deepEqual(reopened.getSnapshot().playlists[0].trackIds, ["local"]);
  assert.equal(reopened.getSnapshot().playlists[0].name, "我的标题");
});

test("cancellation ignores a late reply, other platform syncs independently, retry is idempotent", async () => {
  const { player } = memoryPlayer();
  let release;
  const waiting = new Promise((r) => {
    release = r;
  });
  let started;
  const began = new Promise((r) => {
    started = r;
  });
  const sync = new AccountSync(
    "qq",
    {
      ...bridge,
      syncPlaylist: async () => {
        started();
        return waiting;
      },
    },
    player,
  );
  const other = new AccountSync("netease", bridge, player);
  const first = sync.refresh();
  assert.equal(first, sync.refresh());
  await began;
  const stopping = sync.stop();
  await other.refresh();
  release(songs("qq", ["1"]));
  await stopping;
  assert.equal(sync.snapshot().phase, "stopped");
  assert.equal(player.getSnapshot().playlists.length, 1);
  await sync.refresh();
  await sync.refresh();
  assert.equal(player.getSnapshot().playlists.length, 2);
});

test("one inaccessible or partial-empty list does not create an empty playlist or block later lists", async () => {
  const { player } = memoryPlayer();
  const sync = new AccountSync(
    "qq",
    {
      ...bridge,
      syncLibrary: async (p) => catalog(p, ["1", "2", "3", "4"]),
      syncPlaylist: async (list) => {
        if (list.id === "1") throw Error("offline");
        if (list.id === "2") return songs("qq", [], false);
        return songs("qq", list.id === "3" ? [] : ["3"]);
      },
    },
    player,
  );
  await sync.refresh();
  assert.deepEqual(
    sync.snapshot().rows.map((r) => r.progress),
    ["failed", "failed", "saved", "saved"],
  );
  assert.equal(player.getSnapshot().playlists.length, 2);
});

test("closing the sign-in window checks the final session and stops guest polling", async () => {
  let checks = 0;
  const sync = new AccountSync("qq", {
    ...bridge, syncLibrary: async () => { checks++; return loggedOut; }
  }, memoryPlayer().player, 10);
  await sync.login();
  await sync.returned("closed");
  assert.equal(sync.snapshot().phase, "signed-out");
  assert.equal(checks, 2);
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(checks, 2);
});

test("a complete account list restores the missing tracks to their original positions", async () => {
  const { player } = memoryPlayer();
  let detail = songs("qq", ["2", "4"], false);
  const sync = new AccountSync("qq", { ...bridge, syncPlaylist: async () => detail }, player);
  await sync.refresh();
  detail = songs("qq", ["1", "2", "3", "4"]);
  await sync.refresh();
  assert.deepEqual(player.getSnapshot().playlists[0].trackIds, ["qq:1", "qq:2", "qq:3", "qq:4"]);
  const id = player.getSnapshot().playlists[0].id;
  player.reorderPlaylist(id, "qq:4", -1);
  await sync.refresh();
  assert.deepEqual(player.getSnapshot().playlists[0].trackIds, ["qq:1", "qq:2", "qq:4", "qq:3"]);
});
