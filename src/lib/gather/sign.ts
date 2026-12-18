// HMAC-signed capability tokens: the media endpoint only serves URLs found by a completed scan.
const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s: string): Uint8Array {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function key(secret: string) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export interface MediaClaim {
  u: string; // media URL
  r: string; // referer page
  k: "image" | "video";
  exp: number;
}

export async function signClaim(claim: MediaClaim, secret: string): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(claim)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await key(secret), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

export async function verifyClaim(token: string, secret: string): Promise<MediaClaim | null> {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify(
      "HMAC",
      await key(secret),
      fromB64url(sig) as BufferSource,
      enc.encode(body),
    );
    if (!ok) return null;
    const claim = JSON.parse(new TextDecoder().decode(fromB64url(body))) as MediaClaim;
    if (typeof claim.exp !== "number" || claim.exp < Date.now()) return null;
    return claim;
  } catch {
    return null;
  }
}
