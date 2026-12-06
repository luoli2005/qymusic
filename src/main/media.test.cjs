const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, writeFile, rm, unlink } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { openLibrary } = require('./storage.cjs');
const { serveMedia, serveBundledAudio } = require('./media.cjs');

test('local media grants survive restart and serve only granted audio bytes', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'qymusic-test-'));
  const sqlite = path.join(folder, 'library.sqlite');
  const audioPath = path.join(folder, '夜曲 · 现场.mp3');
  await writeFile(audioPath, '0123456789');
  let library = openLibrary(sqlite);
  t.after(async () => { library.close(); await rm(folder, { force: true, recursive: true }); });
  assert.equal(library.grant(path.join(folder, 'private.txt')), null);
  const track = library.grant(audioPath);
  assert.equal(track.title, '夜曲 · 现场');
  assert.equal(track.origin, 'local');
  assert.ok(!track.url.includes(folder));
  const state = JSON.stringify({ version: 1, queue: [track] });
  library.save(state);
  library.close();
  library = openLibrary(sqlite);
  assert.equal(library.load(), state);
  assert.deepEqual(library.grant(audioPath), track);
  assert.throws(() => library.save('[]'));
  assert.equal(library.load(), state);
  const read = (range, method = 'GET', url = track.url) => serveMedia(new Request(url, {
    method, headers: range ? { Range: range } : {},
  }), library);
  assert.equal(await (await read()).text(), '0123456789');
  for (const [range, result, contentRange] of [
    ['bytes=2-5', '2345', 'bytes 2-5/10'],
    ['bytes=8-', '89', 'bytes 8-9/10'],
    ['bytes=-3', '789', 'bytes 7-9/10'],
    ['bytes=0-100', '0123456789', 'bytes 0-9/10'],
  ]) {
    const response = await read(range);
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('Content-Range'), contentRange);
    assert.equal(await response.text(), result);
  }
  const head = await read(null, 'HEAD');
  assert.equal(head.headers.get('Content-Length'), '10');
  assert.equal(head.headers.get('Content-Type'), 'audio/mpeg');
  assert.equal(await head.text(), '');
  const firstByte = await read('bytes=0-0');
  assert.equal(head.headers.get('ETag'), firstByte.headers.get('ETag'));
  await firstByte.arrayBuffer();
  assert.ok(head.headers.get('ETag'));
  assert.equal((await read('bytes=123-')).status, 416);
  assert.equal((await read(null, 'GET', 'qymedia://track/secret.txt')).status, 404);
  assert.equal((await read(null, 'POST')).status, 405);
  await unlink(audioPath);
  assert.equal((await read()).status, 404);
});


test('bundled demos advertise duration-seekable byte ranges inside the application', async () => {
  const response = await serveBundledAudio(new Request('qyapp://app/audio/night-sailing.m4a', {
    headers: { Range: 'bytes=320-351' },
  }), path.join(__dirname, '..', '..', 'public', 'audio', 'night-sailing.m4a'));
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('Accept-Ranges'), 'bytes');
  assert.match(response.headers.get('Content-Range'), /^bytes 320-351\/\d+$/);
  assert.equal((await response.arrayBuffer()).byteLength, 32);
});
