// LANTERN COAST GP — the renderer. A Canvas 2D pseudo-3D road projector:
// layered golden-hour sky (sun disc, god rays, parallax mountains and sea
// with a sun-reflection streak), the road drawn segment by segment as
// trapezoids with rumble strips and lane markers, prerendered roadside
// sprites (palms, pines, the striped lighthouse, bridge arches, tunnel
// mouth), the cars, the particles, and the post pass (bloom glow, vignette,
// speed lines, heat shimmer, subtle grain, lens flare). No image files,
// no network: every pixel is drawn from canvas paths and gradients — except
// the cars, which are procedural WebGL2 meshes (car3d.js) composited onto
// this canvas; the 2D car drawing in this file is their fallback when a
// browser has no WebGL2.

import { FIELD, PALETTE, ROAD } from './config.js';
import { createRandom } from './random.js';
import { createCar3D } from './car3d.js';

/** Race numbers by rival colorIndex (MIRA, KAI, SABLE, JUNO, REEF). The
 * player is always #7 "LANTERN GP", whatever paint is picked. */
const RIVAL_NUMBERS = ['3', '12', '24', '44', '88'];

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixColor(a, b, t) {
  const ca = hexRgb(a);
  const cb = hexRgb(b);
  return `rgb(${Math.round(lerp(ca[0], cb[0], t))},${Math.round(lerp(ca[1], cb[1], t))},${Math.round(lerp(ca[2], cb[2], t))})`;
}
function rgba(hex, alpha) {
  const c = hexRgb(hex);
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}
function mixRgba(a, b, t, alpha) {
  const ca = hexRgb(a);
  const cb = hexRgb(b);
  return `rgba(${Math.round(lerp(ca[0], cb[0], t))},${Math.round(lerp(ca[1], cb[1], t))},${Math.round(lerp(ca[2], cb[2], t))},${alpha})`;
}

/** A jagged mountain ridge line, seeded, as [x, y] points in 0..1 space. */
function ridge(random, base, amp, points) {
  const out = [];
  for (let i = 0; i <= points; i += 1) {
    out.push([i / points, base + (random() - 0.5) * amp]);
  }
  return out;
}

export function createRenderer(canvas, track) {
  const ctx = canvas.getContext('2d');
  // The 3D cars (WebGL2, procedural GT mesh). If this browser has no
  // WebGL2, car3d is unavailable and drawCarAt falls back to the 2D car.
  const car3d = createCar3D();
  const view = { scale: 1, x: 0, y: 0 };
  const W = FIELD.width;
  const H = FIELD.height;

  // ---- prerendered sprites (offscreen canvases) ----
  function makeSprite(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }
  const palmSprite = makeSprite(160, 280, (g, w, h) => {
    // HD palm: ringed curved trunk, two layers of arched fronds with
    // midrib highlights, coconut cluster at the crown.
    const cx = w / 2 + 8;
    const crownY = h * 0.2;
    // Trunk: curved, ringed, sunlit on the right edge.
    g.strokeStyle = '#4a2e1e';
    g.lineWidth = 13;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - 6, h);
    g.quadraticCurveTo(cx + 10, h * 0.55, cx, crownY + 6);
    g.stroke();
    g.strokeStyle = '#6b4a30';
    g.lineWidth = 3;
    for (let i = 0; i < 6; i += 1) {
      const y = h * (0.92 - i * 0.11);
      g.beginPath();
      g.moveTo(cx - 10, y);
      g.quadraticCurveTo(cx + 2, y - 4, cx + 12, y - 8);
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,220,160,0.5)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx + 4, h * 0.9);
    g.quadraticCurveTo(cx + 12, h * 0.55, cx + 6, crownY + 10);
    g.stroke();
    // Fronds: back layer (dark) then front layer (lit), each an arched
    // tapered blade with a pale midrib.
    function frond(angle, len, color, mid) {
      const tipX = cx + Math.cos(angle) * len;
      const tipY = crownY + Math.sin(angle) * len * 0.55 + len * 0.22;
      const midX = cx + Math.cos(angle) * len * 0.55;
      const midY = crownY + Math.sin(angle) * len * 0.28 - len * 0.12;
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(cx, crownY);
      g.quadraticCurveTo(midX, midY, tipX, tipY);
      g.quadraticCurveTo(midX + Math.cos(angle + 0.5) * len * 0.3, midY + len * 0.16, cx, crownY);
      g.closePath();
      g.fill();
      g.strokeStyle = mid;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx, crownY);
      g.quadraticCurveTo(midX, midY, tipX, tipY);
      g.stroke();
    }
    for (let i = 0; i < 5; i += 1) {
      frond(-Math.PI * 0.08 - (i * Math.PI) / 5.5, 92, '#14532e', 'rgba(120,200,140,0.5)');
    }
    for (let i = 0; i < 6; i += 1) {
      frond(-Math.PI * 0.02 - (i * Math.PI) / 6.5, 108, '#1d7a44', 'rgba(160,230,170,0.75)');
    }
    // Coconut cluster at the crown.
    g.fillStyle = '#5a3a22';
    for (const [dx, dy] of [[-8, 8], [6, 10], [-1, 16]]) {
      g.beginPath();
      g.arc(cx + dx, crownY + dy, 6, 0, Math.PI * 2);
      g.fill();
    }
  });
  const pineSprite = makeSprite(160, 300, (g, w, h) => {
    // HD pine: bark-lined trunk, four tiers of scalloped branch clusters,
    // each with a dark base, mid green body and a sunlit top edge.
    const cx = w / 2;
    g.fillStyle = '#3a2416';
    g.fillRect(cx - 7, h * 0.74, 14, h * 0.26);
    g.strokeStyle = '#5a3a22';
    g.lineWidth = 2;
    for (let i = 0; i < 4; i += 1) {
      const y = h * (0.78 + i * 0.05);
      g.beginPath();
      g.moveTo(cx - 5, y);
      g.lineTo(cx + 5, y + 4);
      g.stroke();
    }
    for (let i = 0; i < 4; i += 1) {
      const yTop = h * (0.1 + i * 0.17);
      const yBot = yTop + h * 0.24;
      const ww = 110 - i * 20;
      // Dark under-layer for depth.
      g.fillStyle = '#0d3a24';
      g.beginPath();
      g.moveTo(cx, yTop - 8);
      for (let k = -2; k <= 2; k += 1) {
        const bx = cx + (k * ww) / 4;
        const by = yBot - Math.abs(k) * 14;
        g.lineTo(bx + ww * 0.08, by);
        g.lineTo(bx, by + 12);
      }
      g.lineTo(cx - ww / 2 + 6, yBot);
      g.closePath();
      g.fill();
      // Lit body.
      g.fillStyle = '#16603a';
      g.beginPath();
      g.moveTo(cx, yTop);
      g.lineTo(cx + ww / 2, yBot);
      g.lineTo(cx - ww / 2, yBot);
      g.closePath();
      g.fill();
      // Sunlit top edge.
      g.strokeStyle = 'rgba(140,220,160,0.8)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx - ww * 0.32, yTop + h * 0.1);
      g.lineTo(cx, yTop);
      g.lineTo(cx + ww * 0.32, yTop + h * 0.1);
      g.stroke();
    }
  });
  const lighthouseSprite = makeSprite(200, 460, (g, w, h) => {
    // HD lighthouse: coral/cream bands with cylinder shading, gallery with
    // railing, glowing lamp room + light beam, arched door, rocky base.
    const cx = w / 2;
    const top = h * 0.2;
    const base = h * 0.9;
    const bands = 6;
    const bh = (base - top) / bands;
    for (let i = 0; i < bands; i += 1) {
      const y = top + i * bh;
      const halfW = 30 - i * 1.5;
      g.fillStyle = i % 2 === 0 ? '#ff5a3c' : '#fff3d6';
      g.fillRect(cx - halfW, y, halfW * 2, bh + 1);
      // Cylinder shading: darker left, sunlit right edge.
      const shade = g.createLinearGradient(cx - halfW, 0, cx + halfW, 0);
      shade.addColorStop(0, 'rgba(20,10,40,0.35)');
      shade.addColorStop(0.35, 'rgba(20,10,40,0)');
      shade.addColorStop(1, 'rgba(255,240,200,0.28)');
      g.fillStyle = shade;
      g.fillRect(cx - halfW, y, halfW * 2, bh + 1);
    }
    // Rocky base.
    g.fillStyle = '#3d3468';
    for (const [dx, dy, r] of [[-34, 6, 16], [30, 8, 18], [0, 12, 20], [-12, 14, 12]]) {
      g.beginPath();
      g.ellipse(cx + dx, base + dy, r, r * 0.6, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#2b2a4a';
    g.fillRect(cx - 44, base - 6, 88, h * 0.08);
    // Arched door.
    g.fillStyle = '#1a1430';
    g.beginPath();
    g.moveTo(cx - 11, base - 6);
    g.lineTo(cx - 11, base - 44);
    g.quadraticCurveTo(cx, base - 58, cx + 11, base - 44);
    g.lineTo(cx + 11, base - 6);
    g.closePath();
    g.fill();
    // Gallery platform + railing.
    g.fillStyle = '#2b2a4a';
    g.fillRect(cx - 40, top - 14, 80, 14);
    g.strokeStyle = '#2b2a4a';
    g.lineWidth = 3;
    for (let i = -3; i <= 3; i += 1) {
      g.beginPath();
      g.moveTo(cx + i * 11, top - 14);
      g.lineTo(cx + i * 11, top - 30);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(cx - 38, top - 30);
    g.lineTo(cx + 38, top - 30);
    g.stroke();
    // Lamp room: glowing glass + cap.
    const lampGlow = g.createRadialGradient(cx, top - 46, 2, cx, top - 46, 46);
    lampGlow.addColorStop(0, 'rgba(255,240,180,0.95)');
    lampGlow.addColorStop(0.4, 'rgba(255,200,110,0.45)');
    lampGlow.addColorStop(1, 'rgba(255,200,110,0)');
    g.fillStyle = lampGlow;
    g.fillRect(cx - 46, top - 92, 92, 92);
    g.fillStyle = '#ffe9a8';
    g.fillRect(cx - 17, top - 62, 34, 34);
    g.fillStyle = '#2b2a4a';
    g.beginPath();
    g.moveTo(cx - 24, top - 62);
    g.lineTo(cx, top - 78);
    g.lineTo(cx + 24, top - 62);
    g.closePath();
    g.fill();
    // Light beam sweeping right.
    const beam = g.createLinearGradient(cx + 17, top - 45, w, top - 60);
    beam.addColorStop(0, 'rgba(255,240,180,0.5)');
    beam.addColorStop(1, 'rgba(255,240,180,0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(cx + 17, top - 52);
    g.lineTo(w, top - 84);
    g.lineTo(w, top - 18);
    g.lineTo(cx + 17, top - 38);
    g.closePath();
    g.fill();
  });
  const tunnelSprite = makeSprite(700, 340, (g, w, h) => {
    g.fillStyle = '#241d33';
    g.beginPath();
    g.moveTo(0, h);
    g.lineTo(0, h * 0.42);
    g.quadraticCurveTo(w / 2, -h * 0.2, w, h * 0.42);
    g.lineTo(w, h);
    g.closePath();
    g.fill();
    g.fillStyle = '#0b0817';
    g.beginPath();
    g.moveTo(w * 0.18, h);
    g.lineTo(w * 0.18, h * 0.5);
    g.quadraticCurveTo(w / 2, h * 0.18, w * 0.82, h * 0.5);
    g.lineTo(w * 0.82, h);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffd98a';
    for (let i = 0; i < 5; i += 1) {
      g.beginPath();
      g.arc(w * (0.28 + i * 0.11), h * 0.42, 7, 0, Math.PI * 2);
      g.fill();
    }
  });
  const houseSprite = makeSprite(260, 220, (g, w, h) => {
    // HD coastal cottage: shaded walls, tiled pitched roof, glowing
    // windows at dusk, door, chimney, fence pickets.
    const cx = w / 2;
    // Walls with dusk shading (darker at the bottom).
    const wall = g.createLinearGradient(0, h * 0.42, 0, h * 0.92);
    wall.addColorStop(0, '#ffe8c4');
    wall.addColorStop(1, '#e8a06a');
    g.fillStyle = wall;
    g.fillRect(cx - 78, h * 0.42, 156, h * 0.5);
    // Roof: terracotta with tile lines and a lit ridge.
    g.fillStyle = '#c94f3d';
    g.beginPath();
    g.moveTo(cx - 92, h * 0.44);
    g.lineTo(cx, h * 0.12);
    g.lineTo(cx + 92, h * 0.44);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(90,20,10,0.55)';
    g.lineWidth = 2;
    for (let i = 0; i < 4; i += 1) {
      const y = h * (0.2 + i * 0.06);
      g.beginPath();
      g.moveTo(cx - 70 + i * 14, y);
      g.lineTo(cx + 70 - i * 14, y);
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,220,160,0.7)';
    g.beginPath();
    g.moveTo(cx - 92, h * 0.44);
    g.lineTo(cx, h * 0.12);
    g.lineTo(cx + 92, h * 0.44);
    g.stroke();
    // Chimney.
    g.fillStyle = '#8a4a3a';
    g.fillRect(cx + 44, h * 0.14, 18, h * 0.2);
    g.fillStyle = '#5a2a20';
    g.fillRect(cx + 40, h * 0.12, 26, 8);
    // Door.
    g.fillStyle = '#2b4a6b';
    g.fillRect(cx - 13, h * 0.62, 26, h * 0.3);
    g.fillStyle = '#ffd98a';
    g.beginPath();
    g.arc(cx + 8, h * 0.77, 3, 0, Math.PI * 2);
    g.fill();
    // Windows: warm glow at dusk, frames + cross bars.
    for (const wx of [cx - 52, cx + 52]) {
      const glow = g.createRadialGradient(wx, h * 0.58, 2, wx, h * 0.58, 30);
      glow.addColorStop(0, 'rgba(255,210,120,0.9)');
      glow.addColorStop(1, 'rgba(255,210,120,0)');
      g.fillStyle = glow;
      g.fillRect(wx - 30, h * 0.58 - 30, 60, 60);
      g.fillStyle = '#ffcf7a';
      g.fillRect(wx - 15, h * 0.58 - 14, 30, 28);
      g.strokeStyle = '#2b2a4a';
      g.lineWidth = 3;
      g.strokeRect(wx - 15, h * 0.58 - 14, 30, 28);
      g.beginPath();
      g.moveTo(wx, h * 0.58 - 14);
      g.lineTo(wx, h * 0.58 + 14);
      g.moveTo(wx - 15, h * 0.58);
      g.lineTo(wx + 15, h * 0.58);
      g.stroke();
    }
    // Fence pickets.
    g.strokeStyle = '#fff3d6';
    g.lineWidth = 3;
    for (let i = -5; i <= 5; i += 1) {
      if (i >= -1 && i <= 1) continue;
      g.beginPath();
      g.moveTo(cx + i * 16, h * 0.94);
      g.lineTo(cx + i * 16, h * 0.84);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(cx - 84, h * 0.88);
    g.lineTo(cx + 84, h * 0.88);
    g.stroke();
  });
  const lampSprite = makeSprite(60, 220, (g, w, h) => {
    // Bridge lamp post: dark post, glowing amber lamp + halo.
    const cx = w / 2;
    g.fillStyle = '#241d33';
    g.fillRect(cx - 4, h * 0.3, 8, h * 0.7);
    g.beginPath();
    g.moveTo(cx - 4, h * 0.3);
    g.quadraticCurveTo(cx + 14, h * 0.22, cx + 16, h * 0.18);
    g.strokeStyle = '#241d33';
    g.lineWidth = 6;
    g.stroke();
    const glow = g.createRadialGradient(cx + 16, h * 0.16, 2, cx + 16, h * 0.16, 30);
    glow.addColorStop(0, 'rgba(255,220,150,0.95)');
    glow.addColorStop(0.4, 'rgba(255,190,100,0.5)');
    glow.addColorStop(1, 'rgba(255,190,100,0)');
    g.fillStyle = glow;
    g.fillRect(cx - 14, h * 0.16 - 30, 60, 60);
    g.fillStyle = '#ffe9a8';
    g.beginPath();
    g.arc(cx + 16, h * 0.16, 8, 0, Math.PI * 2);
    g.fill();
  });
  const boostSprite = makeSprite(300, 90, (g, w, h) => {
    g.fillStyle = '#7dffb2';
    for (let i = 0; i < 3; i += 1) {
      const y = h * (0.12 + i * 0.3);
      g.beginPath();
      g.moveTo(w * 0.2, y);
      g.lineTo(w * 0.5, y + h * 0.2);
      g.lineTo(w * 0.2, y + h * 0.4);
      g.lineTo(w * 0.32, y + h * 0.2);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(w * 0.55, y);
      g.lineTo(w * 0.85, y + h * 0.2);
      g.lineTo(w * 0.55, y + h * 0.4);
      g.lineTo(w * 0.67, y + h * 0.2);
      g.closePath();
      g.fill();
    }
  });
  // Film grain tile, seeded by hand so every frame matches.
  const grainTile = makeSprite(128, 128, (g, w, h) => {
    let s = 1234567;
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        const v = 200 + (s % 55);
        g.fillStyle = `rgba(${v},${v},${v},0.5)`;
        g.fillRect(x, y, 2, 2);
      }
    }
  });

  const mountainFar = ridge(createRandom(4103), 0.42, 0.1, 24);
  const mountainNear = ridge(createRandom(7711), 0.5, 0.12, 18);

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    view.scale = Math.min(canvas.width / W, canvas.height / H);
    view.x = (canvas.width - W * view.scale) / 2;
    view.y = (canvas.height - H * view.scale) / 2;
  }

  // ---- sky, sea, mountains ----
  function drawSky(t, sunX, sunY, elapsed) {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.62);
    sky.addColorStop(0, mixColor(PALETTE.skyTopDay, PALETTE.skyTopDusk, t));
    sky.addColorStop(0.55, mixColor(PALETTE.skyMidDay, PALETTE.skyMidDusk, t));
    sky.addColorStop(1, mixColor(PALETTE.skyLowDay, PALETTE.skyLowDusk, t));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H * 0.62);
    // Sun disc + glow.
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 260);
    glow.addColorStop(0, rgba(PALETTE.sunCore, 0.95));
    glow.addColorStop(0.18, rgba(PALETTE.sunGlow, 0.55));
    glow.addColorStop(1, rgba(PALETTE.sunGlow, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 260, sunY - 260, 520, 520);
    ctx.fillStyle = PALETTE.sunCore;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
    ctx.fill();
    // God rays: slow translucent wedges fanning from the sun.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = '#ffd98a';
    for (let i = 0; i < 5; i += 1) {
      const a = Math.PI * (0.15 + i * 0.16) + Math.sin(elapsed * 0.11 + i) * 0.02;
      ctx.beginPath();
      ctx.moveTo(sunX, sunY);
      ctx.lineTo(sunX + Math.cos(a) * 700, sunY + Math.sin(a) * 700);
      ctx.lineTo(sunX + Math.cos(a + 0.05) * 700, sunY + Math.sin(a + 0.05) * 700);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Stars fade in as dusk falls.
    if (t > 0.55) {
      ctx.fillStyle = `rgba(255,255,255,${(t - 0.55) * 1.1})`;
      for (let i = 0; i < 40; i += 1) {
        const sx = ((i * 197.3) % 1280);
        const sy = ((i * 89.7) % 200);
        ctx.fillRect(sx, sy, 2, 2);
      }
    }
  }

  function drawRidge(points, yBase, color, parallax) {
    // The ridge tiles across 1.3 screen widths; draw it twice so the wrap never gaps.
    for (let copy = 0; copy < 2; copy += 1) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-20, H * 0.62);
      for (const [px, py] of points) {
        let u = (px + parallax - copy * 1.3) % 1.3;
        if (u < 0) u += 1.3;
        const x = u * W - 0.15 * W;
        ctx.lineTo(x, H * yBase - py * H * 0.16);
      }
      ctx.lineTo(W + 20, H * 0.62);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawSea(t, sunX, elapsed) {
    const seaY = H * 0.56;
    const sea = ctx.createLinearGradient(0, seaY, 0, H * 0.66);
    sea.addColorStop(0, mixColor(PALETTE.seaDay, PALETTE.seaDusk, t));
    sea.addColorStop(1, mixColor('#0e5a6e', '#0d2140', t));
    ctx.fillStyle = sea;
    ctx.fillRect(0, seaY, W, H * 0.1);
    // Sun reflection streak: shimmering dashes under the sun.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 14; i += 1) {
      const y = seaY + 6 + i * 4.5;
      const wob = Math.sin(elapsed * 1.7 + i * 1.3) * 26;
      const ww = 150 - i * 8;
      ctx.fillStyle = rgba(PALETTE.seaGlint, 0.5 - i * 0.03);
      ctx.fillRect(sunX - ww / 2 + wob, y, ww, 2.5);
    }
    ctx.restore();
  }

// ---- road projection ----

  function project(worldX, worldY, worldZ, cameraX, cameraY, cameraZ) {
    const camZ = worldZ - cameraZ;
    if (camZ <= ROAD.cameraDepth) return null;
    const scale = ROAD.cameraDepth / camZ;
    return {
      x: W / 2 + scale * (worldX - cameraX) * (W / 2),
      y: H / 2 - scale * (worldY - cameraY) * (H / 2),
      w: scale * ROAD.roadWidth * (W / 2),
      scale,
    };
  }

  function quad(x1, y1, x2, y2, x3, y3, x4, y4, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.lineTo(x4, y4);
    ctx.closePath();
    ctx.fill();
  }

  function drawRoad(t, sunX) {
    const race = currentRace;
    const player = race.state.player;
    const baseSegment = track.segmentAt(player.distance);
    const basePercent = (player.distance % ROAD.segmentLength) / ROAD.segmentLength;
    const nextSegment = track.segments[(baseSegment.index + 1) % track.segments.length];
    const playerY = lerp(baseSegment.y, nextSegment.y, basePercent);
    const cameraY = playerY + ROAD.cameraHeight;

    let x = 0;
    let dx = -(baseSegment.curve * basePercent);
    let maxY = H;
    const visible = [];

    for (let n = 0; n < ROAD.drawDistance; n += 1) {
      const seg = track.segments[(baseSegment.index + n) % track.segments.length];
      const looped = seg.index < baseSegment.index;
      const z1 = seg.index * ROAD.segmentLength + (looped ? track.trackLength : 0);
      const z2 = z1 + ROAD.segmentLength;
      const next = track.segments[(seg.index + 1) % track.segments.length];
      const p1 = project(x, seg.y, z1, player.x, cameraY, player.distance);
      const p2 = project(x + dx, next.y, z2, player.x, cameraY, player.distance);
      x += dx;
      dx += seg.curve;
      if (!p1 || !p2) continue;
      if (p2.y >= p1.y || p2.y >= maxY) continue; // behind a hill, or hidden
      const entry = { seg, p1, p2, n, xAccum: x };
      visible.push(entry);
      // Grass / sand shoulders: mostly grass, with an occasional sandy patch
      // near the coast. (Alternating every segment read as corduroy stripes.)
      // On the arch bridge the shoulders are open water below the deck.
      const grass = mixColor(PALETTE.grassDay, PALETTE.grassDusk, t);
      const sand = mixColor(PALETTE.sand, '#8a6a9a', t);
      const sea = mixColor(PALETTE.seaDay, PALETTE.seaDusk, t);
      const onCoast = track.fractionAt(seg.index * ROAD.segmentLength) < 0.3;
      const onBridge = track.onBridge(seg.index * ROAD.segmentLength);
      ctx.fillStyle = onBridge ? sea : onCoast && seg.index % 12 < 2 ? sand : grass;
      ctx.fillRect(0, p2.y, W, p1.y - p2.y);
      // Rumble strips.
      const rumble = Math.floor(seg.index / ROAD.rumbleLength) % 2 === 0;
      const r1 = rumble ? PALETTE.rumbleLight : PALETTE.rumbleDark;
      const r2 = rumble ? PALETTE.rumbleDark : PALETTE.rumbleLight;
      quad(p1.x - p1.w * 1.22, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w * 1.22, p2.y, r1);
      quad(p1.x + p1.w, p1.y, p1.x + p1.w * 1.22, p1.y, p2.x + p2.w * 1.22, p2.y, p2.x + p2.w, p2.y, r2);
      // Road surface.
      const road = Math.floor(seg.index / ROAD.rumbleLength) % 2 === 0 ? PALETTE.roadLight : PALETTE.roadDark;
      quad(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, road);
      // Lane markers.
      if (Math.floor(seg.index / ROAD.rumbleLength) % 2 === 0) {
        for (let lane = 1; lane < ROAD.lanes; lane += 1) {
          const lx1 = p1.x - p1.w + (2 * p1.w * lane) / ROAD.lanes;
          const lx2 = p2.x - p2.w + (2 * p2.w * lane) / ROAD.lanes;
          const lw1 = Math.max(1, p1.w * 0.02);
          const lw2 = Math.max(1, p2.w * 0.02);
          quad(lx1 - lw1, p1.y, lx1 + lw1, p1.y, lx2 + lw2, p2.y, lx2 - lw2, p2.y, PALETTE.lane);
        }
      }
      // Start/finish chequer on the start line.
      if (seg.index === 0) {
        for (let k = 0; k < 8; k += 1) {
          const a = k / 8;
          const b = (k + 1) / 8;
          const cx1 = p1.x - p1.w + 2 * p1.w * a;
          const cx2 = p1.x - p1.w + 2 * p1.w * b;
          const cy1 = p2.x - p2.w + 2 * p2.w * a;
          const cy2 = p2.x - p2.w + 2 * p2.w * b;
          quad(cx1, p1.y, cx2, p1.y, cy2, p2.y, cy1, p2.y, k % 2 === 0 ? '#f2ead8' : '#14141c');
        }
      }
      // Boost pads glow on the road.
      for (const s of seg.sprites) {
        if (s.kind !== 'boostpad') continue;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.75;
        quad(p1.x - p1.w * 0.7, p1.y, p1.x + p1.w * 0.7, p1.y, p2.x + p2.w * 0.7, p2.y, p2.x - p2.w * 0.7, p2.y, '#1d5c3a');
        ctx.restore();
      }
      // Fog: far segments fade into the dusk haze.
      const fog = Math.min(0.85, (n / ROAD.drawDistance) ** 2 * 1.4);
      if (fog > 0.02) {
        ctx.fillStyle = mixRgba(PALETTE.skyLowDay, PALETTE.skyLowDusk, t, fog);
        ctx.fillRect(0, p2.y, W, p1.y - p2.y);
      }
      maxY = p1.y;
    }
    return { visible, baseSegment, playerY };
  }

  // ---- sprites, cars, particles ----

  const SPRITE_SIZE = {
    palm: { w: 1500, h: 2800 },
    pine: { w: 1500, h: 3000 },
    lighthouse: { w: 2600, h: 6800 },
    tunnel: { w: 11000, h: 5400 },
    house: { w: 2600, h: 2200 },
    lamp: { w: 500, h: 1800 },
  };
  const SPRITE_IMG = { palm: palmSprite, pine: pineSprite, lighthouse: lighthouseSprite, tunnel: tunnelSprite, house: houseSprite, lamp: lampSprite };

  function drawSprite(entry, sprite, playerX) {
    const size = SPRITE_SIZE[sprite.kind];
    if (!size) return;
    const img = SPRITE_IMG[sprite.kind];
    const w = entry.p1.scale * size.w * sprite.scale * (W / 2);
    const h = entry.p1.scale * size.h * sprite.scale * (H / 2);
    if (w < 2 || h < 2) return;
    const sx = entry.p1.x + entry.p1.scale * sprite.offset * ROAD.roadWidth * (W / 2);
    ctx.drawImage(img, sx - w / 2, entry.p1.y - h, w, h);
  }

  // The 2D car, kept as the fallback when WebGL2 is unavailable: outlined
  // body with gloss, roof + wing, glowing tail lights, rimmed wheels,
  // diffuser fins, exhausts and a soft shadow — the car must read as a race
  // car at a glance, not a flat colour blob.
  function drawCarAt2D(x, y, scale, color, dark, opts) {
    const w = scale * 1500 * (W / 2);
    const h = scale * 760 * (H / 2);
    if (w < 6) return;
    const brake = opts.brake || false;
    const boosting = opts.boosting || false;
    const ghost = opts.ghost || false;
    ctx.save();
    ctx.translate(x, y);
    if (opts.roll) ctx.rotate(opts.roll);
    ctx.globalAlpha = ghost ? 0.45 : 1;
    // Shadow: soft outer ellipse + dark contact core.
    ctx.fillStyle = 'rgba(10,8,20,0.28)';
    ctx.beginPath();
    ctx.ellipse(0, h * 0.44, w * 0.58, h * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(10,8,20,0.5)';
    ctx.beginPath();
    ctx.ellipse(0, h * 0.42, w * 0.5, h * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wheels first (behind the body): dark tires with light rims.
    function wheel(wx) {
      ctx.fillStyle = '#0a0a10';
      ctx.beginPath();
      ctx.roundRect(wx - w * 0.055, h * 0.0, w * 0.11, h * 0.34, h * 0.04);
      ctx.fill();
      ctx.fillStyle = '#c8ccd8';
      ctx.beginPath();
      ctx.arc(wx, h * 0.17, h * 0.085, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a3f4d';
      ctx.beginPath();
      ctx.arc(wx, h * 0.17, h * 0.04, 0, Math.PI * 2);
      ctx.fill();
    }
    wheel(-w * 0.45);
    wheel(w * 0.45);
    // Rear wing: endplates + top plane with a bright leading edge. The
    // wing sits close to the roofline so it never reads as a floating bar.
    ctx.fillStyle = dark;
    ctx.fillRect(-w * 0.54, -h * 0.6, w * 1.08, h * 0.09);
    ctx.fillRect(-w * 0.56, -h * 0.6, w * 0.05, h * 0.3);
    ctx.fillRect(w * 0.51, -h * 0.6, w * 0.05, h * 0.3);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(-w * 0.54, -h * 0.6, w * 1.08, h * 0.025);
    // Body: low wide trapezoid with a hard outline, bright top edge and a
    // vertical gloss gradient (light roofline -> colour -> dark skirt).
    const body = ctx.createLinearGradient(0, -h * 0.6, 0, h * 0.34);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.14, color);
    body.addColorStop(0.62, color);
    body.addColorStop(1, dark);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-w * 0.48, h * 0.3);
    ctx.lineTo(-w * 0.42, -h * 0.44);
    ctx.lineTo(w * 0.42, -h * 0.44);
    ctx.lineTo(w * 0.48, h * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(12,10,24,0.85)';
    ctx.lineWidth = Math.max(2, w * 0.012);
    ctx.stroke();
    // Centre racing stripe: two pale bands over the roofline.
    ctx.fillStyle = 'rgba(255,246,224,0.85)';
    ctx.fillRect(-w * 0.09, -h * 0.44, w * 0.06, h * 0.72);
    ctx.fillRect(w * 0.03, -h * 0.44, w * 0.06, h * 0.72);
    // Roof panel.
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(-w * 0.3, -h * 0.44);
    ctx.lineTo(w * 0.3, -h * 0.44);
    ctx.lineTo(w * 0.26, -h * 0.3);
    ctx.lineTo(-w * 0.26, -h * 0.3);
    ctx.closePath();
    ctx.fill();
    // Rear window: dark glass with a diagonal gloss streak.
    const glass = ctx.createLinearGradient(-w * 0.3, -h * 0.38, w * 0.3, -h * 0.06);
    glass.addColorStop(0, '#1a2438');
    glass.addColorStop(0.5, '#0d1424');
    glass.addColorStop(1, '#232f4a');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(-w * 0.3, -h * 0.38);
    ctx.lineTo(w * 0.3, -h * 0.38);
    ctx.lineTo(w * 0.24, -h * 0.06);
    ctx.lineTo(-w * 0.24, -h * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = Math.max(1.5, w * 0.008);
    ctx.beginPath();
    ctx.moveTo(-w * 0.2, -h * 0.1);
    ctx.lineTo(w * 0.05, -h * 0.36);
    ctx.stroke();
    // Diffuser: dark lower band with vertical fins.
    ctx.fillStyle = '#14121e';
    ctx.fillRect(-w * 0.42, h * 0.2, w * 0.84, h * 0.12);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let i = -2; i <= 2; i += 1) {
      ctx.fillRect(i * w * 0.14 - w * 0.012, h * 0.2, w * 0.024, h * 0.12);
    }
    // Number plate.
    ctx.fillStyle = '#f2ead8';
    ctx.fillRect(-w * 0.09, h * 0.08, w * 0.18, h * 0.1);
    ctx.fillStyle = '#14121e';
    ctx.font = `900 ${Math.max(8, h * 0.09)}px "Arial Black", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('7', 0, h * 0.13);
    // Exhausts: twin pipes under the plate.
    ctx.fillStyle = '#2a2f3a';
    ctx.beginPath();
    ctx.arc(-w * 0.16, h * 0.3, h * 0.045, 0, Math.PI * 2);
    ctx.arc(w * 0.16, h * 0.3, h * 0.045, 0, Math.PI * 2);
    ctx.fill();
    // Tail lights: wide glowing bar, flaring hard when braking.
    const light = brake ? '#ff2d1e' : '#ff5a4a';
    ctx.save();
    ctx.shadowColor = brake ? '#ff2d1e' : '#ff6b5e';
    ctx.shadowBlur = w * (brake ? 0.2 : 0.1);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = light;
    ctx.fillRect(-w * 0.4, -h * 0.02, w * 0.3, h * 0.09);
    ctx.fillRect(w * 0.1, -h * 0.02, w * 0.3, h * 0.09);
    ctx.restore();
    if (brake) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const halo = ctx.createRadialGradient(0, h * 0.02, 2, 0, h * 0.02, w * 0.5);
      halo.addColorStop(0, 'rgba(255,60,40,0.5)');
      halo.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, h * 0.02, w * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Exhaust flame while boosting.
    if (boosting) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const flame = ctx.createRadialGradient(0, h * 0.36, 2, 0, h * 0.36, w * 0.16);
      flame.addColorStop(0, 'rgba(255,240,170,0.95)');
      flame.addColorStop(0.5, 'rgba(255,140,60,0.6)');
      flame.addColorStop(1, 'rgba(255,90,60,0)');
      ctx.fillStyle = flame;
      ctx.beginPath();
      ctx.arc(0, h * 0.36, w * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // The car: a procedural 3D GT mesh (car3d.js) composited onto the 2D
  // frame, with the 2D drawing above as the fallback. The shadow is painted
  // in 2D first (it grounds the sprite), then the brake halo and the boost
  // flame are painted over it — both are screen-space effects that belong
  // to the 2D layer, not the mesh.
  function drawCarAt(x, y, scale, color, dark, opts) {
    const w = scale * 1500 * (W / 2);
    const h = scale * 760 * (H / 2);
    if (w < 6) return;
    const brake = opts.brake || false;
    const boosting = opts.boosting || false;
    if (car3d.available) {
      ctx.save();
      ctx.translate(x, y);
      if (opts.roll) ctx.rotate(opts.roll);
      ctx.fillStyle = 'rgba(10,8,20,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, h * 0.48, w * 0.58, h * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(10,8,20,0.5)';
      ctx.beginPath();
      ctx.ellipse(0, h * 0.46, w * 0.5, h * 0.08, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      const ok = car3d.draw(ctx, x, y, w, {
        color,
        dark,
        brake,
        boosting,
        ghost: opts.ghost || false,
        roll: opts.roll,
        envT: opts.envT ?? 0.3,
        number: opts.number || null,
        name: opts.name || null,
      });
      if (ok) {
        ctx.save();
        ctx.translate(x, y);
        if (opts.roll) ctx.rotate(opts.roll);
        if (brake) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const halo = ctx.createRadialGradient(0, h * 0.02, 2, 0, h * 0.02, w * 0.5);
          halo.addColorStop(0, 'rgba(255,60,40,0.5)');
          halo.addColorStop(1, 'rgba(255,60,40,0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(0, h * 0.02, w * 0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        if (boosting) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const flame = ctx.createRadialGradient(0, h * 0.36, 2, 0, h * 0.36, w * 0.16);
          flame.addColorStop(0, 'rgba(255,240,170,0.95)');
          flame.addColorStop(0.5, 'rgba(255,140,60,0.6)');
          flame.addColorStop(1, 'rgba(255,90,60,0)');
          ctx.fillStyle = flame;
          ctx.beginPath();
          ctx.arc(0, h * 0.36, w * 0.16, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
        return;
      }
    }
    drawCarAt2D(x, y, scale, color, dark, opts);
  }

  function screenForDistance(distance, playerX, playerDistance, visible) {
    let dz = distance - playerDistance;
    while (dz < 0) dz += track.trackLength;
    while (dz >= track.trackLength) dz -= track.trackLength;
    // Closer than this the car is wider than the frame and only a slice of
    // it shows (at the grid it read as a stray teal band across the bottom).
    if (dz < 600 || dz > ROAD.drawDistance * ROAD.segmentLength) return null;
    const segIndex = Math.floor(distance / ROAD.segmentLength) % track.segments.length;
    for (const entry of visible) {
      if (entry.seg.index === segIndex) return { entry, dz };
    }
    return null;
  }

  function drawRivalsAndSprites(visible, t) {
    const race = currentRace;
    const player = race.state.player;
    // Sprites far -> near so nearer ones overlap correctly.
    for (let i = visible.length - 1; i >= 0; i -= 1) {
      const entry = visible[i];
      for (const s of entry.seg.sprites) {
        if (s.kind === 'boostpad') continue;
        drawSprite(entry, s, player.x);
      }
    }
    // Bridge parapets: low walls along both deck edges, so the crossing
    // reads as a bridge even before the water beside it registers. They
    // live in this far->near pass: drawn in the road loop, all but a sliver
    // of each wall was buried under the next segment's shoulder fill.
    for (let i = visible.length - 1; i >= 0; i -= 1) {
      const entry = visible[i];
      if (!track.onBridge(entry.seg.index * ROAD.segmentLength)) continue;
      const { p1, p2 } = entry;
      const parapet = mixColor('#ff9a5c', '#4a2c5a', t);
      const ph1 = p1.w * 0.11;
      const ph2 = p2.w * 0.11;
      quad(p1.x - p1.w * 1.22, p1.y, p1.x - p1.w * 1.22, p1.y - ph1, p2.x - p2.w * 1.22, p2.y - ph2, p2.x - p2.w * 1.22, p2.y, parapet);
      quad(p1.x + p1.w * 1.22, p1.y, p1.x + p1.w * 1.22, p1.y - ph1, p2.x + p2.w * 1.22, p2.y - ph2, p2.x + p2.w * 1.22, p2.y, parapet);
      // Sunlit top rail on each parapet so the deck edge catches the light.
      const rail = mixColor('#ffd98a', '#ff9a5c', t);
      quad(p1.x - p1.w * 1.22, p1.y - ph1, p1.x - p1.w * 1.22, p1.y - ph1 * 1.18, p2.x - p2.w * 1.22, p2.y - ph2 * 1.18, p2.x - p2.w * 1.22, p2.y - ph2, rail);
      quad(p1.x + p1.w * 1.22, p1.y - ph1, p1.x + p1.w * 1.22, p1.y - ph1 * 1.18, p2.x + p2.w * 1.22, p2.y - ph2 * 1.18, p2.x + p2.w * 1.22, p2.y - ph2, rail);
    }
    // Ghost of the best lap, then rivals, far -> near.
    const ghost = race.ghostAt();
    const cars = [];
    if (ghost) cars.push({ distance: ghost.d, x: ghost.x, color: PALETTE.ghost, dark: '#3d7ea6', ghost: true });
    for (const r of race.state.rivals) {
      // Race numbers and driver names are the livery: the player is #7
      // "LANTERN GP"; rivals carry their own number + name on the wing/tail.
      cars.push({ distance: r.distance, x: r.x, color: PALETTE.rivalColors[r.colorIndex], dark: '#20203a', ghost: false, number: RIVAL_NUMBERS[r.colorIndex], name: r.name });
    }
    cars.sort((a, b) => {
      let da = a.distance - player.distance;
      let db = b.distance - player.distance;
      while (da < 0) da += track.trackLength;
      while (db < 0) db += track.trackLength;
      return db - da;
    });
    for (const c of cars) {
      const hit = screenForDistance(c.distance, player.x, player.distance, visible);
      if (!hit) continue;
      const { entry } = hit;
      const sx = entry.p1.x + entry.p1.scale * (c.x - player.x) * (W / 2);
      drawCarAt(sx, entry.p1.y, entry.p1.scale, c.color, c.dark, { ghost: c.ghost, envT: t, number: c.number || null, name: c.name || null });
    }
    // Particles.
    for (const p of race.state.particles.pool) {
      if (!p.active) continue;
      const hit = screenForDistance(p.z, player.x, player.distance, visible);
      if (!hit) continue;
      const { entry } = hit;
      const sx = entry.p1.x + entry.p1.scale * (p.x - player.x) * (W / 2);
      const sy = entry.p1.y - entry.p1.scale * p.y * (H / 2);
      const size = Math.max(1.5, entry.p1.scale * p.size * (W / 2));
      const life = p.life / p.max;
      if (p.kind === 0) {
        ctx.fillStyle = `rgba(225,220,215,${0.5 * life})`;
        ctx.beginPath();
        ctx.arc(sx, sy, size * (1.6 - life * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 1) {
        ctx.fillStyle = `rgba(255,220,120,${life})`;
        ctx.fillRect(sx - size / 2, sy - size / 2, size, size);
      } else {
        const cols = ['#ff5a3c', '#ffd166', '#2ec4b6', '#7b61ff', '#f4f1de'];
        ctx.fillStyle = cols[Math.floor(p.size) % cols.length];
        ctx.globalAlpha = life;
        ctx.fillRect(sx - size / 2, sy - size / 2, size, size * 0.7);
        ctx.globalAlpha = 1;
      }
    }
  }

  // ---- post pass ----

  function drawPost(t, speedRatio, elapsed, frame) {
    const race = currentRace;
    const player = race.state.player;
    // Vignette.
    const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
    vig.addColorStop(0, 'rgba(10,8,24,0)');
    vig.addColorStop(1, 'rgba(10,8,24,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
    // Speed lines at high speed.
    if (speedRatio > 0.68) {
      const a = (speedRatio - 0.68) * 1.6;
      ctx.save();
      ctx.strokeStyle = `rgba(255,246,224,${0.35 * a})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 14; i += 1) {
        const side = i % 2 === 0 ? 0 : 1;
        const y = ((i * 97 + frame * 9) % 720);
        const len = 60 + speedRatio * 160;
        const x0 = side === 0 ? 0 : W;
        const x1 = side === 0 ? len : W - len;
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y - 14);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Lens flare: rings along the sun axis.
    const sunX = W * 0.72;
    const sunY = H * 0.16;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.16;
    for (let i = 1; i <= 4; i += 1) {
      const fx = sunX + (W / 2 - sunX) * i * 0.22;
      const fy = sunY + (H / 2 - sunY) * i * 0.22;
      ctx.fillStyle = i % 2 === 0 ? '#ffd98a' : '#ff8a5c';
      ctx.beginPath();
      ctx.arc(fx, fy, 26 - i * 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // Heat shimmer behind the car: a faint wavy band.
    if (speedRatio > 0.5) {
      ctx.save();
      ctx.globalAlpha = 0.06;
      ctx.fillStyle = '#ffd98a';
      for (let i = 0; i < 6; i += 1) {
        const y = H - 130 + i * 8;
        ctx.fillRect(W / 2 - 190 + Math.sin(elapsed * 6 + i) * 14, y, 380, 3);
      }
      ctx.restore();
    }
    // Subtle film grain.
    ctx.save();
    ctx.globalAlpha = 0.05;
    const ox = (frame * 37) % 128;
    const oy = (frame * 53) % 128;
    for (let gx = -ox; gx < W; gx += 128) {
      for (let gy = -oy; gy < H; gy += 128) {
        ctx.drawImage(grainTile, gx, gy);
      }
    }
    ctx.restore();
    // Tunnel interior: dark walls, headlight cone, tail glow.
    if (track.inTunnel(player.distance)) {
      ctx.fillStyle = 'rgba(8,6,20,0.5)';
      ctx.fillRect(0, 0, W, H);
      const cone = ctx.createLinearGradient(W / 2, H, W / 2, H * 0.2);
      cone.addColorStop(0, 'rgba(255,220,150,0.22)');
      cone.addColorStop(1, 'rgba(255,220,150,0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 130, H);
      ctx.lineTo(W / 2 + 130, H);
      ctx.lineTo(W / 2 + 420, H * 0.2);
      ctx.lineTo(W / 2 - 420, H * 0.2);
      ctx.closePath();
      ctx.fill();
    }
  }

  let currentRace = null;

  /** Paint one frame of the world (no HUD): sky, sea, mountains, road, cars, post. */
  function drawWorld(race, elapsed, frame) {
    currentRace = race;
    const player = race.state.player;
    const progress = ((player.lap - 1) + player.distance / track.trackLength) / 3;
    const t = clamp(progress, 0, 1); // golden hour -> dusk across the race
    const sunX = W * (0.68 + t * 0.06);
    const sunY = H * (0.13 + t * 0.1);
    const speedRatio = player.speed / 12000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0d0d1a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    if (player.shake > 0) {
      ctx.translate((Math.random() - 0.5) * player.shake * 22, (Math.random() - 0.5) * player.shake * 14);
    }
    drawSky(t, sunX, sunY, elapsed);
    drawSea(t, sunX, elapsed);
    drawRidge(mountainFar, 0.56, mixColor(PALETTE.mountainFar, '#241d4a', t), -player.distance * 0.000002);
    drawRidge(mountainNear, 0.58, mixColor(PALETTE.mountainNear, '#191238', t), -player.distance * 0.000004);
    const { visible } = drawRoad(t, sunX);
    drawRivalsAndSprites(visible, t);
    // The player's car, bottom centre, rolling with the drift. The car is
    // deliberately LARGE (about 1.65x the old scale) and sits high enough
    // that the rear tires show in full (anchor H-150: the old H-84 cropped
    // the bottom ~60% of the tires off the frame) while still reading as
    // the hero of every screenshot.
    const carScale = ROAD.cameraDepth / (ROAD.cameraHeight * 1.15);
    drawCarAt(W / 2 + player.drift * 150, H - 150, carScale, race.playerColor, race.playerDark, {
      brake: race.input && race.input.down,
      boosting: player.boosting,
      roll: player.drift * 0.28,
      envT: t,
      number: '7',
      name: 'LANTERN GP',
    });
    // Drift smoke: screen-space puffs at the rear wheels. World-anchored
    // smoke exits the frame in a single step at race speed (the camera
    // outruns it), so the visible trail is painted where the wheels are.
    if (player.drifting) {
      for (let i = 0; i < 7; i += 1) {
        const s = Math.sin(frame * 12.9898 + i * 78.233) * 43758.5453;
        const f = s - Math.floor(s);
        const px = W / 2 + player.drift * 150 + (i % 2 === 0 ? -260 : 260) + (f - 0.5) * 160;
        const py = H - 150 + 40 + f * 44;
        const r = 15 + f * 26;
        ctx.fillStyle = `rgba(225,220,215,${0.26 + f * 0.2})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    drawPost(t, speedRatio, elapsed, frame);
  }

  resize();
  window.addEventListener('resize', resize);
  return { drawWorld, drawCarAt };
}
