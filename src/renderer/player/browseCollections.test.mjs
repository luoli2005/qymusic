import assert from "node:assert/strict";
import test from "node:test";
import { browseCollections } from "../collection-views/model.ts";

test("artwork, playlist membership and source labels follow recording identity and playlist order", () => {
  const song = { title: "同名曲", artist: "同名艺人" };
  const demo = { ...song, id: "demo:first", origin: "demo", artwork: "art/demo.jpg" };
  const qq = { ...song, id: "qq:A", origin: "qq" };
  const netease = { ...song, id: "netease:1", origin: "netease", artwork: "https://example.org/a.jpg" };
  const missing = { ...song, id: "local:offline", origin: "local", folderMissing: true };
  const file = { ...song, id: "local:b", origin: "local" };
  const library = [demo, missing, netease, qq, file];
  const playlists = [
    { id: "local-list", name: "两个人的歌单", trackIds: [qq.id, "nonexistent", netease.id, missing.id] },
    { id: "qq-list", name: "两个人的歌单", trackIds: [], origin: { provider: "qq", id: "123" } },
  ];
  const rows = browseCollections(library, new Map(library.map(t => [t.id, t])), playlists, [qq.id, demo.id], [demo]);
  assert.deepEqual(rows.map(row => row.id), ["demo", "favorites", "local-list", "qq-list", "local"]);
  assert.deepEqual(rows[1].tracks, [demo, qq]);
  assert.deepEqual(rows[2].tracks, [qq, netease, missing]);
  assert.equal(rows[2].artwork, netease.artwork);
  assert.equal(rows[2].subtitle, "本机歌单");
  assert.equal(rows[3].subtitle, "QQ 音乐");
  assert.deepEqual(rows[3].tracks, []);
  assert.deepEqual(rows[4].tracks, [file]);
});
