// Vector geometry for the shape library and the pen tool.
import type { PathPoint, ShapeKind } from './types';

type Pt = [number, number];
const TAU = Math.PI * 2;

function regular(n: number, start = -Math.PI / 2): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = start + (i * TAU) / n;
    out.push([Math.cos(a) * 0.5, Math.sin(a) * 0.5]);
  }
  return out;
}

function star(n: number, inner: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = (i % 2 === 0 ? 0.5 : 0.5 * inner);
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

/** Normalise any point set into the unit box [-0.5, 0.5]. */
function fit(pts: Pt[]): Pt[] {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const sx = 1 / (maxX - minX || 1), sy = 1 / (maxY - minY || 1);
  return pts.map(([x, y]) => [(x - cx) * sx, (y - cy) * sy]);
}

const HEART: Pt[] = fit(
  Array.from({ length: 120 }, (_, i) => {
    const t = (i / 120) * TAU;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    return [x, y] as Pt;
  }),
);

const PLUS: Pt[] = [
  [-0.15, -0.5], [0.15, -0.5], [0.15, -0.15], [0.5, -0.15], [0.5, 0.15], [0.15, 0.15],
  [0.15, 0.5], [-0.15, 0.5], [-0.15, 0.15], [-0.5, 0.15], [-0.5, -0.15], [-0.15, -0.15],
];
const CROSS: Pt[] = fit(
  PLUS.map(([x, y]) => {
    const c = Math.SQRT1_2;
    return [x * c - y * c, x * c + y * c] as Pt;
  }),
);

/** Unit-box polygon for a shape kind (null for curved / special shapes). */
export function unitPoints(kind: ShapeKind): Pt[] | null {
  switch (kind) {
    case 'triangle': return [[0, -0.5], [0.5, 0.5], [-0.5, 0.5]];
    case 'rightTriangle': return [[-0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]];
    case 'diamond': return [[0, -0.5], [0.5, 0], [0, 0.5], [-0.5, 0]];
    case 'parallelogram': return [[-0.3, -0.5], [0.5, -0.5], [0.3, 0.5], [-0.5, 0.5]];
    case 'trapezoid': return [[-0.25, -0.5], [0.25, -0.5], [0.5, 0.5], [-0.5, 0.5]];
    case 'pentagon': return regular(5);
    case 'hexagon': return regular(6);
    case 'octagon': return regular(8);
    case 'star4': return star(4, 0.4);
    case 'star5': return star(5, 0.5);
    case 'star6': return star(6, 0.6);
    case 'heart': return HEART;
    case 'arrow': return [[-0.5, -0.2], [0.1, -0.2], [0.1, -0.5], [0.5, 0], [0.1, 0.5], [0.1, 0.2], [-0.5, 0.2]];
    case 'doubleArrow': return [[-0.5, 0], [-0.1, -0.5], [-0.1, -0.2], [0.1, -0.2], [0.1, -0.5], [0.5, 0], [0.1, 0.5], [0.1, 0.2], [-0.1, 0.2], [-0.1, 0.5]];
    case 'chevron': return [[-0.5, -0.5], [0.5, 0], [-0.5, 0.5], [-0.25, 0.5], [0.25, 0], [-0.25, -0.5]];
    case 'plus': return PLUS;
    case 'cross': return CROSS;
    default: return null;
  }
}

/** Icon polygon for the library (0..100 viewBox). */
export function iconPoints(kind: ShapeKind): string | null {
  const p = unitPoints(kind);
  if (!p) return null;
  return p.map(([x, y]) => `${(50 + x * 84).toFixed(1)},${(50 + y * 84).toFixed(1)}`).join(' ');
}

function polyPath(pts: Pt[]): Path2D {
  const p = new Path2D();
  pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  p.closePath();
  return p;
}

function roundRectPath(w: number, h: number, r: number): Path2D {
  const p = new Path2D();
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const x0 = -w / 2, y0 = -h / 2, x1 = w / 2, y1 = h / 2;
  p.moveTo(x0 + r, y0);
  p.lineTo(x1 - r, y0); p.quadraticCurveTo(x1, y0, x1, y0 + r);
  p.lineTo(x1, y1 - r); p.quadraticCurveTo(x1, y1, x1 - r, y1);
  p.lineTo(x0 + r, y1); p.quadraticCurveTo(x0, y1, x0, y1 - r);
  p.lineTo(x0, y0 + r); p.quadraticCurveTo(x0, y0, x0 + r, y0);
  p.closePath();
  return p;
}

/** Bezier path from pen points (layer-local, centred on 0,0). */
export function penPath(points: PathPoint[], closed: boolean): Path2D {
  const p = new Path2D();
  if (points.length === 0) return p;
  p.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    p.bezierCurveTo(a.x + a.hx, a.y + a.hy, b.x - b.hx, b.y - b.hy, b.x, b.y);
  }
  if (closed && points.length > 2) {
    const a = points[points.length - 1], b = points[0];
    p.bezierCurveTo(a.x + a.hx, a.y + a.hy, b.x - b.hx, b.y - b.hy, b.x, b.y);
    p.closePath();
  }
  return p;
}

/** Path for a shape layer, centred on (0,0) with the given box size. */
export function shapePath(
  kind: ShapeKind, w: number, h: number, cornerRadius: number,
  points: PathPoint[], closed: boolean,
): Path2D {
  switch (kind) {
    case 'rect': { const p = new Path2D(); p.rect(-w / 2, -h / 2, w, h); return p; }
    case 'roundRect': return roundRectPath(w, h, cornerRadius || Math.min(w, h) * 0.2);
    case 'ellipse': { const p = new Path2D(); p.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU); return p; }
    case 'ring': {
      const p = new Path2D();
      p.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU);
      p.ellipse(0, 0, w / 4, h / 4, 0, 0, TAU, true); // opposite winding = hole
      return p;
    }
    case 'line': { const p = new Path2D(); p.moveTo(-w / 2, 0); p.lineTo(w / 2, 0); return p; }
    case 'path': return penPath(points, closed);
    default: {
      const u = unitPoints(kind);
      if (!u) { const p = new Path2D(); p.rect(-w / 2, -h / 2, w, h); return p; }
      return polyPath(u.map(([x, y]) => [x * w, y * h] as Pt));
    }
  }
}

export const SHAPE_KINDS: { kind: ShapeKind; label: string; labelAr: string }[] = [
  { kind: 'rect', label: 'Rectangle', labelAr: 'مستطيل' },
  { kind: 'roundRect', label: 'Rounded rect', labelAr: 'مستطيل مدور' },
  { kind: 'ellipse', label: 'Ellipse', labelAr: 'دائرة / بيضاوي' },
  { kind: 'ring', label: 'Ring', labelAr: 'حلقة' },
  { kind: 'triangle', label: 'Triangle', labelAr: 'مثلث' },
  { kind: 'rightTriangle', label: 'Right triangle', labelAr: 'مثلث قائم' },
  { kind: 'diamond', label: 'Diamond', labelAr: 'معين' },
  { kind: 'parallelogram', label: 'Parallelogram', labelAr: 'متوازي أضلاع' },
  { kind: 'trapezoid', label: 'Trapezoid', labelAr: 'شبه منحرف' },
  { kind: 'pentagon', label: 'Pentagon', labelAr: 'خماسي' },
  { kind: 'hexagon', label: 'Hexagon', labelAr: 'سداسي' },
  { kind: 'octagon', label: 'Octagon', labelAr: 'ثماني' },
  { kind: 'star4', label: '4-point star', labelAr: 'نجمة 4' },
  { kind: 'star5', label: '5-point star', labelAr: 'نجمة 5' },
  { kind: 'star6', label: '6-point star', labelAr: 'نجمة 6' },
  { kind: 'heart', label: 'Heart', labelAr: 'قلب' },
  { kind: 'arrow', label: 'Arrow', labelAr: 'سهم' },
  { kind: 'doubleArrow', label: 'Double arrow', labelAr: 'سهم مزدوج' },
  { kind: 'chevron', label: 'Chevron', labelAr: 'شيفرون' },
  { kind: 'plus', label: 'Plus', labelAr: 'علامة +' },
  { kind: 'cross', label: 'Cross', labelAr: 'علامة ×' },
  { kind: 'line', label: 'Line', labelAr: 'خط' },
];
