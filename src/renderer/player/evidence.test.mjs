import assert from 'node:assert/strict';
import test from 'node:test';
import { PlaybackEvidence, validationSummary } from './evidence.ts';

const track = origin => ({ id: origin + ':1', title: 'Test', artist: 'Artist', origin, duration: 30 });

function fixture(simulated = false) {
  let clock = 0;
  const log = new PlaybackEvidence(simulated, () => clock);
  const tick = s => { clock += s; };
  function listen(origin, trigger = 'select', actual = origin) {
    log.begin(track(origin), 0, trigger);
    log.catalogueDuration(30);
    const online = actual === 'netease' || actual === 'qq';
    log.playing(actual, online ? 'official-widget' : 'html-audio', 0, 30);
    tick(15); log.sample(15, 30);
    tick(15); log.end(30, 30, online, online ? 'official-widget-ended' : 'native-audio-ended');
  }
  return { log, tick, listen };
}

test('three uninterrupted, automatically linked original recordings pass cross-provider validation', () => {
  const { log, listen } = fixture();
  listen('netease');
  listen('qq', 'auto-next');
  listen('netease', 'auto-next');
  assert.deepEqual(validationSummary(log.getSnapshot()), { netease: true, qq: true, mixed: true });
});

test('manually chosen entries do not pass cross-provider automation', () => {
  const { log, listen } = fixture();
  listen('netease');
  listen('qq');
  listen('netease', 'auto-next');
  assert.equal(validationSummary(log.getSnapshot()).mixed, false);
});

test('seek, preview, mismatched duration, local binding, and simulated end stay distinct', () => {
  const { log, tick, listen } = fixture();
  log.begin(track('qq'), 0, 'select');
  log.catalogueDuration(30);
  log.playing('qq', 'official-widget', 0, 30);
  tick(1); log.sample(1, 30);
  log.seek(29); tick(1); log.end(30, 30, true, 'official-widget-ended');
  assert.equal(log.getSnapshot().at(-1).finding, 'unverified');
  log.begin(track('netease'), 0, 'auto-next');
  log.fail('当前录音只支持试听', true);
  assert.equal(log.getSnapshot().at(-1).finding, 'preview');
  log.begin(track('qq'), 0, 'select'); log.catalogueDuration(180);
  log.playing('qq', 'official-widget', 0, 30); tick(30); log.end(30, 30, false, 'official-widget-ended');
  assert.equal(log.getSnapshot().at(-1).finding, 'unverified');
  listen('qq', 'select', 'local');
  assert.equal(log.getSnapshot().at(-1).finding, 'local');
  assert.equal(validationSummary(log.getSnapshot()).qq, false);
  const mock = fixture(true); mock.listen('qq');
  assert.equal(mock.log.getSnapshot().at(-1).finding, 'simulated');
  assert.equal(mock.log.getSnapshot().at(-1).endSignal, 'synthetic-ended');
});

test('report keeps only the latest 100 transitions', () => {
  const { log, listen } = fixture();
  for (let i = 0; i < 50; i++) listen('demo');
  assert.equal(log.getSnapshot().length, 100);
  assert.equal(log.getSnapshot().at(-1).sequence, 150);
});

test('only a full declared official stream played continuously to a native end against independent track metadata is verified', () => {
  for (const [via, full, signal, preview, seconds, expected] of [
    ['official-stream', true, 'native-audio-ended', false, 30, 'original-complete'],
    ['html-audio', true, 'native-audio-ended', false, 30, 'unverified'],
    ['official-stream', true, 'native-audio-ended', false, 15, 'unverified'],
    ['official-stream', false, 'native-audio-ended', false, 30, 'unverified'],
    ['official-stream', true, 'native-audio-ended', true, 30, 'preview'],
    ['official-stream', true, 'synthetic-ended', false, 30, 'simulated'],
    ['qq-engine', true, 'official-widget-ended', false, 30, 'original-complete'],
    ['qq-engine', true, 'official-widget-ended', false, 15, 'unverified'],
    ['qq-engine', true, 'official-widget-ended', true, 30, 'preview'],
  ]) {
    const { log, tick } = fixture();
    log.begin(track('qq'), 0, 'select');
    if (preview) log.preview();
    log.playing('qq', via, 0, seconds);
    tick(seconds);
    assert.equal(log.end(seconds, seconds, full, signal), expected);
  }
});
