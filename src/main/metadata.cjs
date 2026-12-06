const {replayGainTags} = require('./replay-gain.cjs');

async function readReplayGainTags(filePath, opened) {
  const {parseStream} = await import('music-metadata');
  const metadata = await parseStream(opened.stream, {path:filePath,size:opened.size}, {skipCovers:true,duration:false});
  return replayGainTags(metadata) ?? null;
}

async function readTrackTags(track, filePath, opened) {
  try {
    const { parseFile, parseStream, TimestampFormat } = await import('music-metadata');
    const options = { duration: true, skipCovers: true };
    const metadata = opened
      ? await parseStream(opened.stream, {path:filePath, size:opened.size}, options)
      : await parseFile(filePath, options);
    const { common, format } = metadata;
    const lyricTag = common.lyrics?.find((tag) =>
      tag.timeStampFormat === TimestampFormat.milliseconds && tag.syncText?.length
    );
    const lyrics = lyricTag?.syncText
      .filter((line) => Number.isFinite(line.timestamp) && line.timestamp >= 0 && line.text?.trim())
      .map((line) => ({ time: line.timestamp / 1000, text: line.text }))
      .sort((a, b) => a.time - b.time);
    return {
      ...track, title: common.title?.trim() || track.title,
      artist: common.artist?.trim() || track.artist, album: common.album,
      duration: Number.isFinite(format.duration) ? format.duration : undefined,
      ...(Number.isFinite(format.bitrate) && format.bitrate > 0 && { bitrate: Math.round(format.bitrate) }),
      ...(format.codec && { codec: format.codec }),
      replayGain: replayGainTags(metadata),
      lyrics, ...(lyrics?.length && {lyricSource:'embedded'}),
    };
  } catch {
    // Browsers may still decode files with incomplete tags.
    return track;
  }
}

module.exports = { readTrackTags, readReplayGainTags };
