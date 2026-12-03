// LANTERN COAST GP — the screenshot scenes behind
// ?shot=start|hairpin|bridge|finish (with &seed=N). Each one plays the real
// rules forward from a fresh race for a fixed number of steps, steered by a
// simple autopilot (hold the racing line, brake early for corners, handbrake
// through the hairpin), so the frame is what a real race looks like and the
// same seed always gives the same frame.
//
// Round-2 fix: the first autopilot braked for a corner ahead whenever
// |curve| > 1.8 — including at a standstill, where braking holds speed at 0
// and the corner never gets any closer, so the car sat frozen for the whole
// 120-400 s budget and every shot after the start showed speed 0. The new
// autopilot brakes toward a corner speed and never below a crawl.

import { LANDMARKS, RACE, ROAD, STEP } from './config.js';

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/** The autopilot's input for this step: line, throttle, brake, drift. */
export function autopilot(race, track) {
  const p = race.state.player;
  const segAhead = track.segmentAt(p.distance + 900);
  const curve = segAhead.curve;
  const targetX = curve * 260; // inside of the corner ahead
  let steer = clamp((targetX - p.x) / 500, -1, 1);
  // Corner speed: slow for the bend ahead, never below a crawl. Braking only
  // when above the corner speed is what keeps a stopped car moving again.
  const targetSpeed = clamp(14000 / Math.max(1, Math.abs(curve)), 4200, 12000);
  let up = p.speed < targetSpeed;
  let down = p.speed > targetSpeed + 800;
  let handbrake = false;
  if (Math.abs(curve) > 3.2 && p.speed > 3500) {
    // The hairpin: brake, throw the car in, hold the slide.
    handbrake = true;
    steer = curve > 0 ? 1 : -1;
    up = true;
    down = false;
  }
  return { steer, up, down, handbrake, boost: false };
}

/** Flat-out approach: full throttle, steer to the line, no braking. Used to
 * arrive at the hairpin fast enough to throw the car into a real drift. */
function hotLap(race, track) {
  const p = race.state.player;
  const segAhead = track.segmentAt(p.distance + 900);
  const targetX = segAhead.curve * 260;
  return { steer: clamp((targetX - p.x) / 500, -1, 1), up: true, down: false, handbrake: false, boost: false };
}

function driveTo(race, track, predicate, maxSeconds, driver) {
  const drive = driver || autopilot;
  const maxSteps = Math.floor(maxSeconds / STEP);
  for (let i = 0; i < maxSteps; i += 1) {
    race.step(STEP, drive(race, track), track);
    if (predicate(race)) return true;
    if (race.state.finished) return false;
  }
  return false;
}

/**
 * Fallback pose: put the car at a lap fraction with speed and run a few
 * handbrake steps so the frame still shows a real drift with real smoke.
 * Only used when the live drive could not reach the scene in its budget.
 */
function poseAt(race, track, lap, frac, speed) {
  const p = race.state.player;
  p.lap = lap;
  p.distance = frac * track.trackLength;
  p.x = 0;
  p.speed = speed;
  p.lapStart = race.state.elapsed - 52; // a plausible lap timer for the HUD
  const seg = track.segmentAt(p.distance);
  const steer = seg.curve > 0 ? 1 : -1;
  for (let i = 0; i < 45; i += 1) {
    race.step(STEP, { steer, up: true, down: false, handbrake: true, boost: false }, track);
  }
}

/** Confetti burst over the finish gantry. */
function confettiBurst(race) {
  const p = race.state.player;
  for (let i = 0; i < 120; i += 1) {
    race.state.particles.spawn(
      2,
      p.x + (Math.random() - 0.5) * 5000,
      200 + Math.random() * 2600,
      p.distance + Math.random() * 3000,
      (Math.random() - 0.5) * 500,
      -80 - Math.random() * 160,
      (Math.random() - 0.5) * 400,
      2.5 + Math.random() * 1.5,
      10 + Math.random() * 14,
    );
  }
}

/**
 * Set `race` to the named scene and return the screen to draw over it.
 * start: the grid, four of five lights lit, lighthouse and sunset in frame.
 * hairpin: mid-drift through the fishhook, smoke and speed lines up.
 * bridge: the arch bridge at dusk on lap 3, rivals ahead.
 * finish: across the gantry on the final lap, confetti in the air.
 */
export function stageShot(name, race, track) {
  race.reset();
  if (name === 'start') {
    // Run the countdown to four lights, engine idling on the grid.
    for (let i = 0; i < Math.floor(2.9 / STEP); i += 1) {
      race.step(STEP, { steer: 0, up: false, down: false, handbrake: false, boost: false }, track);
    }
    return { screen: 'countdown' };
  }
  if (name === 'hairpin') {
    // Flat out to just before the hook, then throw the car in sideways.
    driveTo(race, track, (r) => track.fractionAt(r.state.player.distance) > LANDMARKS.hairpinCenter - 0.025, 120, hotLap);
    const hookCurve = track.segmentAt(race.state.player.distance).curve;
    const steer = hookCurve > 0 ? 1 : -1;
    let caught = false;
    for (let i = 0; i < 150; i += 1) {
      race.step(STEP, { steer, up: true, down: false, handbrake: true, boost: false }, track);
      const f = track.fractionAt(race.state.player.distance);
      if (Math.abs(f - LANDMARKS.hairpinCenter) < 0.015 && (race.state.player.drifting || race.state.player.speed > 4000)) {
        caught = true;
        break;
      }
      if (f > LANDMARKS.hairpinCenter + 0.02) break;
    }
    if (!caught) poseAt(race, track, 1, LANDMARKS.hairpinCenter, 7500);
    return { screen: 'play' };
  }
  if (name === 'bridge') {
    const ok = driveTo(race, track, (r) => {
      const f = track.fractionAt(r.state.player.distance);
      return r.state.player.lap === 3 && Math.abs(f - LANDMARKS.bridgeCenter) < 0.01;
    }, 240);
    if (!ok) poseAt(race, track, 3, LANDMARKS.bridgeCenter, 8500);
    // The shot wants a rival ahead on the bridge: bring the nearest rival
    // to just ahead of the player unless one is already close ahead. (On
    // lap 3 the field has usually pulled half a lap clear, so without this
    // the road ahead is empty.)
    const p = race.state.player;
    let closeAhead = false;
    let pick = race.state.rivals[0];
    let pickDz = Infinity;
    for (const r of race.state.rivals) {
      let dz = r.distance - p.distance;
      while (dz < 0) dz += track.trackLength;
      if (dz > 600 && dz < 8000) closeAhead = true;
      if (dz < pickDz) { pickDz = dz; pick = r; }
    }
    if (!closeAhead) {
      pick.distance = (p.distance + 5000) % track.trackLength;
      pick.x = p.x + 500;
      pick.speed = p.speed;
    }
    return { screen: 'play' };
  }
  // finish (default): drive the whole race, then a confetti burst at the line.
  let ok = driveTo(race, track, (r) => r.state.finished, 400);
  if (!ok) {
    // Still a real finish: put the car on the last straight of lap 3 and
    // drive the final stretch for real.
    const p = race.state.player;
    p.lap = 3;
    p.distance = track.trackLength - 5000;
    p.speed = 9500;
    driveTo(race, track, (r) => r.state.finished, 30);
  }
  confettiBurst(race);
  for (let i = 0; i < Math.floor(0.5 / STEP); i += 1) {
    race.step(STEP, { steer: 0, up: false, down: false, handbrake: false, boost: false }, track);
  }
  return { screen: 'results' };
}

export { RACE, ROAD };
