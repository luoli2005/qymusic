'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {observeQQQuality,mediaBytes,matchQQFile,catalogueFiles}=require('./qq-engine-quality.cjs');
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
 record(1200206);assert.deepEqual(quality.snapshot(),{codec:'AAC',bitrate:97976,rendition:'other',nominalBitrate:96000});assert.equal(credentials,'omit');
 record(3929032);assert.deepEqual(quality.snapshot(),{});
 quality.close();assert.equal(debuggerApi.listenerCount('message'),0);
});
test('the recording catalogue identifies 320 and lossless formats independently from the song MID',async()=>{
 const details={mid:'songMid',interval:100,file:{media_mid:'assetMid',size_320mp3:4000000,size_flac:12000000,size_try:480000}};
 const catalog=await catalogueFiles('songMid',async()=>Response.json({code:0,record:{code:0,data:{track_info:details}}}));
 assert.equal(catalog.mediaMid,'assetMid');
 assert.deepEqual(matchQQFile(catalog,4000000,'MP3'),{bytes:4000000,codec:'MP3',rendition:'320',nominalBitrate:320000});
 assert.deepEqual(matchQQFile(catalog,12000000,'FLAC'),{bytes:12000000,codec:'FLAC',rendition:'lossless'});
 assert.equal(matchQQFile(catalog,4000000,'AAC'),undefined);
 const aac={codec:'AAC',bytes:1000000,rendition:'other',nominalBitrate:96000};
 assert.equal(matchQQFile({files:[aac]},1000000,'MPEG-4/AAC'),aac);
 assert.equal(matchQQFile({...catalog,previewBytes:4000000},4000000,'MP3'),undefined);
 assert.equal(matchQQFile({...catalog,files:catalog.files.concat(catalog.files)},4000000,'MP3'),undefined);
});
test('unrelated hosts, incomplete length headers and invalid ranges cannot identify a rendition',()=>{
 const r=response(9200);
 assert.equal(mediaBytes({...r,url:'https://music.example/'}),null);
 assert.equal(mediaBytes({...r,headers:{'Content-Length':'32'}}),null);
 assert.equal(mediaBytes({...r,headers:{'Content-Range':'bytes 9-99/98'}}),null);
 assert.equal(mediaBytes({...r,mimeType:'image/jpeg'}),null);
});
