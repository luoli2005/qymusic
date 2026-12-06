import { eqFrequencies, type AudioEffectsSettings } from '../../shared/audioEffects.ts';
import { createColourEffects } from './colourEffects.ts';

function cutoffStage(ctx: AudioContext, type: 'highpass' | 'lowpass') {
  const input = ctx.createGain(), output = ctx.createGain();
  const bypass = ctx.createGain(), filtered = ctx.createGain(), filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = -3.0103; // BiquadFilter uses decibels for the Q of high-pass and low-pass filters.
  filtered.gain.value = 0;
  input.connect(bypass).connect(output);
  input.connect(filter).connect(filtered).connect(output);
  function set(hz: number) {
    if (hz) filter.frequency.setTargetAtTime(Math.min(hz, ctx.sampleRate * .475), ctx.currentTime, .015);
    bypass.gain.setTargetAtTime(hz ? 0 : 1, ctx.currentTime, .008);
    filtered.gain.setTargetAtTime(hz ? 1 : 0, ctx.currentTime, .008);
  }
  return {input, output, set};
}

function roomImpulse(ctx: AudioContext) {
  const length = Math.round(ctx.sampleRate * 1.25);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  let seed = 117371, previous = 0;
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = Math.round(.017 * ctx.sampleRate); i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      previous = previous * .35 + .65 * (seed / 2147483648 - 1);
      data[i] = previous * (1 - i / length) ** 3.5;
    }
  }
  return buffer;
}

export function createAudioBus(ctx: AudioContext) {
  const input = ctx.createGain(), output = ctx.createGain();
  const bands = eqFrequencies.map((hz, i) => {
    const node = ctx.createBiquadFilter();
    node.type = i === 0 ? 'lowshelf' : i === eqFrequencies.length - 1 ? 'highshelf' : 'peaking';
    node.frequency.value = Math.min(hz, ctx.sampleRate * .475);
    node.Q.value = 1.4;
    node.gain.value = 0;
    return node;
  });
  const high = cutoffStage(ctx, 'highpass'), low = cutoffStage(ctx, 'lowpass');
  const colour = createColourEffects(ctx);
  let tail: AudioNode = input;
  for (const filter of bands) { tail.connect(filter); tail = filter; }
  tail.connect(high.input); high.output.connect(low.input); low.output.connect(colour.input);
  const dry = ctx.createGain(), wet = ctx.createGain();
  wet.gain.value = 0;
  colour.output.connect(dry).connect(output);
  wet.connect(output);
  let room: ConvolverNode | undefined;
  output.connect(ctx.destination);
  function apply(settings: AudioEffectsSettings) {
    const on = settings.enabled;
    bands.forEach((node, i) => node.gain.setTargetAtTime(on ? settings.bands[i] : 0, ctx.currentTime, .015));
    high.set(on ? settings.highpass : 0); low.set(on ? settings.lowpass : 0);
    colour.apply(settings);
    const mix = on ? settings.reverb / 100 : 0;
    if (mix && !room) {
      room = ctx.createConvolver();
      room.buffer = roomImpulse(ctx);
      colour.output.connect(room).connect(wet);
    }
    dry.gain.setTargetAtTime(1 - mix, ctx.currentTime, .012);
    wet.gain.setTargetAtTime(mix, ctx.currentTime, .012);
  }
  return {input, output, apply, dispose() {
    colour.dispose(); input.disconnect(); output.disconnect(); room?.disconnect();
  }};
}
