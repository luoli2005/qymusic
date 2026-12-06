import assert from 'node:assert/strict';
import test from 'node:test';
import { adjacentPoster, boundCamera, centerOf, exploreField, locatePoster, queueField, queuePosition, visiblePosters } from '../collection-views/poster-layout.ts';

test('queue camera resolves each queue index to the nearest repeated sleeve, including negative world coordinates', () => {
  for (const n of [1, 2, 4, 7, 18, 80, 1001]) {
    const field = queueField(n);
    for (const near of [{x:0,y:0},{x:-24.5,y:11},{x:47,y:-33}]) {
      for (const i of new Set([0,Math.floor(n / 2),n - 1])) {
        const target = locatePoster(field, 0, i, near), pos = centerOf(target);
        assert.equal(target.index, i);
        assert.ok(Math.abs(pos.x - near.x) <= field.right / 2);
        assert.ok(Math.abs(pos.y - near.y) <= field.bottom / 2);
        assert.ok(visiblePosters(field,pos,1,1).some(seat => seat.key === target.key));
      }
      const visible = visiblePosters(field, near, 12, 6);
      assert.ok(visible.length < 80 && visible.length > 0, 'work is bounded by visible area');
      assert.equal(new Set(visible.map(s => s.key)).size, visible.length);
      assert.ok(visible.every(s => s.index >= 0 && s.index < n));
    }
  }
  assert.deepEqual(visiblePosters(queueField(0),{x:0,y:0},10,10),[]);
  assert.equal(locatePoster(queueField(2),0,-1,{x:0,y:0}), undefined);
});

test('explore contains each nonempty section’s tracks once in their original scope, even for repeated recordings', () => {
  const groups = [{tracks:[1,2,3,4]}, {tracks:[]}, {tracks:[2,4]}, {tracks:Array(140).fill(1)}];
  const field = exploreField(groups);
  const all = visiblePosters(field,{x:field.right/2,y:field.bottom/2},field.right+4,field.bottom+4);
  assert.equal(all.length,146);
  for (const g of field.lots) {
    const section = all.filter(s => s.group === g.group);
    assert.deepEqual(section.map(s => s.index).sort((a,b) => a-b), groups[g.group].tracks.map((_,i) => i));
    for (const s of section) assert.equal(locatePoster(field,s.group,s.index,{x:999,y:999}).key,s.key);
  }
  assert.equal(locatePoster(field,1,0,{x:0,y:0}),undefined);
  assert.equal(boundCamera(field, {x:-100,y:100}).y,2.42);
  assert.equal(boundCamera(field, {x:1000,y:100}).x,field.right);
});

test('spatial keyboard steps select an adjoining poster and preserve playback position classifications', () => {
  const field = queueField(36);
  for (const n of [0,1,2,8,35]) {
    const seat = locatePoster(field,0,n,{x:0,y:0});
    for (const key of ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']) {
      const next=adjacentPoster(field,seat,key), from=centerOf(seat), to=centerOf(next);
      assert.notEqual(seat.key,next.key);
      assert.ok(key === 'ArrowLeft' ? to.x < from.x : key === 'ArrowRight' ? to.x > from.x
        : key === 'ArrowDown' ? to.y > from.y : to.y < from.y);
    }
  }
  assert.deepEqual([0,1,2].map(i=>queuePosition(i,1)),['played','current','upcoming']);
  assert.deepEqual([0,1].map(i=>queuePosition(i,-1)),['upcoming','upcoming']);
});
