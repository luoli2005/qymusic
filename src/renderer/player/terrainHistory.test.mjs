import test from 'node:test';
import assert from 'node:assert/strict';
import { TerrainHistory, terrainProfile, isSilent } from './terrainHistory.ts';
import { readTerrainSettings } from '../../shared/terrain.ts';
import { readTrackStage, stageSnapshot } from '../../shared/stage.ts';

const frame = (rate=48000) => ({spectrum:new Uint8Array(512),waveform:new Uint8Array(1024).fill(128),sampleRate:rate});
test('frequency cutoff uses the analyser sample rate and retains actual bins on a logarithmic axis',()=>{
  for (const sampleRate of [44100,48000,96000]) {
    const f=frame(sampleRate),bin=Math.round(3000/(sampleRate/1024));f.spectrum[bin]=255;
    assert.equal(isSilent(f),false);
    assert.equal(Math.max(...terrainProfile(f.spectrum,sampleRate,45,320,80)),0);
    const profile=terrainProfile(f.spectrum,sampleRate,700,10000,80);
    assert.ok(Math.max(...profile)>.48);
    const peak=profile.indexOf(Math.max(...profile))/(profile.length-1);
    assert.ok(Math.abs(Math.log(3000/700)/Math.log(10000/700)-peak)<.035);
  }
});
test('the rolling mesh snapshots reused audio buffers; silence stays flat, seeks and decoder changes clear old history',()=>{
  const f=frame(),history=new TerrainHistory();assert.equal(isSilent(f),true);
  history.capture(f,0);f.spectrum[5]=225;history.capture(f,.04);assert.equal(history.samples.length,1);assert.equal(history.samples[0].spectrum[5],0);
  history.capture(f,.13);assert.equal(history.samples[1].spectrum[5],225);
  for(let t=.26;t<8;t+=.13)history.capture(f,t);
  assert.ok(history.samples.length>30 && history.samples.at(-1).time-history.samples[0].time<=4.8);
  history.capture(f,2);assert.equal(history.samples.length,1);
  history.capture(frame(44100),2.2);assert.equal(history.samples.length,1);assert.equal(history.samples[0].sampleRate,44100);
  assert.deepEqual(Array.from(terrainProfile(frame().spectrum,48000,45,16000,4)),[0,0,0,0]);
});
test('per-recording settings and global presets retain valid bounds and palette; old and reversed ranges are safe',()=>{
  const values={terrainLowHz:90,terrainHighHz:5000,terrainPalette:'ember'};
  const raw={visualStage:'terrain',sceneDensity:48,sceneIntensity:72,...values};
  assert.deepEqual(readTrackStage(stageSnapshot(raw)),raw);
  assert.deepEqual(readTerrainSettings({}),{});
  assert.deepEqual(readTerrainSettings({terrainLowHz:5600,terrainHighHz:2500,terrainPalette:'__proto__'}),{});
});
