import type { Track } from "../../shared/media";
import type { BrowseCollection } from "./model";

export type LibrarySection = "collections" | "albums" | "artists" | "tracks";
export type ArchiveGroup = "albums" | "artists";
export interface WallCard {
  id: string;
  title: string;
  subtitle: string;
  artwork?: string;
  track?: Track;
  collection?: BrowseCollection;
}

export function archiveGroupId(track: Track, section: ArchiveGroup): string | undefined {
  const artist = track.artist.trim();
  const album = track.album?.trim();
  if (section === "artists" && artist) return JSON.stringify([track.origin, artist]);
  if (section === "albums" && album) return JSON.stringify([track.origin, artist, album]);
}

export function metadataShelves(library: readonly Track[], section: ArchiveGroup, labels: Record<string, string>): BrowseCollection[] {
  const groups = new Map<string, BrowseCollection>();
  for (const track of library) {
    const id = archiveGroupId(track, section);
    if (!id) continue;
    let group = groups.get(id);
    if (!group) {
      group = {id, name: section === "albums" ? track.album!.trim() : track.artist.trim(),
        subtitle: section === "albums" ? [track.artist, labels[track.origin]].filter(Boolean).join(" · ") : labels[track.origin],
        tracks: [], artwork: track.artwork};
      groups.set(id, group);
    }
    group.tracks.push(track);
    group.artwork ||= track.artwork;
  }
  return [...groups.values()];
}

export function filterWall(cards: WallCard[], query: string, labels: Record<string, string>): WallCard[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return cards;
  return cards.filter(card => {
    const record = card.track;
    const words = [card.title, card.subtitle, record?.album, record?.origin, record && labels[record.origin]].join(" ").toLocaleLowerCase();
    return terms.every(term => words.includes(term));
  });
}

export function readyForScope(track: Track): boolean {
  return !track.folderMissing && (!!track.localFileId || (track.availability !== "unavailable" && track.availability !== "preview"));
}

export interface Cell {col:number; row:number}
export interface Offset {x:number; y:number}
export const cellKey = ({col,row}:Cell) => col + "," + row;
export function cellIndex(cell: Cell, count: number, columns: number, tiled: boolean): number {
  if (!count) return -1;
  if (!tiled && (cell.row < 0 || cell.col < 0 || cell.col >= columns)) return -1;
  const index = cell.row * columns + cell.col;
  if (!tiled) return index >= 0 && index < count ? index : -1;
  return ((index % count) + count) % count;
}

export function boundOffset(offset: Offset, rows: number, rowHeight: number, height: number, tiled: boolean): Offset {
  if (tiled) return offset;
  return {x:0, y:Math.max(0, Math.min(offset.y, Math.max(0, rows * rowHeight - height)))};
}
