import { ArrowLeft, ArrowRight, ChevronsRight, Download, ExternalLink, Image as ImageIcon, MinusCircle, PanelRightOpen } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { setVideoFrame } from "@/lib/gather/ingest";
import { boardSize, moveItem, paginate, perBoard } from "@/lib/gather/layout";
import { useGather } from "@/lib/gather/store";
import type { Asset, BoardSettings, Collection, TileSettings } from "@/lib/gather/types";
import { cn } from "@/lib/utils";
import { exportBoardPngs, exportOriginals, exportTileZip } from "./exportActions";
import { useJobs } from "./jobs";
import { TilePreview } from "./TilePreview";

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-[10px] bg-secondary p-0.5">
      {options.map((o) => (
        <button key={o.v} role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)} className={cn("h-6 flex-1 rounded-[8px] px-2 text-[11px] font-medium", value === o.v ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="eyebrow">{label}</div>
      {children}
    </div>
  );
}

function NumField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <input type="number" min={min} max={max} value={value} onChange={(e) => {
        const n = Math.round(Number(e.target.value));
        if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
      }} className="h-7 w-20 rounded-lg bg-secondary px-2 text-right font-mono text-xs outline-none focus:ring-2 focus:ring-ring" />
    </label>
  );
}

function BgPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const isBW = value === "#000000" || value === "#ffffff";
  return (
    <div className="flex items-center gap-1.5">
      {(["#000000", "#ffffff"] as const).map((c) => (
        <button key={c} aria-label={c === "#000000" ? "Black background" : "White background"} onClick={() => onChange(c)} className={cn("size-7 rounded-sm border", value === c && "ring-2 ring-foreground ring-offset-2 ring-offset-background")} style={{ backgroundColor: c }} />
      ))}
      <label className={cn("relative flex h-7 items-center gap-1.5 rounded-lg bg-secondary px-2 text-[11px]", !isBW && "ring-2 ring-foreground ring-offset-2 ring-offset-background")}>
        <span className="size-3.5 rounded-[2px] border" style={{ backgroundColor: value }} />
        Custom
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Custom background color" />
      </label>
    </div>
  );
}

function BoardPanel({ c }: { c: Collection }) {
  const update = useGather((s) => s.update);
  const s = c.settings;
  const set = (p: Partial<BoardSettings>) => update(c.id, (x) => ({ ...x, settings: { ...x.settings, ...p } }));
  const size = boardSize(s);
  return (
    <div className="space-y-5">
      <Row label="Grid">
        <Seg label="Grid preset" value={s.preset} onChange={(v) => set({ preset: v })} options={[{ v: "2x3", l: "2 × 3" }, { v: "3x3", l: "3 × 3" }]} />
        <p className="meta">Tiles 16:9 · board {size.width}×{size.height}px · {perBoard(s)} per board</p>
      </Row>
      <Row label="Title">
        <div className="flex items-center justify-between text-xs">
          <Label htmlFor="show-title" className="text-xs font-normal text-muted-foreground">Show title above tiles</Label>
          <Switch id="show-title" checked={s.showTitle} onCheckedChange={(v) => set({ showTitle: v })} />
        </div>
        <input value={s.title} onChange={(e) => set({ title: e.target.value })} disabled={!s.showTitle} aria-label="Board title" className="h-7 w-full rounded-lg bg-secondary px-2 text-xs outline-none focus:ring-2 focus:ring-ring disabled:opacity-50" />
      </Row>
      <Row label="Dimensions">
        <NumField label="Tile width" value={s.tileW} min={320} max={3840} onChange={(n) => set({ tileW: n, tileH: Math.round((n * 9) / 16) })} />
        <NumField label="Tile height (16:9)" value={s.tileH} min={180} max={2160} onChange={(n) => set({ tileH: n, tileW: Math.round((n * 16) / 9) })} />
        <NumField label="Gutter" value={s.gutter} min={0} max={200} onChange={(n) => set({ gutter: n })} />
        <NumField label="Outer padding" value={s.padding} min={0} max={400} onChange={(n) => set({ padding: n })} />
      </Row>
      <Row label="Board background">
        <BgPicker value={s.boardBg} onChange={(v) => set({ boardBg: v })} />
      </Row>
      <div className="flex items-center justify-between text-xs">
        <Label htmlFor="mark-v" className="text-xs font-normal text-muted-foreground">Mark video tiles with ▶</Label>
        <Switch id="mark-v" checked={s.markVideos} onCheckedChange={(v) => set({ markVideos: v })} />
      </div>
      <Row label="Apply to all tiles">
        <div className="flex gap-1.5">
          <Button variant="outline" size="xs" onClick={() => update(c.id, (x) => ({ ...x, assets: x.assets.map((a) => ({ ...a, tile: { ...a.tile, fit: "fit" } })) }))}>All Fit</Button>
          <Button variant="outline" size="xs" onClick={() => update(c.id, (x) => ({ ...x, assets: x.assets.map((a) => ({ ...a, tile: { ...a.tile, fit: "fill" } })) }))}>All Fill</Button>
        </div>
      </Row>
    </div>
  );
}

function FocalPad({ asset, onChange }: { asset: Asset; onChange: (fx: number, fy: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  return (
    <div
      ref={ref}
      className={cn("relative aspect-video w-full overflow-hidden rounded-sm border", asset.tile.fit === "fill" && "cursor-move")}
      onPointerDown={(e) => {
        if (asset.tile.fit !== "fill") return;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, fx: asset.tile.fx, fy: asset.tile.fy };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        const el = ref.current;
        if (!d || !el) return;
        const r = el.getBoundingClientRect();
        // dragging the image right reveals its left side → focal X decreases
        const fx = Math.max(0, Math.min(100, d.fx - ((e.clientX - d.x) / r.width) * 100));
        const fy = Math.max(0, Math.min(100, d.fy - ((e.clientY - d.y) / r.height) * 100));
        onChange(Math.round(fx), Math.round(fy));
      }}
      onPointerUp={() => (drag.current = null)}
    >
      <TilePreview asset={asset} markVideo={false} />
    </div>
  );
}

function TilePanel({ c, asset }: { c: Collection; asset: Asset }) {
  const update = useGather((s) => s.update);
  const selectTile = useGather((s) => s.selectTile);
  const videoUrl = useGather((s) => s.videoUrls[asset.id]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [busy, setBusy] = useState(false);
  const setTile = (p: Partial<TileSettings>) => update(c.id, (x) => ({ ...x, assets: x.assets.map((a) => (a.id === asset.id ? { ...a, tile: { ...a.tile, ...p } } : a)) }));
  const idx = c.boardOrder.indexOf(asset.id);
  const move = (d: number) => update(c.id, (x) => ({ ...x, boardOrder: moveItem(x.boardOrder, idx, idx + d) }));
  const t = asset.tile;
  return (
    <div className="space-y-5">
      <div>
        <div className="truncate text-xs font-medium" title={asset.name}>{asset.name}</div>
        <div className="meta mt-0.5">
          {asset.kind.toUpperCase()} · {asset.width && asset.height ? `${asset.width}×${asset.height}` : "size unknown"}
          {asset.mime === "image/gif" ? " · animated GIF (exports static)" : ""}
        </div>
        {asset.sourceUrl && (
          <a href={asset.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="meta mt-1 inline-flex items-center gap-1 underline-offset-2 hover:underline">
            Source <ExternalLink className="size-3" />
          </a>
        )}
      </div>
      <FocalPad asset={asset} onChange={(fx, fy) => setTile({ fx, fy })} />
      <Row label="Placement">
        <Seg label="Fit mode" value={t.fit} onChange={(v) => setTile({ fit: v })} options={[{ v: "fit", l: "Fit" }, { v: "fill", l: "Fill" }]} />
      </Row>
      {t.fit === "fill" ? (
        <Row label="Focal point">
          <p className="meta">Drag the preview, or use the sliders.</p>
          <div className="flex items-center gap-2 text-xs"><span className="w-3 text-muted-foreground">X</span><Slider aria-label="Focal X" value={[t.fx]} min={0} max={100} step={1} onValueChange={([v]) => setTile({ fx: v })} /><span className="meta w-8 text-right">{t.fx}%</span></div>
          <div className="flex items-center gap-2 text-xs"><span className="w-3 text-muted-foreground">Y</span><Slider aria-label="Focal Y" value={[t.fy]} min={0} max={100} step={1} onValueChange={([v]) => setTile({ fy: v })} /><span className="meta w-8 text-right">{t.fy}%</span></div>
        </Row>
      ) : (
        <Row label="Tile background">
          <BgPicker value={t.bg} onChange={(v) => setTile({ bg: v })} />
        </Row>
      )}
      {asset.kind === "video" && (
        <Row label="Video frame for stills">
          {videoUrl ? (
            <>
              <video ref={videoRef} src={videoUrl} muted controls playsInline className="aspect-video w-full rounded-sm border bg-foreground" />
              <Button variant="outline" size="xs" disabled={busy} onClick={async () => {
                setBusy(true);
                try {
                  await setVideoFrame(c.id, asset.id, videoRef.current?.currentTime ?? 0);
                  toast.success("Frame set");
                } catch (e) {
                  toast.error((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}>
                <ImageIcon /> Use current frame{asset.posterTime !== undefined ? ` (now ${asset.posterTime.toFixed(2)}s)` : ""}
              </Button>
            </>
          ) : (
            <p className="meta">Video bytes unavailable: {asset.hasPoster ? "using published poster." : "a placeholder tile is shown."}</p>
          )}
        </Row>
      )}
      {asset.kind === "embed" && <p className="meta">Link-only: {asset.error ?? "embedded player"}. Not downloadable; appears as a labelled placeholder or poster.</p>}
      <Row label="Order">
        <div className="flex gap-1.5">
          <Button variant="outline" size="xs" disabled={idx <= 0} onClick={() => move(-1)} aria-label="Move earlier"><ArrowLeft /> Earlier</Button>
          <Button variant="outline" size="xs" disabled={idx >= c.boardOrder.length - 1} onClick={() => move(1)} aria-label="Move later">Later <ArrowRight /></Button>
        </div>
        <p className="meta">Position {idx + 1} of {c.boardOrder.length}</p>
      </Row>
      <Button variant="ghost" size="xs" onClick={() => {
        update(c.id, (x) => ({ ...x, boardOrder: x.boardOrder.filter((id) => id !== asset.id) }));
        selectTile(null);
      }}>
        <MinusCircle /> Remove from board (keeps asset)
      </Button>
    </div>
  );
}

function ExportPanel({ c }: { c: Collection }) {
  const task = useJobs((s) => s.task);
  const abort = useJobs((s) => s.taskAbort);
  const n = paginate(c.boardOrder, perBoard(c.settings)).length;
  const readyCount = c.assets.filter((a) => a.status === "ready" && (!a.excluded || c.boardOrder.includes(a.id))).length;
  const boardReady = c.assets.filter((a) => a.status === "ready" && c.boardOrder.includes(a.id)).length;
  const noTiles = c.boardOrder.length === 0;
  return (
    <div className="space-y-5">
      {task && (
        <div className="space-y-1.5 rounded-xl bg-secondary p-3" role="status">
          <div className="flex items-center justify-between text-xs"><span className="truncate">{task.label}</span><button className="meta underline" onClick={() => abort?.abort()}>Cancel</button></div>
          <Progress value={(task.done / Math.max(1, task.total)) * 100} className="h-1" />
        </div>
      )}
      <Row label="Original files">
        <Button className="w-full justify-start" size="sm" disabled={!!task || readyCount === 0} onClick={() => exportOriginals(c, "all")}>
          <Download /> Originals ZIP: all included ({readyCount})
        </Button>
        <Button variant="outline" className="w-full justify-start" size="sm" disabled={!!task || boardReady === 0} onClick={() => exportOriginals(c, "board")}>
          <Download /> Originals ZIP: board assets ({boardReady})
        </Button>
        <p className="meta">Exact collected bytes in images/ and videos/, plus project.txt, sources.csv, board.json and download-report.json.</p>
      </Row>
      <Row label="Board PNGs">
        <Button variant="outline" className="w-full justify-start" size="sm" disabled={!!task || noTiles} onClick={() => exportBoardPngs(c, "all")}>
          <Download /> All boards ({n}): ZIP
        </Button>
        <p className="meta">{noTiles ? "Add tiles to boards to enable." : "Use the ↓ above each board for a single PNG."}</p>
      </Row>
      <Row label="Derived tiles">
        <Button variant="outline" className="w-full justify-start" size="sm" disabled={!!task || noTiles} onClick={() => exportTileZip(c)}>
          <Download /> 16:9 still tiles: separate ZIP
        </Button>
      </Row>
      <p className="meta leading-relaxed">board.json (v1) describes layout and ordering for a future Figma importer. No Figma export or plugin exists yet.</p>
    </div>
  );
}

export function Inspector({ c }: { c: Collection }) {
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<"board" | "tile" | "export">("board");
  const selectedId = useGather((s) => s.selectedTileId);
  const asset = c.assets.find((a) => a.id === selectedId);
  useEffect(() => {
    setTab((t) => (selectedId ? "tile" : t === "tile" ? "board" : t));
  }, [selectedId]);
  const current = tab === "tile" && !asset ? "board" : tab;
  if (!open)
    return (
      <div className="flex w-10 shrink-0 flex-col items-center border-l bg-panel pt-2">
        <Button variant="ghost" size="iconSm" aria-label="Open inspector" onClick={() => setOpen(true)}><PanelRightOpen /></Button>
      </div>
    );
  return (
    <aside className="flex w-72 shrink-0 flex-col border-l bg-panel">
      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        {(["board", "tile", "export"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} disabled={t === "tile" && !asset} title={t === "tile" && !asset ? "Select a tile on a board" : undefined}
            className={cn("h-7 rounded-lg px-2.5 text-xs font-medium capitalize disabled:opacity-40", current === t ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {t}
          </button>
        ))}
        <Button variant="ghost" size="iconSm" className="ml-auto" aria-label="Collapse inspector" onClick={() => setOpen(false)}><ChevronsRight /></Button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {current === "tile" && asset ? <TilePanel c={c} asset={asset} /> : current === "export" ? <ExportPanel c={c} /> : <BoardPanel c={c} />}
      </div>
    </aside>
  );
}
