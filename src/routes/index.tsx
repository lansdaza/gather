import { createFileRoute } from "@tanstack/react-router";
import { Component, useEffect, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { BoardCanvas } from "@/components/gather/BoardCanvas";
import { EmptyState } from "@/components/gather/Collect";
import { Inspector } from "@/components/gather/Inspector";
import { ProjectBar } from "@/components/gather/ProjectBar";
import { Sidebar } from "@/components/gather/Sidebar";
import { TopBar } from "@/components/gather/TopBar";
import { Tray } from "@/components/gather/Tray";
import { useActive, useGather } from "@/lib/gather/store";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Gather: Project media collector" },
      { name: "description", content: "Collect a studio case study's published images and videos into clean 16:9 boards, then export originals and board PNGs." },
      { property: "og:title", content: "Gather: Project media collector" },
      { property: "og:description", content: "Paste one project URL, collect its media, arrange boards, export originals." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  ssr: false,
  component: GatherApp,
});

class Boundary extends Component<{ children: ReactNode; label: string }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (this.state.error)
      return (
        <div className="m-4 rounded-sm border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive" role="alert">
          {this.props.label} crashed: {this.state.error.message}{" "}
          <button className="underline" onClick={() => this.setState({ error: null })}>Retry</button>
        </div>
      );
    return this.props.children;
  }
}

function GatherApp() {
  const ready = useGather((s) => s.ready);
  const init = useGather((s) => s.init);
  const hasCollections = useGather((s) => s.collections.length > 0);
  const active = useActive();
  useEffect(() => {
    void init();
  }, [init]);

  return (
    <div className="flex h-screen min-w-[1024px] flex-col overflow-hidden">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        {hasCollections && <Sidebar />}
        {!ready ? (
          <div className="flex flex-1 items-center justify-center bg-canvas"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
        ) : !active ? (
          <EmptyState />
        ) : (
          <Boundary label="Workspace" key={active.id}>
            <div className="flex min-w-0 flex-1 flex-col">
              <ProjectBar c={active} />
              <div className="flex min-h-0 flex-1">
                <BoardCanvas c={active} />
                <Inspector c={active} />
              </div>
              <Tray c={active} />
            </div>
          </Boundary>
        )}
      </div>
      <Toaster position="bottom-right" />
    </div>
  );
}
