import assert from "node:assert/strict";
import test from "node:test";
import { frequencyBands } from "./spectrumDrawing.ts";

test("spectral history represents measured magnitudes and keeps silence silent", () => {
  assert.ok(frequencyBands(new Uint8Array(512)).every(value => value === 0));
  assert.ok(frequencyBands(new Uint8Array(512).fill(255)).every(value => value === 1));
  const source = new Uint8Array(512);
  source[0] = 255;
  const low = frequencyBands(source);
  source[0] = 0;
  source[511] = 255;
  const high = frequencyBands(source);
  assert.equal(low[0], 1);
  assert.equal(low.at(-1), 0);
  assert.equal(high[0], 0);
  assert.ok(high.at(-1) > 0);
});
