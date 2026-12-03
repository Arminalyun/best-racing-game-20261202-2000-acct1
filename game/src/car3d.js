// LANTERN COAST GP — the 3D cars.
//
// A hand-written WebGL2 renderer for the cars, and nothing else. The game
// itself stays Canvas 2D (sky, road, sprites, HUD); only the cars are 3D,
// because that is what the eye judges: a flat vector car reads as a cartoon
// no matter how much outline and gloss it gets.
//
// Architecture: each car is a procedural GT mesh — a body lofted from
// spline-interpolated cross-sections (never boxes), a glass canopy loft,
// a rear wing with endplates, a diffuser with fins, and four wheels (tire
// + alloy rim + brake disc + caliper). It is shaded PBR-style in GLSL:
// clearcoat metallic paint with flake sparkle, a Fresnel term, and
// reflections sampled from a procedural golden-hour environment (gradient
// sky + sun disc, generated in the shader — no textures, no network).
//
// The mesh is rendered once per (paint colour, brake state, dusk bucket,
// detail tier) into an offscreen WebGL2 canvas, copied to a 2D sprite, and
// cached. The 2D renderer then just drawImages the sprite with the same
// roll and position the old vector car had, so drift, brake flare, smoke,
// HUD and the screenshot staging are untouched. A sprite re-renders only
// when its cache key changes, so the race loop stays at 60 fps even on a
// software GL (SwiftShader) — the 3D work is amortised, not per-frame.
//
// Fallback: if this browser has no WebGL2, or a shader fails to compile,
// createCar3D() reports available:false and the renderer keeps its
// original 2D car drawing. The game never breaks for a missing GPU.

import { PALETTE } from './config.js';

const TAU = Math.PI * 2;

/** Parse '#rrggbb' into [r, g, b] in 0..1. */
function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function mix3(a, b, t) {
  const ca = hexRgb(a);
  const cb = hexRgb(b);
  return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
}

// ---------- tiny mat4 (column-major, WebGL convention) ----------

function mat4Perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4LookAt(eye, center, up) {
  let zx = eye[0] - center[0];
  let zy = eye[1] - center[1];
  let zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz);
  zx /= len; zy /= len; zz /= len;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz);
  xx /= len; xy /= len; xz /= len;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ]);
}

/** Model matrix: rotation about Y only (the car sits at the origin). */
function mat4RotateY(yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return new Float32Array([
    c, 0, -s, 0,
    0, 1, 0, 0,
    s, 0, c, 0,
    0, 0, 0, 1,
  ]);
}

/** Column-major 4x4 multiply (a * b). */
function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

/**
 * A projector from car-space points to sprite pixels, using the exact
 * camera the GL render uses — so 2D livery decals land on the right panel
 * of the 3D car. Returns a function p => { x, y } in sprite pixels.
 */
function makeProjector(width, height) {
  const aspect = width / height;
  const proj = mat4Perspective(CAM.fov, aspect, 0.1, 60);
  const view = mat4LookAt(CAM.eye, CAM.center, [0, 1, 0]);
  const mvp = mat4Multiply(proj, mat4Multiply(view, mat4RotateY(CAM.yaw)));
  return (p) => {
    const x = mvp[0] * p[0] + mvp[4] * p[1] + mvp[8] * p[2] + mvp[12];
    const y = mvp[1] * p[0] + mvp[5] * p[1] + mvp[9] * p[2] + mvp[13];
    const w = mvp[3] * p[0] + mvp[7] * p[1] + mvp[11] * p[2] + mvp[15];
    return {
      x: ((x / w) * 0.5 + 0.5) * width,
      y: (1 - ((y / w) * 0.5 + 0.5)) * height,
    };
  };
}

function normalize3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

// ---------- mesh building ----------

/** A vertex list with triangle indices; normals are computed from faces. */
function createMeshBuilder() {
  const pos = [];
  const idx = [];
  function vertex(x, y, z) {
    pos.push(x, y, z);
    return pos.length / 3 - 1;
  }
  function tri(a, b, c) {
    idx.push(a, b, c);
  }
  function quad(a, b, c, d) {
    tri(a, b, c);
    tri(a, c, d);
  }
  /** Smooth per-vertex normals: average the adjacent face normals, then
   * flip any that point into the part (toward `ref`, a point the part is
   * built around — the section centre for the loft, the box centre for a
   * box). This makes the shading robust to a winding mistake anywhere. */
  function finish(ref) {
    const nrm = new Float32Array(pos.length);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3;
      const b = idx[i + 1] * 3;
      const c = idx[i + 2] * 3;
      const ux = pos[b] - pos[a];
      const uy = pos[b + 1] - pos[a + 1];
      const uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a];
      const vy = pos[c + 1] - pos[a + 1];
      const vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      nrm[a] += nx; nrm[a + 1] += ny; nrm[a + 2] += nz;
      nrm[b] += nx; nrm[b + 1] += ny; nrm[b + 2] += nz;
      nrm[c] += nx; nrm[c + 1] += ny; nrm[c + 2] += nz;
    }
    for (let v = 0; v < pos.length; v += 3) {
      let nx = nrm[v];
      let ny = nrm[v + 1];
      let nz = nrm[v + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-9) {
        nx = 0; ny = 1; nz = 0;
      } else {
        nx /= len; ny /= len; nz /= len;
      }
      if (ref) {
        const dx = pos[v] - ref[0];
        const dy = pos[v + 1] - ref[1];
        const dz = pos[v + 2] - ref[2];
        if (nx * dx + ny * dy + nz * dz < 0) {
          nx = -nx; ny = -ny; nz = -nz;
        }
      }
      nrm[v] = nx; nrm[v + 1] = ny; nrm[v + 2] = nz;
    }
    return {
      positions: new Float32Array(pos),
      normals: nrm,
      indices: new Uint16Array(idx),
    };
  }
  return { vertex, tri, quad, finish };
}

/** Rotate a point by euler angles (radians), applied X then Y then Z. */
function rotPoint(p, rx, ry, rz) {
  let [x, y, z] = p;
  if (rx) {
    const c = Math.cos(rx);
    const s = Math.sin(rx);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (ry) {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (rz) {
    const c = Math.cos(rz);
    const s = Math.sin(rz);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x, y, z];
}

/** A box centred at (cx, cy, cz), optionally rotated. */
function addBox(b, cx, cy, cz, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const corners = [];
  for (const [px, py, pz] of [
    [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
    [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
  ]) {
    const [x, y, z] = rotPoint([px * sx / 2, py * sy / 2, pz * sz / 2], rx, ry, rz);
    corners.push(b.vertex(cx + x, cy + y, cz + z));
  }
  // Faces: -z, +z, -x, +x, -y, +y (winding fixed by finish()'s flip).
  b.quad(corners[0], corners[3], corners[2], corners[1]);
  b.quad(corners[4], corners[5], corners[6], corners[7]);
  b.quad(corners[0], corners[4], corners[7], corners[3]);
  b.quad(corners[1], corners[2], corners[6], corners[5]);
  b.quad(corners[0], corners[1], corners[5], corners[4]);
  b.quad(corners[3], corners[7], corners[6], corners[2]);
  return corners;
}

/** A cylinder along `axis` ('x' or 'z'), centred at (cx, cy, cz). */
function addCylinder(b, cx, cy, cz, radius, length, segments, axis, caps = true) {
  const ringA = [];
  const ringB = [];
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * TAU;
    const u = Math.cos(a) * radius;
    const v = Math.sin(a) * radius;
    if (axis === 'x') {
      ringA.push(b.vertex(cx - length / 2, cy + u, cz + v));
      ringB.push(b.vertex(cx + length / 2, cy + u, cz + v));
    } else {
      ringA.push(b.vertex(cx + u, cy + v, cz - length / 2));
      ringB.push(b.vertex(cx + u, cy + v, cz + length / 2));
    }
  }
  for (let i = 0; i < segments; i += 1) {
    const j = (i + 1) % segments;
    b.quad(ringA[i], ringB[i], ringB[j], ringA[j]);
  }
  if (caps) {
    const cA = axis === 'x' ? b.vertex(cx - length / 2, cy, cz) : b.vertex(cx, cy, cz - length / 2);
    const cB = axis === 'x' ? b.vertex(cx + length / 2, cy, cz) : b.vertex(cx, cy, cz + length / 2);
    for (let i = 0; i < segments; i += 1) {
      const j = (i + 1) % segments;
      b.tri(cA, ringA[j], ringA[i]);
      b.tri(cB, ringB[i], ringB[j]);
    }
  }
}

// ---------- the body loft ----------

// Stations along the car (z: front -2.3 .. rear +2.3; hw: half width;
// yb: floor; yt: shoulder height; crown: extra roof height at centre).
const BODY_STATIONS = [
  [-2.30, 0.55, 0.10, 0.30, 0.02],
  [-2.10, 0.72, 0.07, 0.36, 0.03],
  [-1.80, 0.85, 0.05, 0.42, 0.04],
  [-1.40, 0.90, 0.05, 0.47, 0.05],
  [-1.00, 0.92, 0.05, 0.52, 0.06],
  [-0.55, 0.94, 0.05, 0.60, 0.05],
  [-0.10, 0.93, 0.05, 0.66, 0.06],
  [0.40, 0.94, 0.05, 0.65, 0.06],
  [0.85, 0.96, 0.05, 0.60, 0.05],
  [1.30, 0.97, 0.06, 0.52, 0.04],
  [1.75, 0.96, 0.07, 0.49, 0.03],
  [2.15, 0.90, 0.08, 0.46, 0.02],
  [2.30, 0.84, 0.09, 0.45, 0.02],
];

// One cross-section, bottom-left -> up the left side -> over the roof ->
// down the right side -> bottom-right. fx scales with half width, fy with
// the shoulder height; the crown lifts only the roof centre.
const PROFILE = [
  [-0.86, 0.00],
  [-1.00, 0.18],
  [-1.00, 0.42],
  [-0.96, 0.72],
  [-0.78, 0.88],
  [-0.42, 1.00],
  [0.00, 1.00],
  [0.42, 1.00],
  [0.78, 0.88],
  [0.96, 0.72],
  [1.00, 0.42],
  [1.00, 0.18],
  [0.86, 0.00],
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** Upsample the stations `n` times with Catmull-Rom (smooth loft). */
function loftStations(stations, n) {
  const out = [];
  for (let i = 0; i < stations.length - 1; i += 1) {
    const p0 = stations[Math.max(0, i - 1)];
    const p1 = stations[i];
    const p2 = stations[i + 1];
    const p3 = stations[Math.min(stations.length - 1, i + 2)];
    for (let k = 0; k < n; k += 1) {
      const t = k / n;
      out.push([
        catmull(p0[0], p1[0], p2[0], p3[0], t),
        catmull(p0[1], p1[1], p2[1], p3[1], t),
        catmull(p0[2], p1[2], p2[2], p3[2], t),
        catmull(p0[3], p1[3], p2[3], p3[3], t),
        catmull(p0[4], p1[4], p2[4], p3[4], t),
      ]);
    }
  }
  out.push(stations[stations.length - 1].slice());
  return out;
}

function ringPoint(st, k) {
  const [fx, fy] = PROFILE[k];
  const x = fx * st[1];
  let y = st[2] + fy * (st[3] - st[2]);
  if (fy > 0.9) y += st[4] * Math.max(0, 1 - (fx / 0.45) ** 2);
  return [x, y];
}

/** The body as one lofted mesh: side skin, flat floor, capped nose/tail. */
function buildBody(detail) {
  const b = createMeshBuilder();
  const rings = loftStations(BODY_STATIONS, detail.stationUpsample);
  const ringVerts = [];
  for (const st of rings) {
    const row = [];
    for (let k = 0; k < PROFILE.length; k += 1) {
      const [x, y] = ringPoint(st, k);
      row.push(b.vertex(x, y, st[0]));
    }
    ringVerts.push(row);
  }
  for (let i = 0; i < rings.length - 1; i += 1) {
    for (let k = 0; k < PROFILE.length - 1; k += 1) {
      b.quad(ringVerts[i][k], ringVerts[i + 1][k], ringVerts[i + 1][k + 1], ringVerts[i][k + 1]);
    }
  }
  // Nose + tail caps: fans from each ring's centroid.
  for (const [row, flip] of [[0, false], [rings.length - 1, true]]) {
    let cx = 0;
    let cy = 0;
    for (let k = 0; k < PROFILE.length; k += 1) {
      const [x, y] = ringPoint(rings[row], k);
      cx += x; cy += y;
    }
    cx /= PROFILE.length;
    cy /= PROFILE.length;
    const c = b.vertex(cx, cy, rings[row][0]);
    for (let k = 0; k < PROFILE.length - 1; k += 1) {
      if (flip) b.tri(c, ringVerts[row][k + 1], ringVerts[row][k]);
      else b.tri(c, ringVerts[row][k], ringVerts[row][k + 1]);
    }
  }
  return b.finish([0, 0.35, 0]);
}

/** The flat underbody floor (dark trim, not paint — the old version lit
 * the car's underside bright orange). */
function buildFloor(detail) {
  const b = createMeshBuilder();
  const rings = loftStations(BODY_STATIONS, detail.stationUpsample);
  const ringVerts = [];
  for (const st of rings) {
    const [x0, y0] = ringPoint(st, 0);
    const [x1, y1] = ringPoint(st, PROFILE.length - 1);
    ringVerts.push([b.vertex(x0, y0, st[0]), b.vertex(x1, y1, st[0])]);
  }
  for (let i = 0; i < rings.length - 1; i += 1) {
    b.quad(ringVerts[i][0], ringVerts[i][1], ringVerts[i + 1][1], ringVerts[i + 1][0]);
  }
  return b.finish([0, -1, 0]);
}

/** The glass canopy: a second, narrower loft over the roof, sitting just
 * proud of the body so it reads as a dark glasshouse. */
function buildCanopy(detail) {
  const b = createMeshBuilder();
  const zs = [-0.55, -0.30, 0.0, 0.35, 0.65, 0.95];
  const stations = [];
  const all = loftStations(BODY_STATIONS, 8);
  for (const z of zs) {
    let best = all[0];
    let bestD = Infinity;
    for (const st of all) {
      const d = Math.abs(st[0] - z);
      if (d < bestD) { bestD = d; best = st; }
    }
    stations.push([z, best[1] * 0.84, best[3] * 0.52, best[3] + 0.015, best[4] * 0.9]);
  }
  const rings = loftStations(stations, detail.stationUpsample);
  const ringVerts = [];
  for (const st of rings) {
    const row = [];
    for (let k = 0; k < PROFILE.length; k += 1) {
      const [x, y] = ringPoint(st, k);
      row.push(b.vertex(x, y, st[0]));
    }
    ringVerts.push(row);
  }
  for (let i = 0; i < rings.length - 1; i += 1) {
    for (let k = 0; k < PROFILE.length - 1; k += 1) {
      b.quad(ringVerts[i][k], ringVerts[i + 1][k], ringVerts[i + 1][k + 1], ringVerts[i][k + 1]);
    }
  }
  // Rear cap only (the front is buried in the body): the rear window.
  const row = rings.length - 1;
  let cx = 0;
  let cy = 0;
  for (let k = 0; k < PROFILE.length; k += 1) {
    const [x, y] = ringPoint(rings[row], k);
    cx += x; cy += y;
  }
  const c = b.vertex(cx / PROFILE.length, cy / PROFILE.length, rings[row][0]);
  for (let k = 0; k < PROFILE.length - 1; k += 1) {
    b.tri(c, ringVerts[row][k + 1], ringVerts[row][k]);
  }
  return b.finish([0, 0.55, 0.2]);
}

function buildWheel(detail, cx, cy, cz, radius) {
  // Returns one builder holding tire + rim + disc (+ spokes + caliper on
  // the hero tier), all in one part so the wheel is a single draw.
  const b = createMeshBuilder();
  const segs = detail.wheelSegs;
  // Tire: cylinder along X, radius `radius`, width 0.30.
  const ringA = [];
  const ringB = [];
  for (let i = 0; i < segs; i += 1) {
    const a = (i / segs) * TAU;
    const u = Math.cos(a) * radius;
    const v = Math.sin(a) * radius;
    ringA.push(b.vertex(cx - 0.15, cy + u, cz + v));
    ringB.push(b.vertex(cx + 0.15, cy + u, cz + v));
  }
  for (let i = 0; i < segs; i += 1) {
    const j = (i + 1) % segs;
    b.quad(ringA[i], ringB[i], ringB[j], ringA[j]);
  }
  // Sidewalls: flat rings from the tire edge to the rim radius.
  for (const [ring, ox] of [[ringA, -0.15], [ringB, 0.15]]) {
    const inner = [];
    for (let i = 0; i < segs; i += 1) {
      const a = (i / segs) * TAU;
      inner.push(b.vertex(cx + ox, cy + Math.cos(a) * radius * 0.625, cz + Math.sin(a) * radius * 0.625));
    }
    for (let i = 0; i < segs; i += 1) {
      const j = (i + 1) % segs;
      if (ox < 0) b.quad(ring[i], inner[i], inner[j], ring[j]);
      else b.quad(ring[i], ring[j], inner[j], inner[i]);
    }
  }
  return b;
}

function buildRim(detail, cx, cy, cz, radius) {
  const b = createMeshBuilder();
  const segs = detail.wheelSegs;
  // Rim barrel + face disc, slightly proud of the sidewalls. 0.66 (was
  // 0.61): more alloy shows from the chase view, so the wheel reads as a
  // wheel instead of a black disc.
  addCylinder(b, cx, cy, cz, radius * 0.66, 0.32, segs, 'x', false);
  // Brake disc behind the rim face.
  addCylinder(b, cx, cy, cz, radius * 0.47, 0.05, Math.max(10, segs / 2), 'x', true);
  return b;
}

function buildSpokes(detail, cx, cy, cz, side, radius) {
  const b = createMeshBuilder();
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * TAU + 0.3;
    const mx = cx + side * 0.165;
    const my = cy + Math.cos(a) * radius * 0.30;
    const mz = cz + Math.sin(a) * radius * 0.30;
    addBox(b, mx, my, mz, 0.03, radius * 0.69, 0.085, a, 0, 0);
  }
  // Hub.
  addCylinder(b, cx + side * 0.17, cy, cz, 0.05, 0.04, 10, 'x', true);
  return b;
}

/** A flat grey annulus on the wheel's outer face (side = +1 right, -1 left).
 * From the chase camera the tires are otherwise a black band flush with
 * the body; the ring reads as the sidewall and frames the bright rim
 * inside it. Returns the builder (finish at the call site, like the
 * other wheel parts). */
function buildSidewallRing(detail, cx, cy, cz, side, radius) {
  const b = createMeshBuilder();
  const segs = detail.wheelSegs;
  const ox = cx + side * 0.154; // 4 mm proud of the tire face: no z-fight
  const inner = [];
  const outer = [];
  for (let i = 0; i < segs; i += 1) {
    const a = (i / segs) * TAU;
    inner.push(b.vertex(ox, cy + Math.cos(a) * radius * 0.60, cz + Math.sin(a) * radius * 0.60));
    outer.push(b.vertex(ox, cy + Math.cos(a) * radius * 0.93, cz + Math.sin(a) * radius * 0.93));
  }
  for (let i = 0; i < segs; i += 1) {
    const j = (i + 1) % segs;
    b.quad(outer[i], inner[i], inner[j], outer[j]);
  }
  return b;
}

/** All the car's parts, grouped by material, for one detail tier. */
function buildCarParts(detail) {
  const parts = [];
  const body = buildBody(detail);
  parts.push({ mesh: body, material: 'paint' });
  const floor = buildFloor(detail);
  parts.push({ mesh: floor, material: 'trim' });
  const canopy = buildCanopy(detail);
  parts.push({ mesh: canopy, material: 'glass' });

  // Wheels: the track is WIDE (rear outer face 1.09 vs body 0.96) so the
  // rear tires poke out past the fenders and read as tires from the chase
  // camera instead of hiding behind the body. Front pair smaller and
  // tucked in (their tops must stay below the roofline or they poke over
  // it in the chase view); rear pair wider.
  const wheelDefs = [
    { z: -1.45, x: 0.86, r: 0.30, y: 0.30 },
    { z: 1.35, x: 0.94, r: 0.32, y: 0.32 },
  ];
  for (const wd of wheelDefs) {
    for (const sgn of [-1, 1]) {
      const wx = sgn * wd.x;
      const tire = buildWheel(detail, wx, wd.y, wd.z, wd.r);
      parts.push({ mesh: tire.finish([wx, wd.y, wd.z]), material: 'tire' });
      const ring = buildSidewallRing(detail, wx, wd.y, wd.z, sgn, wd.r);
      parts.push({ mesh: ring.finish([wx, wd.y, wd.z]), material: 'sidewall' });
      const rim = buildRim(detail, wx, wd.y, wd.z, wd.r);
      parts.push({ mesh: rim.finish([wx, wd.y, wd.z]), material: 'rim' });
      if (detail.spokes) {
        const side = wx > 0 ? 1 : -1;
        const spokes = buildSpokes(detail, wx, wd.y, wd.z, side, wd.r);
        parts.push({ mesh: spokes.finish([wx, wd.y, wd.z]), material: 'rim' });
        // Caliper: a red block behind the spokes, top of the disc.
        const cal = createMeshBuilder();
        addBox(cal, wx + side * 0.10, wd.y + wd.r * 0.375, wd.z, 0.10, 0.16, 0.10, 0, 0, 0.3);
        parts.push({ mesh: cal.finish([wx, wd.y, wd.z]), material: 'caliper' });
      }
    }
  }

  // Rear wing in dark carbon (a pale wing floated against the sky; carbon
  // reads as attached aero). Supports reach the deck so nothing hovers.
  const wingTrim = createMeshBuilder();
  addBox(wingTrim, 0, 0.70, 1.98, 1.72, 0.035, 0.45, -0.14, 0, 0); // wing plane
  addBox(wingTrim, -0.87, 0.64, 1.98, 0.03, 0.24, 0.42, 0, 0, 0); // endplates
  addBox(wingTrim, 0.87, 0.64, 1.98, 0.03, 0.24, 0.42, 0, 0, 0);
  addBox(wingTrim, -0.35, 0.56, 1.96, 0.09, 0.24, 0.10, 0, 0, 0); // supports
  addBox(wingTrim, 0.35, 0.56, 1.96, 0.09, 0.24, 0.10, 0, 0, 0);
  parts.push({ mesh: wingTrim.finish([0, 0.64, 1.98]), material: 'trim' });

  const trim = createMeshBuilder();
  addBox(trim, 0, 0.07, 2.05, 1.50, 0.05, 0.50, 0, 0, 0); // diffuser plate
  for (let i = -2; i <= 2; i += 1) {
    addBox(trim, i * 0.28, 0.12, 2.08, 0.025, 0.14, 0.45, 0, 0, 0); // fins
  }
  addBox(trim, -0.95, 0.06, 0.0, 0.06, 0.10, 3.40, 0, 0, 0); // side skirts
  addBox(trim, 0.95, 0.06, 0.0, 0.06, 0.10, 3.40, 0, 0, 0);
  addBox(trim, 0, 0.04, -2.15, 1.70, 0.04, 0.35, 0, 0, 0); // splitter
  parts.push({ mesh: trim.finish([0, 0.1, 0]), material: 'trim' });

  const exhaust = createMeshBuilder();
  addCylinder(exhaust, -0.28, 0.17, 2.28, 0.05, 0.14, 10, 'z', true);
  addCylinder(exhaust, 0.28, 0.17, 2.28, 0.05, 0.14, 10, 'z', true);
  parts.push({ mesh: exhaust.finish([0, 0.17, 2.28]), material: 'exhaust' });

  const lights = createMeshBuilder();
  addBox(lights, 0, 0.44, 2.31, 1.50, 0.09, 0.05, 0, 0, 0); // tail bar
  parts.push({ mesh: lights.finish([0, 0.44, 2.31]), material: 'taillight' });
  const head = createMeshBuilder();
  addBox(head, -0.52, 0.38, -2.18, 0.34, 0.05, 0.04, 0, 0, 0);
  addBox(head, 0.52, 0.38, -2.18, 0.34, 0.05, 0.04, 0, 0, 0);
  parts.push({ mesh: head.finish([0, 0.38, -2.18]), material: 'headlight' });

  // Rear valance: a dark panel-gap line under the tail bar so the tail
  // face reads as separate panels, not one smooth blob.
  const valance = createMeshBuilder();
  addBox(valance, 0, 0.28, 2.315, 1.60, 0.12, 0.04, 0, 0, 0);
  parts.push({ mesh: valance.finish([0, 0.28, 2.315]), material: 'trim' });

  const mirrors = createMeshBuilder();
  for (const s of [-1, 1]) {
    addBox(mirrors, s * 0.96, 0.52, -0.35, 0.12, 0.02, 0.02, 0, 0, 0);
    addBox(mirrors, s * 0.99, 0.54, -0.35, 0.05, 0.10, 0.14, 0, 0, 0);
  }
  parts.push({ mesh: mirrors.finish([0, 0.53, -0.35]), material: 'paint' });

  let triangles = 0;
  for (const p of parts) triangles += p.mesh.indices.length / 3;
  return { parts, triangles };
}

// ---------- shaders ----------

const VERT_SRC = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
out vec3 vNormal;
out vec3 vWorld;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vNormal = mat3(uModel) * aNormal;
  gl_Position = uProj * uView * w;
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorld;
uniform vec3 uCamPos;
uniform vec3 uBase;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyTop;
uniform vec3 uSkyHor;
uniform vec3 uGround;
uniform vec3 uFillDir;
uniform vec3 uFillCol;
uniform float uMetal;
uniform float uRough;
uniform float uAlpha;
uniform float uEnvScale;
uniform vec3 uEmissive;
out vec4 frag;
float hash13(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
vec3 envCol(vec3 r) {
  vec3 col = mix(uGround, uSkyHor, smoothstep(-0.5, 0.02, r.y));
  col = mix(col, uSkyTop, smoothstep(0.02, 0.65, r.y));
  float s = max(dot(r, uSunDir), 0.0);
  col += uSunCol * (pow(s, 600.0) * 1.6 + pow(s, 24.0) * 0.3);
  return col;
}
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  if (!gl_FrontFacing) N = -N;
  vec3 R = reflect(-V, N);
  vec3 env = envCol(R);
  float ndl = max(dot(N, uSunDir), 0.0);
  float ndlFill = max(dot(N, uFillDir), 0.0);
  vec3 amb = mix(uGround, uSkyHor, N.y * 0.5 + 0.5);
  vec3 F0 = mix(vec3(0.04), uBase, uMetal);
  float ndv = max(dot(N, V), 0.0);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0);
  float flake = step(0.9965, hash13(floor(vWorld * 260.0))) * 0.55 * uMetal;
  vec3 diffuse = uBase * (ndl * uSunCol * 1.1 + ndlFill * uFillCol * 0.5 + amb * 0.6) * (1.0 - uMetal);
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), mix(10.0, 260.0, 1.0 - uRough));
  vec3 color = diffuse + env * (F * 0.45 + 0.02) * uEnvScale + uSunCol * spec * (0.15 + 0.6 * uMetal) + uBase * flake;
  color += uEmissive;
  color = clamp(color, 0.0, 8.0);
  color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
  color = pow(color, vec3(1.0 / 2.2));
  frag = vec4(color, uAlpha);
}`;

/**
 * Livery decals, drawn in 2D onto the rendered sprite at projected 3D
 * anchors — all original, fictional sponsors only, no real brands:
 * - the car/driver name across the rear wing (white on dark carbon),
 * - "SUNSET OIL" on the glass roof (white on dark glass),
 * - a white number roundel on the tail valance,
 * - a checkered strip along the bottom of the bumper.
 * Sized from the projected anchors, so the decals stay readable at
 * screenshot scale on both the hero and far tiers.
 */
function drawDecals(sctx, width, height, number, name) {
  const project = makeProjector(width, height);
  sctx.save();
  sctx.textAlign = 'center';
  sctx.textBaseline = 'middle';
  const outline = (text, x, y) => {
    sctx.strokeText(text, x, y);
    sctx.fillText(text, x, y);
  };

  // Rear wing: the name. The wing is seen nearly edge-on from the chase
  // camera, so its projected height caps the font, not its width.
  const wl = project([-0.86, 0.70, 1.98]);
  const wr = project([0.86, 0.70, 1.98]);
  const wc = project([0, 0.70, 1.98]);
  const wf = project([0, 0.669, 1.755]);
  const wb = project([0, 0.731, 2.205]);
  const wingW = Math.abs(wr.x - wl.x);
  const wingH = Math.abs(wb.y - wf.y);
  const namePx = Math.max(13, Math.min(40, wingW * 0.15, wingH * 0.85));
  sctx.font = `900 italic ${namePx}px "Arial Black", Arial, sans-serif`;
  sctx.lineWidth = Math.max(2, namePx * 0.14);
  sctx.strokeStyle = 'rgba(12,10,24,0.9)';
  sctx.fillStyle = '#fff6e0';
  outline(name, wc.x, wc.y);

  // Roof: the series sponsor on the dark glass canopy.
  const rl = project([-0.62, 0.72, 0.1]);
  const rr = project([0.62, 0.72, 0.1]);
  const rc = project([0, 0.72, 0.1]);
  const roofW = Math.abs(rr.x - rl.x);
  if (roofW > 90) {
    const spPx = Math.max(11, Math.min(24, roofW * 0.075));
    sctx.font = `900 italic ${spPx}px "Arial Black", Arial, sans-serif`;
    sctx.lineWidth = Math.max(2, spPx * 0.16);
    outline('SUNSET OIL', rc.x, rc.y);
  }

  // Tail: white number roundel on the dark valance, under the light bar.
  const tc = project([0, 0.27, 2.325]);
  const te = project([0.13, 0.27, 2.325]);
  const rad = Math.max(10, Math.abs(te.x - tc.x));
  sctx.beginPath();
  sctx.arc(tc.x, tc.y, rad, 0, Math.PI * 2);
  sctx.fillStyle = '#fff6e0';
  sctx.fill();
  sctx.lineWidth = Math.max(2, rad * 0.12);
  sctx.strokeStyle = '#191938';
  sctx.stroke();
  sctx.font = `900 italic ${rad * 1.05}px "Arial Black", Arial, sans-serif`;
  sctx.fillStyle = '#191938';
  sctx.fillText(number, tc.x, tc.y + rad * 0.04);

  // Bumper: checkered strip under the roundel, following the tail's
  // projected bottom edge (nearly horizontal from the rear view).
  const c0 = project([-0.68, 0.115, 2.325]);
  const c1 = project([0.68, 0.115, 2.325]);
  const n = 12;
  const sq = (c1.x - c0.x) / n;
  const sqH = Math.max(4, sq * 0.7);
  for (let i = 0; i < n; i += 1) {
    const x = c0.x + i * sq;
    const y = c0.y + ((c1.y - c0.y) * i) / n;
    sctx.fillStyle = i % 2 === 0 ? '#14141f' : '#fff6e0';
    sctx.fillRect(x, y - sqH / 2, sq + 0.5, sqH);
  }
  sctx.restore();
}

// ---------- the renderer ----------

const HERO = { stationUpsample: 3, wheelSegs: 20, spokes: true, width: 768, height: 400 };
const FAR = { stationUpsample: 2, wheelSegs: 12, spokes: false, width: 384, height: 200 };

// Rear three-quarter chase camera: the car fills the frame, the right
// flank and the rear wing read, the road ahead stays visible past it.
const CAM = {
  eye: [0.92, 1.05, 4.85],
  center: [0, 0.33, 0.10],
  fov: (32 * Math.PI) / 180,
  yaw: 0,
};

const MATERIALS = {
  paint: { metal: 0.55, rough: 0.38, alpha: 1, env: 1.0, emissive: [0, 0, 0] },
  glass: { base: [0.02, 0.03, 0.06], metal: 0.3, rough: 0.05, alpha: 0.97, env: 0.25, emissive: [0, 0, 0] },
  tire: { base: [0.03, 0.03, 0.04], metal: 0.0, rough: 0.95, alpha: 1, env: 0.3, emissive: [0, 0, 0] },
  // Sidewall ring: a grey annulus on the wheel's outer face, so the tire
  // reads as a tire (not a black hole) and frames the bright rim.
  sidewall: { base: [0.20, 0.20, 0.22], metal: 0.0, rough: 0.85, alpha: 1, env: 0.6, emissive: [0, 0, 0] },
  rim: { base: [0.62, 0.64, 0.68], metal: 1.0, rough: 0.35, alpha: 1, env: 0.5, emissive: [0, 0, 0] },
  caliper: { base: [0.85, 0.12, 0.10], metal: 0.3, rough: 0.45, alpha: 1, env: 0.8, emissive: [0, 0, 0] },
  trim: { base: [0.06, 0.06, 0.09], metal: 0.1, rough: 0.85, alpha: 1, env: 0.4, emissive: [0, 0, 0] },
  exhaust: { base: [0.35, 0.37, 0.40], metal: 1.0, rough: 0.35, alpha: 1, env: 0.6, emissive: [0, 0, 0] },
  taillight: { base: [0.35, 0.03, 0.02], metal: 0.1, rough: 0.25, alpha: 1, env: 0.5, emissive: [0.40, 0.05, 0.03] },
  headlight: { base: [0.90, 0.85, 0.70], metal: 0.2, rough: 0.2, alpha: 1, env: 0.5, emissive: [0.55, 0.50, 0.38] },
};

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`car3d shader compile failed: ${log}`);
  }
  return sh;
}

/** Golden-hour environment colours for a dusk factor t (0 = golden hour, 1 = dusk). */
function envFor(t) {
  return {
    skyTop: mix3(PALETTE.skyTopDay, PALETTE.skyTopDusk, t),
    skyHor: mix3(PALETTE.skyMidDay, PALETTE.skyLowDusk, t),
    ground: mix3('#5a3a4a', '#10101e', t),
    sunCol: mix3('#ffd98a', '#ffb47a', t),
  };
}

export function createCar3D() {
  const stats = { available: false, triangles: 0, renders: 0, cacheSize: 0 };
  let gl = null;
  let program = null;
  let buffers = null; // per tier: { hero: [...parts], far: [...] }
  let uni = null;
  try {
    const canvas = document.createElement('canvas');
    gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      depth: true,
      stencil: false,
    });
    if (!gl) return { ...apiFallback(stats) };
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`car3d link failed: ${gl.getProgramInfoLog(program)}`);
    }
    gl.useProgram(program);
    uni = {};
    for (const name of [
      'uModel', 'uView', 'uProj', 'uCamPos', 'uBase', 'uSunDir', 'uSunCol',
      'uSkyTop', 'uSkyHor', 'uGround', 'uFillDir', 'uFillCol',
      'uMetal', 'uRough', 'uAlpha', 'uEnvScale', 'uEmissive',
    ]) {
      uni[name] = gl.getUniformLocation(program, name);
    }
    buffers = {};
    for (const [tier, detail] of [['hero', HERO], ['far', FAR]]) {
      const built = buildCarParts(detail);
      stats.triangles += built.triangles;
      buffers[tier] = built.parts.map((part) => {
        const vbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        const interleaved = new Float32Array(part.mesh.positions.length + part.mesh.normals.length);
        for (let i = 0; i < part.mesh.positions.length; i += 3) {
          interleaved[i * 2] = part.mesh.positions[i];
          interleaved[i * 2 + 1] = part.mesh.positions[i + 1];
          interleaved[i * 2 + 2] = part.mesh.positions[i + 2];
          interleaved[i * 2 + 3] = part.mesh.normals[i];
          interleaved[i * 2 + 4] = part.mesh.normals[i + 1];
          interleaved[i * 2 + 5] = part.mesh.normals[i + 2];
        }
        gl.bufferData(gl.ARRAY_BUFFER, interleaved, gl.STATIC_DRAW);
        const ibo = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.mesh.indices, gl.STATIC_DRAW);
        return {
          vbo,
          ibo,
          count: part.mesh.indices.length,
          material: part.material,
        };
      });
    }
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    stats.available = true;
  } catch (err) {
    // Any GL failure at all: the 2D car stays. Never throw out of the
    // constructor — a broken renderer must not take the game down.
    if (typeof console !== 'undefined' && console.warn) console.warn('[car3d] unavailable:', err && err.message);
    return { ...apiFallback(stats) };
  }

  const glCanvas = gl.canvas;
  const cache = new Map();
  const MAX_CACHE = 16;

  /** Render one sprite (paint colour, brake state, dusk bucket, tier,
   * livery). `livery` is { number, name } or null (ghost cars stay plain). */
  function renderSprite(color, brake, envT, tier, livery) {
    const detail = tier === 'hero' ? HERO : FAR;
    const env = envFor(envT);
    glCanvas.width = detail.width;
    glCanvas.height = detail.height;
    gl.viewport(0, 0, detail.width, detail.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    const aspect = detail.width / detail.height;
    gl.uniformMatrix4fv(uni.uProj, false, mat4Perspective(CAM.fov, aspect, 0.1, 60));
    gl.uniformMatrix4fv(uni.uView, false, mat4LookAt(CAM.eye, CAM.center, [0, 1, 0]));
    gl.uniformMatrix4fv(uni.uModel, false, mat4RotateY(CAM.yaw));
    gl.uniform3fv(uni.uCamPos, CAM.eye);
    gl.uniform3fv(uni.uSunDir, normalize3([0.42, 0.32, -0.85]));
    gl.uniform3fv(uni.uSunCol, env.sunCol);
    gl.uniform3fv(uni.uSkyTop, env.skyTop);
    gl.uniform3fv(uni.uSkyHor, env.skyHor);
    gl.uniform3fv(uni.uGround, env.ground);
    gl.uniform3fv(uni.uFillDir, normalize3([-0.3, 0.4, 0.88]));
    gl.uniform3fv(uni.uFillCol, [0.55, 0.35, 0.22]);
    const paint = hexRgb(color);
    // Opaque parts first, glass last (it blends over the body).
    const parts = buffers[tier].slice().sort((a, b) => (a.material === 'glass') - (b.material === 'glass'));
    for (const part of parts) {
      const mat = MATERIALS[part.material];
      const base = part.material === 'paint' ? paint : mat.base;
      let emissive = mat.emissive;
      if (part.material === 'taillight' && brake) emissive = [3.0, 0.25, 0.12];
      gl.uniform3fv(uni.uBase, base);
      gl.uniform1f(uni.uMetal, mat.metal);
      gl.uniform1f(uni.uRough, mat.rough);
      gl.uniform1f(uni.uAlpha, mat.alpha);
      gl.uniform1f(uni.uEnvScale, mat.env);
      gl.uniform3fv(uni.uEmissive, emissive);
      gl.bindBuffer(gl.ARRAY_BUFFER, part.vbo);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.enableVertexAttribArray(1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.ibo);
      if (part.material === 'glass') {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
      } else {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      }
      gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    stats.renders += 1;

    // Copy to a 2D canvas so the GL canvas can be reused for the next
    // sprite, and measure the tight bounding box of the car.
    const sprite = document.createElement('canvas');
    sprite.width = detail.width;
    sprite.height = detail.height;
    const sctx = sprite.getContext('2d');
    sctx.drawImage(glCanvas, 0, 0);
    let x0 = detail.width;
    let y0 = detail.height;
    let x1 = -1;
    let y1 = -1;
    const img = sctx.getImageData(0, 0, detail.width, detail.height).data;
    for (let y = 0; y < detail.height; y += 2) {
      for (let x = 0; x < detail.width; x += 2) {
        if (img[(y * detail.width + x) * 4 + 3] > 12) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) {
      // Nothing rendered (should not happen): an empty sprite.
      x0 = 0; y0 = 0; x1 = detail.width - 1; y1 = detail.height - 1;
    }
    // Livery decals, baked into the sprite: drawn AFTER the bounding box
    // is measured, so the decals never change the car's on-screen size.
    if (livery && livery.number) {
      drawDecals(sctx, detail.width, detail.height, livery.number, livery.name || 'LANTERN GP');
    }
    return { canvas: sprite, bbox: { x0, y0, x1: x1 + 1, y1: y1 + 1 } };
  }

  function spriteFor(color, brake, envT, tier, livery) {
    const bucket = Math.max(0, Math.min(5, Math.round(envT * 5)));
    const liv = livery && livery.number ? `${livery.number}|${livery.name || ''}` : 'plain';
    const key = `${color}|${liv}|${brake ? 1 : 0}|${bucket}|${tier}`;
    let entry = cache.get(key);
    if (entry) {
      cache.delete(key);
      cache.set(key, entry);
      return entry;
    }
    entry = renderSprite(color, brake, bucket / 5, tier, livery);
    cache.set(key, entry);
    while (cache.size > MAX_CACHE) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
    stats.cacheSize = cache.size;
    return entry;
  }

  /**
   * Draw the car on a 2D context. (x, y) is the same anchor the old vector
   * car used. `w` is the car's on-screen WIDTH (the sprite is scaled so its
   * bounding box is exactly w wide); the ground contact sits ~0.26*w below
   * y, centred on x. `opts` has color, brake, boosting, ghost, roll, envT,
   * and the livery (number, name) — ghost cars get no livery.
   * Returns false if anything went wrong (the caller falls back to the
   * 2D car).
   */
  function draw(ctx, x, y, w, opts) {
    try {
      const tier = w >= 280 ? 'hero' : 'far';
      const livery = opts.ghost ? null : { number: opts.number, name: opts.name };
      const spr = spriteFor(opts.color, !!opts.brake, opts.envT ?? 0.3, tier, livery);
      // Scale so the car's bounding box — not the sprite canvas — is w
      // wide; that is what makes the car the same size on screen as the
      // old vector car whatever the camera framing is.
      const s = w / (spr.bbox.x1 - spr.bbox.x0);
      const cx = ((spr.bbox.x0 + spr.bbox.x1) / 2) * s;
      const bottom = spr.bbox.y1 * s;
      ctx.save();
      ctx.translate(x, y);
      if (opts.roll) ctx.rotate(opts.roll);
      if (opts.ghost) ctx.globalAlpha = 0.45;
      ctx.drawImage(spr.canvas, -cx, 0.26 * w - bottom, spr.canvas.width * s, spr.canvas.height * s);
      ctx.restore();
      return true;
    } catch (err) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[car3d] draw failed:', err && err.message);
      return false;
    }
  }

  function apiFallback(st) {
    return {
      available: false,
      stats: st,
      draw() {
        return false;
      },
      sprite() {
        return null;
      },
    };
  }

  return {
    available: true,
    stats,
    draw,
    sprite(color, brake, envT, tier = 'hero', number = null, name = null) {
      try {
        return spriteFor(color, !!brake, envT ?? 0.3, tier, number ? { number, name } : null);
      } catch {
        return null;
      }
    },
  };
}
