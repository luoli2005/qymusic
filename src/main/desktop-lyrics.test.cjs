'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fitOverlay } = require('./desktop-lyrics.cjs');

test('desktop lyrics center on the current display and keep the saved position', () => {
  const area = {x: -1400, y: 30, width: 1400, height: 840};
  assert.deepEqual(fitOverlay(null, area), {x: -1025, y: 666, width: 650, height: 156});
  const moved = {x: -1234, y: 600, width: 820, height: 170};
  assert.deepEqual(fitOverlay(moved, area), moved);
});
test('a removed or resized display leaves the lyric window reachable', () => {
  const area = {x: 0, y: 20, width: 900, height: 600};
  assert.deepEqual(fitOverlay({x: 2000, y: -900, width: 4000, height: 50}, area),
    {x: 0, y: 20, width: 900, height: 115});
});
