import { Plus, Upload } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { useActive, useGather } from "@/lib/gather/store";
import { useJobs } from "./jobs";
import { LibraryButton } from "./Library";

export const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/svg+xml,video/mp4,video/webm,.jpg,.jpeg,.png,.webp,.gif,.svg,.mp4,.webm";

export function GatherMark({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} aria-hidden>
      <rect x="1" y="1" width="8" height="8" className="fill-foreground" />
      <rect x="11" y="1" width="8" height="8" className="fill-foreground" />
      <rect x="1" y="11" width="8" height="8" className="fill-foreground" />
      <circle cx="15" cy="15" r="4" className="fill-primary" />
    </svg>
  );
}

export function TopBar() {
  const input = useRef<HTMLInputElement>(null);
  const active = useActive();
  const upload = useJobs((s) => s.upload);
  const uploading = useJobs((s) => s.uploading);
  const setActive = useGather((s) => s.setActive);
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b bg-panel px-4">
      <GatherMark />
      <span className="font-display text-[15px] font-semibold tracking-tight">Gather</span>
      <span className="meta hidden sm:inline">Project media collector</span>
      <div className="ml-auto flex items-center gap-2">
        <LibraryButton />
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          aria-label="Upload files"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            void upload(files, active ? "append" : "new");
          }}
        />
        <Button variant="outline" size="xs" onClick={() => input.current?.click()} disabled={uploading} title={active ? `Adds to “${active.name}”` : "Creates a new collection"}>
          <Upload /> {uploading ? "Uploading…" : "Upload files"}
        </Button>
        <Button variant="outline" size="xs" onClick={() => setActive(null)}>
          <Plus /> New collection
        </Button>
      </div>
    </header>
  );
}
