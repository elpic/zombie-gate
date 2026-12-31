// Shared world layout & content tables — mirrors src/zombie_gate.blood.
export const WORLD_W = 1920;
export const WORLD_H = 1120;
export const WAVES = 10;
export const START_GOLD = 260;
export const GATE_MAX_HP = 1000;

// Central castle stronghold; the eight approach roads converge on it from every direction.
export const CASTLE = { x: 960, y: 560, rOuter: 273, rInner: 228, rGate: 264, rLight: 285 };
export const GATE_POS = { x: 960, y: 560 };

// Irregular 16-vertex polygonal curtain wall (relative to castle centre, sim px).
// Mirrors packages/walls/src/wall_geometry.blood; not a circle.
export const WALL_SHAPE = [
  [-260, -250], [-92, -256], [78, -252], [262, -240],
  [360, -150], [376, -55], [370, 48], [350, 148],
  [255, 230], [88, 246], [-82, 252], [-258, 238],
  [-352, 138], [-376, 42], [-368, -58], [-332, -160],
];
// Four gates on the irregular perimeter; all other stretches are stone wall.
export const WALL_GATES = [4, 7, 12, 15];

// Outer ring pads between the roads + inner courtyard pads (same order as the Blood core).
export const PADS = [
  { x: 1376, y: 712 }, { x: 1091, y: 920 }, { x: 798, y: 907 }, { x: 491, y: 779 },
  { x: 545, y: 409 }, { x: 809, y: 145 }, { x: 1140, y: 173 }, { x: 1430, y: 341 },
  { x: 822, y: 461 }, { x: 1098, y: 461 }, { x: 822, y: 659 }, { x: 1098, y: 659 },
];

// Fixed mausoleum crypt positions (sim px) — mirrored as steering obstacles in the Blood core.
export const CRYPTS = [[1532, 874], [1394, 211], [266, 469], [393, 206]];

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
  [[-180, 840], [140, 820], [360, 730], [500, 680], [596, 650]],
  [[1920, 1320], [1740, 1120], [1540, 950], [1380, 840], [1263, 749]],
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
export const CIVILIAN_CAMP = { x: 354, y: 869 };

// Enterable caves cut into the mountain ring (world units; people are ~6 units tall).
// rot = yaw of the opening's outward normal in the XZ plane (0 = faces +Z / south).
export const CAVES = [
  { name: 'Camp Hollow', x: -219, z: 81, rot: 1.15, width: 27, height: 21, depth: 33 },
  { name: 'North Cavern', x: -78, z: -152, rot: 0.03, width: 33, height: 24, depth: 14 },
  { name: 'Old Adit', x: 96, z: -152, rot: -0.10, width: 30, height: 23, depth: 14 },
];

// Small hamlet around the survivors' camp: timber-framed plaster cottages with thatched/slate
// roofs, proportioned for the ~6-unit-tall people (doors 7.2u high, interiors 10u ceilings).
export const HOMES = [
  // three inside the expanded curtain wall, facing the courtyard
  { x: 23, z: 40, rot: -2.62, variant: 0, seed: 704, inside: true },
  { x: -23, z: -40, rot: 0.52, variant: 1, seed: 705, inside: true },
  { x: 23, z: -40, rot: -0.52, variant: 2, seed: 706, inside: true },
  // three outside in the hamlet around the campfire
  { x: -192, z: 111, rot: 0.28, variant: 0, seed: 701 },
  { x: -120, z: 120, rot: -0.30, variant: 1, seed: 702 },
  { x: -81, z: 90, rot: -1.10, variant: 2, seed: 703 },
];

// Eight wall towers ring the keep (drawn by art.drawCastle, lit from these flames).
export const CASTLE_TOWERS = [0, 2, 4, 6, 8, 10, 12, 14].map((vi) => {
  const [dx, dy] = WALL_SHAPE[vi];
  const x = CASTLE.x + dx;
  const y = CASTLE.y + dy;
  const angle = Math.atan2(dy, dx);
  return { angle, x, y, flameX: x, flameY: y - 70 };
});

// Warm braziers / bonfires along the approaches + the wall towers + the keep windows.
export const FLAMES = [
  { x: 960, y: 458, z: 105, r: 495, i: 1.25, kind: 'keep' },
  ...CASTLE_TOWERS.map((tw, i) => ({
    x: tw.flameX, y: tw.flameY, z: 72, r: 352, i: 1.4, kind: 'castle', idx: i,
  })),
  { x: 354, y: 869, z: 72, r: 368, i: 1.8, kind: 'brazier' },   // survivors' camp fire
  { x: 1695, y: 935, z: 72, r: 368, i: 1.75, kind: 'brazier' },
  { x: 495, y: 305, z: 72, r: 360, i: 1.7, kind: 'brazier' },
  { x: 1554, y: 233, z: 72, r: 360, i: 1.7, kind: 'brazier' },
];
// Cold green spirit lights in the outer graveyard.
export const SPIRIT_LIGHTS = [
  { x: 144, y: 1004, r: 360, i: 0.7, color: [0.34, 0.85, 0.5] },
  { x: 1770, y: 152, r: 330, i: 0.55, color: [0.36, 0.82, 0.62] },
];

export const MOON_DIR = [-0.42, -0.62, 0.66];
export const MOON_COLOR = [0.62, 0.77, 1.12];
export const AMBIENT = [0.145, 0.18, 0.245];
