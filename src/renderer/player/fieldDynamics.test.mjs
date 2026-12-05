import assert from "node:assert/strict";
import test from "node:test";
import { FieldDynamics, fieldEnergy, sceneRandom } from "./fieldDynamics.ts";

const silence = () => ({ spectrum: new Uint8Array(512), waveform: new Uint8Array(1024).fill(128) });

test("silent and unavailable audio cannot generate waves or move the particle field", () => {
  const engine = new FieldDynamics();
  const input = silence();
  assert.deepEqual(fieldEnergy(input), { bass: 0, mid: 0, air: 0, level: 0 });
  for (let i = 0; i < 60; i++) engine.advance(input, 1 / 30, 100);
  assert.equal(engine.phase, 0);
  assert.equal(engine.pulses.length, 0);
});

test("bass transients launch bounded waves, treble changes star motion, zero intensity stays static", () => {
  const low = silence(), high = silence();
  low.spectrum.fill(230, 1, 7);
  high.spectrum.fill(230, 82, 310);
  const field = new FieldDynamics();
  field.advance(low, .1, 100);
  assert.ok(field.bass > .9);
  assert.equal(field.air, 0);
  assert.equal(field.pulses.length, 1);
  const afterLow = field.phase;
  field.advance(high, .1, 100);
  assert.ok(field.air > .9 && field.bass === 0);
  assert.ok(field.phase > afterLow);
  assert.equal(field.pulses.length, 1);
  for (let i = 0; i < 100; i++) field.advance(high, 1/30, 80);
  assert.equal(field.pulses.length, 0);
  const previous = field.phase;
  field.advance(low, .1, 0);
  assert.deepEqual([field.phase, field.bass, field.pulses.length], [previous, 0, 0]);
});

test("returning to a recording preserves its star pattern", () => {
  const a = sceneRandom("one"), b = sceneRandom("one"), c = sceneRandom("two");
  assert.notEqual(a(), c());
  b();
  assert.deepEqual([a(),a(),a()], [b(),b(),b()]);
});
