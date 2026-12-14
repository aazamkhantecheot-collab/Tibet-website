// The approved image and its measured pixel anchor travel together. Smaller
// exports have exactly the same framing, so they share these normalized values.
export const WORLD_MAP_IMAGE = Object.freeze({
  width: 8192,
  height: 4224,
  tibetX: 6055,
  tibetY: 1934,
});

const VARIANTS = Object.freeze([
  { width: 8192, url: '/project-assets/maps/world-map-original-tibet-8k.png' },
  { width: 4096, url: '/project-assets/maps/world-map-original-tibet-4k.png' },
  { width: 2048, url: '/project-assets/maps/world-map-original-tibet-2k.png' },
]);

export function worldMapVariants(maxTextureSize = 8192, compact = false) {
  const limit = Math.min(maxTextureSize, compact ? 4096 : 8192);
  return VARIANTS.filter(({ width }) => width <= limit);
}
