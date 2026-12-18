// Client-side media probing: dimensions, video frame capture. Everything works from local Blobs.

export function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      resolve(img);
      setTimeout(() => URL.revokeObjectURL(url), 0);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Image could not be decoded (corrupt or unsupported)."));
    };
    img.src = url;
  });
}

export async function probeImage(blob: Blob): Promise<{ width?: number; height?: number }> {
  const img = await loadImage(blob);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  return w && h ? { width: w, height: h } : {}; // SVG without intrinsic size → unknown
}

export interface VideoProbe {
  width?: number;
  height?: number;
  duration?: number;
  poster?: Blob;
  posterTime?: number;
}

export function probeVideo(blob: Blob, time?: number, timeoutMs = 15000): Promise<VideoProbe> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    let done = false;
    const finish = (r: VideoProbe) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => finish({}), timeoutMs);
    v.onerror = () => finish({});
    v.onloadedmetadata = () => {
      const d = Number.isFinite(v.duration) ? v.duration : undefined;
      const t = Math.min(time ?? Math.min(0.5, (d ?? 1) / 2), Math.max(0, (d ?? 1) - 0.05));
      v.onseeked = () => {
        const w = v.videoWidth;
        const h = v.videoHeight;
        if (!w || !h) return finish({ duration: d });
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        try {
          c.getContext("2d")!.drawImage(v, 0, 0, w, h);
          c.toBlob((b) => finish({ width: w, height: h, duration: d, poster: b ?? undefined, posterTime: t }), "image/jpeg", 0.92);
        } catch {
          finish({ width: w, height: h, duration: d });
        }
      };
      v.currentTime = t;
    };
    v.src = url;
  });
}

export function canvasToBlob(c: HTMLCanvasElement, type = "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas export failed (out of memory?)"))), type));
}
