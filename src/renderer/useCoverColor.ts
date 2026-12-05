import { useEffect, useState } from "react";
import { representativeColor, type RGB } from "./player/coverColor";

const colors = new Map<string, RGB>();
const loading = new Map<string, Promise<RGB | null>>();

async function sampleCover(artwork: string) {
  const url = new URL(artwork, document.baseURI);
  const remote = url.protocol === "https:" || url.protocol === "http:";
  const src = remote && url.origin !== location.origin && window.desktop?.getArtworkThumbnail
    ? await window.desktop.getArtworkThumbnail(url.href)
    : url.href;
  if (!src) return null;
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.referrerPolicy = "no-referrer";
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, 32, 32);
  return representativeColor(ctx.getImageData(0, 0, 32, 32).data);
}

function getCoverColor(artwork: string) {
  const cached = colors.get(artwork);
  if (cached) return Promise.resolve(cached);
  const pending = loading.get(artwork);
  if (pending) return pending;
  const result = sampleCover(artwork).catch(() => null).then(color => {
    loading.delete(artwork);
    if (color && artwork.length <= 2048) {
      if (colors.size >= 64) colors.delete(colors.keys().next().value!);
      colors.set(artwork, color);
    }
    return color;
  });
  loading.set(artwork, result);
  return result;
}

export function useCoverColor(artwork?: string) {
  const [sample, setSample] = useState<{ artwork: string; color: RGB | null }>();
  useEffect(() => {
    if (!artwork) return;
    let active = true;
    getCoverColor(artwork).then(color => {
      if (active) setSample({ artwork, color });
    });
    return () => { active = false; };
  }, [artwork]);
  if (!artwork) return { color: null, loading: false };
  if (sample?.artwork === artwork) return { color: sample.color, loading: false };
  return { color: colors.get(artwork) ?? null, loading: !colors.has(artwork) };
}
