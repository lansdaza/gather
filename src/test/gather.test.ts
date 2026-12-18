import { describe, expect, it } from "vitest";
import { extractMedia, pickFromSrcset } from "@/lib/gather/extract";
import { csvCell, sanitizeFilename } from "@/lib/gather/files";
import { boardSize, paginate, placeMedia, moveItem } from "@/lib/gather/layout";
import { originalPath } from "@/lib/gather/manifest";
import { isPrivateIPv4, isPrivateIPv6, validatePublicUrl } from "@/lib/gather/net";
import { signClaim, verifyClaim } from "@/lib/gather/sign";
import { defaultSettings, DEFAULT_TILE, type Asset } from "@/lib/gather/types";

describe("board layout", () => {
  it("2x3 default board is 1984x1700 without title (tiles 960x540, 16 gutter, 24 pad)", () => {
    const s = { ...defaultSettings("x"), showTitle: false };
    expect(boardSize(s)).toEqual({ width: 1984, height: 1700 });
  });
  it("3x3 preset is 2960 wide", () => {
    expect(boardSize({ ...defaultSettings("x"), preset: "3x3", showTitle: false }).width).toBe(2960);
  });
  it("7 assets make two boards with an incomplete last board, no filler", () => {
    const b = paginate([1, 2, 3, 4, 5, 6, 7], 6);
    expect(b.length).toBe(2);
    expect(b[1]).toEqual([7]);
  });
  it("fit contains a portrait image centered; fill covers with focal offset", () => {
    expect(placeMedia(1000, 2000, 960, 540, { fit: "fit", fx: 0, fy: 0 })).toMatchObject({ dx: 345, dw: 270, dh: 540 });
    const fill = placeMedia(1000, 2000, 960, 540, { fit: "fill", fx: 50, fy: 0 });
    expect(fill.dw).toBe(960);
    expect(fill.dy).toBeCloseTo(0);
    expect(placeMedia(1000, 2000, 960, 540, { fit: "fill", fx: 50, fy: 100 }).dy).toBe(540 - 1920);
  });
  it("moveItem reorders", () => expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]));
});

describe("URL safety", () => {
  it.each(["ftp://x.com", "http://localhost/", "http://127.0.0.1/", "http://[::1]/", "http://user:pw@site.com/", "http://10.0.0.1", "http://intranet/", "http://2130706433/", "file:///etc/passwd"])("rejects %s", (u) => {
    expect(() => validatePublicUrl(u)).toThrow();
  });
  it("accepts public https", () => expect(validatePublicUrl("https://pentagram.com/work/x?a=1").hostname).toBe("pentagram.com"));
  it("classifies private addresses", () => {
    expect(isPrivateIPv4("192.168.1.1")).toBe(true);
    expect(isPrivateIPv4("169.254.169.254")).toBe(true);
    expect(isPrivateIPv4("100.64.0.1")).toBe(true);
    expect(isPrivateIPv4("93.184.216.34")).toBe(false);
    expect(isPrivateIPv6("fe80::1")).toBe(true);
    expect(isPrivateIPv6("::ffff:10.0.0.1")).toBe(true);
    expect(isPrivateIPv6("2606:4700::1111")).toBe(false);
  });
  it("signed tokens verify and reject tampering", async () => {
    const t = await signClaim({ u: "https://a.com/x.jpg", r: "https://a.com", k: "image", exp: Date.now() + 1000 }, "secret");
    expect((await verifyClaim(t, "secret"))?.u).toBe("https://a.com/x.jpg");
    expect(await verifyClaim(t, "other")).toBeNull();
    expect(await verifyClaim(t.replace(/^./, "x"), "secret")).toBeNull();
  });
});

describe("HTML extraction", () => {
  const html = `<html><head><meta property="og:image" content="/og.jpg"><title>Brand X — Studio</title></head><body>
    <nav><img src="/logo.svg" width="40"></nav>
    <main>
      <img src="/a-small.jpg" srcset="/a-800.jpg 800w, /a-2400.jpg?sig=abc&amp;t=1 2400w">
      <picture><source srcset="/b.webp 1x, /b@2x.webp 2x"><img src="/b.jpg"></picture>
      <div style="background-image:url('/c.png')"></div>
      <img data-src="/lazy.jpg" src="data:image/gif;base64,R0">
      <video poster="/poster.jpg"><source src="/film.mp4" type="video/mp4"></video>
      <iframe src="https://player.vimeo.com/video/123"></iframe>
      <video src="/stream.m3u8"></video>
      <img src="https://www.google-analytics.com/collect?x" width="1" height="1">
      <link href="/font.woff2"><img src="/a-800.jpg">
    </main>
    <div class="related-projects"><img src="/other.jpg"></div>
    <footer><img src="/footer.jpg"></footer></body></html>`;
  const r = extractMedia(html, "https://studio.com/work/brand-x");
  const byUrl = (p: string) => r.candidates.find((c) => c.url === `https://studio.com${p}`);
  it("picks largest srcset and preserves query", () => expect(byUrl("/a-2400.jpg?sig=abc&t=1")?.excluded).toBe(false));
  it("handles picture/source 2x", () => expect(byUrl("/b@2x.webp")).toBeTruthy());
  it("collects css backgrounds and lazy src", () => {
    expect(byUrl("/c.png")).toBeTruthy();
    expect(byUrl("/lazy.jpg")).toBeTruthy();
  });
  it("collects video source and poster", () => {
    expect(byUrl("/film.mp4")?.kind).toBe("video");
    expect(byUrl("/poster.jpg")).toBeTruthy();
  });
  it("marks vimeo and HLS as link-only", () => {
    expect(r.candidates.find((c) => c.url.includes("vimeo"))?.kind).toBe("embed");
    expect(byUrl("/stream.m3u8")?.linkOnlyReason).toMatch(/Streaming/);
  });
  it("excludes nav, footer, related and trackers but keeps them", () => {
    expect(byUrl("/logo.svg")?.excluded).toBe(true);
    expect(byUrl("/footer.jpg")?.excludeReason).toBe("Footer");
    expect(byUrl("/other.jpg")?.excludeReason).toBe("Related projects");
    expect(r.candidates.find((c) => c.url.includes("google-analytics"))?.excluded).toBe(true);
  });
  it("keeps different URLs distinct and preserves page order", () => {
    expect(byUrl("/a-800.jpg")).toBeTruthy();
    const idx = (p: string) => r.candidates.findIndex((c) => c.url === `https://studio.com${p}`);
    expect(idx("/a-2400.jpg?sig=abc&t=1")).toBeLessThan(idx("/c.png"));
  });
  it("never collects fonts", () => expect(r.candidates.some((c) => c.url.includes("woff"))).toBe(false));
  it("srcset parsing", () => expect(pickFromSrcset("a.jpg 1x, b.jpg 3x")?.url).toBe("b.jpg"));
});

describe("export safety", () => {
  it("escapes CSV formula injection", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell('a"b')).toBe(`"a""b"`);
  });
  it("sanitizes filenames against traversal", () => {
    expect(sanitizeFilename("../../etc/passwd")).not.toContain("/");
    expect(sanitizeFilename("../../etc/passwd")).not.toMatch(/^\./);
  });
  it("originals paths are page-ordered in images/ and videos/", () => {
    const a = { id: "1", kind: "video", name: "Hero Film", ext: "mp4", tile: DEFAULT_TILE } as Asset;
    expect(originalPath(a, 1)).toBe("videos/002_Hero_Film.mp4");
  });
});

describe("responsive variants", () => {
  it("keeps the desktop crop and excludes the mobile variant without deleting it", () => {
    const r = extractMedia(`<main><img src="https://c.com/u/GR-03-Brand-Desktop_V2.jpg?w=2120" width="2000"><img src="https://c.com/u/GR-03-Brand-Mobile.jpg?w=400" width="400"></main>`, "https://s.com/p");
    expect(r.candidates.length).toBe(2);
    expect(r.candidates.find((c) => c.url.includes("Desktop"))?.excluded).toBe(false);
    expect(r.candidates.find((c) => c.url.includes("Mobile"))?.excludeReason).toBe("Alternate responsive variant");
  });
});

describe("related project cards", () => {
  it("excludes the card image placed just before a link to another project in the same section", async () => {
    const { extractMedia } = await import("@/lib/gather/extract");
    const html = `<main><img src="/a.jpg" width="1600" height="900"><div><img src="/b.jpg" width="1600" height="900"><h3><a href="/project/other">Other</a></h3></div></main>`;
    const r = extractMedia(html, "https://x.studio/project/this");
    const b = r.candidates.find((c) => c.url.endsWith("/b.jpg"))!;
    const a = r.candidates.find((c) => c.url.endsWith("/a.jpg"))!;
    expect(b.excluded).toBe(true);
    expect(b.excludeReason).toBe("Related projects");
    expect(a.excluded).toBe(false);
  });
});
