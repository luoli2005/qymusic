import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backgroundAsset, readStageBackground} from '../../shared/stageBackground.ts';
import {readTrackStage, stageSnapshot} from '../../shared/stage.ts';

test('themes and pinned scenes share crop limits and keep older pins compatible', () => {
  const base={visualStage:'lyrics',sceneDensity:60,sceneIntensity:65};
  const fields={backgroundMedia:'image:12345678-1234-1234-1234-123456789abc',backgroundFit:'contain',
    backgroundZoom:150,backgroundX:15,backgroundY:32,backgroundShade:35,backgroundBlur:5};
  assert.deepEqual(readTrackStage(stageSnapshot({...base,...fields})),{...base,...fields});
  assert.deepEqual(readTrackStage(base),base);
  assert.equal(backgroundAsset(fields.backgroundMedia).kind,'image');
  for(const source of ['file:///private/logo.jpg','https://example.com/image','image:../logo']) {
    assert.equal(backgroundAsset(source),null);
    assert.equal(readStageBackground({backgroundMedia:source}).backgroundMedia,'cover');
  }
  const limits=readStageBackground({...fields,backgroundZoom:400,backgroundBlur:-2,backgroundX:Infinity,backgroundShade:92});
  assert.deepEqual([limits.backgroundZoom,limits.backgroundBlur,limits.backgroundX,limits.backgroundShade],[220,0,50,90]);
});
