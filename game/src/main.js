// LANTERN COAST GP — boot and the one loop. Input is read every frame, the
// race advances in fixed 1/60 s steps (several in a slow frame, none in a
// fast one), and the renderer paints what is there. The game moves between
// five screens: title, countdown (start lights), play, paused, results.
//
// ?seed=N fixes the race. ?shot=start|hairpin|bridge|finish (with &seed=N)
// stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.

import { BEST_KEY, FIELD, PALETTE, RACE, STEP } from './config.js';
import { createRandom } from './random.js';
import { createTrack } from './track.js';
import { createRace } from './car.js';
import { createAudio } from './audio.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, ACTION_RESET, createInput } from './input.js';
import { createRenderer } from './renderer.js';
import { createHud } from './hud.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const random = createRandom(seed);
const track = createTrack(random);
const race = createRace(track, random);
const audio = createAudio();
const renderer = createRenderer(canvas, track);
const hud = createHud();

// The player's colour, picked on the title screen (index into the picker).
const CAR_COLORS = [
  { color: '#ff5a3c', dark: '#a92c1c', name: 'CORAL' },
  { color: '#2ec4b6', dark: '#14655e', name: 'TEAL' },
  { color: '#ffd166', dark: '#a67c1e', name: 'GOLD' },
  { color: '#7b61ff', dark: '#3d2f8f', name: 'VIOLET' },
  { color: '#ef476f', dark: '#8f2440', name: 'ROSE' },
];
race.playerColor = CAR_COLORS[0].color;
race.playerDark = CAR_COLORS[0].dark;
race.track = track;

function readBest() {
  try {
    return Number.parseFloat(window.localStorage.getItem(BEST_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best lap then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, race, track);
  race.input = { steer: 0, up: false, down: false, handbrake: false, boost: false };
  let painted = 0;
  let shotFrame = 0;
  function paint() {
    renderer.drawWorld(race, 12 + shotFrame * 0.05, shotFrame);
    drawScreen(scene.screen, 0);
    painted += 1;
    shotFrame += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function drawScreen(screen, ui) {
  const ctx = canvas.getContext('2d');
  const p = race.state.player;
  if (screen === 'title') {
    hud.drawTitle(ctx, race, ui);
    return;
  }
  if (screen === 'countdown') {
    hud.drawLaps(ctx, race);
    hud.drawPosition(ctx, race);
    hud.drawSpeed(ctx, race);
    hud.drawMinimap(ctx, race, track);
    hud.drawStartLights(ctx, race);
    return;
  }
  hud.drawLaps(ctx, race);
  hud.drawPosition(ctx, race);
  hud.drawSpeed(ctx, race);
  hud.drawMinimap(ctx, race, track);
  if (!race.state.started) hud.drawStartLights(ctx, race);
  else hud.drawBanners(ctx, race);
  if (screen === 'paused') hud.drawPaused(ctx);
  else if (screen === 'results') hud.drawResults(ctx, race);
  if (audio.muted) {
    // Bottom-left, below the minimap: the old spot (bottom-right) printed
    // over the speed panel's BOOST label.
    ctx.font = '700 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = PALETTE.muted;
    ctx.textAlign = 'left';
    ctx.fillText('MUTED — M TO UNMUTE', 24, FIELD.height - 16);
  }
}

function runGame() {
  const input = createInput(canvas);
  let screen = 'title';
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let frame = 0;
  let elapsed = 0;
  const ui = { colorIndex: 0, bestLap: best || null };
  let confettiDone = false;

  function announce(message) {
    status.textContent = message;
  }

  function startRace() {
    audio.unlock();
    race.reset();
    race.playerColor = CAR_COLORS[ui.colorIndex].color;
    race.playerDark = CAR_COLORS[ui.colorIndex].dark;
    race.input = { steer: 0, up: false, down: false, handbrake: false, boost: false };
    accumulator = 0;
    confettiDone = false;
    screen = 'countdown';
    announce('Lantern Coast GP. Five lights, then go.');
  }

  function finishRace() {
    screen = 'results';
    if (race.state.player.bestLap && (!best || race.state.player.bestLap < best)) {
      best = race.state.player.bestLap;
      saveBest(best);
      ui.bestLap = best;
    }
    audio.crowd();
    announce(`Finished P${race.state.player.position}. Total ${hud.fmtTime(race.state.player.finishTime)}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    const click = input.takeClick();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Muted.' : 'Sound on.');
    }
    if (screen === 'title') {
      if (click) {
        // Colour picker swatches: five circles centred on y=310.
        for (let i = 0; i < CAR_COLORS.length; i += 1) {
          const cx = FIELD.width / 2 - 180 + i * 90;
          if (Math.hypot(click.x - cx, click.y - 310) < 42) {
            ui.colorIndex = i;
            break;
          }
        }
      }
      if (actions & ACTION_CONFIRM) startRace();
      return;
    }
    if (actions & ACTION_RESET && (screen === 'countdown' || screen === 'play' || screen === 'results')) {
      startRace();
      return;
    }
    if (screen === 'countdown' || screen === 'play') {
      if (actions & ACTION_PAUSE) {
        screen = 'paused';
        announce('Paused.');
      }
    } else if (screen === 'paused') {
      if (actions & ACTION_PAUSE || actions & ACTION_CONFIRM) {
        screen = race.state.started ? 'play' : 'countdown';
        announce('Racing.');
      }
    } else if (screen === 'results') {
      if (actions & ACTION_CONFIRM) startRace();
    }
  }

  function step() {
    const pedals = input.pedals();
    const raceInput = {
      steer: input.steer(),
      up: pedals.up,
      down: pedals.down,
      handbrake: pedals.handbrake,
      boost: pedals.boost,
    };
    race.input = raceInput;
    race.step(STEP, raceInput, track);
    audio.update(
      Math.min(1, race.state.player.speed / 12000),
      race.state.player.drifting,
      race.state.player.boosting,
    );
    if (race.state.finished && screen !== 'results') {
      if (!confettiDone) {
        confettiDone = true;
        for (let i = 0; i < 140; i += 1) {
          race.state.particles.spawn(
            2,
            race.state.player.x + (Math.random() - 0.5) * 5000,
            200 + Math.random() * 2600,
            race.state.player.distance + Math.random() * 3000,
            (Math.random() - 0.5) * 500,
            -80 - Math.random() * 160,
            (Math.random() - 0.5) * 400,
            2.5 + Math.random() * 1.5,
            10 + Math.random() * 14,
          );
        }
      }
      finishRace();
    }
  }

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    elapsed += dt;
    frame += 1;
    handleActions();
    if (screen === 'title') {
      // The title screen idles over a slow autopilot cruise of the coast road.
      race.step(STEP, { steer: Math.sin(elapsed * 0.1) * 0.2, up: true, down: false, handbrake: false, boost: false }, track);
      race.state.player.distance %= track.trackLength;
    } else if (screen === 'countdown' || screen === 'play') {
      accumulator += dt;
      while (accumulator >= STEP && (screen === 'countdown' || screen === 'play')) {
        step();
        accumulator -= STEP;
        if (screen === 'results') break;
      }
      if (race.state.started && screen === 'countdown') screen = 'play';
    } else if (screen === 'results') {
      // Confetti keeps falling over the results panel.
      race.state.particles.step(STEP);
    } else {
      accumulator = 0;
    }
    renderer.drawWorld(race, elapsed, frame);
    drawScreen(screen, ui);
  }

  // Leaving the tab pauses a running race rather than letting rivals pull away unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'play') {
      screen = 'paused';
      announce('Paused.');
    }
  });

  announce('Lantern Coast GP. Press Enter or click to race.');
  requestAnimationFrame(tick);
}

if (shot) runShot(shot);
else runGame();
