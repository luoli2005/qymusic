import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PlayerController} from './controller.ts';
import {parseLrc, currentLyric, lyricDelays, lyricPositionAt, lyricSeekPosition} from '../../shared/lyrics.ts';

const first = {id:'local:A',origin:'local',title:'样本',artist:'拾频',lyricDelayMs:4000};
const other = {...first,id:'qq:B',origin:'qq',lyricDelayMs:-700};

test('global, recording and LRC corrections compose before display, stamping and seeking', () => {
  const clock = {globalLyricDelayMs:4800, lyricDelayPreview:null};
  const {total} = lyricDelays(clock, first);
  assert.equal(total,8800);
  const lines = parseLrc('[offset:250]\n[00:10.00]<00:10.00>测试');
  const media = lyricSeekPosition(lines[0].time,total,30);
  assert.equal(media,18.55);
  assert.equal(lyricPositionAt(media,total),lines[0].words[0].time);
  assert.equal(currentLyric(lines,lyricPositionAt(media-0.001,total)),-1);
  assert.equal(currentLyric(lines,lyricPositionAt(media,total)),0);
  assert.equal(lyricSeekPosition(25,total,30),null);
  assert.equal(lyricDelays(clock,other).total,4100);
});

test('device setting survives restart and transient slider previews never serialize or leak to other recordings', () => {
  let json = JSON.stringify({version:1, library:[first,other],queue:[first.id,other.id]});
  let writes = 0;
  const storage = {read:()=>json,write:s=>{json=s;writes++;}};
  const p = new PlayerController({storage});
  const delays = track => lyricDelays(p.getSnapshot(),track);
  assert.equal(delays(first).global,0);
  p.setGlobalLyricDelay(150);
  assert.deepEqual(delays(other),{global:150,recording:-700,total:-550});
  p.previewLyricDelay({trackId:null,delayMs:275});
  assert.equal(delays(first).total,4275); assert.equal(delays(other).total,-425);
  p.previewLyricDelay({trackId:first.id,delayMs:-333});
  assert.equal(delays(first).total,-183); assert.equal(delays(other).total,-550); assert.equal(writes,1);
  void p.save();
  const reopened = new PlayerController({storage}).getSnapshot();
  assert.equal(reopened.lyricDelayPreview,null); assert.deepEqual(lyricDelays(reopened,first),{global:150,recording:4000,total:4150});
  assert.equal(Object.hasOwn(JSON.parse(json),'lyricDelayPreview'),false);
  p.previewLyricDelay(null); p.setGlobalLyricDelay(0);
  assert.equal(delays(first).total,4000);
  const invalid = JSON.parse(json); invalid.globalLyricDelayMs='100'; json=JSON.stringify(invalid);
  assert.equal(new PlayerController({storage}).getSnapshot().globalLyricDelayMs,0);
});
