import test from 'node:test';
import assert from 'node:assert/strict';
import { lyricLightCues, visibleCueRange, dialLineProgress } from './lyricMotion.ts';
import { readTrackStage } from '../../shared/stage.ts';
import { lyricStyles, readLyricRotation, styleForRecording } from '../../shared/lyricStyles.ts';
import { typeRows } from './typeLayout.ts';

const sheet = [
  {time: 2, text: 'First note', words: [{time: 2, endTime: 2.4, text: 'First '}, {time: 2.4, endTime: 3.2, text: 'note'}]},
  {time: 9, text: 'A line without word timing'},
  {time: 13, text: 'Final line'},
];
test('word and line light cues are stable at the same media position after a seek', () => {
  const cues = lyricLightCues(sheet);
  assert.deepEqual(cues.map(cue => [cue.time,cue.lineStart]), [[2,true],[2.4,false],[9,true],[13,true]]);
  const at = position => cues.slice(...visibleCueRange(cues,position));
  assert.deepEqual(at(8.6), [cues[2]]);
  assert.deepEqual(at(6), []);
  assert.deepEqual(at(2.8), cues.slice(0,2));
  assert.deepEqual(at(8.6), [cues[2]]);
  assert.equal(dialLineProgress(sheet, 1), 0);
  assert.ok(Math.abs(dialLineProgress(sheet, 2.6) - .5) < 1e-9);
  assert.equal(dialLineProgress(sheet, 5), 1);
  assert.equal(dialLineProgress(sheet, 11), .5);
  assert.equal(dialLineProgress(sheet, 40), 0);
});

test('rapid syllables coalesce only for particles; the next line remains a distinct cue', () => {
  const cues = lyricLightCues([{time: 0, text: 'one', words: [
    {time: 0, endTime: .1, text:'o'}, {time:.1,endTime:.15,text:'n'}, {time:.15,endTime:.2,text:'e'}
  ]}, {time:.2,text:'two'}]);
  assert.deepEqual(cues.map(c=>c.time), [0,.2]);
  const pin = {visualStage:'lyric-motion', sceneDensity:60, sceneIntensity:65};
  assert.deepEqual(readTrackStage({...pin,lyricMotionStyle:'dialogue'}), {...pin,lyricMotionStyle:'dialogue'});
  assert.deepEqual(readTrackStage({...pin,lyricMotionStyle:'unknown'}), pin);
});

test('typesetting keeps contractions, punctuation, original timings and unmarked text intact', () => {
  const parts = ['I', '’', 've ', 'seen ', '月', '光', '。', ' Stay ', 'here', '!'];
  const words = parts.map((text, i) => ({text, time:i * .3, endTime:(i + 1) * .3}));
  const line = {text: parts.join(''), time:0, words};
  for (const style of ['tilt','steps']) {
    const rows = typeRows(line, style);
    assert.ok(rows.length >= 2);
    assert.deepEqual(rows.flatMap(row => row.pieces.map(piece => piece.word)), words);
    const printed = rows.map(row => row.pieces.map(piece => piece.text).join(''));
    assert.equal(printed.join(''), line.text);
    assert.ok(printed.every(row => row.trim() && !/^[。!’]/u.test(row.trimStart())));
    assert.ok(printed[0].startsWith('I’ve'));
    const untimed = typeRows({text:'月光。 Only an untimed line 👩🏽‍🎤.', time:2}, style).flatMap(r => r.pieces);
    assert.ok(untimed.every(piece => piece.word === undefined));
    assert.equal(untimed.map(p => p.text).join(''), '月光。 Only an untimed line 👩🏽‍🎤.');
  }
});

test('recording style rotation survives switches and imports, and manual pins preserve the resolved style', () => {
  const pool = ['tilt','dialogue','steps'];
  assert.deepEqual(readLyricRotation({lyricStyleRotation:true, lyricStylePool:['steps','invalid','steps','tilt','dialogue']}),
    {lyricStyleRotation:true,lyricStylePool:['dialogue','tilt','steps']});
  assert.deepEqual(readLyricRotation({lyricStylePool: ['obsolete'],lyricStyleRotation:'yes'}), {});
  const automatic = {lyricStyleRotation:true, lyricStylePool:pool};
  const byId = Array.from({length:128},(_,i) => styleForRecording('qq:' + i,automatic));
  assert.equal(new Set(byId).size,3);
  for (const [i,style] of byId.entries()) {
    const id = 'qq:' + i;
    assert.equal(styleForRecording(id,{...automatic,lyricStylePool:pool.slice().reverse()}),style);
    assert.equal(styleForRecording(id,{...automatic,lyricStylePool:pool.filter(item => item === style || item === 'tilt')}),style);
    assert.equal(styleForRecording(id,{lyricStyleRotation:false,lyricMotionStyle:style}), style);
  }
  for (const style of lyricStyles) {
    const scene = {visualStage:'lyric-motion',sceneDensity:50,sceneIntensity:50,lyricMotionStyle:style};
    assert.deepEqual(readTrackStage(scene), scene);
  }
});
