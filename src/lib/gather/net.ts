// Server-side network safety: URL validation, DNS checks and manual-redirect fetch.
// Pure validators are exported for tests; network helpers only run in server handlers.

export class FetchRejection extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function parseIPv4(host: string): number[] | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((p) => p >= 0 && p <= 255) ? parts : null;
}

export function isPrivateIPv4(ip: string): boolean {
  const p = parseIPv4(ip);
  if (!p) return true;
  const [a, b, c] = p;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

export function isPrivateIPv6(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (v === "::" || v === "::1") return true;
  const mapped = v.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  if (v.startsWith("::ffff:")) return true;
  const first = parseInt(v.split(":")[0] || "0", 16);
  if (Number.isNaN(first)) return true;
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return true; // multicast
  if (v.startsWith("2001:db8") || v.startsWith("64:ff9b") || v.startsWith("100::")) return true;
  if (v.startsWith("2002:")) return true; // 6to4 can embed private v4
  if (first === 0) return true;
  return false;
}

/** Synchronous checks that need no DNS. Returns the parsed URL or throws FetchRejection. */
export function validatePublicUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new FetchRejection("invalid_url", "That doesn't look like a valid URL.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:")
    throw new FetchRejection("bad_scheme", "Only http and https URLs can be collected.");
  if (u.username || u.password)
    throw new FetchRejection("credentials", "URLs containing usernames or passwords are not allowed.");
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) throw new FetchRejection("invalid_url", "URL has no host.");
  if (parseIPv4(host) || host.includes(":") || host.startsWith("["))
    throw new FetchRejection("ip_literal", "IP-address URLs are not allowed. Use a public domain name.");
  if (/^\d+$/.test(host) || /^0x/i.test(host))
    throw new FetchRejection("ip_literal", "Numeric host names are not allowed.");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa") ||
    !host.includes(".")
  )
    throw new FetchRejection("private_host", "Local or private host names are not allowed.");
  if (u.port && !["80", "443", "8080", "8443"].includes(u.port))
    throw new FetchRejection("bad_port", "Non-standard ports are not allowed.");
  return u;
}

const dnsCache = new Map<string, { ok: boolean; at: number }>();

async function doh(host: string, type: "A" | "AAAA", signal?: AbortSignal): Promise<string[]> {
  const r = await fetch(
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
    { headers: { accept: "application/dns-json" }, signal },
  );
  if (!r.ok) throw new FetchRejection("dns_failed", `DNS lookup failed for ${host}.`);
  const j = (await r.json()) as { Answer?: { type: number; data: string }[]; Status: number };
  const want = type === "A" ? 1 : 28;
  return (j.Answer ?? []).filter((a) => a.type === want).map((a) => a.data);
}

/** Resolve host; reject if ANY address is non-public (mixed public/private is rejected). */
export async function assertPublicHost(host: string, signal?: AbortSignal) {
  const cached = dnsCache.get(host);
  if (cached && Date.now() - cached.at < 60_000) {
    if (!cached.ok) throw new FetchRejection("private_dns", `${host} resolves to a private address.`);
    return;
  }
  const [a, aaaa] = await Promise.all([doh(host, "A", signal), doh(host, "AAAA", signal)]);
  if (a.length + aaaa.length === 0)
    throw new FetchRejection("dns_nxdomain", `Could not resolve ${host}.`);
  const bad = a.some(isPrivateIPv4) || aaaa.some(isPrivateIPv6);
  dnsCache.set(host, { ok: !bad, at: Date.now() });
  if (bad) throw new FetchRejection("private_dns", `${host} resolves to a private or reserved address.`);
}

export interface SafeFetchOptions {
  timeoutMs: number;
  maxRedirects?: number;
  accept?: string;
  referer?: string;
  signal?: AbortSignal;
}

/** Fetch with per-hop validation and manual redirects. Caller must bound body size. */
export async function safeFetch(rawUrl: string, opts: SafeFetchOptions): Promise<{ res: Response; finalUrl: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
  opts.signal?.addEventListener("abort", () => ctrl.abort());
  let url = rawUrl;
  try {
    for (let hop = 0; hop <= (opts.maxRedirects ?? 5); hop++) {
      const u = validatePublicUrl(url);
      await assertPublicHost(u.hostname, ctrl.signal);
      const res = await fetch(u.toString(), {
        redirect: "manual",
        signal: ctrl.signal,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; GatherReferenceCollector/1.0)",
          accept: opts.accept ?? "*/*",
          ...(opts.referer ? { referer: opts.referer } : {}),
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new FetchRejection("bad_redirect", "Redirect without a location.");
        url = new URL(loc, u).toString();
        continue;
      }
      return { res, finalUrl: u.toString() };
    }
    throw new FetchRejection("too_many_redirects", "Too many redirects.");
  } catch (e) {
    if (e instanceof FetchRejection) throw e;
    if (ctrl.signal.aborted) throw new FetchRejection("timeout", "The site took too long to respond.");
    throw new FetchRejection("network", "The site could not be reached.");
  } finally {
    clearTimeout(timer);
  }
}

export async function readTextBounded(res: Response, maxBytes: number): Promise<string> {
  const len = Number(res.headers.get("content-length") || 0);
  if (len > maxBytes) throw new FetchRejection("too_large", "The page is too large to scan.");
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new FetchRejection("too_large", "The page is too large to scan.");
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    buf.set(c, o);
    o += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

// Best-effort per-isolate rate limiter (Workers isolates are not global).
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    return true;
  }
  b.n++;
  return b.n <= max;
}

export function sameOriginOk(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // same-origin GETs (img/fetch) may omit Origin
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}
