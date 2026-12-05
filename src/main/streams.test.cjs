const test = require('node:test');
const assert = require('node:assert/strict');
const {createStreams} = require('./streams.cjs');
const allowed = 'https://media.music.126.net/example.mp3';
test('the audio element receives the verified FLAC format even when the CDN declares MP3', async () => {
  const streams=createStreams(()=>async()=>new Response(new Uint8Array([102,76,97,67]),{
    status:206,headers:{'Content-Type':'audio/mpeg','Content-Range':'bytes 0-3/13127781'}
  }),{qq:async()=>({status:'full',url:'https://stream.qqmusic.qq.com/track',codec:'FLAC'})});
  const grant=await streams.resolve({provider:'qq',id:'track',quality:'lossless'});
  const media=await streams.serve(new Request(grant.url,{headers:{Range:'bytes=0-3'}}));
  assert.equal(media.headers.get('Content-Type'),'audio/flac');
  assert.equal(media.headers.get('Content-Range'),'bytes 0-3/13127781');
  streams.close();
});
test('only supported QQ quality preferences reach a provider, and the grant reports the measured tier',async()=>{
  const prefs=[];
  const resolver=async track=>{
    prefs.push(track.quality);
    return {status:'full',url:'https://stream.qqmusic.qq.com/audio',rendition:'other',nominalBitrate:96000};
  };
  const streams=createStreams(()=>{}, {qq:resolver,netease:resolver});
  for(const quality of ['320','lossless','unknown','auto']){
    const result=await streams.resolve({provider:'qq',id:'track',quality});
    assert.equal(result.rendition,'other');
    assert.equal(result.nominalBitrate,96000);
  }
  await streams.resolve({provider:'netease',id:'123',quality:'320'});
  assert.deepEqual(prefs,['320','lossless',undefined,undefined,undefined]);
  streams.close();
});
test('a platform grant exposes only a local media handle and forwards byte ranges without cookies', async () => {
  const streams = createStreams(provider => async (url, options) => {
    assert.equal(provider, 'netease');
    assert.equal(url, allowed);
    assert.equal(options.headers.Range, 'bytes=0-2');
    assert.equal(options.credentials, 'omit');
    return new Response(Uint8Array.from([10,20,30]), {status:206,headers:{
      'Content-Range':'bytes 0-2/250','Content-Type':'audio/mpeg','Content-Length':'3','Set-Cookie':'forbidden'
    }});
  }, {netease: async () => ({status:'full',url:allowed,codec:'MP3',bitrate:320000,duration:150})});
  const grant = await streams.resolve({provider:'netease',id:'17'});
  assert.match(grant.url,/^qystream:\/\/track\//);
  const media = await streams.serve(new Request(grant.url,{headers:{Range:'bytes=0-2'}}));
  assert.equal(media.status,206);
  assert.equal(media.headers.get('Access-Control-Allow-Origin'),'qyapp://app');
  assert.equal(media.headers.get('Content-Range'),'bytes 0-2/250');
  assert.equal(media.headers.has('Set-Cookie'),false);
  assert.deepEqual([...new Uint8Array(await media.arrayBuffer())],[10,20,30]);
  streams.close();
  assert.equal((await streams.serve(new Request(grant.url))).status,404);
});
test('grants reject unrelated domains and never follow an external media redirect', async () => {
  let upstream = 'https://other.invalid/audio.mp3';
  const streams = createStreams(() => async () => new Response(null,{status:302,headers:{Location:'https://other.invalid'}}),
    {netease:async () => ({status:'full',url:upstream})});
  const input = {provider:'netease',id:'42'};
  assert.equal((await streams.resolve(input)).status,'unavailable');
  upstream = allowed;
  const grant = await streams.resolve(input);
  assert.equal((await streams.serve(new Request(grant.url))).status,502);
  assert.equal((await streams.serve(new Request(grant.url,{method:'POST'}))).status,405);
});
