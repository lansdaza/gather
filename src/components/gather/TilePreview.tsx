import { Link2, Play } from "lucide-react";
import { useGather } from "@/lib/gather/store";
import type { Asset } from "@/lib/gather/types";

/** DOM tile that renders identically to the canvas export (object-fit/position == placeMedia). */
export function TilePreview({ asset, markVideo = true, scale = 1 }: { asset: Asset; markVideo?: boolean; scale?: number }) {
  const url = useGather((s) => s.urls[asset.id]);
  const t = asset.tile;
  if (!url) {
    void scale;
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-[2cqw] bg-placeholder text-muted-foreground" style={{ containerType: "inline-size" }}>
        {asset.kind === "embed" ? <Link2 style={{ width: "6cqw", height: "6cqw" }} /> : <Play style={{ width: "6cqw", height: "6cqw" }} />}
        <span className="font-mono uppercase" style={{ fontSize: "3.2cqw" }}>
          {asset.kind === "embed" ? "Link-only video" : asset.kind === "video" ? "Video · no frame" : asset.status === "pending" ? "Loading…" : "Unavailable"}
        </span>
      </div>
    );
  }
  return (
    <div className="relative h-full w-full overflow-hidden" style={{ backgroundColor: t.bg }}>
      <img
        src={url}
        alt={asset.alt ?? asset.name}
        draggable={false}
        className="h-full w-full select-none"
        style={{ objectFit: t.fit === "fill" ? "cover" : "contain", objectPosition: t.fit === "fill" ? `${t.fx}% ${t.fy}%` : "50% 50%" }}
      />
      {markVideo && (asset.kind === "video" || asset.kind === "embed") && (
        <span
          className="absolute flex items-center justify-center rounded-full bg-foreground/55 text-background"
          style={{ left: "3.75%", top: "6.67%", width: "4.22%", aspectRatio: "1" }}
        >
          <Play className="h-1/2 w-1/2 fill-current" />
        </span>
      )}
    </div>
  );
}
