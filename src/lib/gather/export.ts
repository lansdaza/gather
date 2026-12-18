import JSZip from "jszip";
import { blobKey, db } from "./db";
import { sanitizeFilename } from "./files";
import { paginate, perBoard } from "./layout";
import { boardJson, exportOrder, originalPath, projectTxt, sourcesCsv } from "./manifest";
import { renderBoard, renderTile } from "./render";
import type { Asset, Collection } from "./types";

export type Progress = (done: number, total: number, label: string) => void;
const MAX_ZIP_BYTES = 1.5 * 1024 * 1024 * 1024;

export class Cancelled extends Error {
  constructor() {
    super("Cancelled");
  }
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const base = (c: Collection) => sanitizeFilename(c.name, 50);

export interface OriginalsResult {
  included: number;
  failed: { name: string; reason: string; sourceUrl?: string }[];
  blob?: Blob;
}

export async function buildOriginalsZip(c: Collection, scope: "all" | "board", progress: Progress, signal: AbortSignal): Promise<OriginalsResult> {
  const onBoard = new Set(c.boardOrder);
  const pool = exportOrder(c.assets.filter((a) => (scope === "board" ? onBoard.has(a.id) : !a.excluded || onBoard.has(a.id))));
  const zip = new JSZip();
  const rows: { path: string; a: Asset; status: string }[] = [];
  const failed: OriginalsResult["failed"] = [];
  const paths = new Map<string, string>();
  let total = 0;
  for (let i = 0; i < pool.length; i++) {
    if (signal.aborted) throw new Cancelled();
    const a = pool[i];
    progress(i, pool.length, `Adding ${a.name}`);
    if (a.status !== "ready" || a.kind === "embed") {
      const reason = a.kind === "embed" ? "Link-only video (embedded player/stream), bytes not available" : (a.error ?? `Status: ${a.status}`);
      failed.push({ name: a.name, reason, sourceUrl: a.sourceUrl });
      rows.push({ path: "", a, status: a.kind === "embed" ? "link-only" : "failed" });
      continue;
    }
    const b = await db.getBlob(blobKey(a.id)).catch(() => undefined);
    if (!b) {
      failed.push({ name: a.name, reason: "Original bytes missing from browser storage", sourceUrl: a.sourceUrl });
      rows.push({ path: "", a, status: "failed" });
      continue;
    }
    total += b.size;
    if (total > MAX_ZIP_BYTES) {
      failed.push({ name: a.name, reason: "Skipped: ZIP size limit (1.5 GB) reached: export a smaller selection", sourceUrl: a.sourceUrl });
      rows.push({ path: "", a, status: "skipped" });
      continue;
    }
    const p = originalPath(a, i);
    paths.set(a.id, p);
    zip.file(p, b, { binary: true });
    rows.push({ path: p, a, status: "ok" });
  }
  const included = rows.filter((r) => r.status === "ok").length;
  if (included === 0) return { included: 0, failed };
  zip.file("project.txt", projectTxt(c));
  zip.file("sources.csv", sourcesCsv(rows));
  zip.file("board.json", JSON.stringify(boardJson(c, paths), null, 2));
  zip.file(
    "download-report.json",
    JSON.stringify({ project: c.name, scope, generatedAt: new Date().toISOString(), complete: failed.length === 0, included, failed }, null, 2),
  );
  progress(pool.length, pool.length, "Compressing");
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" }, (m) => {
    if (signal.aborted) throw new Cancelled();
    progress(Math.round(m.percent), 100, "Writing ZIP");
  });
  return { included, failed, blob };
}

export async function exportBoards(c: Collection, which: number | "all", progress: Progress, signal: AbortSignal): Promise<{ blob: Blob; name: string }> {
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const boards = paginate(c.boardOrder, perBoard(c.settings));
  if (!boards.length) throw new Error("No tiles on boards yet.");
  const idx = which === "all" ? boards.map((_, i) => i) : [which];
  if (idx.length === 1) {
    progress(0, 1, "Rendering board");
    const blob = await renderBoard(boards[idx[0]].map((id) => byId.get(id)!), c.settings, idx[0], boards.length);
    return { blob, name: `${base(c)}_board-${String(idx[0] + 1).padStart(2, "0")}.png` };
  }
  const zip = new JSZip();
  for (const i of idx) {
    if (signal.aborted) throw new Cancelled();
    progress(i, idx.length, `Rendering board ${i + 1}`);
    zip.file(`boards/board-${String(i + 1).padStart(2, "0")}.png`, await renderBoard(boards[i].map((id) => byId.get(id)!), c.settings, i, boards.length));
  }
  zip.file("board.json", JSON.stringify(boardJson(c, new Map()), null, 2));
  return { blob: await zip.generateAsync({ type: "blob", compression: "STORE" }), name: `${base(c)}_boards.zip` };
}

export async function exportTiles(c: Collection, progress: Progress, signal: AbortSignal): Promise<{ blob: Blob; name: string }> {
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const zip = new JSZip();
  for (let i = 0; i < c.boardOrder.length; i++) {
    if (signal.aborted) throw new Cancelled();
    const a = byId.get(c.boardOrder[i])!;
    progress(i, c.boardOrder.length, `Rendering tile ${i + 1}`);
    const isStatic = a.kind === "video" || a.mime === "image/gif";
    zip.file(`tiles/${String(i + 1).padStart(3, "0")}_${sanitizeFilename(a.name, 50)}${isStatic ? "_static" : ""}.png`, await renderTile(a, c.settings));
  }
  zip.file("board.json", JSON.stringify(boardJson(c, new Map()), null, 2));
  zip.file("README.txt", "Derived 16:9 still tiles (not original files). Videos and GIFs are rendered as a single static frame.\n");
  return { blob: await zip.generateAsync({ type: "blob", compression: "STORE" }), name: `${base(c)}_tiles.zip` };
}
