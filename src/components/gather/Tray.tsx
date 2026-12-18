import { AlertCircle, ExternalLink, Film, Image as ImageIcon, Link2, Loader2, RotateCw } from "lucide-react";
import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { fmtBytes } from "@/lib/gather/files";
import { retryAsset } from "@/lib/gather/ingest";
import { boardEligible, useGather } from "@/lib/gather/store";
import type { Asset, Collection } from "@/lib/gather/types";
import { cn } from "@/lib/utils";

type Filter = "all" | "image" | "video";

function Thumb({ a }: { a: Asset }) {
  const url = useGather((s) => s.urls[a.id]);
  if (url) return <img src={url} alt="" className="h-full w-full object-contain" draggable={false} />;
  const Icon = a.kind === "embed" ? Link2 : a.status === "pending" ? Loader2 : a.status === "failed" ? AlertCircle : a.kind === "video" ? Film : ImageIcon;
  return <Icon className={cn("size-5 text-muted-foreground", a.status === "pending" && "animate-spin")} />;
}

export function Tray({ c }: { c: Collection }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [showExcluded, setShowExcluded] = useState(false);
  const { update, selectTile } = useGather();
  const onBoard = new Set(c.boardOrder);
  const excludedCount = c.assets.filter((a) => a.excluded).length;
  const visible = c.assets
    .filter((a) => showExcluded || !a.excluded)
    .filter((a) => filter === "all" || (filter === "image" ? a.kind === "image" : a.kind !== "image"))
    .sort((x, y) => x.pageOrder - y.pageOrder);

  const toggle = (a: Asset, on: boolean) =>
    update(c.id, (x) => {
      if (!on) return { ...x, boardOrder: x.boardOrder.filter((id) => id !== a.id) };
      if (x.boardOrder.includes(a.id)) return x;
      // insert respecting page order relative to the current board order
      const order = [...x.boardOrder];
      const pos = order.findIndex((id) => (x.assets.find((q) => q.id === id)?.pageOrder ?? 0) > a.pageOrder);
      order.splice(pos < 0 ? order.length : pos, 0, a.id);
      return { ...x, boardOrder: order, assets: x.assets.map((q) => (q.id === a.id ? { ...q, excluded: false } : q)) };
    });
  const setAll = (on: boolean) =>
    update(c.id, (x) => {
      const ids = new Set(visible.filter(boardEligible).map((a) => a.id));
      if (!on) return { ...x, boardOrder: x.boardOrder.filter((id) => !ids.has(id)) };
      const merged = new Set([...x.boardOrder, ...ids]);
      return { ...x, boardOrder: x.assets.slice().sort((p, q) => p.pageOrder - q.pageOrder).filter((a) => merged.has(a.id)).map((a) => a.id) };
    });

  const counts = { all: c.assets.filter((a) => showExcluded || !a.excluded).length, ready: c.assets.filter((a) => a.status === "ready").length, failed: c.assets.filter((a) => a.status === "failed").length, link: c.assets.filter((a) => a.status === "link-only").length };

  return (
    <section className="flex h-[212px] shrink-0 flex-col border-t bg-panel" aria-label="Media tray">
      <div className="flex items-center gap-3 border-b px-3 py-1.5">
        <span className="eyebrow">Media</span>
        <span className="meta">
          {counts.ready} collected · {c.boardOrder.length} on boards{counts.failed ? ` · ${counts.failed} failed` : ""}{counts.link ? ` · ${counts.link} link-only` : ""}
        </span>
        <div className="ml-2 flex rounded-sm border bg-background p-0.5" role="radiogroup" aria-label="Filter media">
          {(["all", "image", "video"] as const).map((f) => (
            <button key={f} role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} className={cn("h-5 rounded-[2px] px-2 text-[11px]", filter === f ? "bg-foreground text-background" : "text-muted-foreground")}>
              {f === "all" ? "All" : f === "image" ? "Images" : "Videos"}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="xs" onClick={() => setAll(true)}>Select all</Button>
        <Button variant="ghost" size="xs" onClick={() => setAll(false)}>None</Button>
        <label className="ml-auto flex items-center gap-2 text-[11px] text-muted-foreground">
          <Switch checked={showExcluded} onCheckedChange={setShowExcluded} aria-label="Show excluded" />
          Show excluded ({excludedCount})
        </label>
      </div>
      <div className="flex flex-1 gap-2 overflow-x-auto p-2.5">
        {visible.length === 0 && <p className="meta m-auto">No assets in this view.</p>}
        {visible.map((a) => {
          const eligible = boardEligible(a);
          const checked = onBoard.has(a.id);
          return (
            <div key={a.id} className={cn("flex w-36 shrink-0 flex-col rounded-sm border bg-background", checked && "border-foreground/40", a.excluded && "opacity-60")}>
              <button className="checker relative flex aspect-video items-center justify-center overflow-hidden rounded-t-sm" onClick={() => checked && selectTile(a.id)} aria-label={checked ? `Select ${a.name} on board` : a.name}>
                <Thumb a={a} />
                <span className="absolute left-1 top-1 rounded-[2px] bg-foreground/70 px-1 font-mono text-[9px] uppercase text-background">{a.kind === "embed" ? "embed" : a.ext}</span>
                {checked && <span className="absolute right-1 top-1 rounded-[2px] bg-primary px-1 font-mono text-[9px] text-primary-foreground">ON BOARD</span>}
              </button>
              <div className="flex items-start gap-1.5 p-1.5">
                <Checkbox
                  checked={checked}
                  disabled={!eligible}
                  onCheckedChange={(v) => toggle(a, v === true)}
                  aria-label={eligible ? `Include ${a.name} on boards` : `${a.name} cannot be placed (${a.status})`}
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-medium" title={a.name}>{a.name}</div>
                  <div className="meta truncate" title={a.error ?? a.excludeReason}>
                    {a.status === "failed" ? <span className="text-destructive">{a.error ?? "Failed"}</span> : a.status === "link-only" ? (a.error ?? "Link only") : a.excluded ? `Excluded: ${a.excludeReason}` : `${a.width && a.height ? `${a.width}×${a.height}` : "size ?"} · ${fmtBytes(a.bytes)}`}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    {a.sourceUrl && (
                      <a href={a.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="meta inline-flex items-center gap-0.5 hover:text-foreground">
                        source <ExternalLink className="size-2.5" />
                      </a>
                    )}
                    {a.status === "failed" && a.token && (
                      <button className="meta inline-flex items-center gap-0.5 hover:text-foreground" onClick={() => retryAsset(c.id, a.id)}>
                        <RotateCw className="size-2.5" /> retry
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
