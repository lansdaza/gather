export type AssetKind = "image" | "video" | "embed";
export type AssetStatus = "ready" | "failed" | "link-only" | "pending";
export type FitMode = "fit" | "fill";

export interface TileSettings {
  fit: FitMode;
  bg: string; // css color
  fx: number; // 0-100 focal X
  fy: number; // 0-100 focal Y
}

export interface Asset {
  id: string;
  kind: AssetKind;
  origin: "upload" | "url" | "sample";
  name: string;
  ext: string;
  sourceUrl?: string;
  via?: string;
  pageOrder: number;
  mime?: string;
  width?: number;
  height?: number;
  bytes?: number;
  status: AssetStatus;
  error?: string;
  excluded: boolean;
  excludeReason?: string;
  alt?: string;
  tile: TileSettings;
  posterTime?: number;
  hasPoster?: boolean;
  token?: string;
  posterToken?: string;
  hash?: string;
}

export type Preset = "2x3" | "3x3";

export interface BoardSettings {
  preset: Preset;
  tileW: number;
  tileH: number;
  gutter: number;
  padding: number;
  showTitle: boolean;
  title: string;
  boardBg: string;
  markVideos: boolean;
}

export interface Collection {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  sourceUrl?: string;
  finalUrl?: string;
  siteName?: string;
  author?: string;
  scanNote?: string;
  assets: Asset[];
  boardOrder: string[];
  settings: BoardSettings;
}

export const DEFAULT_TILE: TileSettings = { fit: "fit", bg: "#000000", fx: 50, fy: 50 };

export function defaultSettings(title: string): BoardSettings {
  return { preset: "2x3", tileW: 960, tileH: 540, gutter: 16, padding: 24, showTitle: true, title, boardBg: "#ffffff", markVideos: true };
}

export function uid(): string {
  return crypto.randomUUID();
}
