// "Try a sample board": original compositions drawn in code. Not stock, not studio work.
const PALETTES = [
  ["#1d1d1b", "#e8461e", "#f2efe8"],
  ["#0e3b43", "#f4c95d", "#e8e4da"],
  ["#2b2b2b", "#9ad1c9", "#fafafa"],
  ["#5a2a27", "#f0d5c1", "#d9572b"],
  ["#14213d", "#fca311", "#e5e5e5"],
  ["#f2efe8", "#1d1d1b", "#e8461e"],
  ["#283618", "#dda15e", "#fefae0"],
];

function draw(i: number, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d")!;
  const [bg, a, b] = PALETTES[i % PALETTES.length];
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  const m = Math.min(w, h);
  x.fillStyle = a;
  if (i % 3 === 0) {
    x.beginPath();
    x.arc(w * 0.62, h * 0.48, m * 0.3, 0, Math.PI * 2);
    x.fill();
  } else if (i % 3 === 1) {
    x.fillRect(w * 0.12, h * 0.18, w * 0.38, h * 0.64);
  } else {
    x.beginPath();
    x.moveTo(w * 0.2, h * 0.8);
    x.lineTo(w * 0.5, h * 0.15);
    x.lineTo(w * 0.8, h * 0.8);
    x.fill();
  }
  x.fillStyle = b;
  x.font = `700 ${Math.round(m * 0.12)}px "Inter Tight", Inter, sans-serif`;
  x.fillText("SAMPLE", w * 0.08, h * 0.92);
  x.font = `400 ${Math.round(m * 0.04)}px "JetBrains Mono", monospace`;
  x.fillText(`GATHER / ${String(i + 1).padStart(2, "0")} / ${w}×${h}`, w * 0.08, h * 0.08);
  return c;
}

export async function makeSampleFiles(): Promise<File[]> {
  const sizes: [number, number][] = [
    [1920, 1080],
    [1200, 1600],
    [1600, 1600],
    [2400, 1200],
    [1080, 1920],
    [1920, 1280],
    [1400, 1050],
  ];
  const files: File[] = [];
  for (let i = 0; i < sizes.length; i++) {
    const c = draw(i, ...sizes[i]);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
    files.push(new File([blob], `sample-composition-${String(i + 1).padStart(2, "0")}.png`, { type: "image/png" }));
  }
  return files;
}
