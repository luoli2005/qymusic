import type { VisualFrame } from "./visualization";

export const terrainHistorySeconds = 4.8;
const intervalSeconds = .1;
type Sample = {time: number; spectrum: Uint8Array; sampleRate: number};

export class TerrainHistory {
  samples: Sample[] = [];
  revision = 0;
  clear() {
    if (this.samples.length) { this.samples = []; this.revision++; }
  }
  capture(frame: VisualFrame, time: number) {
    if (!Number.isFinite(time) || !Number.isFinite(frame.sampleRate) || frame.sampleRate <= 0) return;
    const last = this.samples.at(-1);
    if (last) {
      const elapsed = time - last.time;
      if (elapsed < -.04 || elapsed > .6 || last.sampleRate !== frame.sampleRate) this.clear();
      else if (elapsed < intervalSeconds) return;
    }
    this.samples.push({time, spectrum:frame.spectrum.slice(), sampleRate:frame.sampleRate});
    while (this.samples.length && time - this.samples[0].time > terrainHistorySeconds) this.samples.shift();
    this.revision++;
  }
}

// Each column covers the same ratio of frequencies. Each FFT bin contributes by its overlap with the column.
export function terrainProfile(spectrum: Uint8Array, sampleRate: number, low: number, high: number, columns: number) {
  const out = new Float32Array(columns);
  const binHz = sampleRate / (2 * spectrum.length);
  for (let i = 0; i < columns; i++) {
    const center = i / (columns - 1);
    const lo = low * (high / low) ** Math.max(0, center - .5 / (columns - 1)) / binHz;
    const hi = low * (high / low) ** Math.min(1, center + .5 / (columns - 1)) / binHz;
    if (lo >= spectrum.length) continue;
    let energy = 0, weight = 0;
    for (let bin = Math.max(0, Math.floor(lo)); bin <= Math.min(spectrum.length - 1, Math.ceil(hi)); bin++) {
      const overlap = Math.max(0, Math.min(hi, bin + .5) - Math.max(lo, bin - .5));
      energy += overlap * (spectrum[bin] / 255) ** 2;
      weight += overlap;
    }
    if (weight) out[i] = Math.sqrt(energy / weight);
  }
  return out;
}

export function isSilent(frame: VisualFrame) {
  return frame.waveform.every(b => Math.abs(b - 128) <= 1) && frame.spectrum.every(b => b <= 2);
}
