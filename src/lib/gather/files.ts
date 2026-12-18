// Filename / CSV safety helpers and media type detection.

export function sanitizeFilename(name: string, max = 80): string {
  const cleaned = name
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.\s-]+/, "")
    .replace(/\s+/g, "_")
    .trim();
  return (cleaned || "file").slice(0, max);
}

export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

export const UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml", "video/mp4", "video/webm"];

export function guessMime(file: { name: string; type: string }): string | null {
  if (file.type && UPLOAD_TYPES.includes(file.type)) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", mp4: "video/mp4", webm: "video/webm" };
  return ext && map[ext] ? map[ext] : null;
}

export function nameFromUrl(url: string): string {
  try {
    const u0 = new URL(url);
    const inner = u0.pathname.endsWith("/_next/image") ? u0.searchParams.get("url") : null;
    const p = new URL(inner ?? url, u0).pathname.split("/").filter(Boolean).pop() ?? "asset";
    return decodeURIComponent(p).replace(/\.[a-z0-9]{2,5}$/i, "") || "asset";
  } catch {
    return "asset";
  }
}

export async function sha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return Array.from(h.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function fmtBytes(n?: number) {
  if (!n) return "-";
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}
