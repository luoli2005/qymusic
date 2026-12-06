import assert from 'node:assert/strict';
import test from 'node:test';
import { PlaybackVisualization } from './visualization.ts';

function installContext(t) {
  const contexts = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  class Context {
    state = 'running';
    sampleRate = 48000;
    constructor() { contexts.push(this); }
    createAnalyser() {
      return this.analyser = {
        fftSize: 2048, get frequencyBinCount() { return this.fftSize / 2; },
        getByteFrequencyData(bins) { bins.fill(37); }, getByteTimeDomainData(bytes) { bytes.fill(143); },
        disconnect() {},
      };
    }
    createMediaStreamSource() {
      return { connect: node => assert.equal(node, this.analyser), disconnect() {} };
    }
    async close() { this.state = 'closed'; }
  }
  Object.defineProperty(globalThis, 'AudioContext', { value: Context, configurable: true });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'AudioContext', previous); else delete globalThis.AudioContext; });
  return contexts;
}

function capturableAudio(withTrack = true) {
  const track = { readyState: 'live', enabled: true, muted: false, stop() { this.readyState = 'ended'; } };
  const stream = new EventTarget();
  stream.getAudioTracks = () => withTrack ? [track] : [];
  stream.getTracks = stream.getAudioTracks;
  const media = { paused: false, ended: false, volume: 0.7, captureStream: () => stream };
  return { media, track, addTrack() { withTrack = true; stream.dispatchEvent(new Event('addtrack')); } };
}

test('visual analysis reuses real buffers, reports unavailable states, and releases only the capture', t => {
  const contexts = installContext(t);
  const visual = new PlaybackVisualization();
  const first = capturableAudio();
  const second = capturableAudio();
  visual.setMedia(first.media);
  assert.equal(contexts.length, 0);
  visual.setEnabled(true);
  visual.setEnabled(true);
  const frame = visual.read();
  assert.equal(frame.sampleRate,48000);
  assert.equal(frame.spectrum.length, 512);
  assert.equal(frame.waveform.length, 1024);
  assert.deepEqual([frame.spectrum[0], frame.waveform[0]], [37, 143]);
  assert.equal(visual.read(), frame);
  contexts[0].state = 'suspended';
  assert.equal(visual.read(), null);
  contexts[0].state = 'running';
  first.track.muted = true;
  assert.equal(visual.read(), null);
  first.track.muted = false;
  first.media.paused = true;
  assert.equal(visual.read(), null);
  first.media.paused = false;
  assert.equal(visual.read(), frame);
  visual.setMedia(second.media);
  assert.equal(contexts[0].state, 'closed');
  assert.equal(first.track.readyState, 'ended');
  assert.notEqual(visual.read(), frame);
  visual.setEnabled(false);
  assert.equal(contexts[1].state, 'closed');
  assert.equal(second.track.readyState, 'ended');
  assert.equal(visual.read(), null);
  assert.equal(second.media.volume, 0.7);
  assert.equal(second.media.paused, false);
});

test('late, inaccessible and unavailable capture never affect playback or attach to the wrong song', t => {
  const contexts = installContext(t);
  const visual = new PlaybackVisualization();
  const late = capturableAudio(false);
  const cancelled = capturableAudio(false);
  visual.setEnabled(true);
  visual.setMedia(cancelled.media);
  visual.setMedia(late.media);
  cancelled.addTrack();
  assert.equal(contexts.length, 0);
  assert.equal(visual.read(), null);
  late.addTrack();
  assert.ok(visual.read());
  const inaccessible = { paused: false, captureStream() { throw new Error('access unavailable'); } };
  visual.setMedia(inaccessible);
  assert.equal(visual.read(), null);
  assert.equal(inaccessible.paused, false);
  visual.setMedia({ paused: false });
  visual.setMedia(null);
  assert.equal(visual.read(), null);
});
