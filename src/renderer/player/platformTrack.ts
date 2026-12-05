import type { MusicProvider, PlatformSong } from "../../shared/desktop.d.ts";
import type { Track } from "../../shared/media.ts";

export const providerLabels = { qq: "QQ 音乐", netease: "网易云音乐" } as const;

type Metadata = Pick<PlatformSong, "id" | "url" | "artist" | "duration" | "artwork" | "album"> & {
  provider: MusicProvider;
  title?: string;
};

export function sharedTrack(
  song: Metadata,
  title?: string,
  artist?: string,
): Track {
  return {
    id: song.provider + ":" + song.id,
    platformId: song.id,
    sourceUrl: song.url,
    ...(song.album && { album: song.album }),
    ...(song.artwork && { artwork: song.artwork }),
    title:
      (title || song.title || "").trim() ||
      providerLabels[song.provider] + " · " + song.id,
    artist: (artist || song.artist || "").trim() || "未知艺人",
    ...(song.duration !== undefined && { duration: song.duration }),
    origin: song.provider,
  };
}
