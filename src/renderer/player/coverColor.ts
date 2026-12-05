export type RGB = [number, number, number];

// Group similar pixels so a patch of color can outweigh isolated bright details.
export function representativeColor(pixels: Uint8ClampedArray): RGB | null {
  const groups = new Map<number, { count: number; weight: number; sum: RGB }>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], alpha = pixels[i + 3];
    if (alpha < 160) continue;
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    let group = groups.get(key);
    if (!group) {
      group = { count: 0, weight: 0, sum: [0, 0, 0] };
      groups.set(key, group);
    }
    const high = Math.max(r, g, b), low = Math.min(r, g, b);
    const edge = high < 38 || low > 220;
    group.weight += (edge ? .15 : .55 + (high - low) / 120) * alpha / 255;
    group.count++;
    group.sum[0] += r;
    group.sum[1] += g;
    group.sum[2] += b;
  }
  let best;
  for (const group of groups.values()) {
    if (!best || group.weight > best.weight) best = group;
  }
  if (!best) return null;
  const { sum, count } = best;
  return [Math.round(sum[0] / count), Math.round(sum[1] / count), Math.round(sum[2] / count)];
}

function luminance(rgb: RGB) {
  const channels = rgb.map(c => {
    const n = c / 255;
    return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
  });
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}

export function contrast(a: RGB, b: RGB) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}

export function readableAccent(color: RGB, mode: "light" | "dark"): RGB {
  // Conservative bounds include the tinted stage and its translucent artwork.
  const surface: RGB = mode === "dark" ? [65, 65, 70] : [197, 191, 185];
  const target = mode === "dark" ? 255 : 0;
  let adjusted = color;
  for (let i = 1; contrast(adjusted, surface) < 4.5 && i <= 32; i++) {
    adjusted = color.map(c => Math.round(c + (target - c) * i / 32)) as RGB;
  }
  return adjusted;
}
