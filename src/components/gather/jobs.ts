import { create } from "zustand";
import { toast } from "sonner";
import { collectUrl, CollectError, ingestFiles, type Stage } from "@/lib/gather/ingest";
import { useGather } from "@/lib/gather/store";

interface Jobs {
  collecting: boolean;
  stage: Stage | null;
  detail?: string;
  collectError: { message: string; code: string } | null;
  abort: AbortController | null;
  uploading: boolean;
  task: { label: string; done: number; total: number } | null;
  taskAbort: AbortController | null;
  startCollect: (url: string) => Promise<void>;
  cancelCollect: () => void;
  upload: (files: File[], mode: "new" | "append") => Promise<void>;
  clearError: () => void;
}

export const STAGE_LABEL: Record<Stage, string> = {
  validating: "Checking URL",
  scanning: "Fetching & reading page",
  downloading: "Downloading media",
  done: "Done",
};

export const useJobs = create<Jobs>((set, get) => ({
  collecting: false,
  stage: null,
  collectError: null,
  abort: null,
  uploading: false,
  task: null,
  taskAbort: null,
  clearError: () => set({ collectError: null }),
  startCollect: async (url) => {
    if (get().collecting) return;
    const abort = new AbortController();
    set({ collecting: true, stage: "validating", collectError: null, abort });
    try {
      const c = await collectUrl(url, abort.signal, (stage, detail) => set({ stage, detail }));
      const failed = c.assets.filter((a) => a.status === "failed").length;
      const ok = c.assets.filter((a) => a.status === "ready").length;
      if (ok === 0) toast.error("Nothing could be downloaded from this page. See the tray for reasons.");
      else toast.success(`Collected ${ok} asset${ok === 1 ? "" : "s"}${failed ? ` · ${failed} failed` : ""}`);
    } catch (e) {
      const err = e instanceof CollectError ? e : new CollectError((e as Error).message, "unknown");
      set({ collectError: { message: err.message, code: err.code } });
    } finally {
      set({ collecting: false, stage: null, abort: null });
    }
  },
  cancelCollect: () => get().abort?.abort(),
  upload: async (files, mode) => {
    if (!files.length) return;
    set({ uploading: true });
    try {
      const st = useGather.getState();
      const active = mode === "append" ? (st.collections.find((c) => c.id === st.activeId) ?? null) : null;
      const { report } = await ingestFiles(files, active);
      if (report.added) toast.success(`Added ${report.added} file${report.added === 1 ? "" : "s"}`);
      if (report.skipped.length)
        toast.warning(`${report.skipped.length} skipped`, { description: report.skipped.slice(0, 5).map((s) => `${s.name}: ${s.reason}`).join("\n") });
    } catch (e) {
      toast.error(`Upload failed: ${(e as Error).message}`);
    } finally {
      set({ uploading: false });
    }
  },
}));

export async function runTask<T>(label: string, fn: (p: (d: number, t: number, l: string) => void, s: AbortSignal) => Promise<T>): Promise<T | undefined> {
  if (useJobs.getState().task) {
    toast.message("Another export is running.");
    return;
  }
  const ac = new AbortController();
  useJobs.setState({ task: { label, done: 0, total: 1 }, taskAbort: ac });
  try {
    return await fn((done, total, l) => useJobs.setState({ task: { label: l, done, total } }), ac.signal);
  } catch (e) {
    if ((e as Error).message === "Cancelled") toast.message("Export cancelled.");
    else toast.error(`Export failed: ${(e as Error).message}`);
    return undefined;
  } finally {
    useJobs.setState({ task: null, taskAbort: null });
  }
}
