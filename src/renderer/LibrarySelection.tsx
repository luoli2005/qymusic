import { useState } from "react";
import type { Playlist } from "../shared/media";
import { originLabel } from "./content";
import { Icon } from "./icons";
import { Modal } from "./panels";
import "./library-selection.css";

export function PlaylistDestination({ playlists, count, onChoose, onCreate, onClose }: {
  playlists: Playlist[];
  count: number;
  onChoose: (id: string) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = playlists.filter((playlist) => playlist.name.toLowerCase().includes(term));
  return (
    <Modal title={count > 1 ? `将 ${count} 首歌曲加入歌单` : "加入歌单"} onClose={onClose}>
      {playlists.length > 0 && (
        <input type="search" aria-label="搜索目标歌单" placeholder="搜索歌单"
          value={query} onChange={(event) => setQuery(event.target.value)} />
      )}
      <div className="menu-actions playlist-destinations">
        {matches.map((playlist) => (
          <button key={playlist.id} onClick={() => onChoose(playlist.id)}>
            <Icon name="playlist" />
            <span>{playlist.name}<small>{playlist.origin
              ? originLabel[playlist.origin.provider] + " · 本机副本" : "本地歌单"} · {playlist.trackIds.length} 首</small></span>
          </button>
        ))}
        {term && !matches.length && <p>没有找到这个歌单。</p>}
      </div>
      <div className="menu-actions"><button onClick={onCreate}><Icon name="add" />新建歌单</button></div>
    </Modal>
  );
}
