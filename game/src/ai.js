// LANTERN COAST GP — the rival brain. Each AI driver reads the corner ahead,
// brakes early for it, holds a personal racing line (cutting to the inside of
// the bend, with its own wobble so no two rivals drive identically), and
// rubber-bands to the player: easing off when it pulls too far ahead, pushing
// harder when it falls too far behind, so the field stays close all race.

import { CAR, RACE, ROAD } from './config.js';

/**
 * The rival's target speed and racing-line offset for this step.
 * `gap` is the rival's race progress minus the player's, in world units.
 */
export function rivalBrain(rival, gap, track, elapsed) {
  const segAhead = track.segmentAt(rival.distance + 1200);
  let target = CAR.maxSpeed * rival.skill;
  target /= 1 + Math.abs(segAhead.curve) * 0.11; // brake early for corners
  if (gap > 9000) target *= 0.9; // too far ahead: ease off, keep the field close
  else if (gap < -9000) target *= 1.07; // too far behind: catch up
  // Racing line: cut to the inside of the corner ahead (a right-hand bend,
  // curve > 0, has its inside on the right), with a personal wobble.
  const lineX = segAhead.curve * 260 + Math.sin(elapsed * 0.5 + rival.wobble) * 260;
  return { target, lineX };
}

/** Clamp a rival's lateral position to the road (rivals never leave the tarmac). */
export function clampRivalX(x) {
  return Math.min(ROAD.roadWidth - 200, Math.max(-ROAD.roadWidth + 200, x));
}

export { RACE };
