import { Moon, Plus, Sun, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useActive, useGather } from "@/lib/gather/store";
import { useJobs } from "./jobs";
import { LibraryButton } from "./Library";

export const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/svg+xml,video/mp4,video/webm,.jpg,.jpeg,.png,.webp,.gif,.svg,.mp4,.webm";

/** Primary's bolt, the same mark as Primary Taste. */
export function GatherMark({ className = "h-[13px] w-[28px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 155 71" className={className} aria-hidden>
      <path
        fill="currentColor"
        d="M153.684 1.71184C154.25 2.69233 154.357 3.70081 154.004 4.73646C153.651 5.77197 152.932 6.4836 151.849 6.87138L119.759 19.7727C117.375 20.7311 116.392 23.5779 117.677 25.8029L126.051 40.3066C126.823 41.6436 126.941 42.6728 126.407 43.3947C125.875 44.12 124.779 44.4868 123.12 44.4941L73.0571 44.7159C72.5234 44.7182 71.995 44.8217 71.4998 45.0209L71.0461 45.2034C68.6628 46.162 67.6801 49.0086 68.9646 51.2333L77.3387 65.7377C78.1104 67.0745 78.2289 68.1039 77.6951 68.8258C77.1632 69.5512 76.0675 69.9178 74.408 69.9252L3.46022 70.2412C2.91162 70.3203 2.34888 70.1695 1.77269 69.7891C1.19664 69.4087 0.779973 68.9954 0.522698 68.5498C-0.0432904 67.5694 -0.149406 66.5616 0.203383 65.526C0.556181 64.4905 1.27369 63.7786 2.35687 63.3908L34.4476 50.4889C36.8313 49.5306 37.8143 46.6837 36.5297 44.4588L28.156 29.955C27.3843 28.6182 27.2647 27.5873 27.7966 26.8619C28.3307 26.1402 29.4273 25.7749 31.0867 25.7675L81.1527 25.5443C81.686 25.542 82.2141 25.4386 82.709 25.2397L83.1597 25.0585C85.5435 24.1003 86.5267 21.2533 85.242 19.0282L76.8685 4.52478C76.0966 3.18783 75.9768 2.15626 76.5086 1.43082C77.0426 0.708969 78.1393 0.343854 79.7987 0.336424L150.746 0.0203975C151.295 -0.0586439 151.858 0.0921439 152.434 0.472568C153.01 0.852949 153.427 1.26622 153.684 1.71184Z"
      />
    </svg>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const flip = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("gather:theme", next ? "dark" : "light"); } catch { /* private mode */ }
    setDark(next);
  };
  return (
    <button
      type="button"
      onClick={flip}
      aria-label={dark ? "Switch to light" : "Switch to dark"}
      className="pill grid size-10 place-items-center rounded-[14px] text-foreground hover:bg-[var(--pill2)] [&_svg]:size-4"
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}

export function TopBar() {
  const input = useRef<HTMLInputElement>(null);
  const active = useActive();
  const upload = useJobs((s) => s.upload);
  const uploading = useJobs((s) => s.uploading);
  const setActive = useGather((s) => s.setActive);
  return (
    <header className="flex h-16 shrink-0 items-center gap-2 bg-background px-4">
      <button
        type="button"
        onClick={() => setActive(null)}
        aria-label="Gather, start a new collection"
        className="pill flex h-10 items-center gap-2.5 rounded-[14px] pl-3 pr-3.5 text-foreground hover:bg-[var(--pill2)]"
      >
        <GatherMark />
        <span className="text-[14px] font-medium">Gather</span>
      </button>
      <span className="eyebrow ml-2 hidden md:inline">Primary's reference collector</span>
      <div className="ml-auto flex items-center gap-2">
        <nav className="pill flex h-10 items-center gap-0.5 rounded-[14px] p-1" aria-label="Actions">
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
          <Button variant="ghost" size="xs" className="hover:bg-background/70" onClick={() => input.current?.click()} disabled={uploading} title={active ? `Adds to “${active.name}”` : "Creates a new collection"}>
            <Upload /> {uploading ? "Uploading…" : "Upload files"}
          </Button>
          <Button variant="ghost" size="xs" className="hover:bg-background/70" onClick={() => setActive(null)}>
            <Plus /> New collection
          </Button>
        </nav>
        <ThemeToggle />
      </div>
    </header>
  );
}
