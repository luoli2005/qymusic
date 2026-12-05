import test from "node:test";
import assert from "node:assert/strict";
import { cinemaLyrics, currentLyric, lyricDelayMs, lyricPositionAt, lyricSeekPosition, parseLrc, platformLines } from "../../shared/lyrics.ts";
import { initialState, restore, serialize } from "./storage.ts";

test("timelines expand repeated timestamps and keep the intro unhighlighted", () => {
  const lines = parseLrc("[ar:Artist]\n[offset:150]\n[00:02.50][00:06.50]One [voice]\n[00:10:250]Two");
  assert.deepEqual(lines.map(l => [l.time, l.text]), [[2.35, "One [voice]"],[6.35,"One [voice]"],[10.1,"Two"]]);
  assert.equal(currentLyric(lines, 0), -1);
  assert.equal(currentLyric(lines, 6.35), 1);
  assert.equal(currentLyric(lines, 4), 0);
});

test("word highlights use extended LRC markers and translations match the original timestamps", () => {
  const lines = platformLines("[00:04.000]<00:04.000>First <00:04.750>line<00:05.00>\n[00:08]Second",
    "[00:04]译文\n[00:07]不匹配");
  assert.deepEqual(lines, [
    {time:4,text:"First line",words:[{time:4,text:"First "},{time:4.75,text:"line"}],translation:"译文"},
    {time:8,text:"Second"},
  ]);
});

test("coincident and empty markers do not create unusable rows", () => {
  const lines = parseLrc("[00:02]First\n[00:02]Second\n[00:03]\n[00:80]invalid");
  assert.deepEqual(lines,[{time:2,text:"First\nSecond"}]);
});

test("cinema cues show the next line before the first timestamp and no next line after the last", () => {
  const [first, second] = platformLines("[00:02]前两句\n[00:05]最后一句", "[00:02]First line");
  const lines = [first, second];
  assert.deepEqual(cinemaLyrics(lines, 1.99), { active: null, next: first });
  assert.deepEqual(cinemaLyrics(lines, 2), { active: first, next: second });
  assert.deepEqual(cinemaLyrics(lines, 9), { active: second, next: null });
  assert.deepEqual(cinemaLyrics([], 9), { active: null, next: null });
});

test("calibration adjusts lyric seeking after the LRC's own offset and cannot seek past the recording", () => {
  const [line] = parseLrc("[offset:200]\n[00:04.00]<00:04.00>First <00:04.60>word");
  assert.equal(lyricSeekPosition(line.time, 500, 8), 4.3);
  assert.equal(lyricSeekPosition(line.words[1].time, -500, 8), 3.9);
  assert.equal(lyricPositionAt(3.9, -500), line.words[1].time);
  assert.equal(lyricSeekPosition(0.2, -500, 8), 0);
  assert.equal(lyricSeekPosition(7.5, 500, 8), null);
  assert.equal(lyricSeekPosition(7.5, 500, 0), 8);
});

test("each recording retains its own lyric correction across a library reload", () => {
  const first = { id: "qq:1", artist: "A", title: "Song", origin: "qq", lyricDelayMs: -300 };
  const second = { id: "netease:1", artist: "A", title: "Song", origin: "netease" };
  const state = restore(serialize({ ...initialState(), library: [first, second], queue: [first, second], current: first }));
  assert.equal(lyricDelayMs(state.current.lyricDelayMs), -300);
  assert.equal(lyricDelayMs(state.queue[1].lyricDelayMs), 0);
  assert.equal(lyricDelayMs(Infinity), 0);
  assert.equal(lyricDelayMs(-60000), -5000);
});
