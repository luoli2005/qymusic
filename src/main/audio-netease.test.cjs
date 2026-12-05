'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveNeteaseAudio } = require('./audio-netease.cjs');

const track = { id: '123', duration: 245 };
const item = {
  id: 123, code: 200, url: 'http://m701.music.126.net/recording.mp3',
  type: 'mp3', encodeType: 'mp3', br: 192000, time: 245123, freeTrialInfo: null,
};

function source(playback, songDetails, media) {
  const requests = [], probes = [];
  const fetchPage = async (rawUrl, options) => {
    const url = new URL(rawUrl);
    if (url.hostname === 'm701.music.126.net') {
      probes.push(options);
      assert.equal(options.credentials,'omit');
      assert.match(options.headers.Range,/^bytes=0-\d+$/);
      return media ? media() : new Response(null,{status:403});
    }
    requests.push(url);
    assert.equal(url.origin, 'https://music.163.com');
    assert.deepEqual(JSON.parse(url.searchParams.get('ids')), [123]);
    assert.equal(options.credentials, 'include');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers, undefined);
    if (url.pathname === '/api/song/detail') return Response.json(songDetails);
    assert.equal(url.pathname, '/api/song/enhance/player/url');
    return Response.json(playback);
  };
  return { requests, probes, fetchPage };
}

test('authorized full stream uses actual returned codec and bitrate and only HTTPS media', async () => {
  const { requests, fetchPage } = source({ code: 200, data: [{ ...item, id: 444, br: 320000 }, item] });
  const result = await resolveNeteaseAudio(track, fetchPage);
  assert.deepEqual(result, { status: 'full', url: 'https://m701.music.126.net/recording.mp3',
    codec: 'MP3', bitrate: 192000, duration: 245.123 });
  assert.equal(requests.length, 1);
});

test('missing catalogue duration is checked independently in the same official session', async () => {
  const { requests, fetchPage } = source({ code: 200, data: [item] },
    { code: 200, songs: [{ id: 444, duration: 12000 }, { id: 123, duration: 245123 }] });
  const result = await resolveNeteaseAudio({ id: '123' }, fetchPage);
  assert.equal(result.status, 'full');
  assert.deepEqual(requests.map(url => url.pathname), ['/api/song/enhance/player/url', '/api/song/detail']);
  const mismatched = source({ code: 200, data: [item] }, { code: 200, songs: [{ id: 444, duration: 245123 }] });
  assert.equal((await resolveNeteaseAudio({ id: '123' }, mismatched.fetchPage)).url, undefined);
});

test('explicit trial takes precedence over full reported runtime; short streams remain previews', async () => {
  for (const [record, duration] of [
    [{ ...item, freeTrialInfo: { start: 70, end: 100 } }, 30],
    [{ ...item, time: 20000 }, 20],
    [{ ...item, freeTrialInfo: {} }, undefined],
  ]) {
    const api = source({ code: 200, data: [record] });
    const result = await resolveNeteaseAudio(track, api.fetchPage);
    assert.equal(result.status, 'preview');
    assert.equal(result.duration, duration);
    assert.ok(result.message);
    assert.equal(api.requests.length, 1);
  }
});

test('denied or absent rights never produce media and are never retried on another path', async () => {
  for (const playback of [{ code: 401 }, { code: 200, data: [{ ...item, code: -110, url: null }] },
    { code: 200, data: [{ ...item, id: 7 }] }, { code: 200, data: [{ ...item, code: 403 }] },
    { code: 200, data: [{ ...item, time: 0 }] }, { code: 200, data: [{ ...item, freeTrialInfo: undefined }] }]) {
    const { requests, fetchPage } = source(playback);
    const result = await resolveNeteaseAudio(track, fetchPage);
    assert.equal(result.status, 'unavailable'); assert.equal(result.url, undefined);
    assert.equal(requests.length, 1);
  }
});

test('foreign URLs, embedded credentials and protected formats are rejected', async () => {
  for (const changes of [{ url: 'https://m701.music.126.net.outside.test/song' },
    { url: 'http://user@example.music.126.net/song' }, { url: 'https://example.music.126.net:8123/song' },
    { url: 'file:///recording' }, { encodeType: 'ncm' }, { type: 'ncm' }]) {
    const api = source({ code: 200, data: [{ ...item, ...changes }] });
    const result = await resolveNeteaseAudio(track, api.fetchPage);
    assert.equal(result.status, 'unavailable'); assert.equal(result.url, undefined);
  }
});

test('unreported bitrate stays absent; identifiers and upstream failures produce an explicit outcome', async () => {
  const api = source({ code: 200, data: [{ ...item, br: 0 }] });
  const full = await resolveNeteaseAudio(track, api.fetchPage);
  assert.equal(full.status, 'full'); assert.equal(full.bitrate, undefined);
  for (const id of ['1&br=123', '1e2', '9007199254740992', '0']) {
    let called = false;
    const result = await resolveNeteaseAudio({ id }, () => { called = true; });
    assert.equal(result.status, 'unavailable'); assert.equal(called, false);
  }
  const failure = await resolveNeteaseAudio(track, () => new Response(null, { status: 503 }));
  assert.equal(failure.status, 'unavailable'); assert.equal(failure.url, undefined);
});

test('an actual FLAC header overrides a contradictory MP3 label and bitrate without fetching the whole recording',async()=>{
  const duration=214.153, sampleRate=44100, sampleCount=Math.round(duration*sampleRate);
  const header=Buffer.alloc(64);
  header.write('fLaC'); header[4]=0x80; header[7]=34;
  header.writeUInt16BE(4096,8); header.writeUInt16BE(4096,10);
  header.writeBigUInt64BE((BigInt(sampleRate)<<44n)|(1n<<41n)|(15n<<36n)|BigInt(sampleCount),18);
  const size=22_910_000;
  const api=source({code:200,data:[{...item,time:214153,br:856915}]},null,()=>new Response(header,{
    status:206,headers:{'Content-Range':'bytes 0-63/'+size,'Content-Type':'audio/mpeg'}
  }));
  const r=await resolveNeteaseAudio({id:'123',duration},api.fetchPage);
  assert.equal(r.status,'full'); assert.equal(r.codec,'FLAC'); assert.equal(r.sampleRate,sampleRate);
  assert.equal(r.bitrate,Math.round((size-42)*8/(sampleCount/sampleRate)));
  assert.equal(api.probes.length,1);
});

test('range failure preserves playable media and suppresses conflicting quality; consistent file size supplies average bitrate',async()=>{
  for(const contradictory of [{br:856915},{type:'mp3',encodeType:'flac'}]) {
    const api=source({code:200,data:[{...item,...contradictory}]});
    const r=await resolveNeteaseAudio(track,api.fetchPage);
    assert.equal(r.status,'full'); assert.ok(r.url); assert.equal(r.codec,undefined); assert.equal(r.bitrate,undefined);
  }
  const avg=source({code:200,data:[{...item,type:'flac',encodeType:'flac',size:23_000_000,br:999000}]});
  const r=await resolveNeteaseAudio(track,avg.fetchPage);
  assert.equal(r.status,'full'); assert.equal(r.codec,'FLAC'); assert.equal(r.bitrate,Math.round(23_000_000*8/245.123));
  const inconsistent=source({code:200,data:[{...item,br:856915,size:23_000_000}]});
  const measured=await resolveNeteaseAudio(track,inconsistent.fetchPage);
  assert.equal(measured.codec,undefined); assert.equal(measured.bitrate,Math.round(23_000_000*8/245.123));
  const clip=source({code:200,data:[{...item,type:'flac',encodeType:'flac',size:23_000_000,br:0,freeTrialInfo:{start:0,end:30}}]});
  const preview=await resolveNeteaseAudio(track,clip.fetchPage);
  assert.equal(preview.status,'preview'); assert.equal(preview.bitrate,undefined);
});
