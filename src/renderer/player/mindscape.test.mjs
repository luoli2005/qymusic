import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeMindscape, mindscapeWordPose, mindscapeWords } from '../lyric-motion/mindscapeLayout.ts';
import { isMindscapeResolution, lyricStyles, mindscapeResolutions, styleForRecording } from '../../shared/lyricStyles.ts';

const tokens = ['When ', '风', 'meets ', 'the ', '水面', '🌙'];
const line = {
  time: 2, text: tokens.join(''), translation: 'A translated line',
  words: tokens.map((text, index) => ({text, time: 2 + index, endTime: 2.6 + index})),
};
const measured = text => Array.from(text).reduce((sum, char) => sum + (/[a-z]/i.test(char) ? .55 : 1), 0);

test('mindscape tracks real starts, rests and overlapping releases, including seeks and reduced motion', () => {
  const words = mindscapeWords(line);
  const word = words[0];
  assert.equal(mindscapeWordPose(word, 1.99, true).phase, 'waiting');
  assert.equal(mindscapeWordPose(word, 2, true).phase, 'active');
  const middle = mindscapeWordPose(word, 2.3, true);
  assert.ok(Math.abs(middle.fill - .5) < 1e-10);
  assert.ok(mindscapeWordPose(word, 2.17, true).scale > 1.29);
  assert.equal(mindscapeWordPose(word, 2.6, true).phase, 'passed');
  assert.ok(mindscapeWordPose(word, 3.7, true).offset < 0);
  assert.equal(mindscapeWordPose(words[1], 2.8, true).phase, 'waiting');
  assert.deepEqual(mindscapeWordPose(word, 2.3, true), middle);
  const still = mindscapeWordPose(word, 2.3, false);
  assert.equal(still.fill, middle.fill);
  assert.deepEqual([still.scale,still.offset], [1,0]);
  assert.equal(mindscapeWordPose({...word, nextTime: 2.2}, 2.3, false).phase, 'active');
});

test('plain lines, start-only words and separate whitespace tokens preserve source granularity', () => {
  assert.deepEqual(mindscapeWords({text: 'One whole phrase', time: 2}), []);
  assert.deepEqual(mindscapeWords(), []);
  const words = mindscapeWords({time: 1, text: ' first second',words: [
    {text:' ',time:1},{text:'first',time:1.1},{text:' ',time:1.4},{text:'second',time:2},
  ]});
  assert.deepEqual(words.map(w=>[w.index, w.text]), [[1,' first '],[3,'second']]);
  assert.equal(mindscapeWordPose(words[0],1.3,true).fill,1);
  assert.equal(mindscapeWordPose(words[0],1.7,true).phase,'passed');
  assert.equal(mindscapeWordPose(words[1],21,true).phase,'active');
});

test('waiting words come into focus at the sung onset and seek back to the same blur on the media clock', () => {
  const word = mindscapeWords(line)[1];
  const focusAt = (position, motion = true) => mindscapeWordPose(word, position, motion).defocus;
  assert.equal(focusAt(word.time - 2), 1);
  const midway = focusAt(word.time - .19);
  const near = focusAt(word.time - .04);
  assert.ok(Math.abs(midway - .5) < 1e-10);
  assert.ok(near > 0 && near < midway);
  assert.equal(focusAt(word.time), 0);
  assert.equal(focusAt(word.time + .1), 0);
  assert.equal(focusAt(word.endTime), 0);
  assert.equal(focusAt(word.time - .19), midway);
  assert.equal(focusAt(word.time - 1, false), 0);
});

test('measured bilingual word boxes stay within the field and never collide at maximum pop, including RTL', () => {
  const words = mindscapeWords(line);
  for (const [width,height,scale,leading] of [[1280,470,1,1.1],[645,210,1,1.6],[370,170,1.5,2]]) {
    for (const rtl of [false,true]) {
      const run = () => arrangeMindscape(words,width,height,'recording-a|2',measured,scale,leading,rtl);
      const positions = run();
      assert.equal(positions.length, words.length);
      assert.deepEqual(run(),positions);
      assert.ok(positions.some(p=>p.size>positions[0].size) || positions[0].size > positions.at(-1).size);
      for (const [i, box] of positions.entries()) {
        assert.ok(box.x >= box.width/2 && box.x + box.width/2 <= width);
        assert.ok(box.y >= box.height/2 && box.y + box.height/2 <= height);
        for (const other of positions.slice(i+1)) {
          assert.ok(Math.abs(other.x-box.x) >= (box.width+other.width)/2 ||
            Math.abs(other.y-box.y) >= (box.height+other.height)/2);
        }
      }
      assert.notDeepEqual(positions,arrangeMindscape(words,width,height,'recording-b|2',measured,scale,leading,rtl));
    }
  }
});

test('words that cannot be fitted at a readable scale use the flowing transcript', () => {
  const words = mindscapeWords({time: 0, text:'W'.repeat(120), words:[{time:0,endTime:1,text:'W'.repeat(120)}]});
  assert.deepEqual(arrangeMindscape(words,320,95,'key',measured,1.5),[]);
  assert.deepEqual(arrangeMindscape(mindscapeWords(line),32,20,'key',measured),[]);
});

test('mindscape participates in style rotation and validates all five numeric backing scales', () => {
  assert.ok(lyricStyles.includes('mindscape'));
  assert.equal(styleForRecording('qq:example',{lyricStyleRotation:true,lyricStylePool:['mindscape']}),'mindscape');
  for (const value of mindscapeResolutions) assert.equal(isMindscapeResolution(value),true);
  for (const value of [null,0,3,NaN,'1']) assert.equal(isMindscapeResolution(value),false);
});
