import { createFileRoute } from "@tanstack/react-router";
import { FetchRejection, rateLimit, safeFetch, sameOriginOk } from "@/lib/gather/net";
import { verifyClaim } from "@/lib/gather/sign";

const IMAGE_MAX = 40 * 1024 * 1024;
const VIDEO_MAX = 150 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/svg+xml"];
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

function err(msg: string, code: string, status: number) {
  return new Response(JSON.stringify({ error: msg, code }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/api/media")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!sameOriginOk(request)) return err("Cross-origin requests are not allowed.", "cors", 403);
        const secret = process.env.GATHER_SIGNING_KEY;
        if (!secret) return err("Not configured.", "config", 500);
        const ip = request.headers.get("cf-connecting-ip") ?? "local";
        if (!rateLimit(`media:${ip}`, 400, 60_000)) return err("Too many media requests.", "rate_limited", 429);
        const token = new URL(request.url).searchParams.get("t") ?? "";
        const claim = await verifyClaim(token, secret);
        if (!claim) return err("Invalid or expired media link. Re-collect the project.", "bad_token", 403);

        try {
          const { res } = await safeFetch(claim.u, {
            timeoutMs: claim.k === "video" ? 45_000 : 20_000,
            referer: claim.r,
            accept: claim.k === "video" ? "video/*" : "image/webp,image/jpeg,image/png,image/*;q=0.8",
            signal: request.signal,
          });
          if (!res.ok) {
            await res.body?.cancel();
            return err(`Source returned HTTP ${res.status}.`, "http_error", 502);
          }
          const ct = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
          const allowed = claim.k === "video" ? VIDEO_TYPES : IMAGE_TYPES;
          if (!allowed.includes(ct)) {
            await res.body?.cancel();
            return err(`Unsupported media type: ${ct || "unknown"}.`, "bad_mime", 415);
          }
          const max = claim.k === "video" ? VIDEO_MAX : IMAGE_MAX;
          const len = Number(res.headers.get("content-length") || 0);
          if (len > max) {
            await res.body?.cancel();
            return err(`File too large (${Math.round(len / 1048576)} MB).`, "too_large", 413);
          }
          let seen = 0;
          const limiter = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, ctrl) {
              seen += chunk.byteLength;
              if (seen > max) ctrl.error(new Error("too large"));
              else ctrl.enqueue(chunk);
            },
          });
          const headers: Record<string, string> = {
            "content-type": ct,
            "cache-control": "private, max-age=600",
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            "content-disposition": "inline",
          };
          if (len) headers["content-length"] = String(len);
          return new Response(res.body!.pipeThrough(limiter), { status: 200, headers });
        } catch (e) {
          if (e instanceof FetchRejection) return err(e.message, e.code, 422);
          return err("Media download failed.", "internal", 502);
        }
      },
    },
  },
});
