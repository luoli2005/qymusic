'use strict';

const tagFields = {
  REPLAYGAIN_TRACK_GAIN: ['trackDb', 'replayGainTrackGain', 'dB'],
  REPLAYGAIN_TRACK_PEAK: ['trackPeak', 'replayGainTrackPeak', 'ratio'],
  REPLAYGAIN_ALBUM_GAIN: ['albumDb', 'replayGainAlbumGain', 'dB'],
  REPLAYGAIN_ALBUM_PEAK: ['albumPeak', 'replayGainAlbumPeak', 'ratio'],
};

function replayGainTags({common, native}) {
  const result = {};
  const valid = (value, unit) => Number.isFinite(value) && (unit === 'ratio' ? value >= 0 :
    Number.isFinite(10 ** (value / 20)) && 10 ** (value / 20) > 0);
  for (const [key, commonKey, unit] of Object.values(tagFields)) {
    const value = common[commonKey]?.[unit];
    if (valid(value,unit)) result[key] = value;
  }
  // A unitless TXXX/Vorbis GAIN tag still denotes dB. A PEAK is a linear amplitude.
  // The generic ratio conversion in music-metadata cannot distinguish these two cases.
  const checked = new Set(), seen = new Set();
  for (const entries of Object.values(native)) {
    for (const {id,value} of entries) {
      if (typeof id !== 'string') continue;
      const name = id.split(':').at(-1).toUpperCase();
      if (!Object.hasOwn(tagFields,name) || seen.has(name) || typeof value !== 'string') continue;
      const [key, , unit] = tagFields[name];
      if (!checked.has(name)) { delete result[key]; checked.add(name); }
      const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(dB)?$/i.exec(value.trim());
      const number = match && Number(match[1]);
      if (!valid(number,unit) || (unit === 'ratio' && match[2])) continue;
      result[key] = number;
      seen.add(name);
    }
  }
  return Object.keys(result).length ? result : undefined;
}

const gainFileStamp = stat => [stat.dev,stat.ino,stat.birthtimeNs,stat.size,stat.mtimeNs,stat.ctimeNs].join(':');

function createGainCache(db) {
  db.exec('CREATE TABLE IF NOT EXISTS local_replay_gain (media TEXT PRIMARY KEY, stamp TEXT NOT NULL, tags TEXT NOT NULL)');
  const find = db.prepare('SELECT tags FROM local_replay_gain WHERE media=? AND stamp=?');
  const write = db.prepare('INSERT INTO local_replay_gain(media,stamp,tags) VALUES(?,?,?) ON CONFLICT(media) DO UPDATE SET stamp=excluded.stamp,tags=excluded.tags');
  return {
    get(id, stamp) {
      const row = find.get(id,stamp);
      return row ? JSON.parse(row.tags) : undefined;
    },
    set(id, stamp, tags) { write.run(id,stamp,JSON.stringify(tags ?? null)); },
  };
}

module.exports = {replayGainTags, gainFileStamp, createGainCache};
