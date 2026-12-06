import React from "react";

const paths: Record<string, React.ReactNode> = {
  listen: (
    <>
      <path d="M4 16v-4a8 8 0 0 1 16 0v4" />
      <rect x="2.5" y="12" width="4.5" height="8" rx="2" />
      <rect x="17" y="12" width="4.5" height="8" rx="2" />
    </>
  ),
  library: (
    <>
      <path d="M4 5v14M8 5v14M12 6v13M16 5l4 14" />
    </>
  ),
  heart: (
    <path d="M20.4 5.8c-2.2-2.2-5.4-1.8-8.4 1.2-3-3-6.2-3.4-8.4-1.2-2.1 2.2-1.7 5.4.4 7.6l8 7.1 8-7.1c2.1-2.2 2.5-5.4.4-7.6Z" />
  ),
  add: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  playlist: (
    <>
      <path d="M4 6h13M4 11h10M4 16h6m7-5v8" />
      <circle cx="15" cy="19" r="2" />
    </>
  ),
  note: (
    <>
      <path d="M10 17V6l10-2v11M10 9l10-2" />
      <ellipse cx="7.2" cy="17.7" rx="3" ry="2.3" />
      <ellipse cx="17.1" cy="16" rx="2.9" ry="2.2" />
    </>
  ),
  disc: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.2" />
      <path d="M6.5 11.5a5.5 5.5 0 0 1 5-5" />
    </>
  ),
  sparkles: <><path d="m13 3 1.7 5.3L20 10l-5.3 1.7L13 17l-1.7-5.3L6 10l5.3-1.7z"/><path d="m5 15 .9 2.6L8.5 18l-2.6.9L5 21.5l-.9-2.6L1.5 18l2.6-.4z"/></>,
  orbit: <><circle cx="12" cy="12" r="4.6"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-36 12 12)"/><circle cx="18.5" cy="5.8" r="1.1"/></>,
  terrain: <><path d="m2 17 4-7 3 4 5-10 8 13-9 3z"/><path d="m9 14 4 6 1-16m-4 10 7 1 2-3"/></>,
  ripples: <><ellipse cx="12" cy="15" rx="9" ry="4.4"/><ellipse cx="12" cy="14" rx="4.2" ry="2.1"/><path d="M12 4s-1.8 2.2-1.8 3.4a1.8 1.8 0 0 0 3.6 0C13.8 6.2 12 4 12 4z"/></>,
  wave: <path d="M3 10v4m4-8v12m5-16v20m5-17v14m4-9v4" />,
  settings: (
    <>
      <path d="m10 3 4 0 .7 2.3 2 .9 2.2-.7 2 3.5-1.6 1.6v2.8l1.6 1.6-2 3.5-2.2-.7-2 .9L14 21h-4l-.7-2.3-2-.9-2.2.7-2-3.5 1.6-1.6v-2.8L3.1 9l2-3.5 2.2.7 2-.9z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  play: (
    <path d="m7.5 4.7 12 7.3-12 7.3z" fill="currentColor" strokeWidth="1.2" />
  ),
  pause: (
    <>
      <path
        d="M7 5h3.2v14H7zM14 5h3.2v14H14z"
        fill="currentColor"
        stroke="none"
      />
    </>
  ),
  next: (
    <>
      <path d="m5.5 5.5 9 6.5-9 6.5z" fill="currentColor" />
      <path d="M18 5v14" />
    </>
  ),
  prev: (
    <>
      <path d="m18.5 5.5-9 6.5 9 6.5z" fill="currentColor" />
      <path d="M6 5v14" />
    </>
  ),
  shuffle: (
    <>
      <path d="M3 6h2.5c4.5 0 7.5 12 12 12H21m-3-3 3 3-3 3M3 18h2.5c1.6 0 3.3-2.4 4.5-4.2M14 9c1.3-2 2.1-3 4-3h3m-3-3 3 3-3 3" />
    </>
  ),
  repeat: (
    <>
      <path d="M4 10a5 5 0 0 1 5-5h10l-3-3m3 3-3 3M20 14a5 5 0 0 1-5 5H5l3 3m-3-3 3-3" />
    </>
  ),
  queue: (
    <>
      <path d="M4 6h15M4 11h11M4 16h7" />
      <path d="m16 13 5 3-5 3z" fill="currentColor" />
    </>
  ),
  vol: (
    <>
      <path d="M3 9h4l5-4v14l-5-4H3zM16 8a7 7 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />
    </>
  ),
  mute: (
    <>
      <path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6" />
    </>
  ),
  expand: (
    <>
      <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="19" cy="12" r="1.3" fill="currentColor" />
    </>
  ),
  chevron: <path d="m9 5 7 7-7 7" />,
  down: <path d="m5 9 7 7 7-7" />,
  up: <path d="m5 15 7-7 7 7" />,
  folder: (
    <path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  ),
  link: (
    <>
      <path d="m10 14 4-4m-5-2 2-2a4.2 4.2 0 0 1 6 6l-2 2M9 10l-2 2a4.2 4.2 0 0 0 6 6l2-2" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  check: <path d="m4 12 5 5L20 6" />,
  cloud: (
    <path d="M7 18a5 5 0 0 1-.5-10 6.5 6.5 0 0 1 12.3 1.7A4.2 4.2 0 0 1 18 18z" />
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  wall: <g><rect x="3" y="4" width="7" height="10" rx="1.2"/><rect x="13" y="4" width="8" height="6" rx="1.2"/><path d="M3 18h7m4-5h7v7h-7z"/></g>,
  shelf: <g><path d="M3 20h18M5 17V6l4-1v12m3 0V5l4-1v13m2-11 3 10"/></g>,
  lyrics: (
    <>
      <path d="M3 6h18M6 11h12M8 16h8" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18M8 6l1-3h6l1 3M6 6l1 15h10l1-15" />
    </>
  ),
  import: (
    <>
      <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" />
    </>
  ),
  palette: (
    <>
      <path d="M21 12a9 9 0 1 0-9 9c2 0 2.7-1.5 1.7-3-.7-1.5.3-3 2-3H18a3 3 0 0 0 3-3z" />
      <path d="M7.5 11h.1M11 7.5h.1M16 8.5h.1" />
    </>
  ),
};
export function Icon({
  name,
  size = 18,
  filled = false,
}: {
  name: string;
  size?: number;
  filled?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      className="icon"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name] || paths.note}
    </svg>
  );
}
export function ToolButton({
  name,
  label,
  onClick,
  active = false,
  disabled = false,
  size = 18,
}: {
  name: string;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  size?: number;
}) {
  return (
    <button
      type="button"
      className={"tool" + (active ? " active" : "")}
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={name} size={size} filled={active && name === "heart"} />
    </button>
  );
}
