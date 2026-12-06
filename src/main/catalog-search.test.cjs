'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { searchCatalog } = require('./catalog-search.cjs');
test('QQ catalog preserves source recording ID, album and page without account credentials', async () => {
  const list = Array.from({length:12}, (_,i) => ({songmid: 'abc'+i, songname:'同名歌', singer:[{name:'歌手'}],
    albummid:'album1', albumname:'演出版', interval:98}));
  const input = {provider:'qq', query:' A&B ', page:2};
  const page = await searchCatalog(input, async (url,options) => {
    const params = new URL(url).searchParams;
    assert.equal(params.get('w'),'A&B'); assert.equal(params.get('p'),'2');
    assert.equal(options.credentials,'omit');
    return Response.json({code:0, data:{song:{totalnum:25, list}}});
  });
  assert.equal(page.more,true); assert.equal(page.songs.length,12);
  assert.deepEqual([page.songs[0].id, page.songs[0].album, page.songs[0].provider],['abc0','演出版','qq']);
});
test('NetEase uses an offset and handles the last page, no results and provider denial', async () => {
  const input = {provider:'netease',query:'同名歌',page:2};
  const page = await searchCatalog(input, async url => {
    assert.equal(new URL(url).searchParams.get('offset'),'12');
    return Response.json({code:200,result:{songCount:13,songs:[{id:2,name:'歌',artists:[{name:'人'}],album:{name:'专辑'},duration:12345}]}});
  });
  assert.equal(page.more,false); assert.equal(page.songs[0].duration,12.345);
  assert.deepEqual(await searchCatalog(input,async()=>Response.json({code:200,result:{songCount:0}})),{songs:[],more:false});
  await assert.rejects(searchCatalog(input,async()=>Response.json({code:403})));
  await assert.rejects(searchCatalog({...input,page:-1},()=>assert.fail()));
});
