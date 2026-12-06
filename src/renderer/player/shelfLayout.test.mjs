import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultShelf, readShelfPreferences, shelfIndex, shelfWindow, shelfCardPose } from '../collection-views/shelfLayout.ts';

test('old or malformed shelf preferences recover and saved settings survive restart', () => {
  assert.deepEqual(readShelfPreferences(null), defaultShelf);
  assert.deepEqual(readShelfPreferences({layout: {}, x: -Infinity, angle: '12', camera: true}), defaultShelf);
  const prefs = readShelfPreferences({layout: 'stage', camera: 'static', presence: 'auto', selectedId: 'qq:123', size: 150, x: -103, y: 90, depth: 61, angle: -20});
  assert.deepEqual(prefs, {layout: 'stage', camera: 'static', presence: 'auto', selectedId: 'qq:123', size:145, x:-100, y:90, depth:61, angle:-20});
  assert.deepEqual(readShelfPreferences(JSON.parse(JSON.stringify(prefs))), prefs);
});

test('shelf selection follows collection identity through insertion, rename, disappearance and an empty library', () => {
  const lists = [{id:'qq:5', name:'旅行'}, {id:'ne:9', name:'旅行'}];
  assert.equal(shelfIndex(lists, 'ne:9'), 1);
  assert.equal(shelfIndex([{id:'new'}, {...lists[1], name:'新的名字'}, lists[0]], 'ne:9'), 1);
  assert.equal(shelfIndex([lists[0]], 'ne:9'), 0);
  assert.equal(shelfIndex([], 'ne:9'), -1);
  assert.deepEqual(shelfWindow([], -1), []);
});

test('shelf only projects neighbours, with distinct horizontal and vertical transforms and full coverage at both edges', () => {
  const items = Array.from({length:1000}, (_, i) => ({id:String(i)}));
  const active = shelfWindow(items, 500);
  assert.equal(active.length, 9);
  assert.equal(active.find(item => item.offset === 0).item, items[500]);
  assert.deepEqual(shelfWindow(items, 999).map(item => item.index), [995,996,997,998,999]);
  assert.deepEqual(shelfWindow(items, 0).map(item => item.index), [0,1,2,3,4]);
  const side = shelfCardPose(1, defaultShelf), stage = shelfCardPose(1, {...defaultShelf,layout:'stage'});
  assert.notEqual(side.transform, stage.transform);
  assert.notEqual(stage.transform, shelfCardPose(1, {...defaultShelf, layout:'stage', depth:10}).transform);
  assert.ok(side.zIndex < shelfCardPose(0, defaultShelf).zIndex);
});
