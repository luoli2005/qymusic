import type { Playlist, Track } from "../../shared/media";
import { providerLabels } from "../player/platformTrack.ts";

export interface BrowseCollection {
  id: string;
  name: string;
  subtitle: string;
  tracks: Track[];
  artwork?: string;
}

export interface BrowseActions {
  currentId?: string;
  play(track: Track, scope: Track[]): void;
  next(track: Track): void;
  enqueue(track: Track): void;
  more(track: Track): void;
}

export function resolveTrackIds(ids: readonly string[], tracks: ReadonlyMap<string, Track>): Track[] {
  const result: Track[] = [];
  for (const id of ids) {
    const track = tracks.get(id);
    if (track) result.push(track);
  }
  return result;
}

function collection(id: string, name: string, subtitle: string, tracks: Track[]): BrowseCollection {
  return { id, name, subtitle, tracks, artwork: tracks.find(track => track.artwork)?.artwork };
}

export function browseCollections(library: Track[], byId: ReadonlyMap<string, Track>, playlists: Playlist[],
  favoriteIds: string[], featured: Track[]): BrowseCollection[] {
  const favorites = new Set(favoriteIds);
  return [
    collection("demo", "夜航电台", "拾频原创", featured),
    collection("favorites", "我的收藏", "收藏曲目", library.filter(track => favorites.has(track.id))),
    ...playlists.map(list => collection(list.id, list.name,
      list.origin ? providerLabels[list.origin.provider] : "本机歌单", resolveTrackIds(list.trackIds, byId))),
    collection("local", "本地音乐", "本机文件", library.filter(track => track.origin === "local" && !track.folderMissing)),
  ];
}
