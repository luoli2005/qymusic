import test from 'node:test';
import assert from 'node:assert/strict';
import { lyricLightCues, visibleCueRange, dialLineProgress } from './lyricMotion.ts';
import { readTrackStage } from '../../shared/stage.ts';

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
