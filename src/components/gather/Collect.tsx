import { AlertTriangle, ArrowRight, Loader2, Sparkles, UploadCloud, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { makeSampleFiles } from "@/lib/gather/sample";
import { cn } from "@/lib/utils";
import { STAGE_LABEL, useJobs } from "./jobs";
import { ACCEPT } from "./TopBar";

export function CollectForm({ compact = false }: { compact?: boolean }) {
  const [url, setUrl] = useState("");
  const { collecting, stage, detail, collectError, startCollect, cancelCollect, clearError } = useJobs();
  return (
    <div className="w-full">
      <form
        className={cn("flex w-full items-stretch gap-2", compact ? "" : "rounded-[18px] bg-secondary p-1.5")}
        onSubmit={(e) => {
          e.preventDefault();
          void startCollect(url);
        }}
      >
        <input
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (collectError) clearError();
          }}
          placeholder="https://studio.com/work/project-name"
          aria-label="Project URL"
          inputMode="url"
          disabled={collecting}
          className={cn(
            "min-w-0 flex-1 bg-transparent font-mono outline-none placeholder:text-muted-foreground/60",
            compact ? "h-9 rounded-[10px] bg-secondary px-3 text-xs focus:ring-2 focus:ring-ring" : "h-14 px-4 text-[15px]",
          )}
        />
        {collecting ? (
          <Button type="button" variant="outline" size={compact ? "sm" : "xl"} onClick={cancelCollect}>
            <X /> Cancel
          </Button>
        ) : (
          <Button type="submit" variant="live" size={compact ? "sm" : "xl"} disabled={!url.trim()}>
            Collect project <ArrowRight />
          </Button>
        )}
      </form>
      {collecting && stage && (
        <div className="mt-2 flex items-center gap-3 meta" role="status" aria-live="polite">
          <Loader2 className="size-3 animate-spin text-foreground" />
          {(["validating", "scanning", "downloading"] as const).map((s) => (
            <span key={s} className={cn(stage === s ? "text-foreground" : "")}>
              {STAGE_LABEL[s]}
              {stage === s && detail ? ` · ${detail}` : ""}
            </span>
          ))}
        </div>
      )}
      {collectError && (
        <div role="alert" className="mt-2 flex items-start gap-2 rounded-[10px] bg-destructive/8 px-3 py-2 text-xs text-destructive">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          <span>
            {collectError.message} <span className="meta ml-1">[{collectError.code}]</span>
          </span>
        </div>
      )}
    </div>
  );
}

export function Dropzone({ mode, className }: { mode: "new" | "append"; className?: string }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const upload = useJobs((s) => s.upload);
  const uploading = useJobs((s) => s.uploading);
  return (
    <button
      type="button"
      onClick={() => input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void upload(Array.from(e.dataTransfer.files), mode);
      }}
      className={cn(
        "flex w-full flex-col items-center justify-center gap-1.5 rounded-[18px] border border-dashed border-foreground/15 bg-transparent px-6 py-10 text-center transition-colors hover:border-foreground/35 hover:bg-muted",
        over && "border-foreground/50 bg-accent",
        className,
      )}
    >
      <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" aria-label="Choose files" onChange={(e) => {
        const f = Array.from(e.target.files ?? []);
        e.target.value = "";
        void upload(f, mode);
      }} />
      {uploading ? <Loader2 className="size-5 animate-spin text-foreground" /> : <UploadCloud className="size-5 text-muted-foreground" />}
      <span className="text-sm font-medium">{uploading ? "Reading files…" : "Drop images or videos, or browse"}</span>
      <span className="meta">JPG · PNG · WebP · GIF · SVG · MP4 · WebM: stays in this browser</span>
    </button>
  );
}

export function EmptyState() {
  const upload = useJobs((s) => s.upload);
  return (
    <div className="flex flex-1 items-center justify-center overflow-auto bg-background px-6 py-16">
      <div className="w-full max-w-2xl">
        <p className="eyebrow mb-4">Paste one project page</p>
        <h1 className="font-display text-5xl font-medium leading-[0.98] tracking-[-0.045em] md:text-[68px]">A whole project. Collected.</h1>
        <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-muted-foreground">
          Gather reads a single public case study, pulls its published images and video files, and lays them into clean boards you can reorder and export: originals untouched.
        </p>
        <div className="mt-8">
          <CollectForm />
          <p className="meta mt-2">Standard scan; dynamic content may be missing. Only the submitted page is read: never the whole site.</p>
        </div>
        <div className="my-8 flex items-center gap-3">
          <div className="h-px flex-1 bg-border" />
          <span className="eyebrow">or upload</span>
          <div className="h-px flex-1 bg-border" />
        </div>
        <Dropzone mode="new" />
        <div className="mt-6 flex items-center justify-between">
          <Button variant="ghost" size="xs" onClick={async () => upload(await makeSampleFiles(), "new")}>
            <Sparkles /> Try a sample board
          </Button>
          <span className="meta">Sample uses simple shapes drawn in code · Saved in this browser</span>
        </div>
        <p className="meta mt-10 max-w-lg leading-relaxed">
          Collecting public references does not grant reuse rights. Respect the owner's restrictions and keep source credits with exported files.
        </p>
      </div>
    </div>
  );
}
