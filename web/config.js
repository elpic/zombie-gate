// Shared world layout & content tables — mirrors src/zombie_gate.blood.
export const WORLD_W = 1280;
export const WORLD_H = 720;
export const WAVES = 10;
export const START_GOLD = 260;
export const GATE_MAX_HP = 1000;

// Central castle stronghold; the eight approach roads converge on it from every direction.
export const CASTLE = { x: 640, y: 350, rOuter: 182, rInner: 152, rGate: 176, rLight: 190 };
export const GATE_POS = { x: 640, y: 350 };

// Outer ring pads between the roads + inner courtyard pads (same order as the Blood core).
export const PADS = [
  { x: 917, y: 451 }, { x: 727, y: 590 }, { x: 532, y: 581 }, { x: 327, y: 496 },
  { x: 363, y: 249 }, { x: 539, y: 73 }, { x: 760, y: 92 }, { x: 953, y: 204 },
  { x: 548, y: 284 }, { x: 732, y: 284 }, { x: 548, y: 416 }, { x: 732, y: 416 },
];

// Fixed mausoleum crypt positions (sim px) — mirrored as steering obstacles in the Blood core.
export const CRYPTS = [[1021, 559], [929, 117], [177, 289], [262, 114]];

// Two complete cobbled roads from outside the valley into the castle gates.
// (Zombies themselves now roam freely across the valley.)
export function chaikin(pts, iterations = 3) {
  let out = pts.map((p) => [p[0], p[1]]);
  for (let it = 0; it < iterations; it++) {
    const nx = [[out[0][0], out[0][1]]];
    for (let i = 0; i + 1 < out.length; i++) {
      const a = out[i], b = out[i + 1];
      nx.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      nx.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    nx.push([out[out.length - 1][0], out[out.length - 1][1]]);
    out = nx;
  }
  return out;
}

export function buildLaneMetrics(pts) {
  const cum = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cum.push(total);
  }
  return { pts, cum, total };
}

// Road A: west road to the west gate (448,350). Road B: south-east road to the SE gate.
export const ROAD_WP = [
  [[-120, 474], [110, 478], [240, 408], [360, 405], [452, 350]],
  [[1120, 840], [1030, 660], [890, 610], [815, 550], [773, 483]],
];
export const ROADS = ROAD_WP.map((wp) => buildLaneMetrics(chaikin(wp, 3)));
export const ROAD_TILE = 28.7; // world-texture tile size (sim px) matching the courtyard floor

export const LAYERS = {
  grass: 0, dirt: 1, cobble: 2, stone: 3, wood: 4, roof: 5,
  metal: 6, banner: 7, noise: 8, crystal: 9, bark: 10, fog: 11,
};
export const LAYER_COUNT = 12;
export const TEX_NAMES = ['grass', 'dirt', 'cobble', 'stone', 'wood', 'roof', 'metal', 'banner', 'noise', 'crystal', 'bark', 'fog'];

export const TOWERS = [
  {
    id: 0, key: 'ranger', name: 'Watchtower', tag: 'Ranger',
    desc: 'Swift bolts that pick off the closest walker closing on the castle.',
    cost: 70, upgrade: [60, 95],
    color: [0.95, 0.72, 0.32], light: [1.0, 0.72, 0.38],
    icon: 'ranger',
  },
  {
    id: 1, key: 'bombard', name: 'Bombard', tag: 'Mortar',
    desc: 'Lobbed iron shot. Splash damage shreds clustered hordes.',
    cost: 115, upgrade: [95, 150],
    color: [1.0, 0.45, 0.2], light: [1.0, 0.48, 0.2],
    icon: 'bombard',
  },
  {
    id: 2, key: 'frost', name: 'Frost Spire', tag: 'Control',
    desc: 'Shatters into hoarfrost, slowing every zombie caught in the burst.',
    cost: 85, upgrade: [70, 110],
    color: [0.35, 0.8, 1.0], light: [0.35, 0.78, 1.0],
    icon: 'frost',
  },
  {
    id: 3, key: 'tesla', name: 'Storm Coil', tag: 'Chain',
    desc: 'Arc lightning leaps between nearby zombies, burning each in turn.',
    cost: 140, upgrade: [110, 170],
    color: [0.65, 0.72, 1.0], light: [0.62, 0.72, 1.0],
    icon: 'tesla',
  },
];

// Mirror of tower_stats() in Blood (for range rings / stat panel).
export function towerStats(kind, level) {
  const lv = Math.max(1, level || 1);
  const extra = lv - 1;
  switch (kind) {
    case 0: {
      const d = 15 * (lv === 2 ? 1.55 : lv >= 3 ? 1.55 * 1.55 : 1);
      return {
        dmg: d, range: 155 * (1 + 0.08 * extra), cd: 0.62 * (1 - 0.1 * extra),
        aoe: 0, slow: 0, chains: 1,
      };
    }
    case 1: {
      const d = 42 * (lv === 2 ? 1.65 : lv >= 3 ? 1.65 * 1.75 : 1);
      return {
        dmg: d, range: 170 * (1 + 0.1 * extra), cd: 1.9 * (1 - 0.08 * extra),
        aoe: 58 + 6 * extra, slow: 0, chains: 1,
      };
    }
    case 2: {
      const d = 6 * (lv === 2 ? 1.5 : lv >= 3 ? 1.5 * 1.6 : 1);
      return {
        dmg: d, range: 132 * (1 + 0.08 * extra), cd: 0.95 * (1 - 0.08 * extra),
        aoe: 42 + 5 * extra, slow: 0.55 - 0.07 * Math.min(extra, 2), chains: 1,
      };
    }
    default: {
      const d = 28 * (lv === 2 ? 1.6 : lv >= 3 ? 1.6 * 1.6 : 1);
      return {
        dmg: d, range: 148 * (1 + 0.1 * extra), cd: 1.15 * (1 - 0.08 * extra),
        aoe: 0, slow: 0, chains: 3 + (lv - 1),
      };
    }
  }
}

export const ENEMIES = [
  { key: 'walker', name: 'Shambler', label: 'Shambler' },
  { key: 'runner', name: 'Runner', label: 'Runner' },
  { key: 'brute', name: 'Brute', label: 'Brute' },
  { key: 'bloater', name: 'Bloater', label: 'Bloater' },
  { key: 'boss', name: 'Gatebreaker', label: 'Gatebreaker' },
  { key: 'sprinter', name: 'Sprinter', label: 'Sprinter' },
  { key: 'turned', name: 'Turned', label: 'Turned villager' },
  { key: 'fallen', name: 'Fallen Guard', label: 'Fallen Guard' },
];

// Campfire where all twelve villagers gather (sim px; mirrors CIV_FIRE_X/CIV_FIRE_Y in the Blood core).
export const CIVILIAN_CAMP = { x: 236, y: 556 };

// Enterable caves cut into the mountain ring (world units; people are ~6 units tall).
// rot = yaw of the opening's outward normal in the XZ plane (0 = faces +Z / south).
export const CAVES = [
  { name: 'Camp Hollow', x: -146, z: 54, rot: 1.15, width: 18, height: 14, depth: 22 },
  { name: 'North Cavern', x: -52, z: -101, rot: 0.03, width: 22, height: 16, depth: 9 },
  { name: 'Old Adit', x: 64, z: -101, rot: -0.10, width: 20, height: 15, depth: 9 },
];

// Small hamlet around the survivors' camp: timber-framed plaster cottages with thatched/slate
// roofs, proportioned for the ~6-unit-tall people (doors 7.2u high, interiors 10u ceilings).
export const HOMES = [
  { x: -128, z: 74, rot: 0.28, variant: 0, seed: 701 },
  { x: -80, z: 80, rot: -0.30, variant: 1, seed: 702 },
  { x: -54, z: 60, rot: -1.10, variant: 2, seed: 703 },
];

// Eight wall towers ring the keep (drawn by art.drawCastle, lit from these flames).
export const CASTLE_TOWERS = Array.from({ length: 8 }, (_, k) => {
  const a = (22.5 + k * 45) * Math.PI / 180;
  const x = CASTLE.x + Math.cos(a) * 176;
  const y = CASTLE.y + Math.sin(a) * 176;
  return { angle: a, x, y, flameX: x, flameY: y - 46 };
});

// Warm braziers / bonfires along the approaches + the wall towers + the keep windows.
export const FLAMES = [
  { x: 640, y: 282, z: 70, r: 330, i: 1.25, kind: 'keep' },
  ...CASTLE_TOWERS.map((tw, i) => ({
    x: tw.flameX, y: tw.flameY, z: 48, r: 235, i: 1.4, kind: 'castle', idx: i,
  })),
  { x: 236, y: 556, z: 48, r: 245, i: 1.8, kind: 'brazier' },   // survivors' camp fire
  { x: 1130, y: 600, z: 48, r: 245, i: 1.75, kind: 'brazier' },
  { x: 330, y: 180, z: 48, r: 240, i: 1.7, kind: 'brazier' },
  { x: 1036, y: 132, z: 48, r: 240, i: 1.7, kind: 'brazier' },
];
// Cold green spirit lights in the outer graveyard.
export const SPIRIT_LIGHTS = [
  { x: 96, y: 646, r: 240, i: 0.7, color: [0.34, 0.85, 0.5] },
  { x: 1180, y: 78, r: 220, i: 0.55, color: [0.36, 0.82, 0.62] },
];

export const MOON_DIR = [-0.42, -0.62, 0.66];
export const MOON_COLOR = [0.62, 0.77, 1.12];
export const AMBIENT = [0.145, 0.18, 0.245];
