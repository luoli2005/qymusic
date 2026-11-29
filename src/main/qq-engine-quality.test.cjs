'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {observeQQQuality,mediaBytes}=require('./qq-engine-quality.cjs');
const response=(size)=>({url:'https://isure.stream.qqmusic.qq.com/asset',mimeType:'audio/mp4',status:206,headers:{'Content-Range':'bytes 0-31/'+size}});
test('QQ quality matches the actual authorized transfer length with the selected recording and excludes previews',async()=>{
 const debuggerApi=Object.assign(new EventEmitter(),{sendCommand:async()=>{}});
 let credentials;
 const contents={debugger:debuggerApi,session:{fetch:async(url,opts)=>{
   credentials=opts.credentials;
   return Response.json({code:0,record:{code:0,data:{track_info:{mid:'test',interval:98,file:{size_96aac:1200206,size_try:481070,size_320mp3:3929032}}}}});
 }}};
 const quality=observeQQQuality(contents,{id:'test',duration:98});
 await new Promise(resolve=>setImmediate(resolve));
 const record=size=>debuggerApi.emit('message',{},'Network.responseReceived',{response:response(size)});
 record(481070);assert.deepEqual(quality.snapshot(),{});
 record(1200206);assert.deepEqual(quality.snapshot(),{codec:'AAC',bitrate:97976});assert.equal(credentials,'omit');
 record(3929032);assert.deepEqual(quality.snapshot(),{});
 quality.close();assert.equal(debuggerApi.listenerCount('message'),0);
});
test('unrelated hosts, incomplete length headers and invalid ranges cannot identify a rendition',()=>{
 const r=response(9200);
 assert.equal(mediaBytes({...r,url:'https://music.example/'}),null);
 assert.equal(mediaBytes({...r,headers:{'Content-Length':'32'}}),null);
 assert.equal(mediaBytes({...r,headers:{'Content-Range':'bytes 9-99/98'}}),null);
 assert.equal(mediaBytes({...r,mimeType:'image/jpeg'}),null);
});
