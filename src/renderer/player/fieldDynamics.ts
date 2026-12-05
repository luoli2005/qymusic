import type { VisualFrame } from "./visualization";

export function fieldEnergy(frame: VisualFrame) {
  const mean = (start: number, end: number) => {
    const stop = Math.min(end, frame.spectrum.length);
    let sum = 0;
    for (let i = start; i < stop; i++) sum += frame.spectrum[i] / 255;
    return sum / Math.max(1, stop - start);
  };
  let squares = 0;
  for (const value of frame.waveform) squares += ((value - 128) / 128) ** 2;
  return { bass: mean(1, 7), mid: mean(7, 82), air: mean(82, 310),
    level: Math.sqrt(squares / Math.max(1, frame.waveform.length)) };
}

export class FieldDynamics {
  phase = 0;
  bass = 0;
  mid = 0;
  air = 0;
  level = 0;
  pulses: { age: number; strength: number }[] = [];
  private floor = 0;
  private sincePulse = 1;

  advance(frame: VisualFrame, dt: number, intensity: number) {
    const sound = fieldEnergy(frame);
    const gain = intensity / 100;
    this.bass = sound.bass * gain;
    this.mid = sound.mid * gain;
    this.air = sound.air * gain;
    this.level = Math.min(1, sound.level * 2.6) * gain;
    this.phase += dt * (this.bass * .15 + this.level * .12 + this.air * .05);
    if (!gain) this.pulses.length = 0;
    this.sincePulse += dt;
    for (const pulse of this.pulses) pulse.age += dt;
    this.pulses = this.pulses.filter(pulse => pulse.age < 2.5);
    if (gain > 0 && sound.bass > .13 && sound.bass > this.floor * 1.12 + .025 && this.sincePulse > .23) {
      this.pulses.push({ age: 0, strength: Math.min(1, .18 + (sound.bass - this.floor) * 2.7) * gain });
      this.sincePulse = 0;
    }
    this.floor += (sound.bass - this.floor) * (1 - Math.exp(-dt * 5.5));
  }
}

// A stable set of star positions belongs to the recording. Sound moves those positions at draw time.
export function sceneRandom(key: string) {
  let seed = 2166136261;
  for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
