import assert from 'node:assert/strict';
import test from 'node:test';
import { readSpatialLyrics, spatialDefaults, spatialLineCount, spatialRows } from '../../shared/spatialLyrics.ts';
import { readTrackStage, stageSnapshot } from '../../shared/stage.ts';
import { fitSpatialPlane } from '../spatial-lyrics/projection.ts';

test('legacy pins remain sparse, and presets bound all spatial lyric parameters when restored', () => {
  const old = {visualStage:'lyrics',sceneDensity:35,sceneIntensity:60};
  assert.deepEqual(stageSnapshot(old),old);
  assert.deepEqual(readSpatialLyrics(null),spatialDefaults);
  assert.deepEqual(readSpatialLyrics({spatialMaterial:{toString:'glass'},spatialLineMode:[]}),spatialDefaults);
  assert.deepEqual(readSpatialLyrics({spatialMaterial:'toString',spatialLineMode:'bad',spatialTilt:NaN}),spatialDefaults);
  const newPin = {...old,visualStage:'spatial-lyrics',spatialLineMode:'custom',spatialMaterial:'glitch',
    spatialCustomLines:11,spatialTilt:-80,spatialX:125,spatialY:-450,spatialDistance:12.6};
  const saved = readTrackStage(newPin);
  assert.deepEqual(saved,{...old,visualStage:'spatial-lyrics',spatialLineMode:'custom',spatialMaterial:'glitch',
    spatialCustomLines:7,spatialTilt:-32,spatialX:100,spatialY:-100,spatialDistance:13});
  assert.deepEqual(stageSnapshot(saved),saved);
  assert.equal(spatialLineCount(saved),7);
  assert.deepEqual(['single','duo','trio'].map(spatialLineMode=>spatialLineCount({...saved,spatialLineMode})),[1,2,3]);
});

test('the visible row window centers the current line, includes the next in dual mode and handles intro and end', () => {
  assert.deepEqual(spatialRows(0,-1,3),[]);
  assert.deepEqual(spatialRows(1,-1,3),[-1,0]);
  assert.deepEqual(spatialRows(15,-1,1),[-1]);
  assert.deepEqual(spatialRows(15,5,1),[5]);
  assert.deepEqual(spatialRows(15,5,2),[5,6]);
  assert.deepEqual(spatialRows(15,5,3),[4,5,6]);
  assert.deepEqual(spatialRows(15,0,7),[0,1,2,3,4,5,6]);
  assert.deepEqual(spatialRows(15,14,3),[12,13,14]);
  for (let n=1;n<=7;n++) for (let current=-1;current<15;current++) {
    const rows=spatialRows(15,current,n);
    assert.equal(rows.length,n); assert.ok(rows.includes(current)); assert.equal(rows.at(-1)-rows[0],n-1);
  }
});

test('user positions select available screen space; distance zooms and extreme window sizes fit projected rows', () => {
  const center = {spatialX:0,spatialY:0,spatialTilt:0,spatialDistance:36};
  const viewport=[900,490,550,195];
  const far=fitSpatialPlane(...viewport,{...center,spatialDistance:100});
  const near=fitSpatialPlane(...viewport,{...center,spatialDistance:0});
  const left=fitSpatialPlane(...viewport,{...center,spatialX:-100});
  const right=fitSpatialPlane(...viewport,{...center,spatialX:100});
  const down=fitSpatialPlane(...viewport,{...center,spatialY:100});
  assert.ok(near.scale>far.scale*1.6); assert.ok(right.tx>left.tx+250); assert.ok(down.ty>left.ty);
  const narrow=fitSpatialPlane(350,180,480,750,{...center,spatialTilt:32,spatialY:-100});
  assert.ok(narrow.scale>0 && narrow.scale<.25); assert.ok(Number.isFinite(narrow.tx) && Number.isFinite(narrow.ty));
  assert.notDeepEqual(fitSpatialPlane(...viewport,{...center,spatialTilt:32}),fitSpatialPlane(...viewport,{...center,spatialTilt:-32}));
});
