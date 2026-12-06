import type { CameraPose } from "../../shared/stage";
import { limitCamera } from "../../shared/stage.ts";
import type { VisualFrame } from "./visualization";

export interface CameraBeat { time: number; strength: number }
type BeatMap = readonly CameraBeat[];

// Use the unsmoothed waveform for attacks: the display analyser deliberately smooths its spectrum.
export function cinemaEnergy(frame: VisualFrame) {
  const hp = 1 - Math.exp(-2 * Math.PI * 32 / frame.sampleRate);
  const lp = 1 - Math.exp(-2 * Math.PI * 165 / frame.sampleRate);
  const samples = frame.waveform;
  let mean = 0;
  for (const value of samples) mean += value;
  mean /= samples.length || 1;
  let sub = 0, first = 0, bass = 0, squares = 0, lowSquares = 0;
  // A 1024-sample analyser frame can span less than one bass cycle on a 96 kHz output.
  // For a held sine, x[n-1]² - x[n-2]·x[n] is independent of phase. Average short
  // blocks first so a cymbal attack does not dominate this extra onset check.
  const blockSize = Math.max(1, Math.round(frame.sampleRate * .0015));
  let block = 0, older = 0, prior = 0, blocks = 0, attackEnergy = 0;
  const warmup = Math.floor(samples.length / 3);
  for (let i = 0; i < samples.length; i++) {
    const sample = (samples[i] - mean) / 128;
    block += (samples[i] - 128) / 128;
    if ((i + 1) % blockSize === 0) {
      const current = block / blockSize;
      if (blocks >= 2) attackEnergy += prior * prior - older * current;
      older = prior; prior = current; block = 0; blocks++;
    }
    squares += sample * sample;
    sub += hp * (sample - sub);
    first += lp * (sample - sub - first);
    bass += lp * (first - bass);
    if (i >= warmup) lowSquares += bass * bass;
  }
  return {
    level: Math.sqrt(squares / Math.max(1, samples.length)),
    bass: Math.sqrt(lowSquares / Math.max(1, samples.length - warmup)),
    attack: Math.sqrt(Math.max(0, attackEnergy) / Math.max(1, blocks - 2)),
  };
}

function afterPosition(map: BeatMap, at: number) {
  let lo = 0, hi = map.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (map[mid].time <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export class CinemaCamera {
  beat: number | null = null;
  hits = 0;
  pulse = 0;
  source: "map" | "live" | "idle" = "idle";
  private at: number | undefined;
  private map: BeatMap | null = null;
  private cursor = 0;
  private strength = 0;
  private bass = 0;
  private attack = 0;
  private floor = 0;
  private drift = 0;

  reset() {
    this.at = undefined;
    this.beat = null;
    this.strength = this.pulse = this.drift = 0;
    this.source = "idle";
  }

  private trigger(time: number, strength: number) {
    this.beat = time;
    this.strength = Math.max(0, Math.min(1, strength));
    this.hits++;
  }

  advance(position: number, frame: VisualFrame | null, map: BeatMap | null, elapsed: number) {
    if (!Number.isFinite(position) || (!frame && !map)) { this.reset(); return; }
    const sound = frame ? cinemaEnergy(frame) : null;
    const delta = this.at === undefined ? 0 : position - this.at;
    const jump = delta < -.004 || delta > Math.min(.55, Math.max(.13, elapsed * 2.5));
    if (this.at === undefined || jump || this.map !== map) {
      this.reset();
      this.floor = this.bass = sound?.bass ?? 0;
      this.attack = sound?.attack ?? 0;
      this.cursor = map ? afterPosition(map, position) : 0;
    } else if (delta > 0) {
      if (map) {
        while (this.cursor < map.length && map[this.cursor].time <= position) {
          const hit = map[this.cursor++];
          this.trigger(hit.time, hit.strength);
        }
      } else if (sound) {
        const rise = sound.bass - this.bass;
        if (sound.attack - this.attack > Math.max(.007, this.attack * .08) &&
            sound.bass > .018 && sound.bass > sound.level * .29 &&
            rise > Math.max(.013, this.floor * .18) && sound.bass > this.floor * 1.32 + .009 &&
            (this.beat === null || position - this.beat >= .255)) {
          this.trigger(position, Math.min(1, .2 + 2.35 * (sound.bass - this.floor) + .53 * sound.bass));
        }
        this.floor += (sound.bass - this.floor) * (1 - Math.exp(-delta * 6));
        this.bass = sound.bass;
        this.attack = sound.attack;
      }
      const age = this.beat === null ? Infinity : Math.max(0, position - this.beat);
      // A short attack and a longer release move the perspective; no pulses are scheduled by wall time.
      this.pulse = age > .42 ? 0 : this.strength * Math.min(1, age / .035) * Math.exp(-Math.max(0, age - .045) * 10);
      const movement = sound ? Math.min(1, sound.level * 8) : this.pulse;
      this.drift += (movement - this.drift) * (1 - Math.exp(-delta * 5));
    }
    this.source = map ? "map" : "live";
    this.map = map;
    this.at = position;
  }

  compose(base: CameraPose, amount: number, adjusting: boolean): CameraPose {
    if (!amount || this.source === "idle" || this.at === undefined) return base;
    const gain = Math.min(1.8, amount) * (adjusting ? .22 : 1);
    const t = this.at, side = Math.sin((this.beat ?? 0) * 6.19 + .73);
    return limitCamera({
      cameraYaw: base.cameraYaw + gain * (.028 * Math.sin(t * .19) * this.drift + .085 * side * this.pulse),
      cameraPitch: base.cameraPitch + gain * (.019 * Math.sin(t * .13 + .8) * this.drift + .042 * this.pulse),
      cameraDistance: base.cameraDistance * (1 + gain * (.010 * Math.sin(t * .14) * this.drift - .115 * this.pulse)),
    });
  }
}
