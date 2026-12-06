const assert = require('node:assert/strict');
const test = require('node:test');
const { restrictAppPermissions } = require('./app-permissions.cjs');
const { createInstalledFontAccess } = require('./installed-lyric-fonts.cjs');

test('only the main app document may request interactive fullscreen', () => {
  const origin = 'qyapp://app';
  const page = origin + '/index.html';
  let mainUrl = page;
  const main = { getURL: () => mainUrl };
  let request, check;
  restrictAppPermissions({
    setPermissionRequestHandler(fn) { request = fn; },
    setPermissionCheckHandler(fn) { check = fn; }
  }, () => main, origin);
  const frame = { isMainFrame: true, requestingUrl: page };
  const cases = [
    [main, 'fullscreen', frame, true],
    [main, 'automatic-fullscreen', frame, false],
    [main, 'media', frame, false],
    [main, 'fullscreen', { ...frame, isMainFrame: false }, false],
    [main, 'fullscreen', { ...frame, requestingUrl: 'https://example.org/' }, false],
    [{ getURL: () => page }, 'fullscreen', frame, false],
    [null, 'fullscreen', frame, false],
  ];
  for (const [contents, permission, details, expected] of cases) {
    let granted;
    request(contents, permission, value => { granted = value; }, details);
    assert.equal(granted, expected);
    assert.equal(check(contents, permission, origin + '/', details), expected);
  }
  assert.equal(check(main, 'fullscreen', 'qyapp://app.example/', frame), false);
  mainUrl = 'https://example.org/';
  assert.equal(check(main, 'fullscreen', origin, frame), false);
});

test('local font permission lasts only for an explicit listing on the trusted main frame', async () => {
  const origin = 'qyapp://app';
  const page = origin + '/index.html';
  const access = createInstalledFontAccess();
  let settle, check, request;
  const main = {
    getURL: () => page,
    executeJavaScript: () => new Promise(resolve => { settle = resolve; }),
  };
  restrictAppPermissions({
    setPermissionRequestHandler(fn) { request = fn; },
    setPermissionCheckHandler(fn) { check = fn; },
  }, () => main, origin, access.allows);
  const frame = { isMainFrame: true, requestingUrl: page };
  assert.equal(check(main, 'local-fonts', origin, frame), false);
  const listing = access.list(main);
  await assert.rejects(access.list(main), /正在读取/);
  for (const [contents, details, expected] of [
    [main, frame, true],
    [{getURL: () => page}, frame, false],
    [main, {...frame, isMainFrame: false}, false],
    [main, {...frame, requestingUrl: 'https://example.org/'}, false],
  ]) {
    request(contents, 'local-fonts', granted => assert.equal(granted, expected), details);
    assert.equal(check(contents, 'local-fonts', origin, details), expected);
  }
  assert.equal(check(main, 'local-fonts', 'https://example.org/', frame), false);
  assert.equal(check(main, 'media', origin, frame), false);
  settle([]);
  assert.deepEqual(await listing, []);
  assert.equal(check(main, 'local-fonts', origin, frame), false);
  main.executeJavaScript = async () => { throw Error('denied'); };
  await assert.rejects(access.list(main), /denied/);
  assert.equal(check(main, 'local-fonts', origin, frame), false);
});
