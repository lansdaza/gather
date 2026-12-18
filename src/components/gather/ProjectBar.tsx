import { ExternalLink, Info } from "lucide-react";
import { useGather } from "@/lib/gather/store";
import type { Collection } from "@/lib/gather/types";
import { CollectForm } from "./Collect";
import { SaveToLibrary } from "./Library";

export function ProjectBar({ c }: { c: Collection }) {
  const update = useGather((s) => s.update);
  return (
    <div className="flex shrink-0 items-start gap-4 border-b bg-panel px-4 py-2">
      <div className="min-w-0 flex-1">
        <input
          value={c.name}
          aria-label="Project name"
          onChange={(e) => {
            const v = e.target.value;
            update(c.id, (x) => ({ ...x, name: v, settings: x.settings.title === x.name ? { ...x.settings, title: v } : x.settings }));
          }}
          className="w-full truncate rounded-sm bg-transparent font-display text-[22px] font-medium tracking-[-0.035em] outline-none hover:bg-accent/60 focus:bg-background focus:ring-2 focus:ring-ring"
        />
        <div className="meta flex items-center gap-2 truncate">
          {c.sourceUrl ? (
            <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 truncate hover:text-foreground">
              {c.sourceUrl} <ExternalLink className="size-3" />
            </a>
          ) : (
            <span>Manual uploads</span>
          )}
          {c.author && <span>· Credit: {c.author}</span>}
          {c.scanNote && (
            <span className="inline-flex items-center gap-1 text-warning" title={c.scanNote}>
              <Info className="size-3" /> {c.scanNote}
            </span>
          )}
        </div>
      </div>
      <div className="flex w-[560px] shrink-0 items-start gap-2">
        <div className="min-w-0 flex-1"><CollectForm compact /></div>
        <SaveToLibrary c={c} />
      </div>
    </div>
  );
}
