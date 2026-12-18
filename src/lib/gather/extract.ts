// Standard HTML collector. Pure string parsing: fetched HTML is never rendered as DOM.

export type CandidateKind = "image" | "video" | "embed";

export interface Candidate {
  url: string;
  kind: CandidateKind;
  order: number;
  via: string;
  excluded: boolean;
  excludeReason?: string;
  declaredWidth?: number;
  declaredHeight?: number;
  posterUrl?: string;
  alt?: string;
  linkOnlyReason?: string;
  /** offset in cleaned HTML where first seen (internal) */
  pos?: number;
}

export interface ExtractResult {
  title?: string;
  siteName?: string;
  author?: string;
  description?: string;
  candidates: Candidate[];
  unresolvedVideos?: number;
}

const IMG_EXT = /\.(jpe?g|png|webp|gif|avif|svg)(\?|#|$)/i;
const VID_EXT = /\.(mp4|webm|mov|m4v)(\?|#|$)/i;
const STREAM_EXT = /\.(m3u8|mpd)(\?|#|$)/i;
const FONT_EXT = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i;
const TRACKER =
  /(google-analytics|googletagmanager|doubleclick|facebook\.com\/tr|\/pixel[./?]|\/beacon|scorecardresearch|hotjar|quantserve|bat\.bing|analytics\.|\/1x1\.|spacer\.gif|blank\.gif|\/track(ing)?\?)/i;
const RELATED = /(related|more-projects|next-project|other-projects|more-work|recommended|see-also|prev-project|project-nav)/i;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", "#x27": "'", "#x2F": "/", nbsp: " " };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (ENTITIES[e]) return ENTITIES[e];
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return m;
  });
}

export function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

/** Choose highest explicitly published candidate from a srcset. */
export function pickFromSrcset(srcset: string): { url: string; w?: number } | null {
  const parts = srcset
    .split(/,\s+(?=\S)/)
    .map((p) => p.trim())
    .filter(Boolean);
  let best: { url: string; score: number; w?: number } | null = null;
  for (const p of parts) {
    const [url, desc] = p.split(/\s+/);
    if (!url) continue;
    let score = 1;
    let w: number | undefined;
    if (desc?.endsWith("w")) {
      w = parseInt(desc, 10);
      score = w;
    } else if (desc?.endsWith("x")) score = parseFloat(desc) * 1000;
    if (!best || score > best.score) best = { url, score, w };
  }
  return best ? { url: best.url, w: best.w } : null;
}

function resolve(u: string, base: string): string | null {
  const t = u.trim();
  if (!t || t.startsWith("data:") || t.startsWith("blob:") || t.startsWith("javascript:")) return null;
  try {
    const r = new URL(t, base);
    if (r.protocol !== "http:" && r.protocol !== "https:") return null;
    r.hash = "";
    // Next.js and Vercel image proxies serve a resized copy; the original file sits behind ?url=
    const inner = /^\/_(next|vercel)\/image\/?$/.test(r.pathname) ? r.searchParams.get("url") : null;
    if (inner) {
      try {
        const o = new URL(inner, r.origin);
        if (o.protocol === "https:" || o.protocol === "http:") { o.hash = ""; return o.toString(); }
      } catch { /* keep the proxy URL */ }
    }
    return r.toString();
  } catch {
    return null;
  }
}

function embedInfo(src: string): string | null {
  if (/youtube(-nocookie)?\.com|youtu\.be/i.test(src)) return "YouTube embed (link only)";
  if (/vimeo\.com/i.test(src)) return "Vimeo embed (link only)";
  if (/wistia|brightcove|jwplayer|mux\.com|vidyard|loom\.com|streamable/i.test(src)) return "Hosted player (link only)";
  return null;
}

export function extractMedia(htmlRaw: string, baseUrl: string): ExtractResult {
  let html = htmlRaw.replace(/<!--[\s\S]*?-->/g, "");
  const result: ExtractResult = { candidates: [] };

  const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleM) result.title = decodeEntities(titleM[1].trim()).slice(0, 200);
  // strip script/style/noscript-free content (noscript often contains real <img> fallbacks: keep it)
  html = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<template[\s\S]*?<\/template>/gi, "");

  let base = baseUrl;
  const baseTag = html.match(/<base\s[^>]*href=["']([^"']+)["']/i);
  if (baseTag) base = resolve(baseTag[1], baseUrl) ?? baseUrl;

  const seen = new Map<string, Candidate>();
  let order = 0;
  let ogImage: string | null = null;
  let curPos = 0;
  const siblingLinks: number[] = [];

  const stack: { tag: string; ctx: string | null }[] = [];
  let mainDepth = 0;
  const ctxNow = () => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i].ctx) return stack[i].ctx;
    return null;
  };
  let currentVideo: Candidate | null = null;
  let pictureBest: { url: string; w?: number } | null = null;
  let inPicture = false;

  const add = (c: Omit<Candidate, "order" | "excluded"> & { excluded?: boolean }) => {
    if (FONT_EXT.test(c.url)) return null;
    const existing = seen.get(c.url);
    if (existing) {
      // same asset appearing in main content wins over nav/footer duplicate
      if (existing.excluded && !c.excluded && existing.excludeReason !== "Tracker or pixel") {
        existing.excluded = false;
        existing.excludeReason = undefined;
      }
      return existing;
    }
    const ctx = ctxNow();
    let excluded = c.excluded ?? false;
    let excludeReason = c.excludeReason;
    if (TRACKER.test(c.url) || (c.declaredWidth !== undefined && c.declaredWidth <= 2) || (c.declaredHeight !== undefined && c.declaredHeight <= 2)) {
      excluded = true;
      excludeReason = "Tracker or pixel";
    } else if (ctx) {
      excluded = true;
      excludeReason = ctx;
    } else if (c.kind === "image" && /[?&](blur=\d+|w=([1-9]|[1-5]\d|6[0-4])&|w=([1-9]|[1-5]\d|6[0-4])$)/i.test(c.url)) {
      excluded = true;
      excludeReason = "Low-res loading placeholder";
    } else if (c.kind === "image" && ((c.declaredWidth && c.declaredWidth < 64) || (c.declaredHeight && c.declaredHeight < 64) || /(logo|icon|favicon|avatar|sprite)/i.test(c.url))) {
      excluded = true;
      excludeReason = "Small icon or logo";
    }
    const cand: Candidate = { ...c, order: order++, excluded, excludeReason, pos: curPos };
    seen.set(c.url, cand);
    return cand;
  };

  const tagRe = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  const VOID = new Set(["img", "source", "meta", "link", "br", "hr", "input", "base", "col", "embed", "param", "track", "wbr", "area"]);
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html))) {
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      if (tag === "main" || tag === "article") mainDepth = Math.max(0, mainDepth - 1);
      if (tag === "video") currentVideo = null;
      if (tag === "picture") {
        inPicture = false;
        pictureBest = null;
      }
      continue;
    }
    const a = parseAttrs(m[3]);
    curPos = m.index;
    if (tag === "a" && a.href && isSiblingProject(a.href, base)) siblingLinks.push(m.index);
    const cls = `${a.class ?? ""} ${a.id ?? ""} ${a.role ?? ""}`;
    let ctx: string | null = null;
    if (tag === "nav" || a.role === "navigation") ctx = "Navigation";
    else if (tag === "footer" || a.role === "contentinfo") ctx = "Footer";
    else if ((tag === "header" && mainDepth === 0) || a.role === "banner") ctx = "Site header";
    else if (tag === "aside") ctx = "Sidebar";
    else if (RELATED.test(cls)) ctx = "Related projects";
    if (!VOID.has(tag) && !m[3].trim().endsWith("/")) stack.push({ tag, ctx });
    if (tag === "main" || tag === "article") mainDepth++;

    if (tag === "meta") {
      const prop = (a.property || a.name || "").toLowerCase();
      if ((prop === "og:image" || prop === "og:image:secure_url" || prop === "twitter:image") && a.content && !ogImage) ogImage = resolve(a.content, base);
      if (prop === "og:site_name" && a.content) result.siteName = a.content.slice(0, 120);
      if ((prop === "author" || prop === "article:author") && a.content) result.author = a.content.slice(0, 160);
      if (prop === "og:title" && a.content) result.title = a.content.slice(0, 200);
      if ((prop === "og:description" || (prop === "description" && !result.description)) && a.content) result.description = decodeEntities(a.content.trim()).slice(0, 400);
      continue;
    }

    // inline style backgrounds
    if (a.style && /url\(/i.test(a.style)) {
      const re = /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
      let s: RegExpExecArray | null;
      while ((s = re.exec(a.style))) {
        const u = resolve(s[1], base);
        if (u && !FONT_EXT.test(u)) add({ url: u, kind: "image", via: "css background" });
      }
    }
    for (const k of ["data-bg", "data-background", "data-background-image", "data-bg-src"]) {
      if (a[k]) {
        const u = resolve(a[k].replace(/^url\(['"]?|['"]?\)$/g, ""), base);
        if (u) add({ url: u, kind: "image", via: k });
      }
    }

    if (tag === "picture") {
      inPicture = true;
      pictureBest = null;
    }
    if (tag === "source") {
      const ss = a["data-srcset"] || a.srcset;
      const src = a["data-src"] || a.src;
      if (currentVideo === null && (inPicture || ss)) {
        const p = ss ? pickFromSrcset(ss) : src ? { url: src } : null;
        if (p && (!pictureBest || (p.w ?? 0) > (pictureBest.w ?? 0))) pictureBest = p;
      } else if (currentVideo && src) {
        const u = resolve(src, base);
        if (u) {
          if (STREAM_EXT.test(u) || /mpegurl|dash/i.test(a.type ?? "")) {
            if (!currentVideo.url.startsWith("stream:")) currentVideo.linkOnlyReason = "Streaming video (HLS/DASH): not downloaded";
          } else if (currentVideo.url.startsWith("pending:")) {
            seen.delete(currentVideo.url);
            currentVideo.url = u;
            seen.set(u, currentVideo);
            currentVideo.linkOnlyReason = undefined;
          }
        }
      }
      continue;
    }

    if (tag === "img") {
      const w = a.width ? parseInt(a.width, 10) : undefined;
      const h = a.height ? parseInt(a.height, 10) : undefined;
      const ss = a["data-srcset"] || a["data-lazy-srcset"] || a.srcset;
      const choices: { url: string; w?: number }[] = [];
      if (pictureBest) choices.push(pictureBest);
      if (ss) {
        const p = pickFromSrcset(ss);
        if (p) choices.push(p);
      }
      const plain = a["data-src"] || a["data-lazy-src"] || a["data-original"] || a["data-full"] || a["data-zoom-src"] || a.src;
      if (plain) choices.push({ url: plain });
      choices.sort((x, y) => (y.w ?? 0) - (x.w ?? 0));
      for (const ch of choices) {
        const u = resolve(ch.url, base);
        if (!u) continue;
        add({ url: u, kind: "image", via: ch.w ? `srcset ${ch.w}w` : "img", declaredWidth: w, declaredHeight: h, alt: a.alt?.slice(0, 200) });
        break;
      }
      continue;
    }

    if (tag === "video") {
      const src = a["data-src"] || a.src;
      const poster = a["data-poster"] || a.poster;
      const posterUrl = poster ? resolve(poster, base) ?? undefined : undefined;
      const u = src ? resolve(src, base) : null;
      if (u && (STREAM_EXT.test(u) || u.startsWith("blob:"))) {
        add({ url: u, kind: "embed", via: "video", linkOnlyReason: "Streaming video (HLS/DASH): not downloaded", posterUrl });
        currentVideo = null;
      } else if (u) {
        currentVideo = add({ url: u, kind: "video", via: "video", posterUrl });
      } else {
        const placeholder = `pending:${order}`;
        currentVideo = add({ url: placeholder, kind: "video", via: "video", posterUrl, linkOnlyReason: "No downloadable source found" });
      }
      if (posterUrl) add({ url: posterUrl, kind: "image", via: "video poster", excluded: true, excludeReason: "Video poster" });
      continue;
    }

    if (tag === "iframe" || tag === "embed") {
      const src = a["data-src"] || a.src;
      const u = src ? resolve(src, base) : null;
      const info = u ? embedInfo(u) : null;
      if (u && info) add({ url: u, kind: "embed", via: tag, linkOnlyReason: info });
      continue;
    }

    if (tag === "a" && a.href) {
      const u = resolve(a.href, base);
      if (!u) continue;
      if (IMG_EXT.test(u)) add({ url: u, kind: "image", via: "linked image" });
      else if (VID_EXT.test(u)) add({ url: u, kind: "video", via: "linked video" });
      else if (embedInfo(u) && /vimeo\.com\/\d+|youtube\.com\/watch|youtu\.be\//i.test(u)) add({ url: u, kind: "embed", via: "linked video page", linkOnlyReason: embedInfo(u)! });
    }
  }

  // Cards linking to other projects in the same section (e.g. /project/other while on /project/this):
  // the last media item shortly before each such link belongs to that card.
  {
    const vis = [...seen.values()].filter((c) => c.pos !== undefined).sort((x, y) => x.pos! - y.pos!);
    for (const p of siblingLinks) {
      let last: Candidate | null = null;
      for (const c of vis) if (c.pos! < p) last = c; else break;
      if (last && p - last.pos! < 8000 && (!last.excluded || last.excludeReason === "Footer")) {
        last.excluded = true;
        last.excludeReason = "Related projects";
      }
      // card layouts where the media follows the title link (e.g. "Next project")
      const next = vis.find((c) => c.pos! > p && c.excludeReason !== "Video poster");
      if (next && next.pos! - p < 1500 && (!next.excluded || next.excludeReason === "Footer")) {
        next.excluded = true;
        next.excludeReason = "Related projects";
      }
    }
  }
  let cands = [...seen.values()].filter((c) => !c.url.startsWith("pending:") || c.kind === "video");
  // drop unresolved video placeholders entirely: nothing real to link
  result.unresolvedVideos = cands.filter((c) => c.url.startsWith("pending:")).length;
  cands = cands.filter((c) => !c.url.startsWith("pending:"));
  // linked hi-res image whose filename matches an inline thumbnail: keep both (legitimately different URLs)
  if (ogImage && !cands.some((c) => c.kind === "image" && !c.excluded)) {
    if (!seen.has(ogImage)) cands.push({ url: ogImage, kind: "image", via: "og:image fallback", order: order++, excluded: false });
  } else if (ogImage && !seen.has(ogImage)) {
    cands.push({ url: ogImage, kind: "image", via: "og:image", order: order++, excluded: true, excludeReason: "Share image (og:image)" });
  }
  markVariants(cands);
  result.candidates = cands.sort((x, y) => x.order - y.order).slice(0, 300);
  return result;
}

/** Key that groups responsive/art-directed variants of one artwork (e.g. -Desktop / -Mobile, _next/image wrappers). */
export function variantKey(url: string): string | null {
  try {
    let u = new URL(url);
    const inner = u.pathname.endsWith("/_next/image") || u.pathname.includes("/_vercel/image") ? u.searchParams.get("url") : null;
    if (inner) u = new URL(inner, u);
    const parts = u.pathname.toLowerCase().split("/");
    const file = (parts.pop() ?? "")
      .replace(/\.[a-z0-9]{2,5}$/, "")
      .replace(/([-_ ]?(desktop|mobile|tablet|small|large|sm|md|lg|xl|thumb|v\d+))+$/g, "")
      .replace(/[-_]?\d{2,4}x\d{2,4}$/, "")
      .replace(/@\dx$/, "");
    return `${u.host}${parts.join("/")}/${file}`;
  } catch {
    return null;
  }
}

function variantScore(c: Candidate): number {
  const m = c.via.match(/(\d+)w/);
  let s = m ? Number(m[1]) : (c.declaredWidth ?? 0);
  if (/desktop|large/i.test(c.url)) s += 10000;
  if (/mobile|small|thumb/i.test(c.url)) s -= 10000;
  return s;
}

function markVariants(cands: Candidate[]) {
  const groups = new Map<string, Candidate[]>();
  for (const c of cands) {
    if (c.kind !== "image" || c.excluded) continue;
    const k = variantKey(c.url);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const best = g.reduce((a, b) => (variantScore(b) > variantScore(a) ? b : a));
    for (const c of g)
      if (c !== best) {
        c.excluded = true;
        c.excludeReason = "Alternate responsive variant";
      }
  }
}

/** True when href points at a different page in the same top-level section of the same site. */
export function isSiblingProject(href: string, baseUrl: string): boolean {
  const u = resolve(href, baseUrl);
  if (!u) return false;
  try {
    const a = new URL(u), b = new URL(baseUrl);
    if (a.host !== b.host) return false;
    const as = a.pathname.split("/").filter(Boolean), bs = b.pathname.split("/").filter(Boolean);
    return as.length >= 2 && bs.length >= 2 && as[0] === bs[0] && as.length === bs.length && as.join("/") !== bs.join("/");
  } catch {
    return false;
  }
}
