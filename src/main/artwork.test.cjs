'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { officialArtwork, qqAlbumCover, getTrackArtwork, getArtworkThumbnail } = require('./artwork.cjs');

test('only official album art CDN images reach the renderer', () => {
  assert.equal(officialArtwork('netease','http://p2.music.126.net/art/1.jpg?x=1'),
    'https://p2.music.126.net/art/1.jpg?param=600y600');
  assert.equal(officialArtwork('netease','https://p2.music.126.net.example.com/1.jpg'), null);
  assert.equal(qqAlbumCover('../redirect'), null);
  assert.equal(officialArtwork('qq',qqAlbumCover('test123')),qqAlbumCover('test123'));
});

test('legacy recordings can resolve current artwork from their matching provider recording', async () => {
  const response = data => async () => Response.json(data);
  const qq = {provider:'qq', id:'abc123'};
  const reply = mid => ({code:0, song:{code:0, data:{track_info:{mid, album:{mid:'album123'}}}}});
  assert.equal(await getTrackArtwork(qq,response(reply(qq.id))),qqAlbumCover('album123'));
  assert.equal(await getTrackArtwork(qq,response(reply('other'))),null);
  const netease = {provider:'netease',id:'1234'};
  assert.equal(await getTrackArtwork(netease,response({code:200,songs:[{id:5678,album:{picUrl:'https://p1.music.126.net/1.jpg'}}]})), null);
});

test('cover colors request only small public CDN images without login or redirects', async () => {
  const requests = [];
  const fetchImage = async (url, options) => {
    requests.push(url);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    return new Response(Buffer.from([255, 216, 255]), {headers: {'content-type': 'image/jpeg'}});
  };
  for (const input of [qqAlbumCover('album'), 'http://p2.music.126.net/a.jpg?param=999x999']) {
    assert.equal(await getArtworkThumbnail(input, fetchImage), 'data:image/jpeg;base64,/9j/');
  }
  assert.deepEqual(requests, [
    'https://y.gtimg.cn/music/photo_new/T002R90x90M000album.jpg',
    'https://p2.music.126.net/a.jpg?param=64y64',
  ]);
  assert.equal(await getArtworkThumbnail('https://other.example/art.jpg', fetchImage), null);
  assert.equal(requests.length, 2);
  const input = qqAlbumCover('album');
  assert.equal(await getArtworkThumbnail(input, async () => new Response('<svg/>', {headers:{'content-type':'image/svg+xml'}})), null);
  assert.equal(await getArtworkThumbnail(input, async () => new Response(Buffer.alloc(96 * 1024 + 1), {headers:{'content-type':'image/png'}})), null);
});
