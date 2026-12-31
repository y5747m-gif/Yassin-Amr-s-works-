export type MediaKind = 'video' | 'image' | 'audio';
export type ClipKind = MediaKind | 'text';
export type TrackKind = 'main' | 'overlay' | 'text' | 'audio';
export type AspectId = '9:16' | '16:9' | '1:1' | '4:5' | '3:4' | 'original';
export type BgMode = 'color' | 'blur' | 'image';
export type FilterId = 'none' | 'vivid' | 'warm' | 'cool' | 'bw' | 'vintage' | 'cinematic';

export interface Asset {
  id: string;
  name: string;
  kind: MediaKind;
  mime: string;
  duration: number; // seconds (0 for images)
  width: number;
  height: number;
  size: number;
}

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  locked: boolean;
  muted: boolean;
  hidden: boolean;
}

export interface TextStyle {
  content: string;
  size: number; // percent of canvas height
  color: string;
  bg: string | null;
  align: 'start' | 'center' | 'end';
  bold: boolean;
}

export interface Crop {
  left: number; // percent, 0..45
  top: number;
  right: number;
  bottom: number;
}

export interface Clip {
  id: string;
  trackId: string;
  kind: ClipKind;
  name: string;
  assetId?: string;
  start: number; // timeline seconds
  duration: number; // timeline seconds (already includes speed)
  srcIn: number; // seconds inside the asset
  speed: number; // 0.1 .. 100 (playback above 16x is limited by the browser)
  freezeAt?: number; // if set, show this source frame instead of playing
  volume: number; // 0 .. 2
  muted: boolean;
  opacity: number; // 0 .. 1
  fadeIn: number;
  fadeOut: number;
  x: number; // percent of canvas width offset
  y: number;
  scale: number; // 0.1 .. 3
  rotation: number; // degrees
  flipH: boolean;
  flipV: boolean;
  crop: Crop;
  filter: FilterId;
  filterIntensity: number; // 0..100
  adjust: { brightness: number; contrast: number; saturation: number }; // -100..100
  text?: TextStyle;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  aspect: AspectId;
  bg: { mode: BgMode; color: string; assetId?: string };
  tracks: Track[];
  clips: Clip[];
  assets: Asset[];
  markers: number[];
  thumb?: string;
}

export interface ProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
  duration: number;
  thumb?: string;
}
