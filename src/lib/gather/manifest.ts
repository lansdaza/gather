// Pure builders for export manifests (testable without a browser).
import { csvCell, sanitizeFilename } from "./files";
import { boardSize, grid, paginate, perBoard } from "./layout";
import type { Asset, Collection } from "./types";

export function originalPath(a: Asset, index: number): string {
  const folder = a.kind === "video" ? "videos" : "images";
  return `${folder}/${String(index + 1).padStart(3, "0")}_${sanitizeFilename(a.name, 60)}.${a.ext}`;
}

/** Assets ordered globally by page order (collection order). */
export function exportOrder(assets: Asset[]): Asset[] {
  return assets.slice().sort((x, y) => x.pageOrder - y.pageOrder);
}

export function sourcesCsv(rows: { path: string; a: Asset; status: string }[]): string {
  const head = ["file", "kind", "status", "mime", "width", "height", "bytes", "source_url", "found_via", "alt_text"];
  const lines = [head.map(csvCell).join(",")];
  for (const { path, a, status } of rows)
    lines.push([path, a.kind, status, a.mime, a.width, a.height, a.bytes, a.sourceUrl ?? "(uploaded)", a.via ?? a.origin, a.alt].map(csvCell).join(","));
  return lines.join("\r\n") + "\r\n";
}

export function projectTxt(c: Collection): string {
  return [
    `Project: ${c.name}`,
    c.sourceUrl ? `Source page: ${c.sourceUrl}` : "Source: manual uploads",
    c.finalUrl && c.finalUrl !== c.sourceUrl ? `Resolved URL: ${c.finalUrl}` : null,
    c.siteName ? `Publisher: ${c.siteName}` : null,
    c.author ? `Credit (as published): ${c.author}` : null,
    c.scanNote ? `Scan: ${c.scanNote}` : null,
    `Exported: ${new Date().toISOString()}`,
    "",
    "Collected for internal reference only. Public availability does not grant reuse rights.",
    "Respect the original owners' restrictions and keep source credits with these files.",
  ]
    .filter((l) => l !== null)
    .join("\n");
}

export function boardJson(c: Collection, paths: Map<string, string>) {
  const s = c.settings;
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const boards = paginate(c.boardOrder, perBoard(s));
  const size = boardSize(s);
  return {
    schema: "gather.board",
    version: 1,
    project: { name: c.name, sourceUrl: c.sourceUrl ?? null, credit: c.author ?? null },
    layout: { preset: s.preset, ...grid(s.preset), tileWidth: s.tileW, tileHeight: s.tileH, gutter: s.gutter, padding: s.padding, showTitle: s.showTitle, title: s.title, background: s.boardBg, boardWidth: size.width, boardHeight: size.height },
    boards: boards.map((ids, bi) => ({
      index: bi,
      tiles: ids.map((id, ti) => {
        const a = byId.get(id)!;
        return {
          position: ti,
          assetId: a.id,
          kind: a.kind,
          sourceUrl: a.sourceUrl ?? null,
          originalFile: paths.get(a.id) ?? null,
          width: a.width ?? null,
          height: a.height ?? null,
          fit: a.tile.fit,
          background: a.tile.bg,
          focalX: a.tile.fx,
          focalY: a.tile.fy,
          videoPosterTime: a.kind === "video" ? (a.posterTime ?? null) : null,
          staticFromAnimated: a.mime === "image/gif" || a.kind === "video",
        };
      }),
    })),
  };
}
