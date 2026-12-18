import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { Download, Maximize, Minus, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { boardSize, moveItem, TITLE_BAND, tileRect } from "@/lib/gather/layout";
import { boardsOf, useGather } from "@/lib/gather/store";
import type { Asset, Collection } from "@/lib/gather/types";
import { cn } from "@/lib/utils";
import { exportBoardPngs } from "./exportActions";
import { TilePreview } from "./TilePreview";

function SortableTile({ asset, rect, selected, onSelect, markVideos }: { asset: Asset; rect: { x: number; y: number; w: number; h: number }; selected: boolean; onSelect: () => void; markVideos: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging, isOver } = useSortable({ id: asset.id });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`Tile ${asset.name}. Press space to pick up, arrows to move.`}
      onClick={onSelect}
      className={cn("absolute cursor-grab outline-none active:cursor-grabbing", isDragging && "opacity-30")}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
    >
      <TilePreview asset={asset} markVideo={markVideos} />
      <div
        className={cn(
          "pointer-events-none absolute inset-0",
          selected && "ring-[6px] ring-inset ring-foreground",
          isOver && !isDragging && "ring-[6px] ring-inset ring-foreground/40",
        )}
      />
    </div>
  );
}

export function BoardCanvas({ c }: { c: Collection }) {
  const host = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 800, h: 600 });
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [dragId, setDragId] = useState<string | null>(null);
  const { selectedTileId, selectTile, update } = useGather();
  const s = c.settings;
  const size = boardSize(s);
  const boards = boardsOf(c);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = Math.max(0.05, Math.min((avail.h - 96) / size.height, (avail.w - 96) / Math.min(boards.length || 1, 3) / (size.width + 40)));
  const scale = zoom === "fit" ? fit : zoom;
  useEffect(() => setZoom("fit"), [s.preset]);

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null);
    if (!e.over || e.active.id === e.over.id) return;
    update(c.id, (x) => {
      const from = x.boardOrder.indexOf(String(e.active.id));
      const to = x.boardOrder.indexOf(String(e.over!.id));
      return from < 0 || to < 0 ? x : { ...x, boardOrder: moveItem(x.boardOrder, from, to) };
    });
  };

  const dragAsset = dragId ? c.assets.find((a) => a.id === dragId) : null;

  return (
    <div className="relative flex min-w-0 flex-1 flex-col bg-canvas">
      <div ref={host} className="flex-1 overflow-auto" onClick={(e) => e.target === e.currentTarget && selectTile(null)}>
        {boards.length === 0 ? (
          <div className="flex h-full items-center justify-center p-10 text-center">
            <div>
              <p className="font-display text-xl font-medium tracking-[-0.03em]">No tiles on boards</p>
              <p className="meta mt-1">Tick assets in the tray below to place them on boards.</p>
            </div>
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={(e) => setDragId(String(e.active.id))} onDragCancel={() => setDragId(null)} onDragEnd={onDragEnd}>
            <SortableContext items={c.boardOrder} strategy={rectSortingStrategy}>
              <div className="flex min-h-full w-max items-center gap-10 p-12">
                {boards.map((assets, bi) => (
                  <section key={bi} aria-label={`Board ${bi + 1}`} className="shrink-0">
                    <div className="mb-2 flex items-center justify-between gap-4" style={{ width: size.width * scale }}>
                      <span className="truncate text-xs font-medium">
                        {s.title || c.name} <span className="meta ml-1">{String(bi + 1).padStart(2, "0")}/{String(boards.length).padStart(2, "0")}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="meta">{size.width}×{size.height}</span>
                        <Button variant="ghost" size="iconSm" aria-label={`Download board ${bi + 1} PNG`} onClick={() => exportBoardPngs(c, bi)}>
                          <Download />
                        </Button>
                      </span>
                    </div>
                    <div className="relative shadow-board" style={{ width: size.width * scale, height: size.height * scale }}>
                      <div className="absolute left-0 top-0 origin-top-left" style={{ width: size.width, height: size.height, transform: `scale(${scale})`, backgroundColor: s.boardBg }}>
                        {s.showTitle && (
                          <div className="absolute flex items-center justify-between" style={{ left: s.padding, right: s.padding, top: s.padding, height: TITLE_BAND - 16 }}>
                            <span className="font-display font-medium tracking-[-0.03em] text-foreground" style={{ fontSize: 34 }}>{s.title || "Untitled"}</span>
                            <span className="font-mono text-muted-foreground" style={{ fontSize: 18 }}>
                              {String(bi + 1).padStart(2, "0")} / {String(boards.length).padStart(2, "0")}
                            </span>
                          </div>
                        )}
                        {assets.map((a, i) => (
                          <SortableTile key={a.id} asset={a} rect={tileRect(s, i)} selected={selectedTileId === a.id} onSelect={() => selectTile(a.id)} markVideos={s.markVideos} />
                        ))}
                      </div>
                    </div>
                  </section>
                ))}
              </div>
            </SortableContext>
            <DragOverlay>
              {dragAsset && (
                <div className="shadow-board" style={{ width: s.tileW * scale, height: s.tileH * scale }}>
                  <TilePreview asset={dragAsset} scale={scale} />
                </div>
              )}
            </DragOverlay>
          </DndContext>
        )}
      </div>
      <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-sm border bg-panel p-0.5 shadow-panel">
        <Button variant="ghost" size="iconSm" aria-label="Zoom out" onClick={() => setZoom(Math.max(0.05, scale / 1.25))}><Minus /></Button>
        <span className="meta w-10 text-center">{Math.round(scale * 100)}%</span>
        <Button variant="ghost" size="iconSm" aria-label="Zoom in" onClick={() => setZoom(Math.min(1, scale * 1.25))}><Plus /></Button>
        <Button variant="ghost" size="xs" aria-label="Zoom to fit" onClick={() => setZoom("fit")}><Maximize /> Fit</Button>
      </div>
    </div>
  );
}
