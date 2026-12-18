// Turning files and URLs into collection assets. Uploads never touch the network.
import { blobKey, db, posterKey } from "./db";
import { guessMime, MIME_EXT, nameFromUrl, sha256 } from "./files";
import { probeImage, probeVideo } from "./media";
import { useGather } from "./store";
import type { Asset, Collection } from "./types";
import { DEFAULT_TILE, uid } from "./types";

export const LIMITS = { files: 200, image: 50 * 1024 * 1024, video: 300 * 1024 * 1024, remoteTotal: 600 * 1024 * 1024 };

export interface IngestReport {
  added: number;
  skipped: { name: string; reason: string }[];
}

async function finalizeBlob(asset: Asset, blob: Blob): Promise<Asset> {
  const a = { ...asset, bytes: blob.size };
  if (a.kind === "image") {
    try {
      Object.assign(a, await probeImage(blob));
    } catch (e) {
      return { ...a, status: "failed", error: (e as Error).message };
    }
  } else if (a.kind === "video") {
    const p = await probeVideo(blob);
    a.width = p.width;
    a.height = p.height;
    if (p.poster) {
      await db.putBlob(posterKey(a.id), p.poster);
      a.hasPoster = true;
      a.posterTime = p.posterTime;
    }
  }
  await db.putBlob(blobKey(a.id), blob);
  return { ...a, status: "ready" };
}

export async function ingestFiles(files: File[], target: Collection | null): Promise<{ collection: Collection; report: IngestReport }> {
  const store = useGather.getState();
  const report: IngestReport = { added: 0, skipped: [] };
  let col = target ?? store.create({ name: files.length === 1 ? files[0].name.replace(/\.[^.]+$/, "") : "Uploaded references" });
  const existing = new Set(col.assets.map((a) => a.hash).filter(Boolean));
  let order = col.assets.reduce((m, a) => Math.max(m, a.pageOrder + 1), 0);
  const fresh: Asset[] = [];
  for (const f of files.slice(0, LIMITS.files)) {
    const mime = guessMime(f);
    if (!mime) {
      report.skipped.push({ name: f.name, reason: "Unsupported format" });
      continue;
    }
    const kind = mime.startsWith("video/") ? "video" : "image";
    if (f.size > (kind === "video" ? LIMITS.video : LIMITS.image)) {
      report.skipped.push({ name: f.name, reason: `Too large (limit ${kind === "video" ? "300" : "50"} MB)` });
      continue;
    }
    if (f.size === 0) {
      report.skipped.push({ name: f.name, reason: "Empty file" });
      continue;
    }
    const hash = await sha256(f);
    if (existing.has(hash)) {
      report.skipped.push({ name: f.name, reason: "Duplicate of a file already in this collection" });
      continue;
    }
    existing.add(hash);
    const base: Asset = {
      id: uid(),
      kind,
      origin: "upload",
      name: f.name.replace(/\.[^.]+$/, ""),
      ext: MIME_EXT[mime] ?? "bin",
      pageOrder: order++,
      mime,
      status: "pending",
      excluded: false,
      tile: { ...DEFAULT_TILE },
      hash,
    };
    try {
      const done = await finalizeBlob(base, f);
      if (done.status === "failed") report.skipped.push({ name: f.name, reason: done.error ?? "Could not decode" });
      else report.added++;
      fresh.push(done);
    } catch (e) {
      report.skipped.push({ name: f.name, reason: (e as Error).message });
    }
  }
  if (files.length > LIMITS.files) report.skipped.push({ name: `${files.length - LIMITS.files} more files`, reason: `Limit is ${LIMITS.files} per upload` });
  useGather.getState().update(col.id, (c) => ({
    ...c,
    assets: [...c.assets, ...fresh],
    boardOrder: [...c.boardOrder, ...fresh.filter((a) => a.status === "ready").map((a) => a.id)],
  }));
  col = useGather.getState().collections.find((c) => c.id === col.id)!;
  await useGather.getState().loadUrls(col);
  return { collection: col, report };
}

// ---------- URL collection ----------

export type Stage = "validating" | "scanning" | "downloading" | "done";

interface CollectAsset {
  url: string;
  kind: "image" | "video" | "embed";
  order: number;
  via: string;
  excluded: boolean;
  excludeReason?: string;
  alt?: string;
  linkOnlyReason?: string;
  token?: string;
  posterToken?: string;
}

export class CollectError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message);
  }
}

export function preValidateUrl(raw: string): string {
  const t = raw.trim();
  if (!t) throw new CollectError("Paste a project URL first.", "empty");
  let u: URL;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    throw new CollectError("That doesn't look like a valid URL.", "invalid_url");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new CollectError("Only http and https URLs can be collected.", "bad_scheme");
  return u.toString();
}

async function fetchMedia(token: string, signal: AbortSignal): Promise<Blob> {
  const r = await fetch(`/api/media?t=${encodeURIComponent(token)}`, { signal });
  if (!r.ok) {
    const j = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new Error(j?.error ?? `HTTP ${r.status}`);
  }
  return r.blob();
}

export async function collectUrl(raw: string, signal: AbortSignal, onStage: (s: Stage, detail?: string) => void): Promise<Collection> {
  onStage("validating");
  const url = preValidateUrl(raw);
  onStage("scanning", new URL(url).host);
  let res: Response;
  try {
    res = await fetch("/api/collect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }), signal });
  } catch (e) {
    if (signal.aborted) throw new CollectError("Collection cancelled.", "cancelled");
    throw new CollectError("Could not reach the collector service.", "network");
  }
  const data = (await res.json().catch(() => null)) as
    | { error?: string; code?: string; pageUrl: string; finalUrl: string; title?: string; siteName?: string; author?: string; scanNote?: string; assets: CollectAsset[] }
    | null;
  if (!res.ok || !data || data.error) throw new CollectError(data?.error ?? `Collector failed (HTTP ${res.status}).`, data?.code ?? "http");
  if (!data.assets.length) throw new CollectError("No images or videos were found on that page. A standard scan can miss media loaded by JavaScript: try uploading files instead.", "empty_result");

  const store = useGather.getState();
  const assets: Asset[] = data.assets.map((c, i) => ({
    id: uid(),
    kind: c.kind,
    origin: "url",
    name: nameFromUrl(c.url),
    ext: "bin",
    sourceUrl: c.url,
    via: c.via,
    pageOrder: i,
    status: c.kind === "embed" || c.linkOnlyReason ? "link-only" : "pending",
    error: c.linkOnlyReason,
    excluded: c.excluded,
    excludeReason: c.excludeReason,
    alt: c.alt,
    tile: { ...DEFAULT_TILE },
    token: c.token,
    posterToken: c.posterToken,
  }));
  const col = store.create({
    name: data.title || new URL(data.finalUrl).host,
    sourceUrl: data.pageUrl,
    finalUrl: data.finalUrl,
    siteName: data.siteName,
    author: data.author,
    scanNote: data.scanNote,
    assets,
  });

  const queue = assets.filter((a) => a.status === "pending" || a.posterToken);
  let done = 0;
  let total = 0;
  onStage("downloading", `0 / ${queue.length}`);
  const worker = async () => {
    for (;;) {
      if (signal.aborted) return;
      const a = queue.shift();
      if (!a) return;
      let updated: Asset = { ...a };
      try {
        if (a.status === "pending" && a.token) {
          if (total > LIMITS.remoteTotal) throw new Error("Skipped: collection download limit (600 MB) reached");
          const blob = await fetchMedia(a.token, signal);
          total += blob.size;
          const mime = blob.type.split(";")[0];
          updated = await finalizeBlob({ ...updated, mime, ext: MIME_EXT[mime] ?? "bin" }, blob);
        }
        if (updated.kind !== "image" && !updated.hasPoster && a.posterToken) {
          try {
            const p = await fetchMedia(a.posterToken, signal);
            await db.putBlob(posterKey(a.id), p);
            updated.hasPoster = true;
          } catch {
            /* poster optional */
          }
        }
      } catch (e) {
        if (signal.aborted) return;
        updated = { ...updated, status: "failed", error: (e as Error).message };
      }
      const final = updated;
      useGather.getState().update(col.id, (c) => {
        const assetsNext = c.assets.map((x) => (x.id === final.id ? final : x));
        const include = final.status === "ready" && !final.excluded;
        const order = include ? [...c.boardOrder, final.id].sort((p, q) => assetsNext.findIndex((x) => x.id === p) - assetsNext.findIndex((x) => x.id === q)) : c.boardOrder;
        return { ...c, assets: assetsNext, boardOrder: order };
      });
      await useGather.getState().refreshUrl(final.id);
      done++;
      onStage("downloading", `${done} / ${done + queue.length}`);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (signal.aborted) {
    useGather.getState().update(col.id, (c) => ({
      ...c,
      assets: c.assets.map((x) => (x.status === "pending" ? { ...x, status: "failed", error: "Cancelled before download" } : x)),
    }));
    throw new CollectError("Collection cancelled. Assets downloaded so far were kept.", "cancelled");
  }
  onStage("done");
  return useGather.getState().collections.find((c) => c.id === col.id)!;
}

export async function retryAsset(colId: string, assetId: string) {
  const c = useGather.getState().collections.find((x) => x.id === colId);
  const a = c?.assets.find((x) => x.id === assetId);
  if (!a?.token) return;
  try {
    const blob = await fetchMedia(a.token, new AbortController().signal);
    const mime = blob.type.split(";")[0];
    const done = await finalizeBlob({ ...a, mime, ext: MIME_EXT[mime] ?? "bin", error: undefined }, blob);
    useGather.getState().update(colId, (col) => ({ ...col, assets: col.assets.map((x) => (x.id === assetId ? done : x)) }));
  } catch (e) {
    useGather.getState().update(colId, (col) => ({ ...col, assets: col.assets.map((x) => (x.id === assetId ? { ...x, status: "failed", error: (e as Error).message } : x)) }));
  }
  await useGather.getState().refreshUrl(assetId);
}

export async function setVideoFrame(colId: string, assetId: string, time: number) {
  const b = await db.getBlob(blobKey(assetId));
  if (!b) throw new Error("Video bytes not available");
  const p = await probeVideo(b, time);
  if (!p.poster) throw new Error("This video frame could not be captured in this browser.");
  await db.putBlob(posterKey(assetId), p.poster);
  useGather.getState().update(colId, (c) => ({ ...c, assets: c.assets.map((x) => (x.id === assetId ? { ...x, hasPoster: true, posterTime: p.posterTime } : x)) }));
  await useGather.getState().refreshUrl(assetId);
}
