// Which collected images go into Primary's library.
// Case-study pages publish the same picture several times: a desktop version, a cropped mobile version,
// small thumbnails, and images of the studio's other projects. Keep one full-size copy of each picture.
import type { Asset, Collection } from "@/lib/gather/types";

export const MAX_PICKS = 28;
const MIN_LONG_EDGE = 1000;
const GENERIC = /^(thumbnail|thumb|image|img|poster|default|cover|photo|download|media|file|asset)$/;
const NOISE = /[-_ ](desktop|mobile|tablet|mob|dt|dsk|frame|web|srgb|copy|final|v\d+|\d{6}|\d{2,5}x\d{2,5}|@\dx|scaled|large|small|medium|full|retina|hi|lo)(?=[-_ ]|$)/g;

/** The underlying file when an image comes through a resizing proxy (?url=…). */
export function innerUrl(u: string): string {
  try {
    const url = new URL(u);
    const p = url.searchParams.get("url");
    if (p) return new URL(p, url.origin).href;
  } catch { /* not a URL */ }
  return u;
}

/** A name that stays the same across a picture's sizes and crops. */
export function stem(u: string): string {
  const src = innerUrl(u);
  let s = "";
  try { s = decodeURIComponent(new URL(src).pathname.split("/").pop() ?? ""); } catch { s = src.split("?")[0].split("/").pop() ?? ""; }
  s = s.toLowerCase().replace(/\.(jpe?g|png|webp|gif|avif)$/, "");
  let prev = "";
  while (prev !== s) { prev = s; s = s.replace(NOISE, ""); }
  s = s.replace(/-\d{2,5}x\d{2,5}$/, "").replace(/[-_ ]+/g, "-").replace(/^-|-$/g, "");
  return GENERIC.test(s) || s.length < 4 ? `${s}#${src}` : s;
}

const usable = (a: Asset) => a.kind === "image" && a.status === "ready" && !a.excluded && a.mime !== "image/svg+xml";
const big = (a: Asset) => !a.width || !a.height || Math.max(a.width, a.height) >= MIN_LONG_EDGE;
const score = (a: Asset) => (a.width ?? 0) * (a.height ?? 0) + ((a.width ?? 0) >= (a.height ?? 0) ? 1e7 : 0);

/** Board images first, exactly as arranged. Then one full-size copy of each remaining picture, in page order. */
export function picks(c: Collection): { list: Asset[]; skipped: number } {
  const on = c.boardOrder.map((id) => c.assets.find((a) => a.id === id)).filter((a): a is Asset => !!a && usable(a));
  const taken = new Set(on.map((a) => stem(a.sourceUrl ?? a.name)));
  const pool = c.assets.filter((a) => usable(a) && !c.boardOrder.includes(a.id));
  const groups = new Map<string, Asset[]>();
  const seenHash = new Set(on.map((a) => a.hash).filter(Boolean));
  for (const a of pool) {
    if (!big(a)) continue;
    const k = a.sourceUrl ? stem(a.sourceUrl) : `upload#${a.id}`;
    if (taken.has(k) || (a.hash && seenHash.has(a.hash))) continue;
    if (a.hash) seenHash.add(a.hash);
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  const rest = [...groups.values()].map((g) => g.sort((x, y) => score(y) - score(x))[0]).sort((x, y) => x.pageOrder - y.pageOrder);
  const list = [...on, ...rest].slice(0, MAX_PICKS);
  return { list, skipped: on.length + pool.length - list.length };
}
