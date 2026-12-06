import type { AudioEffectsSettings } from '../../shared/audioEffects.ts';

// One table handles saturation and quantization. A zero crossing must stay silent,
// including at the coarsest setting.
export function colourCurve(drive: number, crush: number) {
  if (drive === 0 && crush === 0) return null;
  const curve = new Float32Array(8193);
  const strength = 1 + drive / 100 * 5;
  const levels = 2 ** (15 - crush / 100 * 12) - 1;
  for (let i = 0; i < curve.length; i++) {
    const x = 2 * i / (curve.length - 1) - 1;
    const shaped = drive ? Math.tanh(x * strength) / Math.tanh(strength) : x;
    curve[i] = crush ? Math.round(shaped * levels) / levels : shaped;
  }
  return curve;
}

export function createColourEffects(context: AudioContext) {
  const input = context.createGain(), output = context.createGain(), direct = context.createGain();
  input.connect(direct).connect(output);
  let active: ReturnType<typeof build> | undefined;
  let release: ReturnType<typeof setTimeout> | undefined;
  const gain = (param: AudioParam, target: number) => param.setTargetAtTime(target, context.currentTime, .006);

  function build() {
    const nodes: AudioNode[] = [];
    function own<T extends AudioNode>(n: T) { nodes.push(n); return n; }
    const shape = own(context.createWaveShaper());
    const delay = own(context.createDelay(.04));
    const wowGain = own(context.createGain());
    wowGain.gain.value = 0;
    let oscillator: OscillatorNode | undefined;
    const stereo = own(context.createGain());
    stereo.channelCount = 2; stereo.channelCountMode = 'explicit'; stereo.channelInterpretation = 'speakers';
    input.connect(shape).connect(delay).connect(stereo);
    const split = own(context.createChannelSplitter(2)), merge = own(context.createChannelMerger(2));
    stereo.connect(split);
    const matrix = [0, 1, 2, 3].map(i => {
      const branch = own(context.createGain());
      const source = i >> 1, destination = i % 2;
      branch.gain.value = source === destination ? 1 : 0;
      split.connect(branch, source); branch.connect(merge, 0, destination);
      return branch.gain;
    });
    const mix = own(context.createGain());
    merge.connect(mix);
    const rectifier = own(context.createWaveShaper());
    const envelope = own(context.createBiquadFilter()); envelope.type = 'lowpass'; envelope.frequency.value = 22;
    rectifier.curve = new Float32Array([1, 0, 1]);
    const noiseLevel = own(context.createGain()), hissLevel = own(context.createGain());
    noiseLevel.gain.value = 0; hissLevel.gain.value = 0;
    stereo.connect(rectifier).connect(envelope).connect(noiseLevel).connect(hissLevel.gain);
    hissLevel.connect(mix);
    let hiss: AudioBufferSourceNode | undefined;
    const comp = own(context.createDynamicsCompressor());
    comp.attack.value = .012; comp.release.value = .14; comp.knee.value = 14;
    const clean = own(context.createGain()), compressed = own(context.createGain()), wet = own(context.createGain());
    compressed.gain.value = 0; wet.gain.value = 0;
    mix.connect(clean).connect(wet); mix.connect(comp).connect(compressed).connect(wet); wet.connect(output);
    let last: AudioEffectsSettings | undefined;

    function update(s: AudioEffectsSettings) {
      if (s.drive !== last?.drive || s.crush !== last.crush) shape.curve = colourCurve(s.drive, s.crush);
      if (s.width !== last?.width) matrix.forEach((param, i) =>
        gain(param, (1 + (i === 0 || i === 3 ? 1 : -1) * s.width / 100) / 2));
      if (s.wow !== last?.wow) {
        if (s.wow && !oscillator) {
          oscillator = context.createOscillator(); oscillator.frequency.value = .8;
          oscillator.connect(wowGain).connect(delay.delayTime); oscillator.start();
        }
        const depth = s.wow / 100 * .003;
        gain(delay.delayTime, depth * 1.15); gain(wowGain.gain, depth);
        if (!s.wow && oscillator) { oscillator.stop(); oscillator.disconnect(); oscillator = undefined; }
      }
      if (s.noise !== last?.noise) {
        if (s.noise && !hiss) {
          const buffer = context.createBuffer(1, Math.round(context.sampleRate * .7), context.sampleRate);
          const data = buffer.getChannelData(0);
          let seed = 104729;
          for (let i = 0; i < data.length; i++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            data[i] = seed / 2147483648 - 1;
          }
          hiss = context.createBufferSource(); hiss.buffer = buffer; hiss.loop = true; hiss.connect(hissLevel); hiss.start();
        }
        gain(noiseLevel.gain, s.noise / 100 * .18);
        if (!s.noise && hiss) { hiss.stop(); hiss.disconnect(); hiss = undefined; }
      }
      if (s.punch !== last?.punch) {
        const amount = s.punch / 100;
        gain(comp.threshold, -10 - 20 * amount); gain(comp.ratio, 1 + 5 * amount);
        // The compressor has lookahead. Switch paths instead of mixing its
        // delayed signal with the dry copy at a steady intermediate setting.
        gain(compressed.gain, amount ? 1 : 0); gain(clean.gain, amount ? 0 : 1);
      }
      last = s;
    }
    function dispose() {
      if (oscillator) { oscillator.stop(); oscillator.disconnect(); }
      if (hiss) { hiss.stop(); hiss.disconnect(); }
      input.disconnect(shape);
      for (const node of nodes) node.disconnect();
    }
    return {update, dispose, wet:wet.gain};
  }

  function apply(settings: AudioEffectsSettings) {
    if (release) { clearTimeout(release); release = undefined; }
    const on = settings.enabled && (settings.drive || settings.crush || settings.wow || settings.noise || settings.punch || settings.width !== 100);
    if (on) {
      active ??= build();
      active.update(settings); gain(direct.gain, 0); gain(active.wet, 1);
    } else if (active) {
      gain(direct.gain, 1); gain(active.wet, 0);
      release = setTimeout(() => { active?.dispose(); active = undefined; release = undefined; }, 80);
    }
  }
  function dispose() {
    if (release) clearTimeout(release);
    active?.dispose(); active = undefined;
    direct.disconnect(); input.disconnect(); output.disconnect();
  }
  return {input, output, apply, dispose};
}
