import { toast } from "sonner";
import { buildOriginalsZip, downloadBlob, exportBoards, exportTiles } from "@/lib/gather/export";
import { sanitizeFilename } from "@/lib/gather/files";
import type { Collection } from "@/lib/gather/types";
import { runTask } from "./jobs";

export async function exportOriginals(c: Collection, scope: "all" | "board") {
  const r = await runTask("Preparing originals", (p, s) => buildOriginalsZip(c, scope, p, s));
  if (!r) return;
  if (!r.blob) {
    toast.error("No original files could be exported.", { description: r.failed.slice(0, 4).map((f) => `${f.name}: ${f.reason}`).join("\n") });
    return;
  }
  downloadBlob(r.blob, `${sanitizeFilename(c.name, 50)}_originals.zip`);
  if (r.failed.length)
    toast.warning(`Partial download: ${r.included} files, ${r.failed.length} not included`, {
      description: "See download-report.json in the ZIP for each reason.",
    });
  else toast.success(`Downloaded ${r.included} original files`);
}

export async function exportBoardPngs(c: Collection, which: number | "all") {
  const r = await runTask("Rendering boards", (p, s) => exportBoards(c, which, p, s));
  if (r) {
    downloadBlob(r.blob, r.name);
    toast.success(which === "all" ? "Boards exported" : "Board PNG exported");
  }
}

export async function exportTileZip(c: Collection) {
  const r = await runTask("Rendering tiles", (p, s) => exportTiles(c, p, s));
  if (r) {
    downloadBlob(r.blob, r.name);
    toast.success("Tiles exported");
  }
}
