// LANTERN COAST GP — the HUD and the screens. Glass panels over the world:
// the big speed number with its gauge and boost bar, the lap counter with
// lap times (best lap highlighted), the position tag, the fishhook minimap,
// the five start lights, the GO! flash, the FINAL LAP banner, the title
// screen with its car colour picker, and the results screen with confetti.
// All text is drawn from the system stack with heavy styling — no font files.

import { FIELD, PALETTE, RACE, ROAD } from './config.js';

const W = FIELD.width;
const H = FIELD.height;

function display(size) {
  return `900 italic ${size}px "Arial Black", "Segoe UI", system-ui, sans-serif`;
}
function body(size) {
  return `700 ${size}px "Segoe UI", system-ui, sans-serif`;
}
function fmtTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

function glass(ctx, x, y, w, h, radius = 14) {
  ctx.fillStyle = PALETTE.panel;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function text(ctx, value, x, y, size, color, align = 'left', font = body) {
  ctx.font = font(size);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  try {
    ctx.letterSpacing = '1px';
  } catch { /* older canvas: ignore */ }
  ctx.fillText(value, x, y);
}

export function createHud() {
  /** The speed gauge + boost bar, bottom right. */
  function drawSpeed(ctx, race) {
    const p = race.state.player;
    const kmh = Math.round((p.speed / 12000) * 320);
    const x = W - 236;
    const y = H - 158;
    glass(ctx, x, y, 212, 134);
    // Radial gauge arc.
    const cx = x + 44;
    const cy = y + 62;
    ctx.lineWidth = 9;
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(cx, cy, 34, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();
    ctx.strokeStyle = p.boosting ? PALETTE.good : PALETTE.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, 34, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * Math.min(1, p.speed / 15000)));
    ctx.stroke();
    text(ctx, String(kmh), x + 106, y + 66, 46, PALETTE.text, 'center', display);
    text(ctx, 'km/h', x + 106, y + 92, 15, PALETTE.muted, 'center');
    // Boost bar.
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x + 16, y + 108, 180, 10);
    ctx.fillStyle = p.boosting ? PALETTE.good : '#7dffb2';
    ctx.fillRect(x + 16, y + 108, 180 * p.boost, 10);
    text(ctx, p.boosting ? 'BOOST!' : 'BOOST — SHIFT', x + 106, y + 130, 11, PALETTE.muted, 'center');
  }

  /** Lap counter + lap times, top left. */
  function drawLaps(ctx, race) {
    const p = race.state.player;
    // The panel grows with the lap history: a fixed 108 px panel let the
    // second and third history rows spill out over the world below it.
    const panelH = Math.max(108, 104 + 20 * p.lapTimes.length);
    glass(ctx, 24, 20, 250, panelH);
    text(ctx, `LAP ${Math.min(p.lap, RACE.laps)}/${RACE.laps}`, 40, 58, 30, PALETTE.text, 'left', display);
    // After the finish the "current" lap timer is 0:00.000 (lap 4 never
    // starts); show the total instead.
    const current = race.state.finished ? p.finishTime : race.state.elapsed - p.lapStart;
    text(ctx, fmtTime(current), 40, 88, 20, PALETTE.accent, 'left');
    let y = 112;
    for (let i = 0; i < p.lapTimes.length; i += 1) {
      const t = p.lapTimes[i];
      const isBest = p.bestLap !== null && t === p.bestLap;
      text(ctx, `LAP ${i + 1}`, 40, y, 14, PALETTE.muted, 'left');
      text(ctx, fmtTime(t), 258, y, 14, isBest ? PALETTE.good : PALETTE.text, 'right');
      if (isBest) text(ctx, 'BEST', 150, y, 12, PALETTE.good, 'left');
      y += 20;
    }
    if (p.bestLap !== null && p.lapTimes.length === 0) {
      text(ctx, `BEST ${fmtTime(p.bestLap)}`, 40, y, 14, PALETTE.good, 'left');
    }
  }

  /** Position tag, top right. */
  function drawPosition(ctx, race) {
    const p = race.state.player;
    glass(ctx, W - 150, 20, 126, 76);
    text(ctx, `P${p.position}`, W - 87, 66, 34, PALETTE.text, 'center', display);
    text(ctx, `of ${RACE.rivals + 1}`, W - 87, 86, 13, PALETTE.muted, 'center');
  }

  /** The fishhook minimap, bottom left, with every car as a dot. */
  function drawMinimap(ctx, race, track) {
    const x = 24;
    const y = H - 178;
    const w = 220;
    const h = 154;
    glass(ctx, x, y, w, h);
    text(ctx, 'LANTERN COAST', x + 14, y + 22, 12, PALETTE.muted, 'left');
    const pad = 16;
    const iw = w - pad * 2;
    const ih = h - pad * 2 - 18;
    const pts = track.map;
    ctx.strokeStyle = 'rgba(255,233,168,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const px = x + pad + pts[i].x * iw;
      const py = y + 30 + pts[i].y * ih;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    // Start line tick.
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(x + pad + pts[0].x * iw - 4, y + 30 + pts[0].y * ih - 4, 8, 8);
    function dot(distance, color, r) {
      const f = ((distance % track.trackLength) + track.trackLength) % track.trackLength / track.trackLength;
      const idx = Math.floor(f * pts.length) % pts.length;
      const px = x + pad + pts[idx].x * iw;
      const py = y + 30 + pts[idx].y * ih;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const ghost = race.ghostAt();
    if (ghost) dot(ghost.d, PALETTE.ghost, 3);
    for (const r of race.state.rivals) dot(r.distance, PALETTE.rivalColors[r.colorIndex], 3.5);
    dot(race.state.player.distance, '#ffffff', 5);
    ctx.strokeStyle = '#ff5a3c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x + pad + pts[Math.floor(((race.state.player.distance % track.trackLength) / track.trackLength) * pts.length) % pts.length].x * iw, y + 30 + pts[Math.floor(((race.state.player.distance % track.trackLength) / track.trackLength) * pts.length) % pts.length].y * ih, 8, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** The five start lights + GO! flash, top centre. */
  function drawStartLights(ctx, race) {
    const shown = Math.min(RACE.startLights, Math.floor(race.state.countdown / RACE.lightInterval));
    const cx = W / 2;
    const cy = 56;
    glass(ctx, cx - 150, cy - 26, 300, 52);
    for (let i = 0; i < RACE.startLights; i += 1) {
      const lit = i < shown;
      ctx.fillStyle = lit ? '#ff2d1e' : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(cx - 112 + i * 56, cy, 18, 0, Math.PI * 2);
      ctx.fill();
      if (lit) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,45,30,0.35)';
        ctx.beginPath();
        ctx.arc(cx - 112 + i * 56, cy, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    if (race.state.started && race.state.elapsed < 1.2) {
      const a = 1 - race.state.elapsed / 1.2;
      ctx.save();
      ctx.globalAlpha = a;
      text(ctx, 'GO!', cx, 170, 84, PALETTE.good, 'center', display);
      ctx.restore();
    }
  }

  /** FINAL LAP / FINISH banners, centre. */
  function drawBanners(ctx, race) {
    const p = race.state.player;
    if (!race.state.started || race.state.finished) return;
    if (p.lap === RACE.laps && p.lapTimes.length === RACE.laps - 1 && p.distance < trackLen(race) * 0.12) {
      banner(ctx, 'FINAL LAP', PALETTE.accent);
    }
  }
  function trackLen(race) {
    return race.track.trackLength;
  }
  function banner(ctx, value, color) {
    ctx.save();
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = 'rgba(16,20,44,0.72)';
    ctx.fillRect(W / 2 - 260, 150, 520, 74);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.strokeRect(W / 2 - 260, 150, 520, 74);
    text(ctx, value, W / 2, 202, 44, color, 'center', display);
    ctx.restore();
  }

  /** Title screen: animated by the world behind it; colour picker; controls. */
  function drawTitle(ctx, race, ui) {
    ctx.fillStyle = 'rgba(13,13,26,0.45)';
    ctx.fillRect(0, 0, W, H);
    text(ctx, 'LANTERN COAST GP', W / 2, 150, 72, PALETTE.text, 'center', display);
    text(ctx, 'A GOLDEN-HOUR CLIFF CIRCUIT  •  3 LAPS  •  6 CARS', W / 2, 196, 18, PALETTE.accent, 'center');
    // Colour picker.
    text(ctx, 'PICK YOUR CAR', W / 2, 268, 16, PALETTE.muted, 'center');
    const colors = ['#ff5a3c', '#2ec4b6', '#ffd166', '#7b61ff', '#ef476f'];
    const names = ['CORAL', 'TEAL', 'GOLD', 'VIOLET', 'ROSE'];
    for (let i = 0; i < colors.length; i += 1) {
      const cx = W / 2 - 180 + i * 90;
      const cy = 310;
      ctx.fillStyle = colors[i];
      ctx.beginPath();
      ctx.arc(cx, cy, 30, 0, Math.PI * 2);
      ctx.fill();
      if (ui.colorIndex === i) {
        ctx.strokeStyle = '#fff6e0';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, 38, 0, Math.PI * 2);
        ctx.stroke();
      }
      text(ctx, names[i], cx, 360, 12, ui.colorIndex === i ? PALETTE.text : PALETTE.muted, 'center');
    }
    text(ctx, 'PRESS ENTER  —  OR CLICK TO RACE', W / 2, 440, 26, PALETTE.text, 'center', display);
    text(ctx, 'Steer ← → / A D    Accelerate ↑ / W    Brake ↓ / S    Handbrake SPACE    Boost SHIFT', W / 2, 490, 16, PALETTE.muted, 'center');
    text(ctx, 'Reset R    Mute M    Pause P', W / 2, 518, 16, PALETTE.muted, 'center');
    if (ui.bestLap) text(ctx, `BEST LAP  ${fmtTime(ui.bestLap)}`, W / 2, 570, 18, PALETTE.good, 'center');
    text(ctx, 'LANTERN COAST — AN ORIGINAL CIRCUIT. NO NETWORK, NO ADS, JUST THE SEA AND THE SUN.', W / 2, 690, 12, PALETTE.muted, 'center');
  }

  /** Results screen after the finish, with confetti behind it. */
  function drawResults(ctx, race) {
    const p = race.state.player;
    ctx.fillStyle = 'rgba(13,13,26,0.5)';
    ctx.fillRect(0, 0, W, H);
    const x = W / 2 - 300;
    const y = 130;
    glass(ctx, x, y, 600, 440);
    // Chequered strip across the top of the panel.
    for (let i = 0; i < 15; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? '#f2ead8' : '#14141c';
      ctx.fillRect(x + i * 40, y, 40, 22);
    }
    text(ctx, 'FINISH', W / 2, y + 92, 54, PALETTE.text, 'center', display);
    text(ctx, `YOU FINISHED  P${p.position}  OF ${RACE.rivals + 1}`, W / 2, y + 132, 20, PALETTE.accent, 'center');
    text(ctx, `TOTAL  ${fmtTime(p.finishTime)}`, W / 2, y + 180, 24, PALETTE.text, 'center');
    let ly = y + 226;
    for (let i = 0; i < p.lapTimes.length; i += 1) {
      const t = p.lapTimes[i];
      const isBest = p.bestLap !== null && t === p.bestLap;
      text(ctx, `LAP ${i + 1}`, W / 2 - 180, ly, 18, PALETTE.muted, 'left');
      text(ctx, fmtTime(t), W / 2 + 180, ly, 18, isBest ? PALETTE.good : PALETTE.text, 'right');
      if (isBest) text(ctx, '★ BEST', W / 2 - 40, ly, 16, PALETTE.good, 'center');
      ly += 30;
    }
    text(ctx, 'PRESS R TO RACE AGAIN', W / 2, y + 400, 22, PALETTE.text, 'center', display);
  }

  function drawPaused(ctx) {
    ctx.fillStyle = 'rgba(13,13,26,0.55)';
    ctx.fillRect(0, 0, W, H);
    text(ctx, 'PAUSED', W / 2, 330, 56, PALETTE.text, 'center', display);
    text(ctx, 'PRESS P TO RESUME', W / 2, 380, 20, PALETTE.muted, 'center');
  }

  return { drawSpeed, drawLaps, drawPosition, drawMinimap, drawStartLights, drawBanners, drawTitle, drawResults, drawPaused, fmtTime };
}
