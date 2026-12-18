// Primary's reference library: projects saved from Gather, shared by the team.
// Server-only. Lives in Netlify Blobs: one JSON record per project, two sizes of each image, and an index.
import { getStore } from "@netlify/blobs";

export interface LibImage {
  n: number; // position in the project
  w: number;
  h: number;
  name: string;
  source?: string; // where the original was published
}
export interface LibProject {
  id: string;
  title: string;
  studio: string;
  client?: string;
  url?: string; // the case study page
  year?: string;
  tags: string[];
  notes?: string;
  savedAt: number;
  by?: string;
  cover?: number; // the n of the image that stands for the project; the first image when unset
  bento?: number[]; // up to six frames, cover first, that show the whole brand at a glance; composed into image BENTO_N
  images: LibImage[];
}
export type LibEntry = Omit<LibProject, "images" | "notes"> & { count: number };

const store = () => getStore({ name: "primary-library", consistency: "strong" });

export const imgKey = (id: string, n: number, size: "l" | "s") => `img/${id}/${n}.${size}.jpg`;
/** The composed bento (six frames on one board) is stored as image 100, beside the project's own images 0 to 99. */
export const BENTO_N = 100;
const okN = (n: number) => Number.isInteger(n) && n >= 0 && n <= BENTO_N;
export const cleanId = (s: string) => /^[a-z0-9-]{6,64}$/.test(s) ? s : "";

export function slug(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "project";
}

export async function readIndex(): Promise<LibEntry[]> {
  return ((await store().get("index", { type: "json" })) as LibEntry[] | null) ?? [];
}
export async function readProject(id: string): Promise<LibProject | null> {
  if (!cleanId(id)) return null;
  return (await store().get(`p/${id}`, { type: "json" })) as LibProject | null;
}
export async function putImage(id: string, n: number, size: "l" | "s", data: ArrayBuffer) {
  await store().set(imgKey(id, n, size), data, { metadata: { type: "image/jpeg" } });
}
export async function getImage(id: string, n: number, size: "l" | "s"): Promise<ArrayBuffer | null> {
  if (!cleanId(id) || !okN(n)) return null;
  return (await store().get(imgKey(id, n, size), { type: "arrayBuffer" })) as ArrayBuffer | null;
}
export async function saveProject(p: LibProject) {
  const s = store();
  await s.setJSON(`p/${p.id}`, p);
  const idx = (await readIndex()).filter((e) => e.id !== p.id);
  const { images, notes, ...rest } = p;
  idx.unshift({ ...rest, count: images.length });
  await s.setJSON("index", idx);
}
/** Choose which image stands for a project, without moving it in the index. */
export async function setCover(id: string, n: number): Promise<boolean> {
  const p = await readProject(id);
  if (!p || !p.images.some((im) => im.n === n)) return false;
  p.cover = n;
  const s = store();
  await s.setJSON(`p/${p.id}`, p);
  await s.setJSON("index", (await readIndex()).map((e) => (e.id === id ? { ...e, cover: n } : e)));
  return true;
}
/** Choose the frames that make up a project's bento, cover first. The composed board is uploaded separately as BENTO_N. */
export async function setBento(id: string, ns: number[]): Promise<boolean> {
  const p = await readProject(id);
  if (!p) return false;
  const have = new Set(p.images.map((im) => im.n)), list = [...new Set(ns)].filter((n) => have.has(n)).slice(0, 6);
  if (!list.length) return false;
  p.bento = list;
  const s = store();
  await s.setJSON(`p/${p.id}`, p);
  await s.setJSON("index", (await readIndex()).map((e) => (e.id === id ? { ...e, bento: list } : e)));
  return true;
}
/** The project's images with its cover first. */
export const coverFirst = (p: LibProject) => { const c = p.cover ?? p.images[0]?.n; return [...p.images.filter((im) => im.n === c), ...p.images.filter((im) => im.n !== c)]; };
/** The bento's frames first, in their order, then everything else; the cover leads when there is no bento. */
export const framesFirst = (p: LibProject) => {
  if (!p.bento?.length) return coverFirst(p);
  const pick = p.bento.map((n) => p.images.find((im) => im.n === n)).filter(Boolean) as LibImage[];
  return [...pick, ...p.images.filter((im) => !p.bento!.includes(im.n))];
};
export async function deleteProject(id: string) {
  const p = await readProject(id);
  if (!p) return false;
  const s = store();
  for (const n of [...p.images.map((im) => im.n), BENTO_N]) {
    await s.delete(imgKey(id, n, "l"));
    await s.delete(imgKey(id, n, "s"));
  }
  await s.delete(`p/${id}`);
  await s.setJSON("index", (await readIndex()).filter((e) => e.id !== id));
  return true;
}

/** Plain word search over title, studio, client, tags and notes. Every word must match somewhere. */
export function search(idx: LibEntry[], q: { query?: string; studio?: string; tag?: string }): LibEntry[] {
  const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ");
  const words = norm(q.query ?? "").split(/\s+/).filter((w) => w.length > 1);
  const studio = norm(q.studio ?? "").trim(), tag = norm(q.tag ?? "").trim();
  return idx
    .map((e) => {
      const hay = norm([e.title, e.studio, e.client ?? "", e.year ?? "", ...(e.tags || [])].join(" "));
      if (studio && !norm(e.studio).includes(studio)) return null;
      if (tag && !(e.tags || []).some((t) => norm(t).includes(tag))) return null;
      let score = 0;
      for (const w of words) {
        if (!hay.includes(w)) return null;
        score += norm(e.title).includes(w) ? 3 : norm(e.studio).includes(w) ? 2 : 1;
      }
      return { e, score };
    })
    .filter((x): x is { e: LibEntry; score: number } => !!x)
    .sort((a, b) => b.score - a.score || b.e.savedAt - a.e.savedAt)
    .map((x) => x.e);
}

/** Constant-time compare for the keys. */
export function sameKey(a: string | null | undefined, b: string | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export const teamKeyOk = (request: Request) => sameKey(request.headers.get("x-library-key"), process.env.LIBRARY_KEY);
