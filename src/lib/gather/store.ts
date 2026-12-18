import { create } from "zustand";
import { blobKey, db, posterKey } from "./db";
import { perBoard } from "./layout";
import type { Asset, Collection } from "./types";
import { defaultSettings, uid } from "./types";

interface State {
  ready: boolean;
  collections: Collection[];
  activeId: string | null;
  selectedTileId: string | null;
  urls: Record<string, string>; // display URL (image or video poster)
  videoUrls: Record<string, string>;
  storageError: string | null;
  init: () => Promise<void>;
  setActive: (id: string | null) => void;
  create: (partial: Partial<Collection> & { name: string }) => Collection;
  update: (id: string, fn: (c: Collection) => Collection) => void;
  remove: (id: string) => Promise<void>;
  selectTile: (id: string | null) => void;
  loadUrls: (c: Collection) => Promise<void>;
  refreshUrl: (assetId: string) => Promise<void>;
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const useGather = create<State>((set, get) => {
  const persist = (c: Collection) => {
    clearTimeout(saveTimers.get(c.id));
    saveTimers.set(
      c.id,
      setTimeout(() => {
        db.putCollection(c)
          .then(() => get().storageError && set({ storageError: null }))
          .catch((e: Error) => set({ storageError: e.message }));
      }, 250),
    );
  };

  const revokeAll = () => {
    const { urls, videoUrls } = get();
    Object.values(urls).forEach(URL.revokeObjectURL);
    Object.values(videoUrls).forEach(URL.revokeObjectURL);
    set({ urls: {}, videoUrls: {} });
  };

  return {
    ready: false,
    collections: [],
    activeId: null,
    selectedTileId: null,
    urls: {},
    videoUrls: {},
    storageError: null,

    init: async () => {
      try {
        const list = (await db.listCollections()).sort((a, b) => b.updatedAt - a.updatedAt);
        set({ collections: list, ready: true, activeId: list[0]?.id ?? null });
        if (list[0]) await get().loadUrls(list[0]);
      } catch (e) {
        set({ ready: true, storageError: `Browser storage unavailable: ${(e as Error).message}. Collections cannot be saved.` });
      }
    },

    setActive: (id) => {
      revokeAll();
      set({ activeId: id, selectedTileId: null });
      const c = get().collections.find((x) => x.id === id);
      if (c) void get().loadUrls(c);
    },

    create: (partial) => {
      const now = Date.now();
      const c: Collection = {
        id: uid(),
        createdAt: now,
        updatedAt: now,
        assets: [],
        boardOrder: [],
        settings: defaultSettings(partial.name),
        ...partial,
      };
      revokeAll();
      set((s) => ({ collections: [c, ...s.collections], activeId: c.id, selectedTileId: null }));
      persist(c);
      return c;
    },

    update: (id, fn) => {
      let updated: Collection | null = null;
      set((s) => ({
        collections: s.collections.map((c) => {
          if (c.id !== id) return c;
          updated = { ...fn(c), updatedAt: Date.now() };
          return updated;
        }),
      }));
      if (updated) persist(updated);
    },

    remove: async (id) => {
      const c = get().collections.find((x) => x.id === id);
      if (!c) return;
      if (get().activeId === id) revokeAll();
      for (const a of c.assets) {
        await db.deleteBlob(blobKey(a.id)).catch(() => {});
        await db.deleteBlob(posterKey(a.id)).catch(() => {});
      }
      await db.deleteCollection(id);
      const rest = get().collections.filter((x) => x.id !== id);
      set({ collections: rest, activeId: get().activeId === id ? (rest[0]?.id ?? null) : get().activeId, selectedTileId: null });
      const next = rest.find((x) => x.id === get().activeId);
      if (next) await get().loadUrls(next);
    },

    selectTile: (id) => set({ selectedTileId: id }),

    loadUrls: async (c) => {
      for (const a of c.assets) await get().refreshUrl(a.id);
    },

    refreshUrl: async (assetId) => {
      const c = get().collections.find((x) => x.assets.some((a) => a.id === assetId));
      const a = c?.assets.find((x) => x.id === assetId);
      if (!a || c!.id !== get().activeId) return;
      let img: string | undefined;
      let vid: string | undefined;
      try {
        if (a.kind === "image" && a.status === "ready") {
          const b = await db.getBlob(blobKey(a.id));
          if (b) img = URL.createObjectURL(b);
        } else {
          if (a.hasPoster) {
            const p = await db.getBlob(posterKey(a.id));
            if (p) img = URL.createObjectURL(p);
          }
          if (a.kind === "video" && a.status === "ready") {
            const v = await db.getBlob(blobKey(a.id));
            if (v) vid = URL.createObjectURL(v);
          }
        }
      } catch {
        /* missing blob: placeholder shown */
      }
      // functional update so concurrent refreshes never drop each other's URLs
      set((s) => {
        const urls = { ...s.urls };
        const videoUrls = { ...s.videoUrls };
        if (urls[a.id]) URL.revokeObjectURL(urls[a.id]);
        if (videoUrls[a.id]) URL.revokeObjectURL(videoUrls[a.id]);
        delete urls[a.id];
        delete videoUrls[a.id];
        if (img) urls[a.id] = img;
        if (vid) videoUrls[a.id] = vid;
        return { urls, videoUrls };
      });
    },
  };
});

export function useActive(): Collection | null {
  return useGather((s) => s.collections.find((c) => c.id === s.activeId) ?? null);
}

export function boardsOf(c: Collection): Asset[][] {
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const size = perBoard(c.settings);
  const ids = c.boardOrder.filter((id) => byId.has(id));
  const out: Asset[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size).map((id) => byId.get(id)!));
  return out;
}

export function boardEligible(a: Asset) {
  return a.status === "ready" || a.kind === "embed";
}
