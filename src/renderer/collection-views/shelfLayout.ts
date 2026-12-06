export type ShelfLayout = 'side' | 'stage';
export interface ShelfPreferences {
  layout: ShelfLayout;
  camera: 'dynamic' | 'static';
  presence: 'always' | 'auto';
  selectedId: string;
  size: number;
  x: number;
  y: number;
  depth: number;
  angle: number;
}

export const defaultShelf: ShelfPreferences = {
  layout: 'side', camera: 'dynamic', presence: 'always', selectedId: '',
  size: 100, x: 0, y: 0, depth: 55, angle: 0,
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function readShelfPreferences(raw: unknown): ShelfPreferences {
  const data = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const number = (key: 'size' | 'x' | 'y' | 'depth' | 'angle', min: number, max: number) => {
    const n = data[key];
    return typeof n === 'number' && Number.isFinite(n) ? clamp(Math.round(n), min, max) : defaultShelf[key];
  };
  return {
    layout: data.layout === 'stage' ? 'stage' : 'side',
    camera: data.camera === 'static' ? 'static' : 'dynamic',
    presence: data.presence === 'auto' ? 'auto' : 'always',
    selectedId: typeof data.selectedId === 'string' ? data.selectedId : '',
    size: number('size', 65, 145), x: number('x', -100, 100), y: number('y', -100, 100),
    depth: number('depth', 0, 100), angle: number('angle', -30, 30),
  };
}

export function shelfIndex(collections: readonly { id: string }[], selectedId: string) {
  return collections.length ? Math.max(0, collections.findIndex(item => item.id === selectedId)) : -1;
}

// A constant-size window keeps thousands of playlist covers out of the texture cache.
export function shelfWindow<T>(items: readonly T[], index: number) {
  const from = Math.max(0, index - 4);
  return items.slice(from, index + 5).map((item, i) => ({item, index: from + i, offset: from + i - index}));
}

export function shelfCardPose(offset: number, prefs: ShelfPreferences) {
  const d = Math.abs(offset);
  const sign = Math.sign(offset);
  const bend = Math.min(d, 1.8) * sign;
  const horizontal = prefs.layout === 'stage';
  const advance = horizontal ? (d ? 111 + (d - 1) * 75 : 0) : (d ? 68 + (d - 1) * 44 : 0);
  const x = horizontal ? sign * advance : d * 8;
  const y = horizontal ? d * 4 : sign * advance;
  const z = -d * (18 + prefs.depth * .72);
  const rotateY = prefs.angle + (horizontal ? -bend * 31 : -8 + d * 2);
  const rotateX = horizontal ? -3 : bend * 17;
  return {
    transform: 'translate(-50%, -50%) translate3d(' + x + '%, ' + y + '%, ' + z + 'px) rotateY(' + rotateY + 'deg) rotateX(' + rotateX + 'deg)',
    zIndex: 10 - d,
    opacity: Math.max(.35, 1 - d * .15),
  };
}
