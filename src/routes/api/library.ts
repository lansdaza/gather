import { createFileRoute } from "@tanstack/react-router";
import { BENTO_N, deleteProject, getImage, setBento, setCover, putImage, readIndex, readProject, saveProject, slug, teamKeyOk, type LibProject } from "@/lib/library/server";
import { rateLimit, sameOriginOk } from "@/lib/gather/net";

const MAX_IMG = 2.5 * 1024 * 1024;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// The team library, for Gather itself. Every call needs the team key in x-library-key.
//   GET  /api/library                      → the index
//   GET  /api/library?p=<id>               → one project
//   GET  /api/library?p=<id>&n=<n>&s=s|l   → one image (key in ?k= so <img> can load it)
//   POST /api/library {op:"begin", ...}    → reserves an id
//   PUT  /api/library?p=<id>&n=<n>&s=s|l   → stores one image (JPEG body)
//   POST /api/library {op:"commit", ...}   → writes the project and the index
//   POST /api/library {op:"delete", id}
export const Route = createFileRoute("/api/library")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const u = new URL(request.url), p = u.searchParams.get("p"), n = u.searchParams.get("n");
        const keyed = teamKeyOk(request) || (n !== null && teamKeyOk(new Request(request.url, { headers: { "x-library-key": u.searchParams.get("k") ?? "" } })));
        if (!keyed) return json({ error: "Library key needed." }, 401);
        if (p && n !== null) {
          const img = await getImage(p, Number(n), u.searchParams.get("s") === "l" ? "l" : "s");
          return img ? new Response(img, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" } }) : json({ error: "Not found" }, 404);
        }
        if (p) { const pr = await readProject(p); return pr ? json(pr) : json({ error: "Not found" }, 404); }
        return json(await readIndex());
      },
      PUT: async ({ request }) => {
        if (!sameOriginOk(request) || !teamKeyOk(request)) return json({ error: "Library key needed." }, 401);
        const u = new URL(request.url), id = u.searchParams.get("p") ?? "", n = Number(u.searchParams.get("n")), size = u.searchParams.get("s") === "l" ? "l" : "s";
        if (!/^[a-z0-9-]{6,64}$/.test(id) || !Number.isInteger(n) || n < 0 || n > BENTO_N) return json({ error: "Bad image address." }, 400);
        if ((request.headers.get("content-type") ?? "") !== "image/jpeg") return json({ error: "Send a JPEG." }, 415);
        const buf = await request.arrayBuffer();
        if (buf.byteLength > MAX_IMG || buf.byteLength < 100) return json({ error: "Image too large." }, 413);
        await putImage(id, n, size, buf);
        return json({ ok: true });
      },
      POST: async ({ request }) => {
        if (!sameOriginOk(request) || !teamKeyOk(request)) return json({ error: "Library key needed." }, 401);
        if (!rateLimit("library-write", 120, 60_000)) return json({ error: "Slow down a moment." }, 429);
        let b: Record<string, unknown>;
        try { b = (await request.json()) as Record<string, unknown>; } catch { return json({ error: "Bad request." }, 400); }
        if (b.op === "begin") {
          const title = str(b.title, 120);
          if (!title) return json({ error: "Give it a title." }, 400);
          return json({ id: `${slug(title)}-${Math.random().toString(36).slice(2, 8)}` });
        }
        if (b.op === "commit") {
          const id = str(b.id, 64), title = str(b.title, 120), studio = str(b.studio, 80);
          if (!/^[a-z0-9-]{6,64}$/.test(id) || !title) return json({ error: "Missing title." }, 400);
          const images = (Array.isArray(b.images) ? b.images : []).slice(0, 40).map((x: any, i: number) => ({
            n: Number.isInteger(x?.n) ? x.n : i, w: Number(x?.w) || 0, h: Number(x?.h) || 0, name: str(x?.name, 120), source: /^https:\/\//.test(x?.source ?? "") ? str(x.source, 600) : undefined,
          }));
          if (!images.length) return json({ error: "No images." }, 400);
          const prev = await readProject(id);
          const p: LibProject = {
            id, title, studio: studio || "Unknown studio", client: str(b.client, 80) || undefined,
            url: /^https?:\/\//.test(str(b.url, 600)) ? str(b.url, 600) : undefined, year: str(b.year, 8) || undefined,
            tags: (Array.isArray(b.tags) ? b.tags : []).map((t) => str(t, 32)).filter(Boolean).slice(0, 12),
            notes: str(b.notes, 600) || undefined, savedAt: prev?.savedAt ?? Date.now(), by: str(b.by, 60) || undefined, images,
            bento: prev?.bento?.every((n) => images.some((im) => im.n === n)) ? prev.bento : undefined,
            cover: Number.isInteger(b.cover) && images.some((im) => im.n === b.cover) ? (b.cover as number) : prev?.cover !== undefined && images.some((im) => im.n === prev.cover) ? prev.cover : undefined,
          };
          await saveProject(p);
          return json({ ok: true, id });
        }
        if (b.op === "delete") return json({ ok: await deleteProject(str(b.id, 64)) });
        if (b.op === "cover") return json({ ok: await setCover(str(b.id, 64), Number(b.n)) });
        if (b.op === "bento") return json({ ok: await setBento(str(b.id, 64), (Array.isArray(b.n) ? b.n : []).map(Number).filter(Number.isInteger)) });
        return json({ error: "Unknown op." }, 400);
      },
    },
  },
});
