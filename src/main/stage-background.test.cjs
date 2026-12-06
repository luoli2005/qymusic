const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {openLibrary} = require('./storage.cjs');
const {serveMedia} = require('./media.cjs');

test('background grants are profile-local, separate from music, stream ranges, and report moved files', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shipin-bg-'));
  const db = path.join(root, 'library.sqlite'), file = path.join(root, 'clip.webm');
  await fs.writeFile(file, '0123456789');
  let lib = openLibrary(db);
  t.after(async () => {lib.close();await fs.rm(root,{recursive:true,force:true});});
  assert.equal(lib.grantBackground('relative.mp4'),null);
  assert.equal(lib.grantBackground(path.join(root,'private.sqlite')),null);
  const token = lib.grantBackground(file);
  assert.match(token, /^video:[0-9a-f-]{36}$/);
  assert.equal(lib.grantBackground(file),token);
  const id = token.slice(6), url = 'qymedia://background/' + id;
  assert.equal((await serveMedia(new Request('qymedia://track/' + id),lib)).status,404);
  lib.close(); lib = openLibrary(db);
  const partial = await serveMedia(new Request(url,{headers:{Range:'bytes=2-5'}}),lib);
  assert.equal(partial.status,206);assert.equal(partial.headers.get('content-type'),'video/webm');
  assert.equal(await partial.text(),'2345');
  const foreign = openLibrary(path.join(root,'other.sqlite'));
  try { assert.equal((await serveMedia(new Request(url),foreign)).status,404); } finally {foreign.close();}
  await fs.unlink(file);
  assert.equal((await serveMedia(new Request(url),lib)).status,404);
});
