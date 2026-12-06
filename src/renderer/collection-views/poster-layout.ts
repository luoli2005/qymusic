import type { BrowseCollection } from "./model";

export interface Point { x: number; y: number }
export interface PosterSeat extends Point { index: number; size: number; group: number; key: string }
export interface PosterLot { left: number; top: number; columns: number; rows: number; count: number; group: number }
export interface PosterField { lots: PosterLot[]; repeat: boolean; right: number; bottom: number }
export type Direction = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

const modulo = (n: number, base: number) => (n % base + base) % base;
export const centerOf = (seat: PosterSeat): Point => ({ x: seat.x + seat.size / 2, y: seat.y + seat.size / 2 });

// Each 3×2 block holds one LP sleeve at double size and two smaller sleeves.
// Mirroring alternate blocks keeps neighbouring large covers from forming stripes.
function lot(count: number, left: number, group: number, top: number): PosterLot {
  const blocks = Math.ceil(count / 3);
  const columns = Math.max(1, Math.ceil(Math.sqrt(blocks)));
  return { left, top, columns, rows: Math.ceil(blocks / columns), count, group };
}

export function queueField(count: number): PosterField {
  const group = lot(count, 0, 0, 0);
  return { lots: count ? [group] : [], repeat: true, right: group.columns * 3, bottom: group.rows * 2 };
}

export function exploreField(collections: BrowseCollection[]): PosterField {
  const lots: PosterLot[] = [];
  let left = 0, bottom = 0;
  for (const [group, collection] of collections.entries()) {
    if (!collection.tracks.length) continue;
    const section = lot(collection.tracks.length, left, group, 0.42);
    lots.push(section);
    left += section.columns * 3 + 0.45;
    bottom = Math.max(bottom, section.top + section.rows * 2);
  }
  return { lots, repeat: false, right: Math.max(0, left - 0.45), bottom };
}

function seatAt(lot: PosterLot, column: number, row: number, item: number): PosterSeat {
  const columnInLot = modulo(column, lot.columns);
  const rowInLot = modulo(row, lot.rows);
  const slot = (rowInLot * lot.columns + columnInLot) * 3 + item;
  const mirror = (columnInLot + rowInLot) % 2 === 1;
  const lead = item === 0;
  const dx = lead ? (mirror ? 1 : 0) : (mirror ? 0 : 2);
  return { x: lot.left + column * 3 + dx, y: lot.top + row * 2 + (item === 2 ? 1 : 0),
    size: lead ? 2 : 1, group: lot.group, index: slot % lot.count,
    key: [lot.group, column, row, item].join("/") };
}

export function visiblePosters(field: PosterField, center: Point, width: number, height: number): PosterSeat[] {
  const posters: PosterSeat[] = [];
  const left = center.x - width / 2, right = center.x + width / 2;
  const top = center.y - height / 2, bottom = center.y + height / 2;
  for (const section of field.lots) {
    let x1 = Math.floor((left - section.left) / 3), x2 = Math.floor((right - section.left) / 3);
    let y1 = Math.floor((top - section.top) / 2), y2 = Math.floor((bottom - section.top) / 2);
    if (!field.repeat) {
      x1 = Math.max(0, x1); x2 = Math.min(section.columns - 1, x2);
      y1 = Math.max(0, y1); y2 = Math.min(section.rows - 1, y2);
    }
    for (let col = x1; col <= x2; col++) for (let row = y1; row <= y2; row++) {
      for (let item = 0; item < 3; item++) {
        if (!field.repeat && (row * section.columns + col) * 3 + item >= section.count) break;
        const seat = seatAt(section, col, row, item);
        if (seat.x < right && seat.x + seat.size > left && seat.y < bottom && seat.y + seat.size > top) posters.push(seat);
      }
    }
  }
  return posters;
}

export function locatePoster(field: PosterField, group: number, index: number, near: Point): PosterSeat | undefined {
  const section = field.lots.find(l => l.group === group);
  if (!section || index < 0 || index >= section.count) return;
  let nearest: PosterSeat | undefined;
  let best = Infinity;
  const slots = section.rows * section.columns * 3;
  for (let slot = index; slot < slots; slot += section.count) {
    const col = Math.floor(slot / 3) % section.columns;
    const row = Math.floor(slot / (section.columns * 3));
    const original = seatAt(section, col, row, slot % 3);
    if (!field.repeat) return original;
    const center = centerOf(original);
    const rx = Math.round((near.x - center.x) / field.right), ry = Math.round((near.y - center.y) / field.bottom);
    const seat = seatAt(section, col + rx * section.columns, row + ry * section.rows, slot % 3);
    const p = centerOf(seat), distance = Math.hypot(p.x - near.x, p.y - near.y);
    if (distance < best) { best = distance; nearest = seat; }
  }
  return nearest;
}

export function adjacentPoster(field: PosterField, from: PosterSeat, key: Direction): PosterSeat | undefined {
  const center = centerOf(from);
  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  const sign = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  let best = Infinity, closest: PosterSeat | undefined;
  for (const seat of visiblePosters(field, center, 12, 12)) {
    const p = centerOf(seat);
    const main = (horizontal ? p.x - center.x : p.y - center.y) * sign;
    const cross = Math.abs(horizontal ? p.y - center.y : p.x - center.x);
    if (main <= 0 || cross > (from.size + seat.size) / 2 - 0.01) continue;
    const score = main + cross * 1.2;
    if (score < best) { closest = seat; best = score; }
  }
  return closest;
}

export function sectionOverview(section: PosterLot, width: number, height: number): Point {
  return { x: section.left + Math.min(section.columns * 1.5, Math.max(0, width / 2 - 0.15)),
    y: Math.min((section.top + section.rows * 2) / 2, Math.max(0, height / 2 - 0.1)) };
}

export function boundCamera(field: PosterField, to: Point): Point {
  if (field.repeat || !field.lots.length) return to;
  const x = Math.max(0, Math.min(to.x, field.right));
  const section = field.lots.find(l => x <= l.left + l.columns * 3 + 0.45) ?? field.lots[field.lots.length - 1];
  return { x, y: Math.max(0, Math.min(to.y, section.top + section.rows * 2)) };
}

export function queuePosition(index: number, currentIndex: number): "played" | "current" | "upcoming" {
  if (index === currentIndex) return "current";
  return currentIndex >= 0 && index < currentIndex ? "played" : "upcoming";
}
