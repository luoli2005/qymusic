const assert = require('node:assert/strict');
const test = require('node:test');
const { restrictAppPermissions } = require('./app-permissions.cjs');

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
