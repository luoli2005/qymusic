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

test('a QQ-issued HTTP CDN base is upgraded to HTTPS without changing the relative grant',async()=>{
  const issuedPath='assets/song.flac?grant=fake-test-grant';
  const f=fixture({purl:issuedPath},{sip:['http://aqqmusic.tc.qq.com/']});
  const result=await resolveQQAudio({id,duration:3},f.fetchPage);
  assert.equal(result.status,'full');
  assert.equal(f.calls[1].url,'https://aqqmusic.tc.qq.com/'+issuedPath);
  assert.equal(f.calls[1].options.credentials,'omit');
  for (const bad of ['http://outside.invalid/','http://user@aqqmusic.tc.qq.com/','http://aqqmusic.tc.qq.com:8080/']) {
    const untrusted=fixture({purl:issuedPath},{sip:[bad]});
    assert.equal((await resolveQQAudio({id,duration:3},untrusted.fetchPage)).status,'unavailable');
    assert.equal(untrusted.calls.length,1);
  }
});

test('a temporary CDN failure uses another issued mirror of the same grant, while previews and denial are respected',async()=>{
  const mirrors=['http://aqqmusic.tc.qq.com/', 'https://aqqmusic.tc.qq.com/', base];
  const first='https://aqqmusic.tc.qq.com/issued', second=base+'issued';
  for (const [code,clip,status] of [[503,'','full'],[503,first,'preview'],[403,'','unavailable']]) {
    const f=fixture({opi30surl:clip},{sip:mirrors});
    const attempted=[];
    const fetchPage=async(url,options)=>{
      if (options.method!=='POST') {
        attempted.push(url);
        assert.equal(options.credentials,'omit');
        if (url===first) return new Response(null,{status:code});
      }
      return f.fetchPage(url,options);
    };
    const source=await resolveQQAudio({id,duration:3},fetchPage);
    assert.equal(source.status,status);
    assert.deepEqual(attempted,code===403 ? [first] : [first,second]);
    if (code!==403) assert.equal(source.url,second);
  }
});

test('QQ uses only its own grant-scoped login for the first-party RPC and rechecks it after logout',async()=>{
  const f = fixture();
  const entries = new Map([['uin','o00012345'],['qqmusic_key','test-session']]);
  const reads = new Set();
  const cookies = {async get({url,name}) {
    assert.equal(url,'https://u.y.qq.com/cgi-bin/musicu.fcg');
    reads.add(name);
    return entries.has(name) ? [{value:entries.get(name)}] : [];
  }};
  const result = await resolveQQAudio({id,duration:3},f.fetchPage,cookies);
  assert.equal(result.status,'full');
  const rpc = f.calls[0];
  assert.equal(rpc.url,'https://u.y.qq.com/cgi-bin/musicu.fcg');
  assert.equal(rpc.options.redirect,'error');
  assert.equal(rpc.options.credentials,'include');
  assert.equal(new Headers(rpc.options.headers).has('cookie'),false);
  const {comm,request} = JSON.parse(rpc.options.body);
  assert.equal(comm.authst,'test-session');
  assert.equal(comm.uin,'12345');
  assert.equal(request.param.uin,'12345');
  assert.equal(request.param.loginflag,1);
  assert.match(request.param.guid,/^[0-9]{8}$/);
  assert.deepEqual(request.param.songmid,[id]);
  assert.equal(f.calls[1].options.credentials,'omit');
  assert.equal(JSON.stringify([f.calls[1],result]).includes('test-session'),false);

  entries.clear();
  await resolveQQAudio({id,duration:3},f.fetchPage,cookies);
  const loggedOut = JSON.parse(f.calls[2].options.body);
  assert.equal(loggedOut.comm,undefined);
  assert.equal(loggedOut.request.param.loginflag,undefined);
  assert.ok(Array.from(reads).every(name=>['uin','qm_keyst','qqmusic_key','music_key','wxskey','login_type'].includes(name)));
});

test('a WeChat login uses its own account, and stale or incomplete sessions cannot yield a grant',async()=>{
  for (const [key,wxuin,expectedUin] of [['test-key','00111','111'],['test-key','x1y1',undefined],[undefined,'00111',undefined]]) {
    const values = {login_type:'2',uin:'222',wxuin,wxskey:key};
    const cookies = {async get({name}) {return values[name] ? [{value:values[name]}] : [];}};
    const f = fixture({}, {retcode:405});
    const result = await resolveQQAudio({id,duration:3},f.fetchPage,cookies);
    assert.equal(result.status,'unavailable');
    assert.equal(f.calls.length,1);
    assert.equal(JSON.parse(f.calls[0].options.body).comm?.uin,expectedUin);
  }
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

function mp3(index,frameBytes) {
  const bytes = Buffer.alloc(115*frameBytes);
  for (let offset=0; offset<bytes.length; offset+=frameBytes) {
    Buffer.from([0xff,0xfb,index,0]).copy(bytes,offset);
  }
  return bytes;
}

function qualityFixture({file, grant, bytes, trackMid=id}) {
  const requests=[];
  const fetchPage=async (url,options)=>{
    if (options.method !== 'POST') {
      assert.equal(options.credentials,'omit');
      assert.equal(url,base+'issued');
      return new Response(bytes,{status:206,headers:{'Content-Type':'audio/mpeg',
        'Content-Range':'bytes 0-'+(bytes.length-1)+'/'+bytes.length}});
    }
    const payload=JSON.parse(options.body);
    if (payload.record) {
      assert.equal(options.credentials,'omit');
      assert.deepEqual(payload.record.param,{song_mid:id});
      return Response.json({code:0,record:{code:0,data:{track_info:{mid:trackMid,interval:3,file}}}});
    }
    assert.equal(options.credentials,'include');
    const param=payload.request.param;
    requests.push(param);
    const row=grant(param.filename?.[0]);
    if (row === null) return Response.json({code:403});
    return Response.json({code:0,request:{code:0,data:{retcode:0,sip:[base],
      midurlinfo:[{songmid:id,result:0,...row}]}}});
  };
  return {requests,fetchPage};
}

test('a denied FLAC rendition falls back to a catalogue-listed 320 kbps grant for the same recording',async()=>{
  const bytes=mp3(0xe0,1044);
  const f=qualityFixture({bytes,file:{media_mid:'asset',size_flac:500000,size_320mp3:bytes.length},
    grant:filename=>filename.endsWith('.flac') ? {result:1043,purl:'denied'} : {purl:'issued'}});
  const result=await resolveQQAudio({id,duration:3,quality:'lossless'},f.fetchPage);
  assert.deepEqual(f.requests,[
    {songmid:[id],songtype:[0],filename:['F000asset.flac']},
    {songmid:[id],songtype:[0],filename:['M800asset.mp3']},
  ]);
  assert.equal(result.status,'full');
  assert.equal(result.codec,'MP3');
  assert.equal(result.bitrate,320000);
  assert.equal(result.rendition,'320');
  assert.equal(result.nominalBitrate,320000);
});

test('FLAC verification reads the issued media header and matches the complete asset length',async()=>{
  const bytes=Buffer.alloc(4096);
  bytes.write('fLaC'); bytes[4]=0x80; bytes[7]=34;
  bytes.writeUInt16BE(4096,8); bytes.writeUInt16BE(4096,10);
  bytes.writeBigUInt64BE((44100n<<44n)|(1n<<41n)|(15n<<36n)|132300n,18);
  const f=qualityFixture({bytes,file:{media_mid:'asset',size_flac:bytes.length},grant:()=>({purl:'issued'})});
  const result=await resolveQQAudio({id,duration:3,quality:'lossless'},f.fetchPage);
  assert.equal(result.status,'full');
  assert.equal(result.rendition,'lossless');
  assert.equal(result.codec,'FLAC');
  assert.equal(result.nominalBitrate,undefined);
  assert.equal(f.requests.length,1);
});

test('a 320 preference reports the observed 128 kbps rendition even when the grant names 320',async()=>{
  const bytes=mp3(0x90,417);
  const file={media_mid:'asset',size_320mp3:120060,size_128mp3:bytes.length};
  const grant=()=>({purl:'issued',filename:'M800asset.mp3'});
  const f=qualityFixture({bytes,file,grant});
  const result=await resolveQQAudio({id,duration:3,quality:'320'},f.fetchPage);
  assert.equal(result.status,'full');
  assert.equal(result.rendition,'other');
  assert.equal(result.nominalBitrate,128000);
  assert.equal(result.bitrate,128000);
  assert.equal(f.requests.length,1);
  for (const extra of [{size_try:bytes.length},{size_320mp3:bytes.length}]) {
    const ambiguous=qualityFixture({bytes,file:{...file,...extra},grant});
    const source=await resolveQQAudio({id,duration:3,quality:'320'},ambiguous.fetchPage);
    assert.equal(source.rendition,undefined);
    assert.equal(source.nominalBitrate,undefined);
  }
});

test('missing catalogue variants use the default request and a session-wide rejection stops resolution',async()=>{
  const bytes=mp3(0x90,417);
  const grant=()=>({purl:'issued'});
  for (const selection of [{file:{media_mid:'asset',size_128mp3:bytes.length}},
    {file:{size_320mp3:120060}}, {file:{media_mid:'asset',size_320mp3:120060},trackMid:'other'}]) {
    const f=qualityFixture({bytes,grant,...selection});
    assert.equal((await resolveQQAudio({id,duration:3,quality:'320'},f.fetchPage)).status,'full');
    assert.deepEqual(f.requests,[{songmid:[id],songtype:[0]}]);
  }
  const denied=qualityFixture({bytes,file:{media_mid:'asset',size_flac:500000,size_320mp3:120060},grant:()=>null});
  assert.equal((await resolveQQAudio({id,duration:3,quality:'lossless'},denied.fetchPage)).status,'unavailable');
  assert.equal(denied.requests.length,1);
});

test('an explicit preview from a quality request leaves room for a full default grant',async()=>{
  const bytes=mp3(0x90,417);
  const file={media_mid:'asset',size_320mp3:120060,size_128mp3:bytes.length};
  for (const available of [true,false]) {
    const grant=filename=>filename ? {opi30surl:'issued'} : {purl:available ? 'issued' : ''};
    const f=qualityFixture({bytes,file,grant});
    const result=await resolveQQAudio({id,duration:3,quality:'320'},f.fetchPage);
    assert.equal(result.status,available ? 'full' : 'preview');
    assert.equal(result.rendition,available ? 'other' : undefined);
    assert.deepEqual(f.requests,[{songmid:[id],songtype:[0],filename:['M800asset.mp3']},
      {songmid:[id],songtype:[0]}]);
  }
});
