// Canvas renderer for boards and tiles. Uses the same placement math as the on-screen preview.
import { blobKey, db, posterKey } from "./db";
import { boardSize, placeMedia, TITLE_BAND, tileRect } from "./layout";
import { canvasToBlob, loadImage } from "./media";
import type { Asset, BoardSettings } from "./types";

async function drawableFor(a: Asset): Promise<HTMLImageElement | null> {
  try {
    if (a.kind === "image" && a.status === "ready") {
      const b = await db.getBlob(blobKey(a.id));
      return b ? await loadImage(b) : null;
    }
    if (a.hasPoster) {
      const b = await db.getBlob(posterKey(a.id));
      return b ? await loadImage(b) : null;
    }
  } catch {
    return null;
  }
  return null;
}

function drawPlaceholder(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, a: Asset) {
  ctx.fillStyle = "#e9e6e1";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#6b675f";
  ctx.font = `500 ${Math.round(h * 0.05)}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = a.kind === "embed" ? "LINK-ONLY VIDEO" : a.kind === "video" ? "VIDEO · NO FRAME" : "UNAVAILABLE";
  ctx.fillText(label, x + w / 2, y + h / 2 - h * 0.04);
  ctx.font = `400 ${Math.round(h * 0.035)}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillText(a.name.slice(0, 48), x + w / 2, y + h / 2 + h * 0.05);
  ctx.textAlign = "left";
}

function drawVideoMark(ctx: CanvasRenderingContext2D, x: number, y: number, h: number) {
  const s = Math.round(h * 0.075);
  const px = x + s * 0.5;
  const py = y + s * 0.5;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.beginPath();
  ctx.arc(px + s / 2, py + s / 2, s / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(px + s * 0.4, py + s * 0.3);
  ctx.lineTo(px + s * 0.4, py + s * 0.7);
  ctx.lineTo(px + s * 0.72, py + s * 0.5);
  ctx.closePath();
  ctx.fill();
}

export async function drawTile(ctx: CanvasRenderingContext2D, a: Asset, x: number, y: number, w: number, h: number, markVideos: boolean) {
  const img = await drawableFor(a);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (!img) {
    drawPlaceholder(ctx, x, y, w, h, a);
  } else {
    ctx.fillStyle = a.tile.bg;
    ctx.fillRect(x, y, w, h);
    const iw = img.naturalWidth || a.width || w;
    const ih = img.naturalHeight || a.height || h;
    const p = placeMedia(iw, ih, w, h, a.tile);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, x + p.dx, y + p.dy, p.dw, p.dh);
  }
  if (markVideos && (a.kind === "video" || a.kind === "embed") && img) drawVideoMark(ctx, x, y, h);
  ctx.restore();
}

export async function renderBoard(assets: Asset[], s: BoardSettings, boardIndex: number, boardCount: number): Promise<Blob> {
  const { width, height } = boardSize(s);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = s.boardBg;
  ctx.fillRect(0, 0, width, height);
  if (s.showTitle) {
    ctx.fillStyle = "#141414";
    ctx.font = `600 34px "Inter Tight", Inter, system-ui, sans-serif`;
    ctx.textBaseline = "middle";
    ctx.fillText(s.title || "Untitled", s.padding, s.padding + TITLE_BAND / 2 - 8);
    ctx.font = `400 18px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = "#77736b";
    const label = `${String(boardIndex + 1).padStart(2, "0")} / ${String(boardCount).padStart(2, "0")}`;
    ctx.textAlign = "right";
    ctx.fillText(label, width - s.padding, s.padding + TITLE_BAND / 2 - 8);
    ctx.textAlign = "left";
  }
  for (let i = 0; i < assets.length; i++) {
    const r = tileRect(s, i);
    await drawTile(ctx, assets[i], r.x, r.y, r.w, r.h, s.markVideos);
  }
  const blob = await canvasToBlob(c);
  c.width = c.height = 0;
  return blob;
}

export async function renderTile(a: Asset, s: BoardSettings): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = s.tileW;
  c.height = s.tileH;
  await drawTile(c.getContext("2d")!, a, 0, 0, s.tileW, s.tileH, false);
  const b = await canvasToBlob(c);
  c.width = c.height = 0;
  return b;
}
