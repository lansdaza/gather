import { Download, Pencil, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { storageEstimate } from "@/lib/gather/db";
import { fmtBytes } from "@/lib/gather/files";
import { useGather } from "@/lib/gather/store";
import type { Collection } from "@/lib/gather/types";
import { cn } from "@/lib/utils";
import { exportOriginals } from "./exportActions";

export function Sidebar() {
  const { collections, activeId, setActive, update, remove, storageError } = useGather();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Collection | null>(null);
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => {
    void storageEstimate().then(setEst);
  }, [collections]);

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r bg-panel">
      <div className="flex items-center justify-between px-3 pb-2 pt-3">
        <span className="eyebrow">Collections</span>
        <span className="meta">{collections.length}</span>
      </div>
      <nav className="flex-1 overflow-y-auto px-1.5" aria-label="Local collections">
        {collections.map((c) => (
          <div key={c.id} className={cn("group flex items-center gap-1 rounded-sm px-1.5 py-1.5", c.id === activeId ? "bg-accent" : "hover:bg-accent/60")}>
            {renaming === c.id ? (
              <input
                autoFocus
                defaultValue={c.name}
                aria-label="Collection name"
                className="h-6 min-w-0 flex-1 rounded-lg bg-secondary px-1.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v) update(c.id, (x) => ({ ...x, name: v }));
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") setRenaming(null);
                }}
              />
            ) : (
              <button className="min-w-0 flex-1 text-left" onClick={() => setActive(c.id)}>
                <div className="truncate text-xs font-medium">{c.name}</div>
                <div className="meta truncate">
                  {c.assets.length} assets · {c.sourceUrl ? new URL(c.sourceUrl).host : "uploads"}
                </div>
              </button>
            )}
            <Button variant="ghost" size="iconSm" className="opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label={`Rename ${c.name}`} onClick={() => setRenaming(c.id)}>
              <Pencil />
            </Button>
            <Button variant="ghost" size="iconSm" className="opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label={`Delete ${c.name}`} onClick={() => setConfirm(c)}>
              <Trash2 />
            </Button>
          </div>
        ))}
      </nav>
      <div className="border-t px-3 py-2.5">
        {storageError ? (
          <p className="text-[11px] leading-snug text-destructive" role="alert">{storageError}</p>
        ) : (
          <p className="meta">Saved in this browser{est ? ` · ${fmtBytes(est.usage)} of ${fmtBytes(est.quota)}` : ""}</p>
        )}
      </div>
      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{confirm?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the collection and its {confirm?.assets.length} stored files from this browser. It cannot be undone. Export the originals first if you need them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" size="sm" onClick={() => confirm && void exportOriginals(confirm, "all")}>
              <Download /> Export originals first
            </Button>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => confirm && void remove(confirm.id)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}
