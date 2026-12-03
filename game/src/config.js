// LANTERN COAST GP — every tuning number, colour and track anchor in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to the
// window, so no rule below depends on the screen size. Palette is locked:
// amber, coral, deep teal, indigo — golden hour fading to dusk across 3 laps.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Pseudo-3D road constants (segmentLength is the world unit). */
export const ROAD = {
  segmentLength: 200,
  rumbleLength: 3,
  lanes: 3,
  roadWidth: 2200,
  cameraHeight: 1150,
  cameraDepth: 0.84, // 1 / tan(fov/2), fov ~100 deg
  drawDistance: 230,
  fogDensity: 5,
};

/** Car physics (arcade): speeds are world units per second. */
export const CAR = {
  maxSpeed: 12000, // segmentLength / STEP
  accel: 2400, // maxSpeed / 5
  braking: -12000,
  decel: -2400,
  offRoadDecel: -8600,
  offRoadLimit: 3000,
  centrifugal: 420, // lateral push per unit curve at full speed (was 900: a
  // curve-18 corner pinned the car to the wall faster than steering could
  // answer; 420 keeps hairpins hard but survivable at braking speed)
  steer: 2.6,
  driftSteer: 3.4,
  grip: 0.92,
  boostSpeed: 15000,
  boostDrain: 0.45, // boost meter per second while boosting
  boostGainDraft: 0.25, // meter per second while drafting a rival
  boostGainPad: 0.5, // meter gained per boost pad
};

/** The race itself. */
export const RACE = {
  laps: 3,
  rivals: 5,
  startLights: 5,
  lightInterval: 0.7, // seconds between start lights
  resetSpeed: 0,
};

/**
 * The fishhook circuit, as control points in the flat (x, z) map plane.
 * Start/finish runs along the south coast; the hook sweeps east, a tight
 * hairpin turns it back west over the arch bridge, then the tunnel cuts the
 * headland and the cliff road returns to the start straight.
 */
export const TRACK_POINTS = [
  [0, 0], [700, 30], [1300, 120], [1650, 420], [1700, 800], [1500, 1150],
  [1100, 1300], [750, 1220], [500, 950], [350, 600], [280, 250], [350, -80],
  [150, -350], [-150, -300], [-250, -50], [-120, 120],
];

/** Segments are numbered along the loop; these fractions mark the landmarks. */
export const LANDMARKS = {
  bridgeCenter: 0.58, // arch bridge over the bay
  tunnelStart: 0.68, // tunnel mouth through the headland
  tunnelEnd: 0.78,
  hairpinCenter: 0.965, // the fishhook's hook — the tightest turn on the
  // circuit, a 180-degree hook just before the start straight
  lighthouseAt: 0.06, // striped lighthouse beside the start straight
};

export const PALETTE = {
  // sky — golden hour at the top of the frame, dusk indigo at the bottom
  skyTopDay: '#ff9a3d',
  skyMidDay: '#ff6b5e',
  skyLowDay: '#c94f7c',
  skyTopDusk: '#2b2a6b',
  skyMidDusk: '#7a3b8f',
  skyLowDusk: '#ff7a59',
  sunCore: '#fff3c4',
  sunGlow: '#ffb347',
  // sea + land
  seaDay: '#1b7f8e',
  seaDusk: '#143a6e',
  seaGlint: '#ffd98a',
  sand: '#e8b06a',
  grassDay: '#4f9e5f',
  grassDusk: '#2e5d4b',
  cliff: '#7a4a5e',
  mountainFar: '#5b4a8a',
  mountainNear: '#3d3468',
  // road
  roadLight: '#4a4556',
  roadDark: '#413d4d',
  rumbleLight: '#f2ead8',
  rumbleDark: '#c94f5e',
  lane: '#ffe9a8',
  // cars
  player: '#ff5a3c', // coral red player car
  playerDark: '#a92c1c',
  rivalColors: ['#2ec4b6', '#ffd166', '#7b61ff', '#f4f1de', '#ef476f'],
  ghost: '#9be7ff',
  // HUD
  panel: 'rgba(16, 20, 44, 0.62)',
  panelEdge: 'rgba(255, 233, 168, 0.55)',
  text: '#fff6e0',
  muted: '#b9c4e8',
  accent: '#ffb347',
  good: '#7dffb2',
  warn: '#ff6b5e',
};

export const FONT_DISPLAY = '900 italic 1px "Arial Black", "Segoe UI", system-ui, sans-serif';
export const FONT_BODY = '700 1px "Segoe UI", system-ui, sans-serif';

/** Where the best lap is kept between visits (this browser only). */
export const BEST_KEY = 'lantern-coast-gp.best-lap';
