// LANTERN COAST GP — the fishhook circuit. A closed Catmull-Rom spline through
// the map control points is resampled into equal-length road segments; each
// segment carries its curvature (for the road bend and the centrifugal push),
// its elevation (the arch bridge rises, the tunnel dips), and its roadside
// dressing (palms, pines, the striped lighthouse, bridge arches, tunnel mouth).
// The same points feed the HUD minimap, so the track shape on screen is the
// track you actually drive.

import { LANDMARKS, ROAD, TRACK_POINTS } from './config.js';

export const SEGMENTS = 880;
export const MAP_SCALE = 25;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** A smooth bump centred at `c` (0..1 of the lap), `half` wide, `height` tall. */
function bump(frac, c, half, height) {
  const d = Math.abs(frac - c);
  if (d >= half) return 0;
  const t = 1 - d / half;
  return height * t * t * (3 - 2 * t);
}

function elevationAt(frac) {
  let y = 10 * Math.sin(frac * Math.PI * 6) + 6 * Math.sin(frac * Math.PI * 11 + 1.7);
  y += bump(frac, LANDMARKS.bridgeCenter, 0.055, 58); // the arch bridge rises over the bay
  y -= bump(frac, (LANDMARKS.tunnelStart + LANDMARKS.tunnelEnd) / 2, 0.055, 34); // the tunnel dips
  return y;
}

export function createTrack(random) {
  const pts = TRACK_POINTS.map(([x, z]) => [x * MAP_SCALE, z * MAP_SCALE]);
  const n = pts.length;

  // Dense samples along the closed spline, with cumulative arc length.
  const dense = [];
  let totalLen = 0;
  let prev = null;
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let k = 0; k < 40; k += 1) {
      const p = catmullRom(p0, p1, p2, p3, k / 40);
      if (prev) totalLen += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      dense.push({ x: p[0], z: p[1], len: totalLen });
      prev = p;
    }
  }

  // Resample into equal-length segments; heading change between neighbours is the curve.
  const segLen = totalLen / SEGMENTS;
  const segments = [];
  let di = 0;
  const headings = [];
  for (let s = 0; s < SEGMENTS; s += 1) {
    const target = s * segLen;
    while (di < dense.length - 1 && dense[di + 1].len < target) di += 1;
    const a = dense[di];
    const b = dense[Math.min(di + 1, dense.length - 1)];
    const span = Math.max(1e-6, b.len - a.len);
    const t = Math.min(1, Math.max(0, (target - a.len) / span));
    segments.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  for (let s = 0; s < SEGMENTS; s += 1) {
    const a = segments[s];
    const b = segments[(s + 1) % SEGMENTS];
    headings.push(Math.atan2(b.x - a.x, b.z - a.z));
  }
  for (let s = 0; s < SEGMENTS; s += 1) {
    const prevH = headings[(s - 1 + SEGMENTS) % SEGMENTS];
    const nextH = headings[(s + 1) % SEGMENTS];
    let d = nextH - prevH;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const frac = s / SEGMENTS;
    // The spline overshoots at the fishhook's tip (one 108 spike where the
    // loop closes); cap the curve so the road stays drivable and the
    // projection never kinks. The hook stays the tightest turn on the lap.
    segments[s].curve = Math.max(-8, Math.min(8, d * 100));
    segments[s].y = elevationAt(frac);
    segments[s].index = s;
    segments[s].sprites = [];
  }

  // Roadside dressing, seeded so every run plants the same trees.
  const r = random;
  for (let s = 0; s < SEGMENTS; s += 1) {
    const frac = s / SEGMENTS;
    const seg = segments[s];
    // Palms hug the coast (outside of the south straight), pines fill the hills.
    if (s % 3 === 0 && r() < 0.55) {
      const side = r() < 0.5 ? -1 : 1;
      const kind = frac < 0.35 || frac > 0.9 ? 'palm' : 'pine';
      seg.sprites.push({ kind, offset: side * (1.6 + r() * 2.2), scale: 0.8 + r() * 0.9 });
    }
    // The striped lighthouse stands beside the start straight — the landmark.
    if (Math.abs(frac - LANDMARKS.lighthouseAt) < 0.004) {
      seg.sprites.push({ kind: 'lighthouse', offset: -2.6, scale: 1.5 });
    }
    // Coastal cottages line the south straight (both ends of the lap).
    if (s % 34 === 0 && (frac < 0.3 || frac > 0.86) && r() < 0.7) {
      const side = r() < 0.5 ? -1 : 1;
      seg.sprites.push({ kind: 'house', offset: side * (2.4 + r() * 1.6), scale: 0.9 + r() * 0.5 });
    }
    // Lamp posts along the arch bridge so the crossing reads as a bridge.
    if (Math.abs(frac - LANDMARKS.bridgeCenter) < 0.05 && s % 7 === 0) {
      seg.sprites.push({ kind: 'lamp', offset: -1.35, scale: 1 });
      seg.sprites.push({ kind: 'lamp', offset: 1.35, scale: 1 });
    }
    // A mouth where the tunnel begins. (The bridge itself is read from its
    // deck: open water beside the road plus parapet walls — overhead arch
    // billboards turned into rainbow bands at close range, so they are gone.)
    if (Math.abs(frac - LANDMARKS.tunnelStart) < 0.003) {
      seg.sprites.push({ kind: 'tunnel', offset: 0, scale: 1 });
    }
    // Boost pads: glowing chevrons on the road, one per lap in three places.
    if (Math.abs(frac - 0.22) < 0.002 || Math.abs(frac - 0.52) < 0.002 || Math.abs(frac - 0.86) < 0.002) {
      seg.sprites.push({ kind: 'boostpad', offset: 0, scale: 1 });
    }
  }

  const trackLength = SEGMENTS * ROAD.segmentLength;

  // Minimap points, normalised to 0..1.
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of segments) {
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minZ = Math.min(minZ, s.z);
    maxZ = Math.max(maxZ, s.z);
  }
  const map = segments.map((s) => ({
    x: (s.x - minX) / (maxX - minX),
    y: (s.z - minZ) / (maxZ - minZ),
  }));

  function segmentAt(distance) {
    const d = ((distance % trackLength) + trackLength) % trackLength;
    return segments[Math.floor(d / ROAD.segmentLength) % SEGMENTS];
  }

  function fractionAt(distance) {
    const d = ((distance % trackLength) + trackLength) % trackLength;
    return d / trackLength;
  }

  return {
    segments,
    trackLength,
    map,
    segmentAt,
    fractionAt,
    /** True while the given distance is inside the tunnel section. */
    inTunnel(distance) {
      const f = fractionAt(distance);
      return f > LANDMARKS.tunnelStart && f < LANDMARKS.tunnelEnd;
    },
    /** True while the given distance is on the arch bridge. */
    onBridge(distance) {
      const f = fractionAt(distance);
      return Math.abs(f - LANDMARKS.bridgeCenter) < 0.055;
    },
  };
}
