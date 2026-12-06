// The QQ Web Audio player reports whole seconds while rendering. This clock is
// for lyric presentation only. Persistence and playback verification use its raw reports.
const heartbeatGraceMs = 600; // The engine polls every 300 ms.

export class QQLyricClock {
  private anchor: { position: number; base: number; at: number; seen: number; moving: boolean } | null = null;
  private beforeSeek: number | null = null;

  reset() {
    this.anchor = null;
    this.beforeSeek = null;
  }

  seek(from: number, to: number) {
    this.reset();
    // The engine may complete a poll issued before the seek was acknowledged.
    if (Math.floor(from) !== Math.floor(to)) this.beforeSeek = from;
  }

  observe(position: number, coarse: boolean, playing: boolean, now = performance.now()) {
    if (position === this.beforeSeek) return;
    this.beforeSeek = null;
    const anchor = this.anchor;
    if (!coarse || !Number.isInteger(position) || !anchor || anchor.position !== position) {
      this.anchor = { position, base: position, at: now, seen: now, moving: playing && coarse && Number.isInteger(position) };
      return;
    }
    if (anchor.moving !== playing || now - anchor.seen > heartbeatGraceMs) {
      anchor.base = this.read(position, now);
      anchor.at = now;
      anchor.moving = playing;
    }
    anchor.seen = now;
  }

  hold(now = performance.now()) {
    const anchor = this.anchor;
    if (anchor?.moving) {
      anchor.base = this.read(anchor.position, now);
      anchor.moving = false;
    }
  }

  read(reported: number, now = performance.now()): number {
    const anchor = this.anchor;
    if (!anchor || anchor.position !== reported) return reported;
    if (!anchor.moving) return anchor.base;
    const until = Math.min(now, anchor.seen + heartbeatGraceMs);
    const elapsed = Math.max(0, until - anchor.at) / 1000;
    return Math.min(anchor.base + elapsed, reported + 0.999);
  }
}
