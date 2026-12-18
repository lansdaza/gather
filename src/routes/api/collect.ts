import { createFileRoute } from "@tanstack/react-router";
import { extractMedia } from "@/lib/gather/extract";
import { FetchRejection, rateLimit, readTextBounded, safeFetch, sameOriginOk, validatePublicUrl } from "@/lib/gather/net";
import { signClaim } from "@/lib/gather/sign";

const MAX_HTML = 6 * 1024 * 1024;
const TOKEN_TTL = 60 * 60 * 1000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

export const Route = createFileRoute("/api/collect")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!sameOriginOk(request)) return json({ error: "Cross-origin requests are not allowed.", code: "cors" }, 403);
        const secret = process.env.GATHER_SIGNING_KEY;
        if (!secret) return json({ error: "Collector is not configured (missing signing key).", code: "config" }, 500);
        const ip = request.headers.get("cf-connecting-ip") ?? "local";
        if (!rateLimit(`collect:${ip}`, 12, 60_000)) return json({ error: "Too many scans. Wait a minute and try again.", code: "rate_limited" }, 429);

        let url: string;
        try {
          const body = (await request.json()) as { url?: unknown };
          if (typeof body.url !== "string" || body.url.length > 2048) throw new Error();
          url = body.url;
        } catch {
          return json({ error: "Send a JSON body with a url.", code: "bad_request" }, 400);
        }

        try {
          validatePublicUrl(url);
          const { res, finalUrl } = await safeFetch(url, {
            timeoutMs: 15_000,
            accept: "text/html,application/xhtml+xml,image/*,video/*;q=0.8,*/*;q=0.5",
            signal: request.signal,
          });
          if (res.headers.get("cf-mitigated") === "challenge")
            return json({ error: "This site is protected by a bot check (Cloudflare challenge), so a standard scan cannot read it. Gather does not bypass access protections. Save the images from your browser and upload them instead.", code: "bot_challenge" }, 422);
          if (res.status === 401 || res.status === 403)
            return json({ error: `The site refused access (HTTP ${res.status}). It may block automated requests or require login.`, code: "blocked" }, 422);
          if (res.status === 404) return json({ error: "Page not found (HTTP 404).", code: "not_found" }, 422);
          if (res.status === 429) return json({ error: "The site is rate-limiting requests (HTTP 429). Try later.", code: "blocked" }, 422);
          if (!res.ok) return json({ error: `The site returned HTTP ${res.status}.`, code: "http_error" }, 422);

          const ct = (res.headers.get("content-type") ?? "").toLowerCase();
          const exp = Date.now() + TOKEN_TTL;

          if (ct.startsWith("image/") || ct.startsWith("video/mp4") || ct.startsWith("video/webm")) {
            await res.body?.cancel();
            const kind = ct.startsWith("image/") ? "image" : "video";
            return json({
              pageUrl: url,
              finalUrl,
              title: decodeURIComponent(new URL(finalUrl).pathname.split("/").pop() || "Direct media"),
              scanNote: "Direct media link.",
              assets: [
                { url: finalUrl, kind, order: 0, via: "direct link", excluded: false, token: await signClaim({ u: finalUrl, r: finalUrl, k: kind, exp }, secret) },
              ],
            });
          }
          if (!ct.includes("html") && !ct.includes("xml")) {
            await res.body?.cancel();
            return json({ error: `Unsupported content type: ${ct || "unknown"}.`, code: "unsupported" }, 422);
          }

          const html = await readTextBounded(res, MAX_HTML);
          const extracted = extractMedia(html, finalUrl);
          const assets = await Promise.all(
            extracted.candidates.map(async (c) => ({
              ...c,
              token:
                c.kind === "embed" || c.linkOnlyReason
                  ? undefined
                  : await signClaim({ u: c.url, r: finalUrl, k: c.kind as "image" | "video", exp }, secret),
              posterToken: c.posterUrl ? await signClaim({ u: c.posterUrl, r: finalUrl, k: "image", exp }, secret) : undefined,
            })),
          );
          const looksDynamic = /__NEXT_DATA__|data-reactroot|id="__nuxt"|ng-version|id="root"><\/div>|data-island-uid|no-js-screen/i.test(html);
          const requiresJs = /no-js-screen|<noscript[^>]*>[\s\S]{0,400}?(enable|requires?|turn on)\s+javascript/i.test(html);
          return json({
            pageUrl: url,
            finalUrl,
            title: extracted.title,
            siteName: extracted.siteName,
            author: extracted.author,
            description: extracted.description,
            scanNote:
              "Standard scan; dynamic content may be missing." +
              (extracted.unresolvedVideos ? ` ${extracted.unresolvedVideos} video player${extracted.unresolvedVideos === 1 ? " has" : "s have"} no source in the page HTML (loaded by JavaScript) and were not collected.` : "") +
              (requiresJs ? " This page says it requires JavaScript. A standard scan only sees the static HTML, so results are limited and may be just the share image." : looksDynamic ? " This page appears to be rendered by JavaScript, so some media may not be visible to a standard scan." : ""),
            assets,
          });
        } catch (e) {
          if (e instanceof FetchRejection) return json({ error: e.message, code: e.code }, 422);
          console.error("collect failed", e);
          return json({ error: "Extraction failed unexpectedly.", code: "internal" }, 500);
        }
      },
    },
  },
});
