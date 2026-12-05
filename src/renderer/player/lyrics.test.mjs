import test from "node:test";
import assert from "node:assert/strict";
import { showLineTranslation, cinemaLyrics, currentLyric, lyricInterlude, lyricDelayMs, lyricPositionAt, lyricSeekPosition, parseLrc, platformLines, secondsToNextLyric } from "../../shared/lyrics.ts";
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

test("QQ pairs suffix word clocks with the right line, preserves word spaces, translation and rests", () => {
  const lrc = '[00:01.23]Up we go\n[00:04]Again';
  const words = '[1236,1500]Up (1236,200)we (1736,300)go(2200,536)\n[4000,100]Again(4000,1000)';
  const lines = platformLines(lrc, '[00:01.23]出发', words, undefined, 'qrc');
  assert.deepEqual(lines, [{time:1.236,text:'Up we go',translation:'出发',
    words:[{time:1.236,endTime:1.436,text:'Up '},{time:1.736,endTime:2.036,text:'we '},{time:2.2,endTime:2.736,text:'go'}]},
    {time:4,text:'Again'}]);
  assert.equal(lyricSeekPosition(lines[0].time, 100, 10), 1.336);
  assert.equal(platformLines('', '[00:01.23]出发', words, undefined, 'qrc')[0].translation, '出发');
});

test("YRC uses the supplied word boundaries, keeps unmatched LRC and follows the appropriate translation", () => {
  const lrc = "[00:02]First line!\n[00:05]Stage credit\n[00:09]Again";
  const yrc = '[1770,1500](1770,500,0)First (2800,300,0)line\n[9200,600](9200,600,0)Again';
  const rows = platformLines(lrc, '[00:02]旧译\n[00:09]保留', yrc, '[00:01.77]对时译文');
  assert.deepEqual(rows[0], {time:1.77,text:'First line!',translation:'对时译文',
    words:[{time:1.77,endTime:2.27,text:'First '},{time:2.8,endTime:3.1,text:'line'}]});
  assert.deepEqual(rows[1], {time:5,text:'Stage credit'});
  assert.equal(rows[2].translation, '保留');
  assert.equal(platformLines('', undefined, yrc)[1].time, 9.2);
});

test("an invalid or ambiguous word transcript preserves the ordinary lyric timeline", () => {
  const original = '[00:02]Echo\n[00:03]Echo';
  for (const words of ['[2500,500](2500,500,0)Echo','[1900,100](1800,50,0)Echo',
    '[2000,500](2000,200,0)Other','[2000,100](2000,500,0)Echo']) {
    assert.deepEqual(platformLines(original, undefined, words), parseLrc(original));
  }
});

test("cinema cues show the next line before the first timestamp and no next line after the last", () => {
  const [first, second] = platformLines("[00:02]前两句\n[00:05]最后一句", "[00:02]First line");
  const lines = [first, second];
  assert.deepEqual(cinemaLyrics(lines, 1.99), { active: null, next: first });
  assert.deepEqual(cinemaLyrics(lines, 2), { active: first, next: second });
  assert.deepEqual(cinemaLyrics(lines, 9), { active: second, next: null });
  assert.deepEqual(cinemaLyrics([], 9), { active: null, next: null });
});

test("countdown uses a measured vocal gap and never invents a lyric row", () => {
  const rows = [{ time:6, text:'First', words:[{ time:6, endTime:7.25, text:'First' }] }, {time:14,text:'Next'}, {time:25,text:'Last'}];
  assert.equal(secondsToNextLyric(rows,-1,1.5),5);
  assert.equal(secondsToNextLyric(rows,0,7),null);
  assert.equal(secondsToNextLyric(rows,0,8.5),6);
  assert.equal(secondsToNextLyric(rows,0,14),null);
  assert.equal(secondsToNextLyric(rows,1,18),null);
  assert.equal(secondsToNextLyric(rows,2,30),null);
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

test("interlude markers follow the measured end of the previous word and restart after seeking", () => {
  const rows = [
    {time: 3, text: 'A', words: [{time: 4.1, endTime: 4.797, text: 'A'}]},
    {time: 16.661, text: 'B'},
  ];
  assert.equal(lyricInterlude(rows,0,4.796),null);
  assert.deepEqual(lyricInterlude(rows,0,4.797),{intro:false, seconds:12, progress:0});
  const atHalf = lyricInterlude(rows,0,10.729);
  assert.equal(atHalf.seconds,6);
  assert.ok(Math.abs(atHalf.progress-0.5)<1e-9);
  assert.equal(lyricInterlude(rows,0,16.661),null);
  assert.equal(lyricInterlude(rows,0,5).seconds,12);
});

test("translation scope follows the singing line, next cue and the instrumental gap", () => {
  const visible = (scope, current, gap = false) =>
    [0, 1, 2, 3].filter(index => showLineTranslation(scope, index, current, gap));
  assert.deepEqual(visible("all", -1, true), [0, 1, 2, 3]);
  assert.deepEqual(visible("current", -1, true), []);
  assert.deepEqual(visible("next", -1, true), [0]);
  assert.deepEqual(visible("current", 1), [1]);
  assert.deepEqual(visible("next", 1), [1, 2]);
  assert.deepEqual(visible("next", 2, true), [3]);
  assert.deepEqual(visible("current", 2, true), []);
  assert.deepEqual(visible("next", 3), [3]);
});
