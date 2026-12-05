'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPlatformLyrics } = require('./lyrics.cjs');
const { encryptQrc } = require('qrc-decoder');

const netease = { provider: 'netease', id: '1234' };
const qq = { provider: 'qq', id: '00abcD33' };
const lrc = '[00:01.25]Fixture A\n[00:05.60]Fixture B';
const translation = '[00:01.25]译文甲\n[00:05.60]译文乙';
const json = data => async () => Response.json(data);
const encoded = text => Buffer.from(text).toString('base64');
const qqPayload = fields => ({ code: 0, lyric: { code: 0, data: { songID: 1234, crypt: 0, ...fields } } });

test('NetEase returns timed originals and translations from a fixed first-party source', async () => {
  const found = await getPlatformLyrics(netease, async (url, options) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin + endpoint.pathname, 'https://music.163.com/api/song/lyric');
    assert.equal(endpoint.searchParams.get('id'), netease.id);
    assert.equal(endpoint.searchParams.get('yv'), '-1');
    assert.equal(endpoint.searchParams.get('ytv'), '-1');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ code: 200, lrc: { lyric: lrc.replace('\n', '\r\n') }, tlyric: { lyric: translation } });
  });
  assert.deepEqual(found, { status: 'ready', lrc, translation });
});

test('NetEase supplies its optional word-timed transcript and matching translation', async () => {
  const wordTiming = '[1250,900](1250,400,0)Test (1800,350,0)line';
  const data = { code: 200, lrc: { lyric: lrc }, yrc: { lyric: wordTiming }, ytlrc: { lyric: translation } };
  assert.deepEqual(await getPlatformLyrics(netease, json(data)), {
    status:'ready', lrc, wordTiming, wordTranslation:translation,
  });
  data.yrc.lyric = 'unusable';
  assert.deepEqual(await getPlatformLyrics(netease, json(data)), { status:'ready', lrc });
});

test('explicit instrumental is distinct from missing lyrics, denial, and an untimed response', async () => {
  assert.deepEqual(await getPlatformLyrics(netease, json({ code: 200, pureMusic: true })), { status: 'instrumental' });
  for (const data of [
    { code: 200, uncollected: true }, { code: 401, pureMusic: true },
    { code: 200, lrc: { lyric: '[ar:fixture]\n[00:00.00]\nplain words' } },
  ]) assert.deepEqual(await getPlatformLyrics(netease, json(data)), { status: 'unavailable' });
});

test('QQ requests the stable recording MID and decodes public LRC with optional translation', async () => {
  const found = await getPlatformLyrics(qq, async (url, options) => {
    assert.equal(url, 'https://u.y.qq.com/cgi-bin/musicu.fcg');
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'omit');
    const {lyric:request,word} = JSON.parse(options.body);
    assert.deepEqual(word.param, { songMID: qq.id, trans:1, qrc:1, crypt:0 });
    assert.deepEqual(request.param, { songMID: qq.id, trans: 1 });
    return Response.json(qqPayload({ track: { mid: qq.id }, lyric: encoded(lrc), trans: encoded(translation) }));
  });
  assert.deepEqual(found, { status: 'ready', lrc, translation });
  const plain = await getPlatformLyrics(qq, json(qqPayload({ lyric: lrc, trans: encoded('') })));
  assert.deepEqual(plain, { status: 'ready', lrc });
  const instrumental = await getPlatformLyrics(qq, json(qqPayload({ lyric: encoded('[ar:fixture]\n[00:00.00]纯音乐，请欣赏') })));
  assert.deepEqual(instrumental, { status: 'instrumental' });
});

test('QQ reads the word sheet and keeps its line translation for the same recording', async () => {
  const sheet = '[1250,1050]Test (1250,500)&amp; (1750,50)go(1800,500)';
  const lyric = encryptQrc('<QrcInfos><LyricInfo><Lyric_1 LyricType="1" LyricContent="' + sheet + '" /></LyricInfo></QrcInfos>');
  const data = qqPayload({track:{mid:qq.id},lyric:encoded(lrc),trans:encoded(translation)});
  const word = {songID:1234,track:{mid:qq.id},qrc:1,crypt:0,lyric};
  const get = fields => getPlatformLyrics(qq,json({...data,word:{code:0,data:{...word,...fields}}}));
  assert.deepEqual(await get({}), {status:'ready',lrc,translation,wordFormat:'qrc',wordTiming:sheet.replace('&amp;', '&')});
  for (const fields of [{lyric:'garbage'}, {lyric:'00'.repeat(32769)}, {songID:4321}, {track:{mid:'other'}}, {qrc:0}]) {
    assert.deepEqual(await get(fields),{status:'ready',lrc,translation});
  }
});

test('mismatched, encrypted or malformed QQ responses and unsupported inputs are unavailable', async () => {
  for (const data of [
    qqPayload({ track: { mid: 'different' }, lyric: lrc }), qqPayload({ crypt: 1, lyric: lrc }),
    qqPayload({ songID: 0, lyric: lrc }), qqPayload({ lyric: 'invalid encoded text' }),
    { code: 0, lyric: { code: 401, data: { songID: 1234, lyric: lrc } } },
  ]) assert.deepEqual(await getPlatformLyrics(qq, json(data)), { status: 'unavailable' });
  let externalRequests = 0;
  for (const input of [{ provider: 'netease', id: '2&next=5' }, { provider: 'qq', id: '/' }, { provider: 'test', id: '123' }]) {
    assert.deepEqual(await getPlatformLyrics(input, () => { externalRequests++; }), { status: 'unavailable' });
  }
  assert.equal(externalRequests, 0);
});

test('rejects oversized content without a declared length and handles denied or offline sources', async () => {
  const huge = 'x'.repeat(1024 * 1024);
  for (const fetchPage of [
    json({ code: 200, lrc: { lyric: lrc }, junk: huge }),
    json({ code: 200, lrc: { lyric: lrc + 'x'.repeat(256 * 1024) } }),
    async () => new Response('', { status: 429 }),
    async () => { throw new TypeError('offline'); },
  ]) assert.deepEqual(await getPlatformLyrics(netease, fetchPage), { status: 'unavailable' });
});
