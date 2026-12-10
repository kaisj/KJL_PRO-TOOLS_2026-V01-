export interface Point2D {
  x: number;
  y: number;
}

export interface PolylineVertex {
  id: number;
  x: number;
  y: number;
  z: number;
  dist: number;
  bulge?: number;
  segmentType?: 'Line' | 'Arc' | 'Spline' | string;
  radius?: number | null;
}

export interface SampledCurvePoint {
  x: number;
  y: number;
  z: number;
  dist: number;
}

export interface BulgeArcGeometry {
  cx: number;
  cy: number;
  radius: number;
  startAngle: number;
  sweepAngle: number;
  arcLength: number;
  signedArea: number;
  largeArcFlag: 0 | 1;
  svgSweepFlag: 0 | 1;
  midpoint: Point2D;
}

export interface CalepinageConfig {
  mode: 'fixed_step' | 'equal_division' | 'segment_midpoints';
  step: number;
  count: number;
  startOffset: number;
  endMargin: number;
  includeStart: boolean;
  includeEnd: boolean;
  alignTangent: boolean;
  angleOffsetDeg: number;
  lateralOffset: number;
  autoNumber: boolean;
  startNumber: number;
  padding: number;
  numberPrefix: string;
}

export interface CalepinageMarker {
  index: number;
  x: number;
  y: number;
  z: number;
  baseX: number;
  baseY: number;
  dist: number;
  tangentDeg: number;
  angleDeg: number;
  label: string;
}

export interface IntersectionResult {
  seg1: number;
  seg2: number;
  point: Point2D;
}

export function computeBulgeArcGeometry(
  p1: Point2D,
  p2: Point2D,
  bulge: number
): BulgeArcGeometry | null {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-7) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) return null;

  const theta = 4 * Math.atan(bulge);
  const radius = (chord * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
  const d = (chord * (1 - bulge * bulge)) / (4 * bulge);

  const ux = dx / chord;
  const uy = dy / chord;
  const nx = -uy;
  const ny = ux;

  const midChordX = (p1.x + p2.x) * 0.5;
  const midChordY = (p1.y + p2.y) * 0.5;
  const cx = midChordX + d * nx;
  const cy = midChordY + d * ny;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const arcLength = radius * Math.abs(theta);
  const signedArea = 0.5 * radius * radius * (theta - Math.sin(theta));
  const midAngle = startAngle + theta * 0.5;

  return {
    cx,
    cy,
    radius,
    startAngle,
    sweepAngle: theta,
    arcLength,
    signedArea,
    largeArcFlag: Math.abs(bulge) > 1 ? 1 : 0,
    svgSweepFlag: bulge > 0 ? 1 : 0,
    midpoint: {
      x: cx + radius * Math.cos(midAngle),
      y: cy + radius * Math.sin(midAngle),
    },
  };
}

export function sampleBulgeArcPoints(
  p1: { x: number; y: number; z?: number },
  p2: { x: number; y: number; z?: number },
  bulge: number,
  stepsPerRad = 8
): Array<{ x: number; y: number; z: number }> {
  const arc = computeBulgeArcGeometry(p1, p2, bulge);
  if (!arc) {
    return [
      { x: p1.x, y: p1.y, z: p1.z || 0 },
      { x: p2.x, y: p2.y, z: p2.z || 0 },
    ];
  }
  const steps = Math.max(8, Math.min(64, Math.ceil(Math.abs(arc.sweepAngle) * stepsPerRad)));
  const out: Array<{ x: number; y: number; z: number }> = [];
  const z1 = p1.z || 0;
  const z2 = p2.z || 0;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (i === 0) {
      out.push({ x: p1.x, y: p1.y, z: z1 });
    } else if (i === steps) {
      out.push({ x: p2.x, y: p2.y, z: z2 });
    } else {
      const ang = arc.startAngle + t * arc.sweepAngle;
      out.push({
        x: arc.cx + arc.radius * Math.cos(ang),
        y: arc.cy + arc.radius * Math.sin(ang),
        z: z1 + t * (z2 - z1),
      });
    }
  }
  return out;
}

export function recalculatePolylineMetrics(
  rawCoords: PolylineVertex[],
  isClosed: boolean
): {
  coords: PolylineVertex[];
  totalLength: number;
  totalArea: number;
} {
  if (!rawCoords || rawCoords.length === 0) {
    return { coords: [], totalLength: 0, totalArea: 0 };
  }

  let totalDist = 0;
  const updated: PolylineVertex[] = rawCoords.map((pt, i) => {
    const bulge = Number.isFinite(pt.bulge) ? Number(pt.bulge) : 0;
    const nextPt = i < rawCoords.length - 1 ? rawCoords[i + 1] : isClosed ? rawCoords[0] : null;
    const arc = nextPt ? computeBulgeArcGeometry(pt, nextPt, bulge) : null;

    const currentDist = totalDist;
    if (nextPt) {
      if (arc) {
        totalDist += arc.arcLength;
      } else {
        const dx = nextPt.x - pt.x;
        const dy = nextPt.y - pt.y;
        const dz = (nextPt.z || 0) - (pt.z || 0);
        totalDist += Math.hypot(dx, dy, dz);
      }
    }

    return {
      ...pt,
      id: i + 1,
      z: Number.isFinite(pt.z) ? Number(pt.z) : 0,
      bulge,
      dist: currentDist,
      segmentType: pt.segmentType === 'Spline' ? 'Spline' : arc ? 'Arc' : 'Line',
      radius: arc ? arc.radius : null,
    };
  });

  let totalArea = 0;
  if (isClosed && updated.length >= 2) {
    let polySigned = 0;
    let bulgeSigned = 0;
    for (let i = 0; i < updated.length; i++) {
      const curr = updated[i];
      const next = updated[(i + 1) % updated.length];
      polySigned += curr.x * next.y - next.x * curr.y;
      const arc = computeBulgeArcGeometry(curr, next, curr.bulge || 0);
      if (arc) {
        bulgeSigned += arc.signedArea;
      }
    }
    totalArea = Math.abs(polySigned * 0.5 + bulgeSigned);
  }

  return {
    coords: updated,
    totalLength: totalDist,
    totalArea,
  };
}

export function getPolylineBounds(
  coords: PolylineVertex[],
  isClosed: boolean,
  sampledPoints?: SampledCurvePoint[]
): { minX: number; maxX: number; minY: number; maxY: number } | null {
  const pts: Point2D[] = [];

  if (sampledPoints && sampledPoints.length > 1) {
    for (const sp of sampledPoints) {
      if (Number.isFinite(sp.x) && Number.isFinite(sp.y)) {
        pts.push({ x: sp.x, y: sp.y });
      }
    }
  }

  if (coords && coords.length > 0) {
    const segCount = isClosed && coords.length >= 2 ? coords.length : coords.length - 1;
    for (const c of coords) {
      if (Number.isFinite(c.x) && Number.isFinite(c.y)) {
        pts.push({ x: c.x, y: c.y });
      }
    }
    for (let i = 0; i < segCount; i++) {
      const p1 = coords[i];
      const p2 = coords[(i + 1) % coords.length];
      const bulge = p1?.bulge || 0;
      if (Math.abs(bulge) > 1e-7) {
        const arcSamples = sampleBulgeArcPoints(p1, p2, bulge, 10);
        for (const s of arcSamples) {
          pts.push({ x: s.x, y: s.y });
        }
      }
    }
  }

  if (pts.length === 0) return null;

  let minX = pts[0].x;
  let maxX = pts[0].x;
  let minY = pts[0].y;
  let maxY = pts[0].y;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

export function buildSvgPolylinePath(
  coords: PolylineVertex[],
  isClosed: boolean,
  sampledPoints?: SampledCurvePoint[],
  entityType?: string
): string {
  // If Spline or Polyline2d fit curve with sampledPoints, render smooth sampled path
  if (
    sampledPoints &&
    sampledPoints.length >= 2 &&
    (entityType === 'Spline' || (entityType === 'Polyline2d' && sampledPoints.length > coords.length * 2))
  ) {
    const parts = sampledPoints.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${-p.y}`);
    if (isClosed) parts.push('Z');
    return parts.join(' ');
  }

  const valid = (coords || []).filter((c) => c && Number.isFinite(c.x) && Number.isFinite(c.y));
  if (valid.length < 2) return '';

  const cmds: string[] = [`M ${valid[0].x} ${-valid[0].y}`];
  const segCount = isClosed && valid.length >= 2 ? valid.length : valid.length - 1;

  for (let i = 0; i < segCount; i++) {
    const p1 = valid[i];
    const p2 = valid[(i + 1) % valid.length];
    const bulge = p1.bulge || 0;
    const arc = computeBulgeArcGeometry(p1, p2, bulge);
    if (arc && Number.isFinite(arc.radius) && arc.radius < 1e7) {
      cmds.push(
        `A ${arc.radius} ${arc.radius} 0 ${arc.largeArcFlag} ${arc.svgSweepFlag} ${p2.x} ${-p2.y}`
      );
    } else {
      cmds.push(`L ${p2.x} ${-p2.y}`);
    }
  }

  if (isClosed) {
    cmds.push('Z');
  }
  return cmds.join(' ');
}

export function drawPolylineOnCanvas(
  ctx: CanvasRenderingContext2D,
  coords: PolylineVertex[],
  isClosed: boolean,
  worldToScreen: (wx: number, wy: number) => Point2D,
  sampledPoints?: SampledCurvePoint[],
  entityType?: string
) {
  if (
    sampledPoints &&
    sampledPoints.length >= 2 &&
    (entityType === 'Spline' || (entityType === 'Polyline2d' && sampledPoints.length > coords.length * 2))
  ) {
    ctx.beginPath();
    sampledPoints.forEach((p, idx) => {
      const s = worldToScreen(p.x, p.y);
      if (idx === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    if (isClosed) ctx.closePath();
    ctx.stroke();
    return;
  }

  if (coords.length < 2) return;
  ctx.beginPath();
  const first = worldToScreen(coords[0].x, coords[0].y);
  ctx.moveTo(first.x, first.y);

  const segCount = isClosed && coords.length >= 2 ? coords.length : coords.length - 1;
  for (let i = 0; i < segCount; i++) {
    const p1 = coords[i];
    const p2 = coords[(i + 1) % coords.length];
    const bulge = p1.bulge || 0;
    if (Math.abs(bulge) > 1e-7) {
      const arcPts = sampleBulgeArcPoints(p1, p2, bulge, 10);
      for (let k = 1; k < arcPts.length; k++) {
        const s = worldToScreen(arcPts[k].x, arcPts[k].y);
        ctx.lineTo(s.x, s.y);
      }
    } else {
      const s = worldToScreen(p2.x, p2.y);
      ctx.lineTo(s.x, s.y);
    }
  }

  if (isClosed) ctx.closePath();
  ctx.stroke();
}

const getLineIntersection = (p1: Point2D, p2: Point2D, p3: Point2D, p4: Point2D): Point2D | null => {
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-9) return null;
  const u = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const v = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
  if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
    const ix = p1.x + u * (p2.x - p1.x);
    const iy = p1.y + u * (p2.y - p1.y);
    const near = (pt: Point2D) => Math.hypot(pt.x - ix, pt.y - iy) < 1e-4;
    if ((near(p1) || near(p2)) && (near(p3) || near(p4))) {
      const share =
        Math.hypot(p1.x - p3.x, p1.y - p3.y) < 1e-4 ||
        Math.hypot(p1.x - p4.x, p1.y - p4.y) < 1e-4 ||
        Math.hypot(p2.x - p3.x, p2.y - p3.y) < 1e-4 ||
        Math.hypot(p2.x - p4.x, p2.y - p4.y) < 1e-4;
      if (share) return null;
    }
    return { x: ix, y: iy };
  }
  return null;
};

export function computeSelfIntersections(
  coords: PolylineVertex[],
  isClosed: boolean
): IntersectionResult[] {
  if (!coords || coords.length < 3) return [];
  const results: IntersectionResult[] = [];
  // Flatten curved segments into sub-segments linked to their original segment index
  const subSegments: Array<{ p1: Point2D; p2: Point2D; origSeg: number; subIndex: number }> = [];
  const segCount = isClosed && coords.length >= 2 ? coords.length : coords.length - 1;
  let subIdx = 0;

  for (let i = 0; i < segCount; i++) {
    const a = coords[i];
    const b = coords[(i + 1) % coords.length];
    if (!a || !b) continue;
    const bulge = a.bulge || 0;
    if (Math.abs(bulge) > 1e-7) {
      const pts = sampleBulgeArcPoints(a, b, bulge, 4);
      for (let k = 0; k < pts.length - 1; k++) {
        subSegments.push({ p1: pts[k], p2: pts[k + 1], origSeg: i, subIndex: subIdx++ });
      }
    } else {
      subSegments.push({ p1: a, p2: b, origSeg: i, subIndex: subIdx++ });
    }
  }

  for (let i = 0; i < subSegments.length; i++) {
    for (let j = i + 2; j < subSegments.length; j++) {
      if (isClosed && i === 0 && j === subSegments.length - 1) continue;
      if (subSegments[i].origSeg === subSegments[j].origSeg && Math.abs(i - j) <= 1) continue;
      const inter = getLineIntersection(
        subSegments[i].p1,
        subSegments[i].p2,
        subSegments[j].p1,
        subSegments[j].p2
      );
      if (inter) {
        results.push({
          seg1: subSegments[i].origSeg,
          seg2: subSegments[j].origSeg,
          point: inter,
        });
      }
    }
  }
  return results;
}

interface LinearCurvePiece {
  startDist: number;
  endDist: number;
  len: number;
  p1: { x: number; y: number; z: number };
  p2: { x: number; y: number; z: number };
  bulge: number;
}

function buildCurvePieces(
  coords: PolylineVertex[],
  isClosed: boolean,
  sampledPoints?: SampledCurvePoint[],
  entityType?: string
): { pieces: LinearCurvePiece[]; segmentMidDists: number[]; totalLength: number } {
  const pieces: LinearCurvePiece[] = [];
  const segmentMidDists: number[] = [];

  if (
    sampledPoints &&
    sampledPoints.length >= 2 &&
    (entityType === 'Spline' || (entityType === 'Polyline2d' && sampledPoints.length > coords.length * 2))
  ) {
    let accum = 0;
    for (let i = 0; i < sampledPoints.length - 1; i++) {
      const a = sampledPoints[i];
      const b = sampledPoints[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0));
      if (len > 1e-9) {
        pieces.push({ startDist: accum, endDist: accum + len, len, p1: a, p2: b, bulge: 0 });
        accum += len;
      }
    }
    return { pieces, segmentMidDists: [accum * 0.5], totalLength: accum };
  }

  if (!coords || coords.length < 2) {
    return { pieces: [], segmentMidDists: [], totalLength: 0 };
  }

  const segCount = isClosed && coords.length >= 2 ? coords.length : coords.length - 1;
  let accum = 0;

  for (let i = 0; i < segCount; i++) {
    const a = coords[i];
    const b = coords[(i + 1) % coords.length];
    const bulge = a.bulge || 0;
    const arc = computeBulgeArcGeometry(a, b, bulge);
    if (arc) {
      const len = arc.arcLength;
      if (len > 1e-9) {
        segmentMidDists.push(accum + len * 0.5);
        pieces.push({
          startDist: accum,
          endDist: accum + len,
          len,
          p1: { x: a.x, y: a.y, z: a.z || 0 },
          p2: { x: b.x, y: b.y, z: b.z || 0 },
          bulge,
        });
        accum += len;
      }
    } else {
      const len = Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0));
      if (len > 1e-9) {
        segmentMidDists.push(accum + len * 0.5);
        pieces.push({
          startDist: accum,
          endDist: accum + len,
          len,
          p1: { x: a.x, y: a.y, z: a.z || 0 },
          p2: { x: b.x, y: b.y, z: b.z || 0 },
          bulge: 0,
        });
        accum += len;
      }
    }
  }

  return { pieces, segmentMidDists, totalLength: accum };
}

function evaluatePieceAtDist(
  pieces: LinearCurvePiece[],
  dist: number
): { x: number; y: number; z: number; tangentRad: number } {
  const clamped = Math.max(0, Math.min(dist, pieces[pieces.length - 1].endDist));
  let piece = pieces[pieces.length - 1];
  for (const p of pieces) {
    if (clamped <= p.endDist + 1e-9) {
      piece = p;
      break;
    }
  }

  const localDist = Math.max(0, Math.min(piece.len, clamped - piece.startDist));
  const t = piece.len > 1e-9 ? localDist / piece.len : 0;
  const arc = computeBulgeArcGeometry(piece.p1, piece.p2, piece.bulge);

  if (arc) {
    const angle = arc.startAngle + t * arc.sweepAngle;
    const x = arc.cx + arc.radius * Math.cos(angle);
    const y = arc.cy + arc.radius * Math.sin(angle);
    const z = piece.p1.z + t * (piece.p2.z - piece.p1.z);
    // Tangent along arc in direction of increasing angle (sweep > 0 => +pi/2, sweep < 0 => -pi/2)
    const tangentRad = angle + (arc.sweepAngle >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    return { x, y, z, tangentRad };
  }

  const x = piece.p1.x + t * (piece.p2.x - piece.p1.x);
  const y = piece.p1.y + t * (piece.p2.y - piece.p1.y);
  const z = piece.p1.z + t * (piece.p2.z - piece.p1.z);
  const tangentRad = Math.atan2(piece.p2.y - piece.p1.y, piece.p2.x - piece.p1.x);
  return { x, y, z, tangentRad };
}

export function computeCalepinagePreview(
  coords: PolylineVertex[],
  isClosed: boolean,
  config: CalepinageConfig,
  sampledPoints?: SampledCurvePoint[],
  entityType?: string
): { totalLength: number; markers: CalepinageMarker[] } {
  const { pieces, segmentMidDists, totalLength } = buildCurvePieces(
    coords,
    isClosed,
    sampledPoints,
    entityType
  );
  if (pieces.length === 0 || totalLength <= 1e-7) {
    return { totalLength: 0, markers: [] };
  }

  const distances: number[] = [];
  const startOffset = Math.max(0, config.startOffset || 0);
  const endMargin = Math.max(0, config.endMargin || 0);
  const usableEnd = Math.max(0, totalLength - endMargin);

  if (config.mode === 'segment_midpoints') {
    if (segmentMidDists.length > 0 && entityType !== 'Spline') {
      distances.push(...segmentMidDists);
    } else {
      const n = Math.max(1, Math.min(500, Math.round(config.count || 1)));
      for (let i = 0; i < n; i++) {
        distances.push((totalLength * (i + 0.5)) / n);
      }
    }
  } else if (config.mode === 'equal_division') {
    const n = Math.max(1, Math.min(500, Math.round(config.count || 1)));
    if (config.includeStart && config.includeEnd) {
      if (n === 1) {
        distances.push(totalLength * 0.5);
      } else {
        for (let i = 0; i < n; i++) {
          distances.push((totalLength * i) / (n - 1));
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        distances.push((totalLength * (i + 0.5)) / n);
      }
    }
  } else {
    const step = config.step;
    if (Number.isFinite(step) && step > 1e-6) {
      let cursor = config.includeStart ? startOffset : startOffset + step;
      let guard = 0;
      while (cursor <= usableEnd + 1e-6 && guard < 1000) {
        distances.push(Math.min(cursor, totalLength));
        cursor += step;
        guard++;
      }
      if (config.includeEnd && usableEnd > startOffset + 1e-6) {
        if (distances.length === 0 || Math.abs(distances[distances.length - 1] - usableEnd) > 1e-4) {
          distances.push(usableEnd);
        }
      }
    }
  }

  const pad = Math.max(1, Math.min(6, Math.round(config.padding || 2)));
  const markers: CalepinageMarker[] = distances.map((d, idx) => {
    const evalPt = evaluatePieceAtDist(pieces, d);
    const nx = -Math.sin(evalPt.tangentRad);
    const ny = Math.cos(evalPt.tangentRad);
    const lat = config.lateralOffset || 0;
    const x = evalPt.x + nx * lat;
    const y = evalPt.y + ny * lat;
    const tangentDeg = (evalPt.tangentRad * 180) / Math.PI;
    const angleDeg = (config.alignTangent ? tangentDeg : 0) + (config.angleOffsetDeg || 0);
    const numStr = String((config.startNumber || 1) + idx).padStart(pad, '0');
    const label = config.autoNumber ? `${config.numberPrefix || ''}${numStr}` : '';

    return {
      index: idx + 1,
      x,
      y,
      z: evalPt.z,
      baseX: evalPt.x,
      baseY: evalPt.y,
      dist: d,
      tangentDeg,
      angleDeg,
      label,
    };
  });

  return { totalLength, markers };
}
