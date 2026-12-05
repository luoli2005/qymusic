'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { catalogReads } = require('./catalog.cjs');
const signal = new AbortController().signal;
test('QQ account adapter can only request the fixed playlist metadata operation and validated pages', async () => {
  let calls = 0;
  const rpc = 'music.srfDissInfo.DissInfo';
  const client = catalogReads('qq', async (url, options) => {
    ++calls;
    assert.equal(url, 'https://u.y.qq.com/cgi-bin/musicu.fcg');
    assert.equal(options.redirect, 'error');
    const body = JSON.parse(options.body);
    assert.deepEqual(Object.keys(body), [rpc]);
    assert.equal(body[rpc].param.disstid, 1000);
    assert.equal(body[rpc].param.song_begin, 100);
    assert.equal(body[rpc].param.song_num, 50);
    return Response.json({ code: 0, [rpc]: { code: 0, data: { dirinfo: {id:1000}, songlist:[] } } });
  }, signal);
  await client.qqPlaylistPage({ id:'1000', offset:100, limit:50 });
  await assert.rejects(client.qqPlaylistPage({ id:'abc', offset:0, limit:50 }));
  await assert.rejects(client.qqPlaylistPage({ id:'1000', offset:-1, limit:10 }));
  assert.equal(calls, 1);
  assert.equal(client.neteasePlaylistDetail, undefined);
});
test('NetEase catalog methods restrict hosts, numeric IDs and batch size', async () => {
  const requests = [];
  const client = catalogReads('netease', async url => { requests.push(new URL(url)); return Response.json({code:200}); }, signal);
  await client.neteasePlaylistDetail('321');
  await client.neteaseSongDetails(['2021',100]);
  assert.equal(requests[0].hostname,'music.163.com');
  assert.equal(requests[0].searchParams.get('id'),'321');
  assert.equal(requests[1].searchParams.get('ids'),'[2021,100]');
  assert.throws(()=>client.neteaseSongDetails(Array(201).fill('2')));
  assert.throws(()=>client.neteasePlaylistDetail('x'));
});
