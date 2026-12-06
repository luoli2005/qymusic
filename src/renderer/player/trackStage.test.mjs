import assert from 'node:assert/strict';
import test from 'node:test';
import { stageSnapshot, readTrackStage } from '../../shared/stage.ts';
import { PlayerController } from './controller.ts';

const scene = { visualStage: 'galaxy', sceneDensity: 27, sceneIntensity: 83 };

test('a recording stores only its stage selection and effect parameters', () => {
  const global = { ...scene, mode: 'dark', motion: false, accent: 'mint', translatedLyrics: false };
  assert.deepEqual(stageSnapshot(global), scene);
  assert.deepEqual(readTrackStage(global), scene);
  for (const invalid of [null, [], {}, { ...scene, visualStage: 'old-unknown-mode' },
    { ...scene, sceneIntensity: 101 }, { ...scene, sceneDensity: '28' }]) assert.equal(readTrackStage(invalid), undefined);
});

test('a pin follows the provider recording ID across metadata sync, queue changes and restart; unpin removes it', async () => {
  const qq = { id: 'qq:002eCtZn2FfsqL', origin: 'qq', title: 'unhappy', artist: 's0rrow' };
  const sameName = { ...qq, id: 'local:sample', origin: 'local' };
  let json = JSON.stringify({ version: 1, library: [qq, sameName], queue: [qq.id, sameName.id], currentId: qq.id });
  const storage = { read: () => json, write: value => { json = value; } };
  let player = new PlayerController({ storage });
  assert.equal(readTrackStage(player.getSnapshot().current.stageScene), undefined);
  player.addTracks([{ ...qq, stageScene: scene }]);
  player.syncImportedPlaylist({provider:'qq', id:'sample', url:'https://y.qq.com/n/ryqq/playlist/1'}, '测试歌单', [{ ...qq, album: 'updated' }], true);
  player.setQueue([sameName, qq]);
  await player.save();
  player = new PlayerController({ storage });
  const { current, queue } = player.getSnapshot();
  assert.deepEqual(current.stageScene, scene);
  assert.equal(current.album, 'updated');
  assert.equal(queue[0].stageScene, undefined);
  player.addTracks([{ ...current, stageScene: undefined }]);
  await player.save();
  assert.equal(Object.hasOwn(JSON.parse(json).library.find(t => t.id === qq.id), 'stageScene'), false);
  assert.equal(readTrackStage(new PlayerController({ storage }).getSnapshot().current.stageScene), undefined);
});
