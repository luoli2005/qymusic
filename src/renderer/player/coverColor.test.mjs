import assert from 'node:assert/strict';
import test from 'node:test';
import { contrast, readableAccent, representativeColor } from './coverColor.ts';

test('album art weights populated color patches, ignores transparent pixels and handles monochrome', () => {
  const green = [32, 160, 96, 255], white = [250, 250, 250, 255], transparent = [0, 0, 255, 0];
  const pixels = Uint8ClampedArray.from([...green, ...green, ...white, ...white, ...white, ...transparent]);
  assert.deepEqual(representativeColor(pixels), green.slice(0, 3));
  assert.deepEqual(representativeColor(Uint8ClampedArray.from(white)), white.slice(0, 3));
  assert.equal(representativeColor(Uint8ClampedArray.from(transparent)), null);
});

test('light and dark cover accents stay legible on controls and on the tinted stage', () => {
  for (const r of [0, 64, 128, 192, 255]) {
    for (const g of [0, 64, 128, 192, 255]) {
      for (const b of [0, 64, 128, 192, 255]) {
        const light = readableAccent([r, g, b], 'light');
        const dark = readableAccent([r, g, b], 'dark');
        for (const surface of [[197, 191, 185], [229, 222, 213], [255, 255, 255]]) {
          assert.ok(contrast(light, surface) >= 4.5);
        }
        for (const surface of [[65, 65, 70], [41, 42, 46], [17, 18, 20]]) {
          assert.ok(contrast(dark, surface) >= 4.5);
        }
      }
    }
  }
  assert.notDeepEqual(readableAccent([220, 40, 20], 'dark'), readableAccent([30, 50, 210], 'dark'));
});
