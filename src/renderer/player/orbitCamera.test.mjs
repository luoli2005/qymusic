import test from 'node:test';
import assert from 'node:assert/strict';
import { homeCamera, readTrackStage, stageSnapshot } from '../../shared/stage.ts';
import { advanceOrbit, orbitBy, projector } from './orbitCamera.ts';

test('perspective makes nearby objects larger and changes occlusion when orbiting', () => {
  const front = projector({cameraYaw:0,cameraPitch:0,cameraDistance:4},800,600);
  const near = {x:1,y:0,z:1}, far = {x:1,y:0,z:-1};
  assert.ok(front(near).x > front(far).x);
  assert.ok(front(near).depth < front(far).depth);
  const rear = projector({cameraYaw:Math.PI,cameraPitch:0,cameraDistance:4},800,600);
  assert.ok(rear(near).depth > rear(far).depth);
});

test('silent automatic camera holds exactly; bass pushes in, high frequencies lift, middle frequencies orbit', () => {
  const quiet={bass:0,mid:0,air:0,level:0};
  assert.equal(advanceOrbit(homeCamera,quiet,.1),homeCamera);
  assert.ok(advanceOrbit(homeCamera,{...quiet,bass:1},.1).cameraDistance < homeCamera.cameraDistance);
  assert.ok(advanceOrbit(homeCamera,{...quiet,air:1},.1).cameraPitch > homeCamera.cameraPitch);
  assert.ok(advanceOrbit(homeCamera,{...quiet,mid:1},.1).cameraYaw > homeCamera.cameraYaw);
});

test('camera input and theme or song settings use the same limits, while older saved scenes stay usable', () => {
  const moving=orbitBy(homeCamera,123,9,-100);
  assert.ok(Math.abs(moving.cameraYaw)<=Math.PI);
  assert.equal(moving.cameraPitch,1.41);assert.equal(moving.cameraDistance,2.65);
  const old={visualStage:'galaxy',sceneDensity:30,sceneIntensity:65};
  assert.deepEqual(readTrackStage(old),old);
  const current={...old,visualStage:'orbit',cameraMode:'free',...moving};
  assert.deepEqual(readTrackStage(stageSnapshot(current)),current);
  assert.deepEqual(readTrackStage({...old,cameraMode:'oops',cameraPitch:NaN,cameraYaw:0,cameraDistance:4}),old);
});
