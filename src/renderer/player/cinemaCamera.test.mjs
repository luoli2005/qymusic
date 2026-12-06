import assert from "node:assert/strict";
import test from "node:test";
import { homeCamera } from "../../shared/stage.ts";
import { CinemaCamera } from "./cinemaCamera.ts";

const step = .032;
const onsets = [.43, .98, 1.76, 2.17, 3.28];
const silence = () => 0;
function kick(time) {
  const age = time - onsets.findLast(start => start <= time);
  return age < .17 ? .83 * Math.exp(-age * 18) * Math.sin(2 * Math.PI * 68 * age) : 0;
}
function sample(clock, signal, sampleRate = 48000) {
  const waveform = Uint8Array.from({length:1024}, (_, i) => {
    const time = clock + (i - 1023) / sampleRate;
    return Math.min(255, Math.max(0, Math.round(128 + 127 * signal(time))));
  });
  return {waveform, sampleRate, spectrum: new Uint8Array(512)};
}
function play(camera, signal, map = null, end = 4, sampleRate = 48000) {
  const detected = [];
  let peak = 0;
  for (let frame = 0; frame * step <= end; frame++) {
    const position = frame * step, before = camera.hits;
    camera.advance(position, sample(position, signal, sampleRate), map, step);
    if (camera.hits !== before) detected.push(camera.beat);
    peak = Math.max(camera.pulse, peak);
  }
  return {detected, peak};
}

test("live camera follows irregular bass attacks from PCM and releases in a quiet passage", () => {
  const camera = new CinemaCamera();
  const {detected, peak} = play(camera, kick);
  assert.equal(detected.length, onsets.length);
  for (const [index, time] of detected.entries()) {
    assert.ok(time >= onsets[index] && time - onsets[index] <= .075, String(time));
  }
  assert.ok(peak > .48);
  assert.equal(camera.pulse, 0);
  assert.equal(camera.source, "live");
});

test("silence, DC, a sustained bass note, and treble-only clicks never manufacture a beat grid", () => {
  const signals = [silence, () => .39,
    t => .43 * Math.sin(2 * Math.PI * 65 * t),
    t => (t % .39 < .081 ? .63 : 0) * Math.sin(2 * Math.PI * 4000 * t)];
  for (const signal of signals) assert.deepEqual(play(new CinemaCamera(), signal).detected, []);
  const camera = new CinemaCamera();
  play(camera, silence);
  assert.deepEqual(camera.compose(homeCamera, 1.8, false), homeCamera);
});

test("short waveform windows on high-rate hardware distinguish a held sub-bass from a new kick", () => {
  for (const rate of [44100, 48000, 96000, 192000]) {
    const drone = t => .47 * Math.sin(2 * Math.PI * 38 * t);
    assert.deepEqual(play(new CinemaCamera(), drone, null, 2, rate).detected, [], String(rate));
    assert.equal(play(new CinemaCamera(), kick, null, 4, rate).detected.length, onsets.length, String(rate));
  }
});

test("the mapped source uses measured timestamps over competing live transients and honors a truly empty map", () => {
  const map = [{time:.366, strength:.63}, {time:1.193, strength:.91}];
  const camera = new CinemaCamera();
  assert.deepEqual(play(camera, kick, map).detected, map.map(item => item.time));
  assert.equal(camera.source, "map");
  assert.deepEqual(play(new CinemaCamera(), kick, []).detected, []);
});

test("seeks, pause, map arrival and missing signal discard past impulses without replaying skipped beats", () => {
  const camera = new CinemaCamera();
  const map = [{time:.15,strength:.9}, {time:.62,strength:1}, {time:.9,strength:.7}, {time:1.93,strength:.8}];
  const advance = time => camera.advance(time, null, map, step);
  advance(.1); advance(.16); advance(.19);
  assert.equal(camera.hits, 1);
  assert.ok(camera.pulse > .8);
  advance(1.89);
  assert.equal(camera.beat, null);
  assert.equal(camera.hits, 1);
  advance(1.94);
  assert.equal(camera.beat, 1.93);
  advance(.6); advance(.64);
  assert.equal(camera.beat, .62);
  camera.reset();
  assert.equal(camera.source, "idle");
  advance(1.91); advance(1.95);
  assert.equal(camera.beat, 1.93);
  camera.advance(2, null, null, step);
  assert.equal(camera.source, "idle");
  assert.equal(camera.pulse, 0);
  camera.advance(2.03, sample(2.03, kick), null, step);
  assert.equal(camera.source, "live");
  advance(2.05);
  assert.equal(camera.source, "map");
  assert.equal(camera.beat, null);
  assert.equal(camera.hits, 4);
});

test("cinematic overlay respects a stopped media clock, manual interaction and zero intensity; it preserves the base pose", () => {
  const camera = new CinemaCamera();
  const map = [{time:.3, strength:1}];
  const base = Object.freeze({...homeCamera,cameraYaw:-.4,cameraDistance:5});
  for (const time of [.25,.29,.32,.34]) camera.advance(time, null, map, step);
  const full = camera.compose(base, 1, false);
  assert.ok(base.cameraDistance - full.cameraDistance > .5);
  assert.ok(full.cameraYaw !== base.cameraYaw);
  const manual = camera.compose(base, 1, true);
  assert.ok(base.cameraDistance - manual.cameraDistance < (base.cameraDistance - full.cameraDistance) * .3);
  assert.deepEqual(camera.compose(base, 0, false), base);
  camera.advance(.34, null, map, .097);
  assert.deepEqual(camera.compose(base, 1, false), full);
  camera.reset();
  assert.deepEqual(camera.compose(base, 1.8, false), base);
});
