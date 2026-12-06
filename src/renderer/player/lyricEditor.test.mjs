import assert from 'node:assert/strict';
import test from 'node:test';
import { compileLines, readLyricFile, recordingLyricsPatch, retime, splitWords, writeLyricFile } from '../lyric-editor/document.ts';

const lines = [{time:1.234,text:'檐下 微光',translation:'原创示例译文',words:[
  {text:'檐下 ',time:1.244,endTime:1.787},{text:'微光',time:2.043,endTime:3.111},
]}, {time:4.5,text:'晚风'}];

test('the editable JSON preserves translations, millisecond word clocks, whitespace and gaps', () => {
  assert.deepEqual(readLyricFile('demo.json',writeLyricFile(lines,'json')),lines);
  assert.deepEqual(readLyricFile('demo.lrc',writeLyricFile(lines,'lrc')), lines.map(({time,text})=>({time,text})));
  const legacy=[{time:1,text:'晚风',words:[{text:'晚',time:1},{text:'风',time:1.35}]}];
  assert.deepEqual(readLyricFile('legacy.json',writeLyricFile(legacy,'json')),legacy);
});
test('manual segmentation and line retiming retain spaces and never synthesize word timestamps', () => {
  const shifted=retime(lines[0],2.234);
  assert.deepEqual(shifted.words.map(w=>[w.time,w.endTime]),[[2.244,2.787],[3.043,4.111]]);
  assert.deepEqual(splitWords(lines[0],['檐下 ','微光']),lines[0]);
  const fresh=splitWords(lines[0],['檐下',' 微光']);assert.equal(fresh.words[0].time,null);
  assert.throws(()=>compileLines([fresh]),/开始时间/);
  assert.throws(()=>splitWords(lines[0],['檐下','微光']),/完全相同/);
  assert.deepEqual(compileLines([...lines].reverse()),lines);
});
test('invalid clocks, duplicate timestamps, unsupported file shapes and excessive file sizes do not replace drafts', () => {
  assert.throws(()=>compileLines([lines[1],lines[1]]),/相同/);
  assert.throws(()=>compileLines([{...lines[1],words:[{text:'晚',time:4.4}]}]),/早于/);
  assert.throws(()=>compileLines([{...lines[1],words:[{text:'晚',time:5,endTime:4.8}]}]),/结束时间/);
  assert.throws(()=>readLyricFile('song.json','{"version":1,"lines":[]}'),/拾频/);
  assert.throws(()=>readLyricFile('song.lrc','word only'),/时间戳/);
  assert.throws(()=>readLyricFile('song.json','x'.repeat(2000001)),/2 MB/);
});
test('a local edit or reset merges against the latest exact recording and cannot resurrect deleted songs', () => {
  const a={id:'qq:A',title:'同名',artist:'甲',lyricDelayMs:400,stageScene:{visualStage:'vinyl'}}, b={id:'local:A',title:'同名',artist:'乙'};
  const update=recordingLyricsPatch([b,a],a.id,lines);
  assert.equal(update.artist,'甲');assert.equal(update.stageScene,a.stageScene);assert.equal(update.lyricDelayMs,400);assert.equal(update.lyricSource,'edited');
  assert.equal(b.lyrics,undefined);assert.equal(a.lyrics,undefined);
  const clear=recordingLyricsPatch([update],a.id);assert.equal(clear.lyrics,undefined);assert.equal(clear.lyricSource,undefined);
  assert.throws(()=>recordingLyricsPatch([b],a.id,lines),/移除/);
});
