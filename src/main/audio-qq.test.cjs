const test = require('node:test');
const assert = require('node:assert/strict');
const {resolveQQAudio} = require('./audio-qq.cjs');

const id = 's123';
const base = 'https://isure.stream.qqmusic.qq.com/';
function wave(seconds) {
  const rate = 8000;
  const dataSize = Math.round(seconds*rate)*2;
  const b = Buffer.alloc(44+dataSize);
  b.write('RIFF'); b.writeUInt32LE(36+dataSize,4); b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22);
  b.writeUInt32LE(rate,24); b.writeUInt32LE(rate*2,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34);
  b.write('data',36); b.writeUInt32LE(dataSize,40);
  return b;
}
function fixture(row = {}, data = {}, bytes = wave(3)) {
  const calls=[];
  const fetchPage = async (url, options) => {
    calls.push({url,options});
    if (options.method==='POST') return Response.json({code:0,request:{code:0,data:{
      retcode:0,sip:[base],midurlinfo:[{songmid:id,result:0,subcode:0,purl:'issued',...row}],...data}}});
    const size=Math.min(256*1024,bytes.length);
    return new Response(bytes.subarray(0,size),{status:206,headers:{'Content-Type':'audio/wav',
      'Content-Range':'bytes 0-'+(size-1)+'/'+bytes.length}});
  };
  return {calls,fetchPage};
}

test('QQ requests only the selected MID, honours business denial, rejects mismatched or untrusted links',async()=>{
  for(const [row,data] of [[{},{retcode:405}],[{purl:''},{}],[{songmid:'other'},{}],[{result:7},{}],
    [{purl:'https://evil.invalid/song'},{}],[{purl:'https://user@isure.stream.qqmusic.qq.com/song'},{}]]) {
    const f=fixture(row,data);
    const result=await resolveQQAudio({id,duration:3},f.fetchPage);
    assert.equal(result.status,'unavailable'); assert.equal(result.url,undefined); assert.equal(f.calls.length,1);
    const sent=JSON.parse(f.calls[0].options.body).request;
    assert.deepEqual(sent.param,{songmid:[id],songtype:[0]}); assert.equal(f.calls[0].options.credentials,'include');
  }
});

test('QQ labels a platform grant as complete only after matching the actual encoding and duration',async()=>{
  const f=fixture();
  const result=await resolveQQAudio({id,duration:3},f.fetchPage);
  assert.equal(result.status,'full'); assert.equal(result.duration,3); assert.equal(result.sampleRate,8000);
  assert.equal(result.bitrate,128000); assert.equal(result.mimeType,'audio/wav'); assert.ok(result.codec);
  assert.equal(f.calls[1].url,base+'issued'); assert.equal(f.calls[1].options.credentials,'omit');
  assert.equal(f.calls[1].options.redirect,'error'); assert.match(f.calls[1].options.headers.Range,/^bytes=0-/);
  assert.equal((await resolveQQAudio({id,duration:180},f.fetchPage)).status,'unavailable');
  assert.equal((await resolveQQAudio({id},f.fetchPage)).status,'unavailable');
});

test('QQ preserves explicit previews, even when the preview duration happens to match the expected duration',async()=>{
  const f=fixture({opi30surl:'issued'});
  const preview=await resolveQQAudio({id,duration:3},f.fetchPage);
  assert.equal(preview.status,'preview'); assert.ok(preview.codec); assert.equal(preview.duration,3);
  const distinct=fixture({opi30surl:'explicit-preview'});
  assert.equal((await resolveQQAudio({id,duration:200},distinct.fetchPage)).status,'preview');
  assert.equal(distinct.calls.length,3);
});

test('QQ withholds an URL for invalid media or invalid ID and preserves user cancellation',async()=>{
  const f=fixture({}, {}, Buffer.from('<html>网页内容不等于音频</html>'));
  assert.equal((await resolveQQAudio({id,duration:3},f.fetchPage)).status,'unavailable');
  assert.equal((await resolveQQAudio({id:'../forged'},()=>assert.fail('invalid id was requested'))).status,'unavailable');
  const aborted=AbortSignal.abort();
  await assert.rejects(resolveQQAudio({id,signal:aborted},async()=>{throw Error('cancelled')}),{name:'AbortError'});
});
