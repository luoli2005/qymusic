import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

// Scroll retained lines from their previous positions. The media clock drives the
// movement, so pausing mid-transition holds both the words and the sheet still.
export function useSpatialFollow(plane: RefObject<HTMLDivElement | null>, current: number, lineStart: number | undefined,
  count: number, playing: boolean, motion: boolean, readPosition: () => number) {
  const previous = useRef<{index: number; tops: Map<number,number>} | null>(null);
  const travel = useRef(new Map<number,number>());
  useLayoutEffect(() => {
    const sheet = plane.current;
    if (!sheet) return;
    const rows = Array.from(sheet.querySelectorAll<HTMLElement>('[data-line-index]'));
    const tops = new Map(rows.map(row => [Number(row.dataset.lineIndex),row.offsetTop]));
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const before = previous.current;
    if (!before || before.index !== current) {
      travel.current.clear();
      if (before?.index === current - 1 && playing && lineStart !== undefined && Math.abs(readPosition() - lineStart) < .4) {
        for (const row of rows) {
          const key = Number(row.dataset.lineIndex), top = before.tops.get(key);
          if (top !== undefined) {
            const offset = Math.min(sheet.clientHeight - row.offsetHeight - row.offsetTop, Math.max(-row.offsetTop, top - row.offsetTop));
            if (offset) travel.current.set(key,offset);
          }
        }
      }
    }
    previous.current = {index: current, tops};
    let frame = 0;
    function draw() {
      cancelAnimationFrame(frame);
      const elapsed = lineStart !== undefined ? readPosition() - lineStart : Infinity;
      const fraction = motion && !media.matches && elapsed >= 0 ? Math.min(1,elapsed/.4) : 1;
      for (const row of rows) {
        const from = travel.current.get(Number(row.dataset.lineIndex));
        row.style.translate = from && fraction < 1 ? '0 '+(from * (1-fraction)**3).toFixed(2)+'px' : '';
      }
      if (fraction >= 1) travel.current.clear();
      if (playing && travel.current.size) frame = requestAnimationFrame(draw);
    }
    draw(); media.addEventListener('change',draw);
    return () => { cancelAnimationFrame(frame); media.removeEventListener('change',draw); };
  }, [plane,current,lineStart,count,playing,motion,readPosition]);
}
