import type { BoardSettings, TileSettings } from "./types";

export const TITLE_BAND = 88;

export function grid(preset: BoardSettings["preset"]) {
  return preset === "3x3" ? { cols: 3, rows: 3 } : { cols: 2, rows: 3 };
}

export function perBoard(s: BoardSettings) {
  const g = grid(s.preset);
  return g.cols * g.rows;
}

export function boardSize(s: BoardSettings) {
  const { cols, rows } = grid(s.preset);
  const width = cols * s.tileW + (cols - 1) * s.gutter + 2 * s.padding;
  const height = rows * s.tileH + (rows - 1) * s.gutter + 2 * s.padding + (s.showTitle ? TITLE_BAND : 0);
  return { width, height };
}

export function tileRect(s: BoardSettings, index: number) {
  const { cols } = grid(s.preset);
  const c = index % cols;
  const r = Math.floor(index / cols);
  return {
    x: s.padding + c * (s.tileW + s.gutter),
    y: s.padding + (s.showTitle ? TITLE_BAND : 0) + r * (s.tileH + s.gutter),
    w: s.tileW,
    h: s.tileH,
  };
}

/** Split ordered ids into boards. Last board may be incomplete; never pads with duplicates. */
export function paginate<T>(ids: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/** Placement of media inside a tile. Matches CSS object-fit + object-position exactly. */
export function placeMedia(iw: number, ih: number, tw: number, th: number, t: Pick<TileSettings, "fit" | "fx" | "fy">) {
  const scale = t.fit === "fill" ? Math.max(tw / iw, th / ih) : Math.min(tw / iw, th / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const fx = t.fit === "fill" ? t.fx : 50;
  const fy = t.fit === "fill" ? t.fy : 50;
  return { dx: ((tw - dw) * fx) / 100, dy: ((th - dh) * fy) / 100, dw, dh };
}

export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  const next = arr.slice();
  const [it] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, it);
  return next;
}
