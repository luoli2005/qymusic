import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultLyricTypography, readLyricTypography } from '../../shared/lyricTypography.ts';

test('old and malformed themes retain their stage-specific type and palette', () => {
  assert.deepEqual(readLyricTypography({}), defaultLyricTypography);
  assert.deepEqual(readLyricTypography({lyricFont: 'file:///private/example.ttf', lyricWeight:'700',
    lyricScale: Infinity, lyricTracking: NaN, lyricBaseColor:'url(https://example.org)',
    translationColor:'#abc', lyricGlowColor: 123}), defaultLyricTypography);
});

test('custom bilingual typography survives JSON export with finite bounded values', () => {
  const input = {lyricFont:'font:' + 'a5'.repeat(32), lyricScale:126.5, lyricWeight:1100,
    lyricTracking:-30, lyricLeading:135, lyricBaseColor:'#ABCDEF', translationColor:'#473901', lyricGlowColor:'#0BEAC6'};
  const type = readLyricTypography(input);
  assert.deepEqual(type, {...input, lyricScale:127, lyricWeight:900, lyricTracking:-3,
    lyricBaseColor:'#abcdef', lyricGlowColor:'#0beac6'});
  assert.deepEqual(readLyricTypography(JSON.parse(JSON.stringify(type))), type);
  assert.equal(readLyricTypography({lyricTracking:0}).lyricTracking, 0);
});
