// LANTERN COAST GP — the cars. The player's arcade physics (steering, grip,
// drift with a slide angle, off-road slowdown, wall bounce, drafting and
// boost), five rubber-band AI rivals on a racing line, the best-lap ghost,
// and the particle pool (tire smoke, contact sparks, finish confetti).
// No drawing here: the renderer turns these numbers into pixels.

import { CAR, RACE, ROAD } from './config.js';
import { clampRivalX, rivalBrain } from './ai.js';

const RIVAL_NAMES = ['MIRA', 'KAI', 'SABLE', 'JUNO', 'REEF'];
const RIVAL_SKILL = [0.93, 0.9, 0.87, 0.84, 0.8]; // base pace, fraction of top speed

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function createParticles() {
  const pool = [];
  for (let i = 0; i < 240; i += 1) {
    pool.push({ active: false, kind: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 1 });
  }
  function spawn(kind, x, y, z, vx, vy, vz, life, size) {
    for (const p of pool) {
      if (p.active) continue;
      p.active = true;
      p.kind = kind;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.life = life;
      p.max = life;
      p.size = size;
      return;
    }
  }
  function step(dt) {
    for (const p of pool) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy += (p.kind === 2 ? -260 : 60) * dt; // confetti falls, smoke rises
      p.vx *= 1 - 1.4 * dt;
      p.vz *= 1 - 1.4 * dt;
    }
  }
  return { pool, spawn, step };
}

export function createRace(track, random) {
  const player = {
    distance: 0,
    x: 0,
    speed: 0,
    drift: 0, // slide angle, radians; 0 = straight
    drifting: false,
    offRoad: false,
    boost: 0.4,
    boosting: false,
    lap: 1,
    lapStart: 0,
    lapTimes: [],
    bestLap: null,
    ghostSamples: [], // best-lap replay: { d, x } every 0.25 s of lap distance
    lapSamples: [],
    sampleTimer: 0,
    finished: false,
    finishTime: 0,
    position: 6,
    drafting: false,
    shake: 0,
  };
  const rivals = [];
  for (let i = 0; i < RACE.rivals; i += 1) {
    rivals.push({
      name: RIVAL_NAMES[i],
      colorIndex: i,
      distance: (i + 1) * 2400 + random() * 300, // staggered ahead on the grid
      x: (i % 2 === 0 ? -1 : 1) * (400 + i * 180),
      speed: 0,
      skill: RIVAL_SKILL[i],
      wobble: random() * Math.PI * 2,
      lap: 1,
      finished: false,
    });
  }
  const particles = createParticles();
  let wallCooldown = 0; // seconds until the next wall bounce may bite
  const state = {
    player,
    rivals,
    particles,
    elapsed: 0,
    countdown: 0, // seconds of start lights already shown
    started: false,
    finished: false,
  };

  function reset() {
    player.distance = 0;
    player.x = 0;
    player.speed = 0;
    player.drift = 0;
    player.drifting = false;
    player.boost = 0.4;
    player.lap = 1;
    player.lapStart = 0;
    player.lapTimes = [];
    player.bestLap = null;
    player.ghostSamples = [];
    player.lapSamples = [];
    player.finished = false;
    player.position = 6;
    state.elapsed = 0;
    state.countdown = 0;
    state.started = false;
    state.finished = false;
    for (let i = 0; i < rivals.length; i += 1) {
      rivals[i].distance = (i + 1) * 2400 + i * 60;
      rivals[i].x = (i % 2 === 0 ? -1 : 1) * (400 + i * 180);
      rivals[i].speed = 0;
      rivals[i].lap = 1;
      rivals[i].finished = false;
    }
    for (const p of particles.pool) p.active = false;
  }

  function recordLapSample() {
    player.lapSamples.push({ d: player.distance, x: player.x });
  }

  function completeLap() {
    const lapTime = state.elapsed - player.lapStart;
    player.lapTimes.push(lapTime);
    if (player.bestLap === null || lapTime < player.bestLap) {
      player.bestLap = lapTime;
      player.ghostSamples = player.lapSamples.slice();
    }
    player.lapSamples = [];
    player.lapStart = state.elapsed;
    player.lap += 1;
    if (player.lap > RACE.laps) {
      player.finished = true;
      player.finishTime = state.elapsed;
      state.finished = true;
    }
  }

  /** One fixed step of the player. `input` has steer (-1..1), up, down, handbrake, boost. */
  function stepPlayer(dt, input, track) {
    const p = player;
    const seg = track.segmentAt(p.distance + 60);
    const speedRatio = p.speed / CAR.maxSpeed;

    // Longitudinal: accelerate, brake, coast, off-road drag, boost.
    p.boosting = input.boost && p.boost > 0.05 && p.speed > 1000;
    if (p.boosting) p.boost = Math.max(0, p.boost - CAR.boostDrain * dt);
    const top = p.boosting ? CAR.boostSpeed : CAR.maxSpeed;
    if (input.up) p.speed += CAR.accel * dt * (p.boosting ? 1.6 : 1);
    else if (input.down) p.speed += CAR.braking * dt;
    else p.speed += CAR.decel * dt;
    p.offRoad = Math.abs(p.x) > ROAD.roadWidth;
    if (p.offRoad) {
      p.speed += CAR.offRoadDecel * dt;
      if (p.speed > CAR.offRoadLimit) p.speed = Math.max(CAR.offRoadLimit, p.speed + CAR.offRoadDecel * dt);
    }
    p.speed = clamp(p.speed, 0, top);

    // Steering: less bite at very low speed, more slide while drifting.
    const steerAuthority = 2600 * (0.35 + 0.65 * speedRatio);
    const wantDrift = input.handbrake || (Math.abs(input.steer) > 0.85 && speedRatio > 0.72);
    p.drifting = wantDrift && speedRatio > 0.3;
    if (p.drifting) {
      p.drift += (input.steer * 0.55 - p.drift) * Math.min(1, dt * 5);
      p.x += input.steer * steerAuthority * 0.55 * dt;
      p.x += p.drift * p.speed * 0.55 * dt; // the slide carries the car sideways
      p.speed -= 260 * dt;
      if (random() < 0.75) {
        // Smoke trails just AHEAD of the camera plane (dz ~ +200): spawning
        // it behind the car (distance - 100) put it behind the camera, where
        // the projector culls it and no smoke was ever visible.
        particles.spawn(0, p.x + (random() - 0.5) * 300, 0, p.distance + 200, (random() - 0.5) * 260, 120 + random() * 160, -p.speed * 0.25, 0.7 + random() * 0.5, 26 + random() * 30);
      }
    } else {
      p.drift += (0 - p.drift) * Math.min(1, dt * 8);
      p.x += input.steer * steerAuthority * dt;
    }

    // Centrifugal push on corners: a right-hand bend (curve > 0) throws the
    // car to the outside (left); the hairpin only holds if you brake for it.
    p.x -= seg.curve * speedRatio * speedRatio * CAR.centrifugal * dt;

    // Walls: the cliff edge and the sea wall bounce the car back with sparks.
    // One bounce per 0.4 s at most: without the cooldown a car pinned against
    // the wall lost 38% of its speed every single step and could never recover.
    wallCooldown = Math.max(0, wallCooldown - dt);
    const wall = ROAD.roadWidth + 1500;
    if ((p.x > wall || p.x < -wall) && wallCooldown <= 0) {
      wallCooldown = 0.4;
      p.x = clamp(p.x, -wall, wall);
      p.speed *= 0.62;
      p.shake = 0.35;
      for (let i = 0; i < 10; i += 1) {
        particles.spawn(1, p.x, 40 + random() * 80, p.distance + 150, (random() - 0.5) * 900, 200 + random() * 500, (random() - 0.5) * 300, 0.4 + random() * 0.3, 6 + random() * 8);
      }
    } else if (p.x > wall || p.x < -wall) {
      p.x = clamp(p.x, -wall, wall);
    }
    if (p.shake > 0) p.shake = Math.max(0, p.shake - dt);

    // Boost pads on the road.
    for (const s of seg.sprites) {
      if (s.kind === 'boostpad' && Math.abs(p.distance - (seg.index * ROAD.segmentLength)) < 220) {
        p.boost = Math.min(1, p.boost + CAR.boostGainPad * dt * 8);
      }
    }

    // Drafting: tucked behind a rival, the boost meter fills.
    p.drafting = false;
    for (const r of rivals) {
      const dz = r.distance - p.distance;
      if (dz > 0 && dz < 700 && Math.abs(r.x - p.x) < 500) {
        p.drafting = true;
        p.boost = Math.min(1, p.boost + CAR.boostGainDraft * dt);
      }
      // Contact: a nudge, sparks, both cars lose a little speed.
      if (Math.abs(dz) < 380 && Math.abs(r.x - p.x) < 320) {
        const push = p.x < r.x ? -1 : 1;
        p.x += push * 260 * dt * 8;
        p.speed *= 1 - 0.4 * dt;
        if (random() < 0.3) {
          particles.spawn(1, p.x + push * 160, 60, p.distance + 100, push * 500, 300, 0, 0.35, 7);
        }
      }
    }

    p.distance += p.speed * dt;
    state.elapsed += dt;

    // Lap timing + ghost sampling.
    p.sampleTimer += dt;
    if (p.sampleTimer >= 0.25) {
      p.sampleTimer = 0;
      recordLapSample();
    }
    if (p.distance >= track.trackLength) {
      p.distance -= track.trackLength;
      completeLap();
    }

    // Position: rank by total race progress (laps + distance).
    const myProgress = (p.lap - 1) * track.trackLength + p.distance;
    let pos = 1;
    for (const r of rivals) {
      const rp = (r.lap - 1) * track.trackLength + r.distance;
      if (rp > myProgress) pos += 1;
    }
    p.position = pos;
  }

  /** One fixed step of a rival: racing line, corner braking, rubber-band pace. */
  function stepRival(dt, r, track) {
    const myProgress = (player.lap - 1) * track.trackLength + player.distance;
    const gap = (r.lap - 1) * track.trackLength + r.distance - myProgress;
    const { target, lineX } = rivalBrain(r, gap, track, state.elapsed);
    if (r.speed < target) r.speed = Math.min(target, r.speed + CAR.accel * 0.9 * dt);
    else r.speed = Math.max(target, r.speed + CAR.braking * 0.5 * dt);
    r.x += clamp(lineX - r.x, -1, 1) * 1500 * dt;
    r.x = clampRivalX(r.x);
    r.distance += r.speed * dt;
    if (r.distance >= track.trackLength) {
      r.distance -= track.trackLength;
      r.lap += 1;
      if (r.lap > RACE.laps) r.finished = true;
    }
    // Keep rivals from piling through each other: the one behind lifts.
    for (const other of rivals) {
      if (other === r) continue;
      const dz = other.distance - r.distance;
      if (Math.abs(dz) < 320 && Math.abs(other.x - r.x) < 320) {
        if (dz > 0) r.speed *= 1 - 0.5 * dt;
      }
    }
  }

  function step(dt, input, track) {
    if (!state.started) {
      state.countdown += dt;
      if (state.countdown >= RACE.startLights * RACE.lightInterval + 0.4) state.started = true;
      return;
    }
    if (state.finished) {
      // After the finish, the car coasts down, the drift unwinds (the car
      // crossed the line sideways out of the last corner; without this the
      // results screen kept the tilt) and confetti keeps falling.
      player.speed = Math.max(0, player.speed - CAR.decel * 2 * dt);
      player.drift += (0 - player.drift) * Math.min(1, dt * 8);
      player.distance += player.speed * dt;
      if (player.distance >= track.trackLength) player.distance -= track.trackLength;
      particles.step(dt);
      return;
    }
    stepPlayer(dt, input, track);
    for (const r of rivals) stepRival(dt, r, track);
    particles.step(dt);
  }

  /** The ghost car (best-lap replay) at the player's current lap distance, or null. */
  function ghostAt() {
    if (player.ghostSamples.length === 0 || player.lap > RACE.laps) return null;
    let best = null;
    let bestD = Infinity;
    for (const s of player.ghostSamples) {
      const d = Math.abs(s.d - player.distance);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return bestD < 900 ? best : null;
  }

  reset();
  return { state, reset, step, ghostAt };
}
