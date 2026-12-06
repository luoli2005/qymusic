const { open, readFile } = require('node:fs/promises');
const { extname } = require('node:path');
const { Readable } = require('node:stream');
const { audioTypes, backgroundTypes } = require('./storage.cjs');

function byteRange(header, size) {
  if (!header) return { start: 0, end: size - 1 };
  const parts = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!parts || !(parts[1] || parts[2]) || size === 0) return null;
  if (!parts[1]) {
    const suffix = Number(parts[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(parts[1]);
  const end = parts[2] ? Number(parts[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return null;
  return { start, end: Math.min(end, size - 1) };
}

function mediaRange(request, filePath, size, types) {
  const requested = request.headers.get('range');
  const range = byteRange(requested, size);
  if (!range) return { options: { status: 416, headers: { 'Content-Range': 'bytes */' + size } } };
  const headers = {
    'Content-Type': types.get(extname(filePath).slice(1).toLowerCase()),
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(range.end - range.start + 1),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': 'qyapp://app',
  };
  if (requested) headers['Content-Range'] = 'bytes ' + range.start + '-' + range.end + '/' + size;
  const options = { status: requested ? 206 : 200, headers };
  return { range, options };
}

async function serveBundledAudio(request, filePath) {
  // Bundled recordings are sub-megabyte ASAR assets; read them through Electron's archive-aware API.
  const bytes = await readFile(filePath);
  const { range, options } = mediaRange(request, filePath, bytes.length, audioTypes);
  const body = range && request.method !== 'HEAD' ? bytes.subarray(range.start, range.end + 1) : null;
  return new Response(body, options);
}

async function serveMedia(request, library) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
  const url = new URL(request.url);
  const matched = /^\/([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/.exec(url.pathname);
  if (!matched) return new Response(null, {status: 404});
  const isBackground = url.hostname === 'background';
  const filePath = isBackground ? library.resolveBackground(matched[1]) : url.hostname === 'track' && library.resolveFile(matched[1]);
  if (!filePath) return new Response(null, { status: 404 });
  let handle;
  try {
    handle = await open(filePath, 'r');
    const info = await handle.stat();
    if (!info.isFile()) return new Response(null, { status: 404 });
    if (url.hostname === 'track' && !await library.matchesOpenedFile(matched[1],filePath,handle)) return new Response(null,{status:404});
    const { range, options } = mediaRange(request, filePath, info.size, isBackground ? backgroundTypes : audioTypes);
    if (!range) return new Response(null, options);
    if (!isBackground) {
      options.headers.ETag = '"' + [info.size, info.mtimeMs, info.ctimeMs].join('-') + '"';
      options.headers['Access-Control-Expose-Headers'] = 'ETag';
    }
    if (request.method === 'HEAD' || info.size === 0) return new Response(null, options);
    const stream = handle.createReadStream({ ...range, autoClose: true, signal: request.signal });
    handle = null;
    return new Response(Readable.toWeb(stream), options);
  } catch {
    return new Response(null, { status: 404 });
  } finally {
    if (handle) await handle.close();
  }
}

module.exports = { serveMedia, serveBundledAudio };
