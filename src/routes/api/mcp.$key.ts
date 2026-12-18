import { createFileRoute } from "@tanstack/react-router";
import { extractMedia } from "@/lib/gather/extract";
import { FetchRejection, rateLimit, readTextBounded, safeFetch, validatePublicUrl } from "@/lib/gather/net";
import { BENTO_N, getImage, readIndex, readProject, sameKey, search, type LibEntry, framesFirst } from "@/lib/library/server";

/* The Primary Library connector. A Model Context Protocol server over plain HTTP (JSON-RPC, no sessions),
   behind a secret path: /api/mcp/<MCP_KEY>. Claude, and Primary Taste through the viewer's own connection, call it.
   Results carry their pictures as image content, in order; the text part numbers them ("still": 1, 2, …). */

const PROTOCOL = "2025-06-18";
const IMG_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const ONE_IMG = 1.6 * 1024 * 1024, ALL_IMGS = 7 * 1024 * 1024;

const TOOLS = [
  {
    name: "search_library",
    description:
      "Search Primary's reference library: brand case studies the team chose to keep, each with its studio, client, year, tags and images. Every word in query must match the title, studio, client, year or tags. Leave everything empty for the newest projects. Returns each project's cover image, in order, and a JSON list whose `still` numbers say which image is whose.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to match, e.g. 'fintech purple' or 'Koto'." },
        studio: { type: "string", description: "Only projects by this studio." },
        tag: { type: "string", description: "Only projects with this tag." },
        limit: { type: "integer", minimum: 1, maximum: 12, description: "Default 8." },
        images: { type: "boolean", description: "Attach an image per project (default true)." },
        look: { type: "string", enum: ["cover", "bento"], description: "cover (default) is the one image that stands for the project. bento is a board of up to six of its frames, so the whole brand can be judged at a glance; projects without one fall back to the cover." },
      },
    },
  },
  {
    name: "get_project",
    description: "One project from the library with up to `limit` of its images. Its bento frames come first, in the bento's order, then the rest as the team kept them.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "The project id from search_library or list_studios." },
        limit: { type: "integer", minimum: 1, maximum: 12, description: "Default 6." },
        size: { type: "string", enum: ["small", "large"], description: "small is 800px on the long edge (default), large 1600px." },
      },
    },
  },
  {
    name: "list_studios",
    description: "Every studio in the library, with how many projects each has and their titles and ids. Text only.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "gather_url",
    description:
      "Scan one published case-study page (a studio's project page) and return up to `limit` of its images, in page order, with the page title and studio. Nothing is saved. Only public pages; sites behind bot checks or logins cannot be read.",
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: {
        url: { type: "string", description: "The case study's https URL." },
        limit: { type: "integer", minimum: 1, maximum: 8, description: "Default 6." },
      },
    },
  },
];

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
const b64 = (buf: ArrayBuffer) => Buffer.from(buf).toString("base64");
const text = (o: unknown): Content => ({ type: "text", text: typeof o === "string" ? o : JSON.stringify(o) });
const entryOut = (e: LibEntry, still: number | null, look?: string) => ({ id: e.id, title: e.title, studio: e.studio, client: e.client, year: e.year, url: e.url, tags: e.tags, images: e.count, bento: e.bento ?? null, still, ...(look ? { look } : {}) });

async function callTool(name: string, a: Record<string, any>, signal: AbortSignal): Promise<{ content: Content[]; isError?: boolean }> {
  if (name === "search_library") {
    const hits = search(await readIndex(), a).slice(0, Math.min(12, Math.max(1, a.limit ?? 8)));
    const withImg = a.images !== false, content: Content[] = [], out = [];
    let k = 0;
    for (const e of hits) {
      const board = withImg && a.look === "bento" && e.bento?.length ? await getImage(e.id, BENTO_N, "s") : null;
      const img = board ?? (withImg ? await getImage(e.id, e.cover ?? 0, "s") : null);
      if (img) content.push({ type: "image", data: b64(img), mimeType: "image/jpeg" });
      out.push(entryOut(e, img ? ++k : null, withImg && a.look === "bento" ? (board ? "bento" : "cover") : undefined));
    }
    content.push(text({ kind: "library", count: out.length, results: out, note: out.length ? undefined : "Nothing in Primary's library matches. Try fewer words, or list_studios." }));
    return { content };
  }
  if (name === "get_project") {
    const p = await readProject(String(a.id ?? ""));
    if (!p) return { content: [text(`No project with id ${a.id}.`)], isError: true };
    const n = Math.min(12, Math.max(1, a.limit ?? 6)), size = a.size === "large" ? "l" : "s", content: Content[] = [], imgs = [];
    let k = 0;
    for (const im of framesFirst(p).slice(0, n)) {
      const buf = await getImage(p.id, im.n, size);
      if (!buf) continue;
      content.push({ type: "image", data: b64(buf), mimeType: "image/jpeg" });
      imgs.push({ ...im, still: ++k });
    }
    const { images, ...meta } = p;
    content.push(text({ kind: "project", ...meta, images: imgs, total: images.length }));
    return { content };
  }
  if (name === "list_studios") {
    const by = new Map<string, LibEntry[]>();
    for (const e of await readIndex()) by.set(e.studio, [...(by.get(e.studio) ?? []), e]);
    const studios = [...by.entries()].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]))
      .map(([studio, list]) => ({ studio, projects: list.length, titles: list.map((e) => ({ id: e.id, title: e.title })) }));
    return { content: [text({ kind: "studios", count: studios.length, studios })] };
  }
  if (name === "gather_url") {
    if (!rateLimit("mcp-gather", 20, 60_000)) return { content: [text("Too many scans in a minute. Try again shortly.")], isError: true };
    const url = String(a.url ?? ""), limit = Math.min(8, Math.max(1, a.limit ?? 6));
    try {
      validatePublicUrl(url);
      const { res, finalUrl } = await safeFetch(url, { timeoutMs: 15_000, accept: "text/html,application/xhtml+xml", signal });
      if (res.headers.get("cf-mitigated") === "challenge") return { content: [text("That site sits behind a bot check, so it cannot be read. Save the images in a browser instead.")], isError: true };
      if (!res.ok) return { content: [text(`The site answered HTTP ${res.status}.`)], isError: true };
      if (!(res.headers.get("content-type") ?? "").includes("html")) return { content: [text("That link is not a web page.")], isError: true };
      const ex = extractMedia(await readTextBounded(res, 6 * 1024 * 1024), finalUrl);
      const picks = ex.candidates.filter((c) => c.kind === "image" && !c.excluded && !c.linkOnlyReason && !/\.(svg|avif)(\?|#|$)/i.test(c.url));
      const content: Content[] = [], out = [];
      let total = 0;
      for (const c of picks) {
        if (out.length >= limit || total > ALL_IMGS) break;
        try {
          const { res: r } = await safeFetch(c.url, { timeoutMs: 12_000, referer: finalUrl, accept: "image/webp,image/jpeg,image/png;q=0.9", signal });
          const ct = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
          const len = Number(r.headers.get("content-length") || 0);
          if (!r.ok || !IMG_TYPES.includes(ct) || len > ONE_IMG) { await r.body?.cancel(); continue; }
          const buf = await r.arrayBuffer();
          if (buf.byteLength > ONE_IMG || buf.byteLength < 12000) continue; // skips icons and thumbnails
          total += buf.byteLength;
          content.push({ type: "image", data: b64(buf), mimeType: ct });
          out.push({ still: out.length + 1, source: c.url, alt: c.alt, width: c.declaredWidth, height: c.declaredHeight });
        } catch { /* skip that one */ }
      }
      content.push(text({ kind: "gathered", url: finalUrl, title: ex.title, studio: ex.siteName || ex.author, images: out, found: picks.length,
        note: out.length < Math.min(limit, picks.length) ? "Some images were too large to send. Gather keeps the full set." : undefined }));
      return { content };
    } catch (e) {
      return { content: [text(e instanceof FetchRejection ? e.message : "That page could not be read.")], isError: true };
    }
  }
  return { content: [text(`Unknown tool ${name}.`)], isError: true };
}

async function handle(msg: any, signal: AbortSignal) {
  const { id, method, params } = msg ?? {};
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (method === "initialize")
    return ok({ protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : PROTOCOL, capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "primary-library", title: "Primary Library", version: "1.0.0" },
      instructions: "Primary's reference library of brand case studies, kept by the team. Search it before reaching for the open web when someone wants references, examples of a studio's work, or real projects to react to." });
  if (method === "ping") return ok({});
  if (method === "tools/list") return ok({ tools: TOOLS });
  if (method === "tools/call") {
    if (!TOOLS.some((t) => t.name === params?.name)) return fail(-32602, `Unknown tool ${params?.name}`);
    try { return ok(await callTool(params.name, params.arguments ?? {}, signal)); }
    catch (e) { console.error("tool failed", params.name, e); return ok({ content: [text("The library could not be read just now. Try again in a moment.")], isError: true }); }
  }
  if (typeof method === "string" && method.startsWith("notifications/")) return null;
  return fail(-32601, `Method not found: ${method}`);
}

export const Route = createFileRoute("/api/mcp/$key")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        if (!sameKey(params.key, process.env.MCP_KEY)) return new Response("Not found", { status: 404 });
        if (!rateLimit("mcp", 240, 60_000)) return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests" } }), { status: 429, headers: { "content-type": "application/json" } });
        let body: any;
        try { body = await request.json(); } catch { return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }), { status: 400, headers: { "content-type": "application/json" } }); }
        const batch = Array.isArray(body), msgs = batch ? body : [body];
        const out = (await Promise.all(msgs.map((m: unknown) => handle(m, request.signal)))).filter(Boolean);
        if (!out.length) return new Response(null, { status: 202 });
        return new Response(JSON.stringify(batch ? out : out[0]), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
      },
      GET: async ({ params }) => {
        if (!sameKey(params.key, process.env.MCP_KEY)) return new Response("Not found", { status: 404 });
        return new Response("Primary Library connector. Add this address to Claude as a custom connector.", { status: 405, headers: { allow: "POST", "content-type": "text/plain" } });
      },
      DELETE: async () => new Response(null, { status: 405 }),
    },
  },
});
