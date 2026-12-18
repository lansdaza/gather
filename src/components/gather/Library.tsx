// Primary's shared library: save a collection's picked images for the whole team, and see what's in it.
// The images go up as JPEGs made here in the browser, at 1600px and 800px on the long edge.
import { BookMarked, Library as LibraryIcon, Loader2, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { blobKey, db } from "@/lib/gather/db";
import { loadImage } from "@/lib/gather/media";
import type { Asset, Collection } from "@/lib/gather/types";

const KEY = "gather:library-key", WHO = "gather:library-by";
const getKey = () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };
const setKey = (k: string) => { try { localStorage.setItem(KEY, k); } catch { /* private mode */ } };

async function call(method: string, path: string, key: string, body?: BodyInit, type = "application/json") {
  const r = await fetch(path, { method, headers: { "x-library-key": key, ...(body ? { "content-type": type } : {}) }, body });
  const j = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
  if (r.status === 401) throw new Error("That library key didn't work.");
  if (!r.ok) throw new Error(j?.error ?? `Library answered ${r.status}.`);
  return j;
}

async function jpeg(blob: Blob, max: number): Promise<{ data: Blob; w: number; h: number }> {
  const img = await loadImage(blob);
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
  const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  const data = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Could not encode."))), "image/jpeg", max > 1000 ? 0.86 : 0.8));
  return { data, w: c.width, h: c.height };
}

/** The images worth keeping: what's on the boards first, in board order, then the rest of the ready images. */
function picks(c: Collection): Asset[] {
  const ok = (a: Asset) => a.kind === "image" && a.status === "ready" && !a.excluded && a.mime !== "image/svg+xml";
  const on = c.boardOrder.map((id) => c.assets.find((a) => a.id === id)).filter((a): a is Asset => !!a && ok(a));
  const rest = c.assets.filter((a) => ok(a) && !c.boardOrder.includes(a.id)).sort((a, b) => a.pageOrder - b.pageOrder);
  return [...on, ...rest].slice(0, 24);
}

function KeyField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="grid gap-1 text-xs">
      <span className="text-muted-foreground">Library key <span className="opacity-60">(from Zach, asked once)</span></span>
      <input type="password" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 rounded-sm border bg-background px-2 text-sm outline-none focus:border-ring" />
    </label>
  );
}

export function SaveToLibrary({ c }: { c: Collection }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const host = (() => { try { return c.sourceUrl ? new URL(c.sourceUrl).host.replace(/^www\./, "") : ""; } catch { return ""; } })();
  const [f, setF] = useState({ title: c.name, studio: c.siteName || c.author || "", client: "", year: "", tags: "", notes: "", by: "", key: "" });
  useEffect(() => { if (open) setF((x) => ({ ...x, title: c.name, studio: x.studio || c.siteName || c.author || "", key: getKey(), by: (() => { try { return localStorage.getItem(WHO) ?? ""; } catch { return ""; } })() })); }, [open, c.name, c.siteName, c.author]);
  const list = picks(c);
  const field = (k: keyof typeof f, label: string, ph = "") => (
    <label className="grid gap-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <input value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="h-8 rounded-sm border bg-background px-2 text-sm outline-none focus:border-ring" />
    </label>
  );
  const save = async () => {
    if (!f.title.trim() || !f.studio.trim()) { toast.error("Give it a title and a studio."); return; }
    if (!f.key.trim()) { toast.error("Enter the library key."); return; }
    setBusy("Starting");
    try {
      const { id } = await call("POST", "/api/library", f.key, JSON.stringify({ op: "begin", title: f.title }));
      const images = [];
      for (const [n, a] of list.entries()) {
        setBusy(`Image ${n + 1} of ${list.length}`);
        const blob = await db.getBlob(blobKey(a.id));
        if (!blob) continue;
        const [l, s] = await Promise.all([jpeg(blob, 1600), jpeg(blob, 800)]);
        await call("PUT", `/api/library?p=${id}&n=${images.length}&s=l`, f.key, l.data, "image/jpeg");
        await call("PUT", `/api/library?p=${id}&n=${images.length}&s=s`, f.key, s.data, "image/jpeg");
        images.push({ n: images.length, w: l.w, h: l.h, name: a.name, source: a.sourceUrl });
      }
      setBusy("Saving");
      await call("POST", "/api/library", f.key, JSON.stringify({ op: "commit", id, title: f.title, studio: f.studio, client: f.client, year: f.year, url: c.sourceUrl, by: f.by,
        tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean), notes: f.notes, images }));
      setKey(f.key); try { localStorage.setItem(WHO, f.by); } catch { /* fine */ }
      toast.success(`Saved “${f.title}” to Primary's library, ${images.length} images.`);
      setOpen(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setBusy(null); }
  };
  return (
    <>
      <Button variant="outline" size="xs" onClick={() => setOpen(true)} disabled={!list.length} title={list.length ? "Keep this for the whole team" : "No images ready yet"}>
        <BookMarked /> Save to library
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Save to Primary's library</DialogTitle>
            <DialogDescription>
              {list.length} image{list.length === 1 ? "" : "s"}, what's on your boards first. The whole team can find it from Claude and Primary Taste. {host && `From ${host}.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-1 overflow-x-auto pb-1">
            {list.slice(0, 12).map((a) => <Thumb key={a.id} a={a} />)}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field("title", "Project", "Stack Overflow rebrand")}
            {field("studio", "Studio", "Koto")}
            {field("client", "Client (if not the title)")}
            {field("year", "Year", "2024")}
          </div>
          {field("tags", "Tags, comma separated", "developer tools, pixel, system")}
          {field("notes", "Why it's in here (optional)")}
          <div className="grid grid-cols-2 gap-3">
            {field("by", "Your name (optional)")}
            <KeyField value={f.key} onChange={(v) => setF({ ...f, key: v })} />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)} disabled={!!busy}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={!!busy}>{busy ? <><Loader2 className="animate-spin" /> {busy}</> : "Save for the team"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Thumb({ a }: { a: Asset }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let u = ""; void db.getBlob(blobKey(a.id)).then((b) => { if (b) { u = URL.createObjectURL(b); setSrc(u); } }); return () => { if (u) URL.revokeObjectURL(u); }; }, [a.id]);
  return <div className="h-14 w-20 shrink-0 overflow-hidden rounded-sm bg-muted">{src && <img src={src} alt="" className="h-full w-full object-cover" />}</div>;
}

interface Entry { id: string; title: string; studio: string; year?: string; count: number; savedAt: number; by?: string }

export function LibraryButton() {
  const [open, setOpen] = useState(false);
  const [key, setK] = useState(getKey());
  const [items, setItems] = useState<Entry[] | null>(null);
  const [err, setErr] = useState("");
  const load = async (k = key) => {
    setErr(""); setItems(null);
    try { setItems(await call("GET", "/api/library", k)); setKey(k); } catch (e) { setErr((e as Error).message); setItems([]); }
  };
  useEffect(() => { if (open && key) void load(); }, [open]);
  const del = async (e: Entry) => {
    if (!window.confirm(`Remove “${e.title}” from the team library?`)) return;
    try { await call("POST", "/api/library", key, JSON.stringify({ op: "delete", id: e.id })); setItems((x) => (x ?? []).filter((y) => y.id !== e.id)); } catch (er) { toast.error((er as Error).message); }
  };
  const studios = new Set((items ?? []).map((e) => e.studio)).size;
  return (
    <>
      <Button variant="outline" size="xs" onClick={() => setOpen(true)}><LibraryIcon /> Library</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Primary's library</DialogTitle>
            <DialogDescription>{items ? `${items.length} project${items.length === 1 ? "" : "s"} from ${studios} studio${studios === 1 ? "" : "s"}.` : "What the team kept."}</DialogDescription>
          </DialogHeader>
          {!getKey() || err ? (
            <div className="flex items-end gap-2">
              <div className="flex-1"><KeyField value={key} onChange={setK} /></div>
              <Button size="sm" onClick={() => void load()}>Open</Button>
            </div>
          ) : null}
          {err && <p className="text-xs text-destructive">{err}</p>}
          {items === null && !err ? <Loader2 className="size-4 animate-spin" /> : (
            <div className="grid max-h-[60vh] grid-cols-3 gap-3 overflow-y-auto">
              {(items ?? []).map((e) => (
                <figure key={e.id} className="group relative m-0">
                  <img src={`/api/library?p=${e.id}&n=0&s=s&k=${encodeURIComponent(key)}`} alt="" className="aspect-[4/3] w-full rounded-sm bg-muted object-cover" />
                  <figcaption className="mt-1 text-xs"><b className="font-medium">{e.title}</b><span className="block text-muted-foreground">{e.studio}{e.year ? ` · ${e.year}` : ""} · {e.count} images{e.by ? ` · ${e.by}` : ""}</span></figcaption>
                  <Button variant="ghost" size="iconSm" className="absolute right-1 top-1 bg-background/80 opacity-0 group-hover:opacity-100" aria-label={`Remove ${e.title}`} onClick={() => void del(e)}><Trash2 /></Button>
                </figure>
              ))}
              {items && !items.length && !err && <p className="col-span-3 text-xs text-muted-foreground">Nothing yet. Collect a case study, then Save to library.</p>}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
