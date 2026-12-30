// Core data model for Kinetiq Studio.

export type AnimProp =
  | 'x' | 'y' | 'w' | 'h' | 'scale' | 'rotation' | 'opacity'
  | 'blur' | 'brightness' | 'contrast' | 'saturate' | 'hue'
  | 'strokeWidth' | 'volume';

export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'easeOutBack' | 'hold';

export interface Keyframe {
  t: number; // seconds, local to the layer
  v: number;
  e: Easing; // easing used from this key to the next one
}

export type Keys = Partial<Record<AnimProp, Keyframe[]>>;

export type ShapeKind =
  | 'rect' | 'roundRect' | 'ellipse' | 'ring' | 'triangle' | 'rightTriangle'
  | 'diamond' | 'parallelogram' | 'trapezoid' | 'pentagon' | 'hexagon' | 'octagon'
  | 'star4' | 'star5' | 'star6' | 'heart' | 'arrow' | 'doubleArrow' | 'chevron'
  | 'plus' | 'cross' | 'line' | 'path';

export interface PathPoint {
  x: number; // anchor, relative to layer centre
  y: number;
  hx: number; // out-handle offset (in-handle is the mirror)
  hy: number;
}

export interface ShapeData {
  kind: ShapeKind;
  fill: string;
  fillOn: boolean;
  stroke: string;
  strokeWidth: number;
  closed: boolean;
  cornerRadius: number;
  points: PathPoint[];
}

export interface TextData {
  content: string;
  font: string;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  strokeColor: string;
  strokeWidth: number;
  rtl: boolean;
  lineHeight: number;
}

export interface MediaData {
  assetId: string;
  inPoint: number; // seconds into the source media
  natW: number;
  natH: number;
  muted: boolean;
  volume: number; // 0..1 (animatable)
}

export interface Shadow {
  on: boolean;
  x: number;
  y: number;
  blur: number;
  color: string;
}

export interface Fx {
  blur: number; // px
  brightness: number; // percent, 100 = normal
  contrast: number; // percent
  saturate: number; // percent
  hue: number; // degrees
  grayscale: number; // percent (static)
  sepia: number; // percent (static)
  invert: number; // percent (static)
  blend: string; // canvas composite operation
  shadow: Shadow;
}

export type LayerKind = 'shape' | 'text' | 'image' | 'video' | 'audio' | 'comp';

export interface Layer {
  id: string;
  name: string;
  kind: LayerKind;
  visible: boolean;
  locked: boolean;
  start: number; // seconds, relative to the parent (project or composition)
  duration: number;
  x: number; // centre position in the parent space (px)
  y: number;
  w: number;
  h: number;
  scale: number;
  rotation: number; // degrees
  opacity: number; // 0..1
  px: number; // pivot offset
  py: number;
  keys: Keys;
  fx: Fx;
  shape?: ShapeData;
  text?: TextData;
  media?: MediaData;
  children?: Layer[]; // composition children (bottom -> top)
}

export interface Project {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  bg: string;
  layers: Layer[]; // bottom -> top
  updatedAt: number;
}

export interface Template {
  id: string;
  name: string;
  createdAt: number;
  layer: Layer;
}

export type Lang = 'ar' | 'en';

export type Tool = 'select' | 'pen';
export type View = 'timeline' | 'graph';
