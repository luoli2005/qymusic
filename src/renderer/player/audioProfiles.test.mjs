import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultAudioEffects, readAudioEffects, replayGainFactor, sameSoundProfile, soundPresets, soundProfile } from '../../shared/audioEffects.ts';
import { colourCurve } from './colourEffects.ts';

test('old libraries start with direct sound; manually saved curves stay bounded and independent', () => {
  assert.deepEqual(readAudioEffects(null), defaultAudioEffects);
  const s = readAudioEffects({enabled:true, bands:[1.2,Infinity,99,-30],width:310, lowpass:17, highpass:-42,
    reverb:14, balance:'album',extra:'ignored'});
  assert.deepEqual(s.bands,[1,0,12,-12,0,0,0,0,0,0]);
  assert.equal(s.width,200); assert.equal(s.lowpass,20); assert.equal(s.highpass,0);
  const saved = soundProfile(s);
  s.bands[0] = 7;
  assert.equal(saved.bands[0],1);
  assert.ok(!Object.hasOwn(saved,'enabled') && !Object.hasOwn(saved,'balance'));
  for (const {profile} of Object.values(soundPresets)) assert.ok(sameSoundProfile(profile,readAudioEffects(profile)));
});

test('ReplayGain uses the requested tag, matching peak, album fallback, and unity for missing tags', () => {
  const tags = {trackDb:6, trackPeak:.8, albumDb:-6, albumPeak:.5};
  assert.equal(replayGainFactor(tags,'off'),1);
  assert.equal(replayGainFactor(tags,'track'),1.25);
  assert.equal(replayGainFactor(tags,'album'),10 ** (-6/20));
  assert.equal(replayGainFactor({...tags,albumDb:undefined},'album'),1.25);
  assert.equal(replayGainFactor({trackDb:NaN,trackPeak:1.2},'track'),1);
  assert.equal(replayGainFactor(undefined,'album'),1);
  assert.ok(replayGainFactor({trackDb:3,trackPeak:1.05},'track')<1);
});

test('neutral colour is a direct path; saturation and bit depth preserve silence and stereo polarity', () => {
  assert.equal(colourCurve(0,0),null);
  const lowBits = colourCurve(0,100), drive = colourCurve(70,0);
  assert.ok(new Set(lowBits).size <= 16);
  for (const table of [lowBits,drive]) {
    const mid = (table.length - 1) / 2;
    assert.equal(Math.abs(table[mid]),0);
    assert.equal(table[0],-1); assert.equal(table.at(-1),1);
    assert.ok(Math.abs(table[mid+999]+table[mid-999]) < 1e-6);
  }
  assert.ok(drive[6144]>.8);
});
