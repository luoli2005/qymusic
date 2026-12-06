import test from 'node:test';
import assert from 'node:assert/strict';
import { analysisSource, findRecordingBeats } from './recordingBeats.ts';
import { readTrackStage, stageSnapshot } from '../../shared/stage.ts';

const rate = 12000;
const signal = new AbortController().signal;
test('measured low-frequency attacks retain irregular times and silent gaps in opposite-phase stereo', async () => {
  const times = [.25, .55, 1.43, 2.86, 3.06];
  const left = new Float32Array(4 * rate);
  times.forEach((t,n) => {
    for (let j=0; j<rate*.12; j++) left[Math.round(t*rate)+j] = (.24+n*.12)*Math.exp(-j/(rate*.04))*Math.sin(2*Math.PI*65*j/rate);
  });
  const beats = await findRecordingBeats([left,left.map(x=>-x)],rate,signal);
  assert.equal(beats.length,times.length);
  beats.forEach((beat,i) => {
    assert.ok(Math.abs(beat.time-times[i])<.035);
    assert.ok(beat.strength>0 && beat.strength<=1);
  });
  assert.ok(beats.at(-1).strength>beats[0].strength);
});
test('silence, high-frequency clicks, a held bass note and cancellation',async()=>{
  const data = new Float32Array(3*rate);
  assert.deepEqual(await findRecordingBeats([data],rate,signal),[]);
  for (let i=0;i<data.length;i++) data[i]=(i%rate<rate/3 ? .2:0)*Math.sin(2*Math.PI*3400*i/rate);
  assert.deepEqual(await findRecordingBeats([data],rate,signal),[]);
  for(let i=0;i<data.length;i++) data[i]=.35*Math.sin(2*Math.PI*72*i/rate);
  assert.equal((await findRecordingBeats([data],rate,signal)).length,1);
  await assert.rejects(findRecordingBeats([data],rate,AbortSignal.abort()),{name:'AbortError'});
});
test('whole-recording analysis only accepts bundled assets or the matching granted file',()=>{
  const base='qyapp://app/index.html';
  const id='ec65dc25-a0f6-42bf-b9fc-138c44d966dc';
  const local={id:'local:'+id,origin:'local',url:'qymedia://track/'+id};
  assert.equal(analysisSource(local,base),local.url);
  assert.equal(analysisSource({origin:'demo',url:'./audio/night-sailing.m4a'},base),'qyapp://app/audio/night-sailing.m4a');
  for (const t of [{...local,folderMissing:true},{...local,url:'qymedia://background/'+id},
    {...local,id:'qq:'+id,origin:'qq'},{origin:'demo',url:'https://example.org/audio/test.m4a'},
    {origin:'demo',url:'./audio/../private/test.m4a'},null]) assert.equal(analysisSource(t,base),undefined);
});
test('mindscape and cinematic camera choices survive song pinning and reject malformed values',()=>{
  const base={visualStage:'lyric-motion',sceneDensity:35,sceneIntensity:55};
  const chosen={...base,lyricMotionStyle:'mindscape',mindscapeResolution:1.5,cinemaCamera:true,cinemaStrength:1.65};
  assert.deepEqual(readTrackStage(stageSnapshot(chosen)),chosen);
  assert.deepEqual(readTrackStage({...base,mindscapeResolution:3,cinemaCamera:'yes',cinemaStrength:Infinity}),base);
  assert.equal(readTrackStage({...base,cinemaStrength:90}).cinemaStrength,1.8);
});
