// Zombie Gate 3D world — Three.js scene, procedural models, lighting and effects.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PADS, ROADS, ROAD_TILE, CASTLE, CASTLE_TOWERS, FLAMES, SPIRIT_LIGHTS, TOWERS, LAYERS, CRYPTS, CIVILIAN_CAMP, CAVES, HOMES, WALL_SHAPE, WALL_GATES } from './config.js?v=6';

export const S = 0.25;                       // world scale: simulation px -> three units
export const MAP_SCALE = 1.5;                // extended valley & castle scale relative to the original map
export const wx = (x) => (x - CASTLE.x) * S;
export const wz = (y) => (y - CASTLE.y) * S;
export const yawForAngle = (a) => Math.PI / 2 - a; // sim dir (cos a, sin a) -> +Z forward

function mulberry32(a) {
  return function () {
    let t = (a += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simDistToRoads(x, y) {
  let m = 1e9;
  for (const r of ROADS) {
    const pts = r.pts;
    for (let i = 0; i < pts.length; i++) {
      const dx = x - pts[i][0], dy = y - pts[i][1];
      const d = dx * dx + dy * dy;
      if (d < m) m = d;
    }
  }
  return Math.sqrt(m);
}
function simDistToPads(x, y) {
  let m = 1e9;
  for (const p of PADS) m = Math.min(m, Math.hypot(p.x - x, p.y - y));
  return m;
}
function simDistToCastle(x, y) {
  return Math.hypot(x - CASTLE.x, y - CASTLE.y);
}
function simDistToCamp(x, y) {
  return Math.hypot(CIVILIAN_CAMP.x - x, CIVILIAN_CAMP.y - y);
}
function simDistToBraziers(x, y) {
  let m = 1e9;
  for (const f of FLAMES) if (f.kind === 'brazier') m = Math.min(m, Math.hypot(f.x - x, f.y - y));
  return m;
}
function simDistToHomes(x, y) {
  let m = 1e9;
  for (const h of HOMES) {
    const hx = h.x / S + CASTLE.x, hy = h.z / S + CASTLE.y;
    m = Math.min(m, Math.hypot(hx - x, hy - y));
  }
  return m;
}

// ── Assets / materials ───────────────────────────────────────────────────────────────────────
export async function loadAssets(base = 'assets/tex/') {
  const loader = new THREE.TextureLoader();
  const names = ['grass', 'dirt', 'cobble', 'stone', 'wood', 'roof', 'metal', 'banner', 'noise', 'crystal', 'bark', 'fog', 'plaster', 'thatch'];
  const tex = {};
  await Promise.all(names.map(async (n) => {
    const [map, nrm] = await Promise.all([
      loader.loadAsync(base + n + '_albedo.png'),
      loader.loadAsync(base + n + '_normal.png'),
    ]);
    for (const t of [map, nrm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    map.colorSpace = THREE.SRGBColorSpace;
    tex[n] = { map, nrm };
  }));
  return tex;
}

export function createMaterials(tex, maxAniso = 8) {
  const tcache = new Map();
  function texPair(name, rx, ry) {
    const key = name + '|' + rx + '|' + ry;
    if (tcache.has(key)) return tcache.get(key);
    const map = tex[name].map.clone();
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(rx, ry);
    map.anisotropy = maxAniso;
    map.needsUpdate = true;
    const nrm = tex[name].nrm.clone();
    nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping;
    nrm.repeat.set(rx, ry);
    nrm.anisotropy = maxAniso;
    nrm.needsUpdate = true;
    const o = { map, normalMap: nrm };
    tcache.set(key, o);
    return o;
  }
  function std(name, rx, ry, color, extra = {}) {
    return new THREE.MeshStandardMaterial({
      ...texPair(name, rx, ry), color, roughness: 0.9, metalness: 0.0,
      normalScale: new THREE.Vector2(1, 1), ...extra,
    });
  }
  const solidCache = new Map();
  function solid(color, extra = {}) {
    const key = color + '|' + JSON.stringify(extra);
    if (solidCache.has(key)) return solidCache.get(key);
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
    solidCache.set(key, m);
    return m;
  }
  const grungeCache = new Map();
  function grunge(color, extra = {}) {
    const key = color + '|' + JSON.stringify(extra);
    if (grungeCache.has(key)) return grungeCache.get(key);
    const m = new THREE.MeshStandardMaterial({
      normalMap: tex.noise.nrm,
      normalScale: new THREE.Vector2(0.45, 0.45),
      color, roughness: 0.92, metalness: 0.0, ...extra,
    });
    grungeCache.set(key, m);
    return m;
  }

  const mats = {
    // Ground / roads
    ground: std('grass', 30, 18, 0xcdb894, { roughness: 0.98, normalScale: new THREE.Vector2(1.4, 1.4) }),
    pathCobble: std('cobble', 1, 1, 0xe8e1d4, { roughness: 0.94, normalScale: new THREE.Vector2(1.2, 1.2) }),
    pathShoulder: std('dirt', 1, 1, 0xa48f72, { roughness: 0.97, normalScale: new THREE.Vector2(1.1, 1.1) }),
    clearingDirt: std('dirt', 16, 16, 0xcbb898, { roughness: 0.98 }),
    clearingCobble: std('cobble', 22, 22, 0xe3dccf, { roughness: 0.94, normalScale: new THREE.Vector2(1.2, 1.2) }),
    courtyard: std('cobble', 12, 12, 0xe8e1d4, { roughness: 0.94 }),
    // Architecture
    stone: std('stone', 2.2, 1.4, 0xfff4dc, { roughness: 0.94, normalScale: new THREE.Vector2(1.35, 1.35) }),
    stoneDark: std('stone', 2.4, 1.7, 0xc8c3b8, { roughness: 0.96, normalScale: new THREE.Vector2(1.4, 1.4) }),
    stoneTower: std('stone', 3.2, 2.2, 0xf4e6cc, { roughness: 0.94 }),
    stoneTrim: std('stone', 1.5, 0.8, 0xffffff, { roughness: 0.9 }),
    wood: std('wood', 1.4, 1.1, 0xe3d3bd, { roughness: 0.9 }),
    woodDark: std('wood', 1.4, 1.1, 0x9c866f, { roughness: 0.92 }),
    plaster: std('plaster', 2.1, 1.5, 0xa79b85, { roughness: 0.95, normalScale: new THREE.Vector2(1.25, 1.25) }),
    thatch: std('thatch', 2.2, 1.7, 0xb09467, { roughness: 0.96, normalScale: new THREE.Vector2(1.4, 1.4) }),
    timber: std('wood', 2.4, 1.7, 0x5f4d3a, { roughness: 0.9, normalScale: new THREE.Vector2(1.15, 1.15) }),
    // bright weathered timber for the breakable gates (reads clearly even in the night shadow)
    gateWood: std('wood', 1.25, 0.95, 0xffe9c8, { roughness: 0.82, emissive: 0x4a2c12, emissiveIntensity: 0.6 }),
    gateWoodDark: std('wood', 1.25, 0.95, 0xd9b58a, { roughness: 0.86, emissive: 0x3a220e, emissiveIntensity: 0.55 }),
    roof: std('roof', 2.6, 2.0, 0xaab4c8, { roughness: 0.85, normalScale: new THREE.Vector2(1.4, 1.4) }),
    metal: std('metal', 1.2, 1.2, 0xd4d7de, { roughness: 0.45, metalness: 0.72, normalScale: new THREE.Vector2(1.1, 1.1) }),
    metalDark: std('metal', 1.3, 1.3, 0x9a9fa8, { roughness: 0.5, metalness: 0.68 }),
    banner: std('banner', 1, 1, 0xffffff, { roughness: 0.88, side: THREE.DoubleSide }),
    bark: std('bark', 1.2, 2.4, 0xd8c6b0, { roughness: 0.96, normalScale: new THREE.Vector2(1.3, 1.3) }),
    crystal: std('crystal', 1, 1, 0xd9f4ff, {
      roughness: 0.16, metalness: 0.12, emissive: 0x2c9fd8, emissiveIntensity: 1.55, transparent: true, opacity: 0.9,
    }),
    crystalBright: std('crystal', 1, 1, 0xffffff, {
      roughness: 0.1, metalness: 0.05, emissive: 0x74d8ff, emissiveIntensity: 2.7, transparent: true, opacity: 0.92,
    }),
    gold: solid(0xc9a14a, { metalness: 0.85, roughness: 0.3 }),
    iron: solid(0x3d4047, { metalness: 0.7, roughness: 0.45 }),
    copper: solid(0xb46a3c, { metalness: 0.8, roughness: 0.35 }),
    window: new THREE.MeshStandardMaterial({ color: 0xffb066, emissive: 0xff7a22, emissiveIntensity: 1.15, roughness: 0.5 }),
    windowWarm: new THREE.MeshStandardMaterial({ color: 0xffc27a, emissive: 0xff8e38, emissiveIntensity: 1.5, roughness: 0.45 }),
    windowDim: new THREE.MeshStandardMaterial({ color: 0x8f5f38, emissive: 0x6a3512, emissiveIntensity: 0.42, roughness: 0.65 }),
    windowUnlit: new THREE.MeshStandardMaterial({ color: 0x11161d, roughness: 0.28, metalness: 0.15 }),
    darkRecess: new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.95 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: 0x1b2a33, roughness: 0.15, metalness: 0.2 }),
    rigCloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0, normalMap: tex.noise.nrm, normalScale: new THREE.Vector2(0.35, 0.35) }),
    rigMetal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.62, normalMap: tex.noise.nrm, normalScale: new THREE.Vector2(0.35, 0.35) }),
    rigGlow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    solid,
    grunge,
    tex,
  };
  return mats;
}

// geometry helper: mesh with shadows
function mesh(geo, mat, x = 0, y = 0, z = 0, cast = true, recv = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = recv;
  return m;
}
function group(x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  return g;
}

// Merge every static mesh in `root` by material + shadow flags into a handful of draw calls.
function mergeStaticGroup(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    const key = o.material.uuid + '|' + (o.castShadow ? 1 : 0) + '|' + (o.receiveShadow ? 1 : 0);
    let b = buckets.get(key);
    if (!b) { b = { material: o.material, cast: o.castShadow, recv: o.receiveShadow, items: [] }; buckets.set(key, b); }
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    b.items.push(g);
  });
  const out = new THREE.Group();
  for (const b of buckets.values()) {
    let pos = [], nrm = [], uv = [], col = [], hasColor = false;
    for (const g of b.items) {
      const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, c = g.attributes.color;
      if (c) hasColor = true;
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        if (n) nrm.push(n.getX(i), n.getY(i), n.getZ(i)); else nrm.push(0, 1, 0);
        if (u) uv.push(u.getX(i), u.getY(i)); else uv.push(0, 0);
        if (c) col.push(c.getX(i), c.getY(i), c.getZ(i)); else col.push(1, 1, 1);
      }
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (hasColor) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, b.material);
    m.castShadow = b.cast;
    m.receiveShadow = b.recv;
    out.add(m);
  }
  return out;
}

// ── Terrain, roads, props ─────────────────────────────────────────────────────────────────────
function ribbonGeometry(lane, widthSim, yWorld, tileSim = 18) {
  const pts = lane.pts, cum = lane.cum;
  const pos = [], uv = [], idx = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(n - 1, i + 1)];
    let dx = (next[0] - prev[0]) * S, dz = (next[1] - prev[1]) * S;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    const nx = -dz, nz = dx;
    const ow = (widthSim * S) / 2;
    const X = wx(pts[i][0]), Z = wz(pts[i][1]);
    pos.push(X - nx * ow, yWorld, Z - nz * ow, X + nx * ow, yWorld, Z + nz * ow);
    const u = cum[i] / tileSim;
    const v = widthSim / tileSim;
    uv.push(u, 0, u, v);
    if (i < n - 1) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makeTombstone(mats, style, rng) {
  const g = new THREE.Group();
  const stoneMats = [mats.stone, mats.stoneDark, mats.stoneTrim];
  const matStone = stoneMats[Math.floor(rng() * stoneMats.length)];
  const mossMat = mats.grunge(0x43533a);
  const moss = (x, y, z, s) => {
    const m = mesh(new THREE.SphereGeometry(s, 6, 4), mossMat, x, y, z, false);
    m.scale.set(1.5, 0.45, 1.1);
    g.add(m);
  };
  const crack = (x, y, z, h, rot) => {
    const c = mesh(new THREE.BoxGeometry(0.07, h, 0.06), mats.solid(0x121412, { roughness: 0.9 }), x, y, z, false);
    c.rotation.z = rot;
    g.add(c);
  };
  if (style === 0 || style === 7) {
    // weathered round-top headstone
    const shape = new THREE.Shape();
    const w = style === 7 ? 1.25 : 1.1, h = style === 7 ? 3.0 : 2.5, r = w;
    shape.moveTo(-w, 0); shape.lineTo(-w, h - r * 0.45);
    shape.absarc(0, h - r * 0.45, w, Math.PI, 0, true);
    shape.lineTo(w, 0); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.4, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.07, bevelSegments: 2, curveSegments: 10 });
    geo.translate(0, 0, -0.2);
    g.add(mesh(geo, matStone, 0, 0, 0, false));
    g.add(mesh(new THREE.BoxGeometry(2.7 + rng() * 0.5, 0.32, 0.95), mats.stoneDark, 0, 0.16, 0, false));
    g.add(mesh(new THREE.BoxGeometry(2.1, 0.16, 0.55), matStone, 0, 0.4, 0, false));
    // raised inset plaque with carved cross / lines
    const plaque = mesh(new THREE.BoxGeometry(1.35, style === 7 ? 1.9 : 1.45, 0.08), mats.stoneTrim, 0, style === 7 ? 1.75 : 1.55, 0.22, false);
    g.add(plaque);
    g.add(mesh(new THREE.BoxGeometry(0.16, 0.9, 0.06), mats.stoneDark, 0, 1.62, 0.27, false));
    g.add(mesh(new THREE.BoxGeometry(0.62, 0.16, 0.06), mats.stoneDark, 0, 1.82, 0.27, false));
    for (let li = 0; li < 2; li++) {
      g.add(mesh(new THREE.BoxGeometry(0.8 + rng() * 0.2, 0.09, 0.05), mats.stoneDark, 0, 1.0 - li * 0.26, 0.27, false));
    }
    // chips, cracks and moss
    if (rng() < 0.7) crack(0.35, 0.8, 0.22, 0.7, 0.35);
    if (rng() < 0.5) crack(-0.5, 2.0, 0.22, 0.5, -0.4);
    moss(-0.7 + rng() * 0.4, 0.42, 0.42, 0.28 + rng() * 0.12);
    if (rng() < 0.7) moss(w * (0.4 + rng() * 0.4), h - 0.35, 0.3, 0.24);
    const chip = mesh(new THREE.DodecahedronGeometry(0.22, 0), matStone, w * 0.95, 0.2, 0.2, false);
    chip.scale.set(0.8, 0.45, 0.9);
    g.add(chip);
  } else if (style === 1) {
    // stone cross on a stepped plinth (some with a celtic ring)
    g.add(mesh(new THREE.BoxGeometry(2.2, 0.35, 1.0), mats.stoneDark, 0, 0.17, 0, false));
    g.add(mesh(new THREE.BoxGeometry(1.4, 0.3, 0.75), matStone, 0, 0.5, 0, false));
    g.add(mesh(new THREE.BoxGeometry(0.58, 3.2, 0.44), matStone, 0, 2.1, 0, false));
    g.add(mesh(new THREE.BoxGeometry(1.95, 0.58, 0.44), matStone, 0, 2.75, 0, false));
    for (const sx of [-1, 1]) {
      const cap = mesh(new THREE.BoxGeometry(0.16, 0.68, 0.48), mats.stoneTrim, sx * 0.55, 2.1, 0, false);
      cap.scale.y = 1;
      g.add(cap);
    }
    if (rng() < 0.5) {
      const ring = mesh(new THREE.TorusGeometry(0.62, 0.12, 6, 16), matStone, 0, 2.58, 0, false);
      g.add(ring);
    }
    crack(0.2, 1.9, 0.23, 0.6, 0.22);
    moss(0.3, 0.5, 0.35, 0.25);
  } else if (style === 2) {
    // obelisk on tiered base
    g.add(mesh(new THREE.BoxGeometry(1.6, 0.4, 1.6), mats.stoneDark, 0, 0.2, 0, false));
    g.add(mesh(new THREE.BoxGeometry(1.25, 0.38, 1.25), matStone, 0, 0.59, 0, false));
    g.add(mesh(new THREE.BoxGeometry(0.86, 0.4, 0.86), mats.stoneTrim, 0, 0.98, 0, false));
    g.add(mesh(new THREE.CylinderGeometry(0.3, 0.52, 2.8, 4), matStone, 0, 2.58, 0, false));
    g.add(mesh(new THREE.ConeGeometry(0.32, 0.72, 4), mats.stoneTrim, 0, 4.34, 0, false));
    // carved bands
    for (const by of [1.55, 2.1]) {
      const band = mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.12, 4), mats.stoneDark, 0, by, 0, false);
      g.add(band);
    }
    moss(0.4, 1.0, 0.45, 0.24);
    crack(0.18, 2.5, 0.36, 0.6, 0.15);
  } else if (style === 3) {
    // table tomb / raised slab
    for (const sx of [-0.95, 0.95]) g.add(mesh(new THREE.BoxGeometry(0.45, 0.75, 1.5), matStone, sx, 0.375, 0, false));
    g.add(mesh(new THREE.BoxGeometry(2.9, 0.22, 1.9), mats.stoneTrim, 0, 0.86, 0, false));
    g.add(mesh(new THREE.BoxGeometry(2.6, 0.25, 1.65), matStone, 0, 1.07, 0, false));
    g.add(mesh(new THREE.BoxGeometry(1.7, 0.06, 0.75), mats.stoneDark, 0, 1.22, 0, false));
    crack(0.4, 1.1, 0.84, 0.7, 0.3);
    moss(-0.8, 1.15, 0.65, 0.3);
    moss(0.9, 0.2, 0.6, 0.24);
  } else if (style === 4) {
    // broken fluted column
    g.add(mesh(new THREE.BoxGeometry(1.7, 0.4, 1.7), mats.stoneDark, 0, 0.2, 0, false));
    g.add(mesh(new THREE.CylinderGeometry(0.55, 0.68, 0.34, 12), matStone, 0, 0.58, 0, false));
    const col = mesh(new THREE.CylinderGeometry(0.44, 0.52, 2.3, 10), matStone, 0, 1.9, 0, false);
    col.rotation.z = 0.06;
    g.add(col);
    const top = mesh(new THREE.CylinderGeometry(0.43, 0.42, 0.7, 8), mats.stoneTrim, 0.12, 3.3, 0.05, false);
    top.rotation.z = 0.42;
    top.rotation.x = 0.2;
    g.add(top);
    // fallen broken piece
    const fallen = mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.9, 9), matStone, 1.45, 0.4, 0.5, false);
    fallen.rotation.z = 1.3;
    fallen.rotation.y = 0.5;
    g.add(fallen);
    moss(-0.35, 0.65, 0.36, 0.25);
  } else if (style === 5) {
    // rusted iron cross on a small stone base
    g.add(mesh(new THREE.BoxGeometry(1.5, 0.35, 0.9), mats.stoneDark, 0, 0.17, 0, false));
    const ironMat = mats.grunge(0x3d3b39, { metalness: 0.55, roughness: 0.55 });
    g.add(mesh(new THREE.BoxGeometry(0.22, 3.0, 0.22), ironMat, 0, 1.75, 0, false));
    g.add(mesh(new THREE.BoxGeometry(1.6, 0.22, 0.22), ironMat, 0, 2.45, 0, false));
    for (const sx of [-1, 1]) {
      const scroll = mesh(new THREE.TorusGeometry(0.24, 0.08, 5, 10), ironMat, sx * 0.78, 2.45, 0, false);
      scroll.rotation.y = 0.2 * sx;
      g.add(scroll);
    }
    for (const sx of [-1, 0, 1]) {
      const spike = mesh(new THREE.ConeGeometry(0.11, 0.36, 4), ironMat, sx * 0.68, 2.66, 0, false);
      g.add(spike);
    }
    moss(0.3, 0.35, 0.3, 0.22);
  } else {
    // weathered wooden grave marker
    const woodMat = rng() < 0.5 ? mats.woodDark : mats.wood;
    const p = mesh(new THREE.BoxGeometry(0.3, 2.4, 0.2), woodMat, 0, 1.3, 0, false);
    p.rotation.z = (rng() - 0.5) * 0.25;
    g.add(p);
    const arm = mesh(new THREE.BoxGeometry(1.55, 0.26, 0.18), woodMat, 0, 1.95, 0, false);
    arm.rotation.z = (rng() - 0.5) * 0.15;
    g.add(arm);
    g.add(mesh(new THREE.BoxGeometry(0.9, 0.35, 0.7), mats.woodDark, 0, 0.17, 0, false));
    moss(0.2, 0.4, 0.25, 0.22);
  }
  const sc = 0.82 + rng() * 0.42;
  g.scale.setScalar(sc);
  g.rotation.y = (rng() - 0.5) * 0.7;
  g.rotation.z = (rng() - 0.5) * 0.2;
  g.rotation.x = (rng() - 0.5) * 0.12;
  return g;
}

function makeCrypt(mats, rng) {
  const g = new THREE.Group();
  const stone = rng() < 0.5 ? mats.stoneDark : mats.stone;
  g.add(mesh(new THREE.BoxGeometry(9.6, 0.5, 7.4), mats.stoneTrim, 0, 0.25, 0));
  g.add(mesh(new THREE.BoxGeometry(8.4, 0.4, 6.4), mats.stoneDark, 0, 0.7, 0));
  g.add(mesh(new THREE.BoxGeometry(7.4, 5.0, 5.6), stone, 0, 3.4, 0));
  g.add(mesh(new THREE.BoxGeometry(7.9, 0.45, 6.0), mats.stoneTrim, 0, 6.1, 0));
  // pilasters and columns on the front
  for (const sx of [-3.4, 3.4]) {
    g.add(mesh(new THREE.BoxGeometry(0.7, 5.1, 0.55), mats.stoneTrim, sx, 3.4, 2.85));
    g.add(mesh(new THREE.CylinderGeometry(0.42, 0.48, 4.2, 8), mats.stone, sx, 3.2, 3.35));
    g.add(mesh(new THREE.BoxGeometry(0.95, 0.3, 0.9), mats.stoneTrim, sx, 1.25, 3.35));
    g.add(mesh(new THREE.BoxGeometry(0.95, 0.3, 0.9), mats.stoneTrim, sx, 5.35, 3.35));
  }
  // pitched slate roof slabs
  for (const sx of [-1, 1]) {
    const slab = mesh(new THREE.BoxGeometry(4.6, 0.38, 6.3), mats.roof, sx * 1.9, 6.85, 0);
    slab.rotation.z = sx * -0.62;
    g.add(slab);
  }
  g.add(mesh(new THREE.BoxGeometry(0.45, 0.38, 6.5), mats.stoneTrim, 0, 8.08, 0));
  // front pediment triangle
  const tri = new THREE.Shape();
  tri.moveTo(-3.95, 0); tri.lineTo(3.95, 0); tri.lineTo(0, 2.25); tri.closePath();
  const ped = new THREE.ExtrudeGeometry(tri, { depth: 0.45, bevelEnabled: false });
  ped.translate(0, 0, 2.65);
  g.add(mesh(ped, mats.stoneTrim, 0, 6.3, 0));
  // arched doorway with iron portcullis
  g.add(mesh(new THREE.BoxGeometry(2.7, 3.6, 0.35), mats.darkRecess, 0, 2.8, 2.82, false));
  const arch = mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.35, 16, 1, false, 0, Math.PI), mats.darkRecess, 0, 4.6, 2.82, false);
  arch.rotation.x = Math.PI / 2;
  g.add(arch);
  const ironMat = mats.grunge(0x333538, { metalness: 0.55, roughness: 0.55 });
  for (let i = -2; i <= 2; i++) g.add(mesh(new THREE.BoxGeometry(0.12, 3.7, 0.14), ironMat, i * 0.45, 2.8, 3.06, false));
  for (const by of [2.0, 3.1, 4.2]) g.add(mesh(new THREE.BoxGeometry(2.45, 0.14, 0.14), ironMat, 0, by, 3.1, false));
  // stone steps
  g.add(mesh(new THREE.BoxGeometry(3.8, 0.22, 0.8), mats.stoneTrim, 0, 0.62, 3.3));
  g.add(mesh(new THREE.BoxGeometry(4.4, 0.2, 0.7), mats.stoneDark, 0, 0.4, 3.95));
  // moss & urn
  const mossMat = mats.grunge(0x43533a);
  for (let i = 0; i < 5; i++) {
    const m = mesh(new THREE.SphereGeometry(0.5 + rng() * 0.4, 6, 4), mossMat, (rng() - 0.5) * 7.4, 0.9 + rng() * 0.4, (rng() < 0.5 ? -1 : 1) * (2.6 + rng() * 0.4), false);
    m.scale.set(1.4, 0.4, 1.0);
    g.add(m);
  }
  const urn = mesh(new THREE.SphereGeometry(0.55, 8, 6), mats.stoneTrim, 5.4, 0.8, 2.5, false);
  urn.scale.set(0.8, 1.1, 0.8);
  g.add(urn);
  g.add(mesh(new THREE.CylinderGeometry(0.36, 0.48, 0.3, 8), mats.stoneTrim, 5.4, 0.4, 2.5, false));
  g.rotation.y = (rng() - 0.5) * 0.35;
  return g;
}

function makeFenceRun(mats, length, rng) {
  const g = new THREE.Group();
  const ironMat = mats.grunge(0x32363a, { metalness: 0.5, roughness: 0.55 });
  const n = Math.floor(length / 0.55);
  for (let i = 0; i <= n; i++) {
    const x = -length / 2 + i * 0.55;
    const h = 2.1 + (i % 4 === 0 ? 0.45 : 0);
    const bar = mesh(new THREE.CylinderGeometry(0.055, 0.065, h, 5), ironMat, x, h / 2, 0, false);
    bar.rotation.z = (rng() - 0.5) * 0.08;
    g.add(bar);
    if (i % 4 === 0) {
      const tip = mesh(new THREE.ConeGeometry(0.14, 0.34, 4), ironMat, x, h + 0.16, 0, false);
      g.add(tip);
      g.add(mesh(new THREE.BoxGeometry(0.23, 2.7, 0.23), mats.stoneDark, x, 1.2, 0, false));
    }
  }
  for (const y of [0.75, 1.65]) g.add(mesh(new THREE.BoxGeometry(length + 0.3, 0.075, 0.075), ironMat, 0, y, 0, false));
  return g;
}

function makeCart(mats, rng) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(4.8, 0.35, 2.7), mats.wood, 0, 2.2, 0));
  for (const sz of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(4.8, 0.9, 0.16), mats.woodDark, 0, 2.65, sz * 1.3));
    g.add(mesh(new THREE.BoxGeometry(0.16, 0.9, 2.7), mats.woodDark, sz * 2.35, 2.65, 0));
  }
  for (const sx of [-1.6, 1.6]) for (const sz of [-1, 1]) {
    const w = mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.22, 12), mats.woodDark, sx, 1.15, sz * 1.55);
    w.rotation.x = Math.PI / 2;
    g.add(w);
    const hub = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.28, 8), mats.metalDark, sx, 1.15, sz * 1.6, false);
    hub.rotation.x = Math.PI / 2;
    g.add(hub);
  }
  const shaft = mesh(new THREE.BoxGeometry(0.22, 0.22, 3.4), mats.woodDark, 0, 1.9, 2.9, false);
  shaft.rotation.x = 0.22;
  g.add(shaft);
  if (rng() < 0.7) {
    const load = mesh(new THREE.BoxGeometry(2.2, 1.4, 1.8), mats.wood, -0.6, 3.05, 0.1);
    load.rotation.y = 0.2;
    g.add(load);
  }
  g.rotation.z = (rng() - 0.5) * 0.22;
  return g;
}

function makeDeadTree(matBark, height, rng) {
  const g = new THREE.Group();
  const trunkH = height * 0.52;
  const r0 = 0.7 + rng() * 0.5;
  const trunk = mesh(new THREE.CylinderGeometry(r0 * 0.5, r0, trunkH, 7, 3), matBark, 0, trunkH / 2, 0);
  trunk.rotation.z = (rng() - 0.5) * 0.18;
  g.add(trunk);
  // flared roots
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 2) + rng() * 0.4;
    const root = mesh(new THREE.CylinderGeometry(r0 * 0.16, r0 * 0.42, r0 * 2.1, 5), matBark, Math.cos(a) * r0 * 0.7, r0 * 0.35, Math.sin(a) * r0 * 0.7, false);
    root.rotation.z = Math.cos(a) * 0.9;
    root.rotation.x = -Math.sin(a) * 0.9;
    g.add(root);
  }
  const branches = 5 + Math.floor(rng() * 3);
  const addLimb = (parent, len, thick, twist) => {
    const limb = mesh(new THREE.CylinderGeometry(thick * 0.32, thick, len, 5), matBark, 0, len / 2, 0, false);
    parent.add(limb);
    return limb;
  };
  for (let i = 0; i < branches; i++) {
    const bh = trunkH * (0.42 + 0.55 * (i / branches));
    const len = height * (0.2 + rng() * 0.24);
    const br = r0 * (0.4 - 0.24 * (i / branches));
    const bg = new THREE.Group();
    bg.position.set(0, bh, 0);
    bg.rotation.y = rng() * Math.PI * 2;
    bg.rotation.z = Math.PI * (0.12 + rng() * 0.34);
    addLimb(bg, len, br);
    // forked end twigs
    const forks = 2 + (rng() < 0.4 ? 1 : 0);
    for (let k = 0; k < forks; k++) {
      const twig = new THREE.Group();
      twig.position.set(0, len, 0);
      twig.rotation.y = (rng() - 0.5) * 2.2;
      twig.rotation.z = (rng() - 0.5) * 0.9 + (k - (forks - 1) / 2) * 0.5;
      const tlen = len * (0.45 + rng() * 0.35);
      addLimb(twig, tlen, br * 0.5);
      // one more fine fork on some
      if (rng() < 0.55) {
        const fine = new THREE.Group();
        fine.position.set(0, tlen, 0);
        fine.rotation.z = (rng() - 0.5) * 1.3;
        fine.rotation.y = (rng() - 0.5) * 1.4;
        addLimb(fine, tlen * 0.5, br * 0.26);
        twig.add(fine);
      }
      bg.add(twig);
    }
    g.add(bg);
  }
  return g;
}

function makeRock(mat, rng) {
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const m = mesh(geo, mat, 0, 0, 0, false, true);
  const s = 0.45 + rng() * 1.25;
  m.scale.set(s * (0.8 + rng() * 0.5), s * (0.55 + rng() * 0.3), s * (0.8 + rng() * 0.5));
  m.position.y = m.scale.y * 0.45;
  m.rotation.set(rng() * 3, rng() * 3, rng() * 3);
  return m;
}

function makeBonfire(mats) {
  const g = new THREE.Group();
  const rng = mulberry32(52);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const s = mesh(new THREE.DodecahedronGeometry(0.55, 0), mats.stoneDark, Math.cos(a) * 1.5, 0.3, Math.sin(a) * 1.5, false);
    s.scale.set(1.1, 0.7, 1.0);
    g.add(s);
  }
  for (let i = 0; i < 4; i++) {
    const log = mesh(new THREE.CylinderGeometry(0.26, 0.32, 2.7, 6), mats.woodDark, 0, 0.45, 0);
    log.rotation.z = Math.PI / 2;
    log.rotation.y = i * 0.8 + rng() * 0.5;
    log.position.y = 0.42 + i * 0.1;
    g.add(log);
  }
  const ember = new THREE.Mesh(new THREE.SphereGeometry(0.65, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff6a22 }));
  ember.position.y = 0.5;
  ember.scale.y = 0.5;
  g.add(ember);
  return g;
}

function makeCrate(mats, rng) {
  const g = new THREE.Group();
  const s = 1.15 + rng() * 0.5;
  g.add(mesh(new THREE.BoxGeometry(s * 1.5, s * 1.5, s * 1.5), mats.wood, 0, s * 0.75, 0));
  const band = mats.metalDark;
  g.add(mesh(new THREE.BoxGeometry(s * 1.56, 0.16, s * 1.56), band, 0, s * 0.75, 0, false));
  g.add(mesh(new THREE.BoxGeometry(s * 0.16, s * 1.56, s * 1.56), band, 0, s * 0.75, 0, false));
  g.rotation.y = rng() * 1.2;
  return g;
}

function makeBarrel(mats) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.72, 0.78, 2.1, 12), mats.wood, 0, 1.05, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.15, 12), mats.metalDark, 0, 0.55, 0, false));
  g.add(mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.15, 12), mats.metalDark, 0, 1.55, 0, false));
  g.add(mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.1, 12), mats.woodDark, 0, 2.1, 0, false));
  return g;
}

function makeMushrooms(mats, rng) {
  const g = new THREE.Group();
  const n = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < n; i++) {
    const h = 0.35 + rng() * 0.5;
    const x = (rng() - 0.5) * 1.3, z = (rng() - 0.5) * 1.3;
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.09, h, 5), mats.solid(0x7d8778), x, h / 2, z, false));
    const cap = mesh(new THREE.SphereGeometry(0.26 + rng() * 0.14, 8, 6), mats.crystal, x, h, z, false);
    cap.scale.y = 0.55;
    g.add(cap);
  }
  return g;
}

export function buildTerrain(mats) {
  const root = new THREE.Group();
  const rng = mulberry32(20261229);

  const ground = mesh(new THREE.PlaneGeometry(560 * MAP_SCALE, 400 * MAP_SCALE), mats.ground, 0, 0, 0, false, true);
  ground.rotation.x = -Math.PI / 2;
  root.add(ground);

  // clearing and paved courtyard apron around the stronghold
  const ring = (radiusWorld, y, mat) => {
    const m = mesh(new THREE.CircleGeometry(radiusWorld, 72), mat, 0, y, 0, false, true);
    m.rotation.x = -Math.PI / 2;
    root.add(m);
    return m;
  };
  ring(420 * S, 0.018, mats.clearingDirt);
  ring(368 * S, 0.03, mats.clearingCobble);

  // two complete cobbled roads entering from outside the valley into the castle gates
  for (const road of ROADS) {
    const shoulder = mesh(ribbonGeometry(road, 56, 0.042, 56), mats.pathShoulder, 0, 0, 0, false, true);
    const main = mesh(ribbonGeometry(road, 40, 0.055, ROAD_TILE), mats.pathCobble, 0, 0, 0, false, true);
    root.add(shoulder, main);
  }
  // kerb stones down both edges of each road (merged into static geometry)
  for (const road of ROADS) {
    const pts = road.pts;
    const kerbGeo = new THREE.BoxGeometry(2.4, 0.55, 1.15);
    for (let i = 1; i < pts.length - 1; i += 2) {
      const a = pts[i - 1], b = pts[i + 1], p = pts[i];
      let dx = (b[0] - a[0]) * S, dz = (b[1] - a[1]) * S;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const nx = -dz, nz = dx;
      const rot = Math.atan2(-dz, dx);
      for (const side of [-1, 1]) {
        const off = 21.4 * S;
        const k = mesh(kerbGeo, mats.stoneDark, wx(p[0]) + nx * side * off, 0.12, wz(p[1]) + nz * side * off, false, true);
        k.rotation.y = rot + (Math.sin(i * 12.9 + side) * 0.08);
        k.scale.set(0.9 + Math.abs(Math.sin(i * 3.1 + side)) * 0.35, 0.8 + Math.abs(Math.cos(i * 2.3)) * 0.4, 1);
        root.add(k);
      }
    }
  }

  // deterministic scatter of dead trees, gravestones, rocks, crates, barrels, mushrooms
  const props = [];
  const occupied = [];
  const okSpot = (x, y, laneMin, padMin, spacing) => {
    if (x < 36 || x > 1884 || y < 39 || y > 1052) return false;
    if (simDistToRoads(x, y) < laneMin) return false;
    if (simDistToPads(x, y) < padMin) return false;
    if (simDistToCastle(x, y) < 420) return false;
    if (simDistToCamp(x, y) < 52) return false;
    if (simDistToBraziers(x, y) < 34) return false;
    if (simDistToHomes(x, y) < 68) return false;
    for (const o of occupied) if (Math.hypot(o[0] - x, o[1] - y) < spacing) return false;
    return true;
  };
  const place = (laneMin, padMin, spacing) => {
    for (let a = 0; a < 280; a++) {
      const x = 42 + rng() * 1836, y = 45 + rng() * 1005;
      if (!okSpot(x, y, laneMin, padMin, spacing)) continue;
      occupied.push([x, y]);
      return [x, y];
    }
    return null;
  };

  // rocks & dark clumps
  for (let i = 0; i < 105; i++) {
    const p = place(42, 50, 22);
    if (!p) continue;
    const r = makeRock(rng() < 0.5 ? mats.stoneDark : mats.stone, rng);
    r.position.x = wx(p[0]); r.position.z = wz(p[1]);
    root.add(r);
  }
  // dead trees framing the valley
  for (let i = 0; i < 72; i++) {
    const p = place(56, 58, 32);
    if (!p) continue;
    const t = makeDeadTree(mats.bark, 15 + rng() * 13, rng);
    t.position.set(wx(p[0]), 0, wz(p[1]));
    t.rotation.y = rng() * 6;
    root.add(t);
  }
  // mausoleum crypts with flanking iron fences (fixed colliders shared with the Blood core)
  for (let i = 0; i < CRYPTS.length; i++) {
    const p = CRYPTS[i];
    const cr = makeCrypt(mats, rng);
    cr.position.set(wx(p[0]), 0, wz(p[1]));
    cr.scale.setScalar(0.86 + rng() * 0.22);
    root.add(cr);
    for (const sx of [-1, 1]) {
      const fr = makeFenceRun(mats, 5.5 + rng() * 1.5, rng);
      fr.position.set(wx(p[0]) + sx * 7.2, 0, wz(p[1]) + 1.2);
      fr.rotation.y = cr.rotation.y + (rng() - 0.5) * 0.2;
      root.add(fr);
    }
    occupied.push([p[0], p[1]]);
  }
  // graveyard headstones (varied weathered styles scattered between the roads)
  const tombStyles = [0, 0, 0, 1, 1, 2, 2, 3, 4, 5, 6, 7, 7];
  for (let i = 0; i < 140; i++) {
    const p = place(44, 52, 18);
    if (!p) continue;
    const style = tombStyles[Math.floor(rng() * tombStyles.length)];
    const t = makeTombstone(mats, style, rng);
    t.position.set(wx(p[0]), 0, wz(p[1]));
    root.add(t);
  }
  // a few stray iron fence runs and broken carts
  for (let i = 0; i < 12; i++) {
    const p = place(50, 62, 28);
    if (!p) continue;
    const fr = makeFenceRun(mats, 4.2 + rng() * 3.2, rng);
    fr.position.set(wx(p[0]), 0, wz(p[1]));
    fr.rotation.y = rng() * 6;
    root.add(fr);
  }
  for (let i = 0; i < 5; i++) {
    const p = place(54, 66, 34);
    if (!p) continue;
    const cart = makeCart(mats, rng);
    cart.position.set(wx(p[0]), 0, wz(p[1]));
    cart.rotation.y = rng() * 6;
    root.add(cart);
  }
  // crates and barrels
  for (let i = 0; i < 14; i++) {
    const p = place(46, 56, 30);
    if (!p) continue;
    const c = makeCrate(mats, rng);
    c.position.set(wx(p[0]), 0, wz(p[1]));
    root.add(c);
  }
  for (let i = 0; i < 14; i++) {
    const p = place(46, 56, 28);
    if (!p) continue;
    const b = makeBarrel(mats);
    b.position.set(wx(p[0]), 0, wz(p[1]));
    root.add(b);
  }
  // glowing mushrooms
  for (let i = 0; i < 33; i++) {
    const p = place(40, 50, 24);
    if (!p) continue;
    const m = makeMushrooms(mats, rng);
    m.position.set(wx(p[0]), 0, wz(p[1]));
    root.add(m);
  }
  // low scrub / dead brush tufts (cheap cones)
  const scrubMat = mats.grunge(0x3d3a2a);
  const scrubGeo = new THREE.ConeGeometry(0.55, 1.1, 5);
  for (let i = 0; i < 255; i++) {
    const x = 30 + rng() * 1860, y = 36 + rng() * 1020;
    if (simDistToRoads(x, y) < 36 || simDistToCastle(x, y) < 420 || simDistToPads(x, y) < 48) continue;
    if (simDistToCamp(x, y) < 46 || simDistToBraziers(x, y) < 28 || simDistToHomes(x, y) < 62) continue;
    const s = mesh(scrubGeo, scrubMat, wx(x), 0.5, wz(y), false, false);
    s.scale.set(0.7 + rng() * 0.9, 0.6 + rng() * 1.1, 0.7 + rng() * 0.9);
    s.rotation.y = rng() * 3;
    root.add(s);
  }

  // bonfires from the lighting table
  const fires = [];
  for (const f of FLAMES) {
    if (f.kind !== 'brazier') continue;
    const b = makeBonfire(mats);
    const X = wx(f.x), Z = wz(f.y);
    b.position.set(X, 0, Z);
    root.add(b);
    fires.push({ x: X, y: 1.2, z: Z, kind: 'bonfire', size: 1.0, lightY: 2.0, radius: 24, intensity: 55, color: 0xffa04a });
  }
  return { group: root, fires };
}

// ── Village homes: human-scaled timber-framed cottages around the campfire ──────────────────
function addCottageWindow(parent, mats, x, y, z, ry, w, h, mode = 'warm') {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const paneMat = mode === 'warm' ? mats.windowWarm : mode === 'dim' ? mats.windowDim : mats.windowUnlit;
  const frame = mats.timber;
  g.add(mesh(new THREE.BoxGeometry(w + 0.46, h + 0.46, 0.16), mats.darkRecess, 0, 0, 0.02, false));
  g.add(mesh(new THREE.BoxGeometry(w, h, 0.08), paneMat, 0, 0, 0.08, false));
  const fw = 0.26;
  g.add(mesh(new THREE.BoxGeometry(w + fw * 2, fw, 0.34), frame, 0, h / 2 + fw / 2, 0.10));
  g.add(mesh(new THREE.BoxGeometry(w + fw * 2, fw, 0.34), frame, 0, -h / 2 - fw / 2, 0.10));
  g.add(mesh(new THREE.BoxGeometry(fw, h + fw * 2, 0.34), frame, -w / 2 - fw / 2, 0, 0.10));
  g.add(mesh(new THREE.BoxGeometry(fw, h + fw * 2, 0.34), frame, w / 2 + fw / 2, 0, 0.10));
  g.add(mesh(new THREE.BoxGeometry(0.10, h, 0.10), mats.iron, 0, 0, 0.14, false));
  g.add(mesh(new THREE.BoxGeometry(w, 0.10, 0.10), mats.iron, 0, 0, 0.14, false));
  g.add(mesh(new THREE.BoxGeometry(w + 0.95, 0.24, 0.62), mats.stoneTrim, 0, -h / 2 - 0.46, 0.24));
  parent.add(g);
}

function makeCottage(mats, variant, seed) {
  const rng = mulberry32(seed);
  const g = new THREE.Group();
  const W = [16.0, 16.8, 15.0][variant];
  const D = [12.0, 12.4, 11.2][variant];
  const wallH = [10.4, 10.8, 10.2][variant];
  const roofH = [6.8, 7.2, 6.2][variant];
  const baseY = 1.0;
  const wallT = 0.55;
  const roofMat = variant === 2 ? mats.roof : mats.thatch;
  const roofThick = variant === 2 ? 0.42 : 0.85;
  const plaster = mats.plaster;
  const timber = mats.timber;

  // rough stone plinth, floor and timber-framed hollow shell
  g.add(mesh(new THREE.BoxGeometry(W + 1.2, baseY, D + 1.2), mats.stoneDark, 0, baseY / 2, 0));
  g.add(mesh(new THREE.BoxGeometry(W + 1.34, 0.22, D + 1.34), mats.stoneTrim, 0, baseY - 0.12, 0));
  g.add(mesh(new THREE.BoxGeometry(W - 0.8, 0.14, D - 0.8), mats.woodDark, 0, baseY + 0.07, 0, false, true));
  const wy = baseY + wallH / 2;
  g.add(mesh(new THREE.BoxGeometry(W, wallH, wallT), plaster, 0, wy, -D / 2 + wallT / 2));
  g.add(mesh(new THREE.BoxGeometry(wallT, wallH, D), plaster, -W / 2 + wallT / 2, wy, 0));
  g.add(mesh(new THREE.BoxGeometry(wallT, wallH, D), plaster, W / 2 - wallT / 2, wy, 0));

  const dw = 3.8, dh = 7.2;
  const doorX = variant === 1 ? W * 0.10 : -W * 0.09;
  const lw = (doorX - dw / 2) + W / 2;
  const rw = W / 2 - (doorX + dw / 2);
  if (lw > 0.15) g.add(mesh(new THREE.BoxGeometry(lw, wallH, wallT), plaster, (-W / 2 + doorX - dw / 2) / 2, wy, D / 2 - wallT / 2));
  if (rw > 0.15) g.add(mesh(new THREE.BoxGeometry(rw, wallH, wallT), plaster, (doorX + dw / 2 + W / 2) / 2, wy, D / 2 - wallT / 2));
  const headH = wallH - dh;
  g.add(mesh(new THREE.BoxGeometry(dw, headH, wallT), plaster, doorX, baseY + dh + headH / 2, D / 2 - wallT / 2));

  // plaster gable ends
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-W / 2, 0); gableShape.lineTo(W / 2, 0); gableShape.lineTo(0, roofH); gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: wallT, bevelEnabled: false });
  g.add(mesh(gableGeo, plaster, 0, baseY + wallH, D / 2 - wallT, true, true));
  const gableBack = mesh(gableGeo, plaster, 0, baseY + wallH, -D / 2, true, true);
  g.add(gableBack);

  // steep thatched / slate roof slabs + ridge cap
  const eaveOut = 1.05;
  const eaveZ = D / 2 + eaveOut;
  const drop = roofH + 0.25;
  const slopeLen = Math.hypot(eaveZ, drop) + 0.35;
  const angle = Math.atan2(drop, eaveZ);
  const ridgeY = baseY + wallH + roofH;
  for (const side of [-1, 1]) {
    const slab = mesh(new THREE.BoxGeometry(W + 2.5, roofThick, slopeLen), roofMat, 0, ridgeY - drop / 2 + 0.18, side * eaveZ / 2);
    slab.rotation.x = side * angle;
    g.add(slab);
  }
  g.add(mesh(new THREE.BoxGeometry(W + 2.9, 0.55, 1.0), roofMat, 0, ridgeY + 0.38, 0));
  if (variant !== 2) {
    // straw ridge rope and a few loose thatch tufts
    g.add(mesh(new THREE.BoxGeometry(W + 2.95, 0.14, 0.35), mats.woodDark, 0, ridgeY + 0.72, 0, false));
  }

  // dark oak timber frame: corner posts, top plates, sills, gable king posts and braces
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(0.58, wallH + 0.25, 0.58), timber, sx * (W / 2 - 0.06), wy, sz * (D / 2 - 0.06)));
  }
  for (const sz of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(W + 0.35, 0.5, 0.48), timber, 0, baseY + wallH - 0.24, sz * (D / 2 + 0.02)));
    g.add(mesh(new THREE.BoxGeometry(W + 0.35, 0.42, 0.44), timber, 0, baseY + 0.23, sz * (D / 2 + 0.02)));
  }
  for (const sx of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(0.48, 0.5, D + 0.35), timber, sx * (W / 2 + 0.02), baseY + wallH - 0.24, 0));
    g.add(mesh(new THREE.BoxGeometry(0.44, 0.42, D + 0.35), timber, sx * (W / 2 + 0.02), baseY + 0.23, 0));
  }
  const gableBraceLen = Math.hypot(W / 2, roofH) * 0.92;
  const gableAngle = Math.atan2(W / 2, roofH);
  for (const sz of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(0.38, roofH * 0.78, 0.32), timber, 0, baseY + wallH + roofH * 0.44, sz * (D / 2 + 0.03)));
    for (const sx of [-1, 1]) {
      const brace = mesh(new THREE.BoxGeometry(0.28, gableBraceLen, 0.3), timber,
        sx * W * 0.21, baseY + wallH + roofH * 0.36, sz * (D / 2 + 0.03));
      brace.rotation.z = sx * gableAngle;
      g.add(brace);
    }
  }

  // doorway: timber posts + stone lintel, plank door with iron strap hinges and handle
  for (const sx of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(0.48, dh + 0.4, 0.8), timber, doorX + sx * (dw / 2 + 0.18), baseY + dh / 2, D / 2 + 0.06));
  }
  g.add(mesh(new THREE.BoxGeometry(dw + 1.5, 0.58, 0.95), mats.stoneTrim, doorX, baseY + dh + 0.36, D / 2 + 0.08));
  g.add(mesh(new THREE.BoxGeometry(dw + 0.9, 0.22, 1.15), mats.stoneDark, doorX, baseY + 0.12, D / 2 + 0.25));
  g.add(mesh(new THREE.BoxGeometry(dw - 0.15, dh - 0.1, 0.36), mats.timber, doorX, baseY + dh / 2, D / 2 + 0.02));
  for (const y of [baseY + dh * 0.25, baseY + dh * 0.75]) {
    g.add(mesh(new THREE.BoxGeometry(dw - 0.4, 0.28, 0.1), mats.metalDark, doorX, y, D / 2 + 0.23, false));
  }
  g.add(mesh(new THREE.TorusGeometry(0.24, 0.07, 6, 12), mats.iron, doorX + dw * 0.28, baseY + dh * 0.48, D / 2 + 0.26, false));

  // windows: front pair, side windows, warm gable loft windows
  const frontPanels = [];
  if (lw > 4.1) frontPanels.push(-W / 2 + lw / 2);
  if (rw > 4.1) frontPanels.push(doorX + dw / 2 + rw / 2);
  const fwW = 2.1, fwH = 2.9, winY = baseY + wallH * 0.56;
  frontPanels.forEach((wx, i) => {
    addCottageWindow(g, mats, wx, winY, D / 2 + 0.03, 0, fwW, fwH, i === 0 ? 'warm' : (variant === 1 ? 'dim' : 'warm'));
  });
  addCottageWindow(g, mats, -W / 2 - 0.03, winY, -D * 0.12, -Math.PI / 2, fwW * 0.9, fwH * 0.94, variant === 0 ? 'warm' : 'dim');
  addCottageWindow(g, mats, W / 2 + 0.03, winY, D * 0.10, Math.PI / 2, fwW * 0.9, fwH * 0.94, variant === 2 ? 'warm' : 'dim');
  addCottageWindow(g, mats, 0, baseY + wallH + roofH * 0.33, D / 2 + 0.03, 0, 1.55, 2.1, 'warm');
  addCottageWindow(g, mats, 0, baseY + wallH + roofH * 0.33, -D / 2 - 0.03, Math.PI, 1.35, 1.85, 'dim');

  // stone chimney with cap and thin curl of smoke
  const chX = variant === 1 ? -W * 0.28 : W * 0.30;
  const chZ = -D * 0.18;
  const chTop = ridgeY + 2.4;
  const chH = chTop - (baseY + wallH - 1.2);
  g.add(mesh(new THREE.BoxGeometry(1.9, chH, 1.8), mats.stone, chX, baseY + wallH - 1.2 + chH / 2, chZ));
  g.add(mesh(new THREE.BoxGeometry(2.35, 0.32, 2.2), mats.stoneTrim, chX, chTop + 0.1, chZ));
  g.add(mesh(new THREE.BoxGeometry(1.25, 0.7, 1.1), mats.stoneDark, chX, chTop + 0.55, chZ));
  g.add(mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.8, 8), mats.iron, chX, chTop + 1.15, chZ));

  // lived-in details: bench, barrel, crate, firewood and a small warm door lantern
  const benchX = doorX + (variant === 1 ? -dw * 0.92 : dw * 0.95);
  const benchZ = D / 2 + 1.35;
  const bench = new THREE.Group();
  bench.add(mesh(new THREE.BoxGeometry(3.3, 0.32, 1.05), mats.wood, 0, 1.35, 0));
  for (const sx of [-1, 1]) bench.add(mesh(new THREE.BoxGeometry(0.28, 1.3, 0.85), mats.timber, sx * 1.25, 0.65, 0));
  bench.position.set(benchX, 0, benchZ);
  bench.rotation.y = (rng() - 0.5) * 0.4;
  g.add(bench);
  const barrel = makeBarrel(mats);
  barrel.scale.setScalar(0.82);
  barrel.position.set(doorX + (variant === 1 ? dw * 1.0 : -dw * 0.98), 0, D / 2 + 1.05);
  g.add(barrel);
  const crate = makeCrate(mats, rng);
  crate.scale.setScalar(0.82);
  crate.position.set(-W / 2 - 1.0, 0, D * 0.10);
  g.add(crate);
  // firewood stack against the back/side wall
  for (let i = 0; i < 9; i++) {
    const lg = mesh(new THREE.CylinderGeometry(0.28, 0.31, 2.6, 6), mats.wood, -W / 2 - 0.95, 0.36 + Math.floor(i / 3) * 0.55, -D * 0.20 + (i % 3) * 0.62);
    lg.rotation.x = Math.PI / 2;
    lg.rotation.z = (rng() - 0.5) * 0.15;
    g.add(lg);
  }
  const bracket = mesh(new THREE.BoxGeometry(0.75, 0.14, 0.16), mats.iron, doorX + dw / 2 + 1.15, baseY + dh - 0.9, D / 2 + 0.38, false);
  g.add(bracket);
  g.add(mesh(new THREE.SphereGeometry(0.30, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb35c }), doorX + dw / 2 + 1.15, baseY + dh - 1.4, D / 2 + 0.62, false, false));

  return g;
}

export function buildVillageHomes(mats) {
  const root = new THREE.Group();
  for (const h of HOMES) {
    const cottage = makeCottage(mats, h.variant, h.seed);
    cottage.position.set(h.x, 0, h.z);
    cottage.rotation.y = h.rot;
    root.add(cottage);
  }
  return mergeStaticGroup(root);
}

// ── Procedural mountain ranges, rock ridges & enterable caves ────────────────────────────────
function hash2(x, y, seed) {
  const h = Math.sin(x * 127.1 + y * 311.7 + seed * 17.13) * 43758.5453123;
  return h - Math.floor(h);
}
function valueNoise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm2(x, y, seed) {
  let v = 0, amp = 0.5;
  for (let i = 0; i < 4; i++) {
    v += amp * valueNoise2(x, y, seed + i * 1.73);
    x *= 2.03; y *= 1.97; amp *= 0.5;
  }
  return v;
}
function smoothRange(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function ridgedNoise(x, y, seed) {
  let v = 0, amp = 0.55, freq = 1.0;
  for (let i = 0; i < 4; i++) {
    const n = valueNoise2(x * freq, y * freq, seed + i * 5.17);
    const r = 1 - Math.abs(2 * n - 1);
    v += amp * r * r;
    freq *= 2.07; amp *= 0.48;
  }
  return v;
}

function makeRidgeGeometry(rng, opts) {
  const { width, depth, height, seed, openings = [] } = opts;
  const segX = Math.max(26, Math.round(width / 3.2));
  const segZ = Math.max(18, Math.round(depth / 3.2));
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const colors = new Float32Array(pos.count * 3);
  const peaks = [];
  const nPeaks = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < nPeaks; i++) {
    const t = nPeaks === 1 ? 0.5 : i / (nPeaks - 1);
    peaks.push({
      x: (t - 0.5) * width * 0.60 + (rng() - 0.5) * width * 0.10,
      z: (rng() - 0.5) * depth * 0.18,
      h: height * (0.58 + rng() * 0.28) * (i === 0 ? 1.04 : 0.86 + rng() * 0.18),
      rx: width * (0.25 + rng() * 0.10),
      rz: depth * (0.40 + rng() * 0.12),
    });
  }
  const colBase = new THREE.Color(0x262421);
  const colMid = new THREE.Color(0x464139);
  const colLight = new THREE.Color(0x7a7164);
  const colSnow = new THREE.Color(0xa6adb6);
  const colMoss = new THREE.Color(0x303728);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const nx = x / (width / 2), nz = z / (depth / 2);
    const warpX = (fbm2(x * 0.03, z * 0.03, seed + 41) - 0.5) * width * 0.16;
    const warpZ = (fbm2(x * 0.03 + 7.3, z * 0.03 - 3.1, seed + 43) - 0.5) * depth * 0.12;
    const wx_ = x + warpX, wz_ = z + warpZ;
    let h = 0;
    for (const p of peaks) {
      const dx = (wx_ - p.x) / p.rx, dz = (wz_ - p.z) / p.rz;
      const d2 = dx * dx + dz * dz;
      const val = p.h * Math.exp(-Math.pow(d2, 0.80) * 1.65);
      if (val > h) h = val;
    }
    const rn = ridgedNoise(wx_ * 0.055, wz_ * 0.075, seed + 3);
    const detail = fbm2(x * 0.10, z * 0.10, seed + 9) - 0.5;
    h *= 0.58 + 0.68 * rn + detail * 0.16;
    // organic oval footprint so the base never shows rectangular heightfield edges
    const nr = Math.hypot(nx, nz);
    const edgeNoise = (fbm2(nx * 1.7, nz * 1.7, seed + 55) - 0.5) * 0.22;
    const organic = smoothRange(1.0, 0.55, nr + edgeNoise);
    const boxEdge = Math.min(1, Math.max(0, Math.min(1 - Math.abs(nx), 1 - Math.abs(nz)) / 0.10));
    const mask = organic * boxEdge;
    h *= mask;
    if (h < 0) h = 0;
    // sink the outer skirt below the ground so no rectangular plane edge ever shows
    pos.setY(i, h - 3.2 * (1 - mask));
    uv.setXY(i, x * 0.085, z * 0.085);
    const rel = Math.min(1, h / Math.max(1, height * 1.05));
    const band = fbm2(x * 0.035, z * 0.11, seed + 27);
    const snowLine = 0.64 + (fbm2(x * 0.05, z * 0.05, seed + 13) - 0.5) * 0.18;
    tmp.copy(colBase).lerp(colMid, Math.min(1, rel * 1.9));
    tmp.lerp(colLight, Math.max(0, rn - 0.42) * 0.78 * Math.min(1, rel * 2.1));
    tmp.lerp(colBase, Math.max(0, 0.45 - band) * 0.35);
    if (rel < 0.22) tmp.lerp(colMoss, (1 - rel / 0.22) * 0.32);
    if (rel > snowLine) {
      const snowAmt = Math.min(1, (rel - snowLine) / 0.12) * (0.55 + 0.45 * band);
      tmp.lerp(colSnow, snowAmt);
    }
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // carve cave mouths where the heightfield surface dips into a cave's tunnel void
  if (openings.length > 0 && geo.index) {
    const src = geo.index.array;
    const kept = [];
    for (let t = 0; t < src.length; t += 3) {
      const ia = src[t], ib = src[t + 1], ic = src[t + 2];
      const cx = (pos.getX(ia) + pos.getX(ib) + pos.getX(ic)) / 3;
      const cy = (pos.getY(ia) + pos.getY(ib) + pos.getY(ic)) / 3;
      const cz = (pos.getZ(ia) + pos.getZ(ib) + pos.getZ(ic)) / 3;
      let remove = false;
      for (const o of openings) {
        const dx = cx - o.x, dz = cz - o.z;
        const lx = dx * Math.cos(o.rot) - dz * Math.sin(o.rot);
        const lz = dx * Math.sin(o.rot) + dz * Math.cos(o.rot);
        if (Math.abs(lx) < o.halfW && lz > -o.depth && lz < 1.4 && cy < o.height * 0.98) {
          remove = true;
          break;
        }
      }
      if (!remove) kept.push(ia, ib, ic);
    }
    geo.setIndex(kept);
  } else {
    geo.computeVertexNormals();
  }
  if (openings.length > 0 && geo.index) geo.computeVertexNormals();
  return geo;
}

function makePickaxe(mats, lean = 0.2, flip = 1) {
  const g = new THREE.Group();
  const handle = mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.5, 6), mats.wood, 0, 1.75, 0, true, false);
  g.add(handle);
  const head = mesh(new THREE.BoxGeometry(2.1, 0.26, 0.3), mats.iron, 0, 3.4, 0, true, false);
  g.add(head);
  for (const side of [-1, 1]) {
    const tip = mesh(new THREE.ConeGeometry(0.19, 0.9, 5), mats.iron, side * 1.2, 3.34, 0, true, false);
    tip.rotation.z = side * -1.15;
    g.add(tip);
  }
  g.rotation.z = lean * flip;
  return g;
}

function paintRockGeometry(geo, seed) {
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const colBase = new THREE.Color(0x232528), colMid = new THREE.Color(0x414347), colLight = new THREE.Color(0x74736d);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n1 = fbm2(x * 0.33 + seed * 0.17, y * 0.31 + z * 0.22, seed + 3);
    const n2 = fbm2(x * 0.62 + 3.1, y * 0.48 + z * 0.41, seed + 11);
    tmp.copy(colBase).lerp(colMid, Math.min(1, 0.28 + n1 * 0.72));
    tmp.lerp(colLight, Math.max(0, n2 - 0.48) * 0.8);
    cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function makeCaveSite(mats, cave, rng, rockMat) {
  const g = new THREE.Group();
  g.position.set(cave.x, 0, cave.z);
  g.rotation.y = cave.rot || 0;
  const W = cave.width, H = cave.height, D = cave.depth;
  const halfW = W * 0.5;
  const RS = Math.sqrt(W / 18.0);
  const dirtMat = mats.solid(0x2c2721, { roughness: 1.0 });
  const blackMat = new THREE.MeshBasicMaterial({ color: 0x010203, fog: false });
  const caveWallMat = mats.solid(0x121418, { roughness: 0.98 });
  const rockAt = (r, x, y, z, seed) => {
    const geo = paintRockGeometry(new THREE.DodecahedronGeometry(r, 0), seed);
    return mesh(geo, rockMat, x, y, z, false, true);
  };

  // worn, irregular dirt apron + dark tunnel floor
  const apronGeo = new THREE.CircleGeometry(W * 0.78, 26);
  const ap = apronGeo.attributes.position;
  for (let i = 0; i < ap.count; i++) {
    const ax = ap.getX(i), ay = ap.getY(i);
    const ang = Math.atan2(ay, ax);
    const k = 1 + 0.20 * Math.sin(ang * 3 + 0.7) + 0.11 * Math.sin(ang * 5 + 2.1);
    ap.setXY(i, ax * k, ay * k);
  }
  apronGeo.computeVertexNormals();
  const apron = mesh(apronGeo, dirtMat, 0, 0.028, 2.2, false, true);
  apron.rotation.x = -Math.PI / 2;
  apron.rotation.z = 0.35;
  apron.scale.set(1.22, 0.82, 1);
  g.add(apron);
  const tunnelFloorMat = new THREE.MeshBasicMaterial({ color: 0x080a0d, fog: true });
  const floor = mesh(new THREE.PlaneGeometry(W * 0.86, D + 0.4), tunnelFloorMat, 0, 0.038, -D * 0.5 - 0.2, false, false);
  floor.rotation.x = -Math.PI / 2;
  g.add(floor);

  // dark arched tunnel interior: a smooth vault fading into blackness with depth
  const tunnelGeo = (() => {
    const arcSeg = 14, zSeg = 4;
    const pos = [], col = [], idx = [];
    const nearC = new THREE.Color(0x0b0d12), farC = new THREE.Color(0x010203);
    for (let iz = 0; iz <= zSeg; iz++) {
      const t = iz / zSeg;
      const z = -D * t - 0.2;
      const c = nearC.clone().lerp(farC, Math.pow(t, 0.7));
      for (let ia = 0; ia <= arcSeg; ia++) {
        const a = Math.PI * (ia / arcSeg);
        const wobble = 1 + 0.045 * Math.sin(a * 5 + iz * 1.7);
        const x = Math.cos(a) * (halfW + 0.25) * wobble;
        const y = Math.max(0.02, Math.sin(a) * H * 1.02 * wobble);
        pos.push(x, y, z);
        col.push(c.r, c.g, c.b);
      }
    }
    for (let iz = 0; iz < zSeg; iz++) {
      for (let ia = 0; ia < arcSeg; ia++) {
        const a = iz * (arcSeg + 1) + ia;
        const b = a + 1;
        const c = a + arcSeg + 1;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  })();
  const tunnelMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true });
  g.add(mesh(tunnelGeo, tunnelMat, 0, 0, 0, false, false));
  const backCap = mesh(new THREE.CircleGeometry(1, 20), blackMat, 0, H * 0.5, -D - 0.05, false, false);
  backCap.scale.set(halfW * 1.02, H * 0.53, 1);
  g.add(backCap);

  // irregular boulder arch framing the mouth
  const archN = 13;
  for (let i = 0; i < archN; i++) {
    const t = i / (archN - 1);
    const a = Math.PI * (0.04 + 0.92 * t);
    const rx = halfW + 1.0;
    const ry = H * 0.88;
    const bx = Math.cos(a) * rx;
    const by = Math.sin(a) * ry + 0.7;
    const r = (1.35 + Math.sin(a) * 0.8 + rng() * 0.6) * RS;
    const rock = rockAt(r, bx, by, 0.5 + rng() * 0.9, 100 + i * 7);
    rock.scale.set(1.05 + rng() * 0.35, 0.92 + rng() * 0.42, 0.85 + rng() * 0.35);
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    g.add(rock);
  }
  // rock brow overhanging the top lip of the mouth
  for (let i = -1; i <= 1; i++) {
    const r = (1.9 + rng() * 0.9) * RS;
    const brow = rockAt(r, i * (halfW * 0.52) + (rng() - 0.5) * 1.5, H + 1.35 + rng() * 0.6, 0.75 + rng() * 0.7, 300 + i * 13);
    brow.scale.set(1.4 + rng() * 0.35, 0.68 + rng() * 0.22, 1.25 + rng() * 0.35);
    brow.rotation.set(rng() * 1.1, rng() * 2, rng() * 0.4);
    g.add(brow);
  }
  // a few crag boulders softening the mouth shoulders
  for (let i = 0; i < 8; i++) {
    const side = i % 2 ? 1 : -1;
    const bx = side * (halfW + 2.6 + rng() * 4.0);
    const by = 1.2 + rng() * H * 0.95;
    const bz = -0.4 - rng() * Math.min(D * 0.45, 4.0);
    const r = (1.7 + rng() * 1.8) * RS;
    const rock = rockAt(r, bx, by, bz, 500 + i * 11);
    rock.scale.set(1.1 + rng() * 0.45, 0.88 + rng() * 0.4, 0.95 + rng() * 0.4);
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    g.add(rock);
  }

  // timber mine frame just inside the mouth
  const postH = H * 0.78;
  for (const side of [-1, 1]) {
    g.add(mesh(new THREE.CylinderGeometry(0.36, 0.45, postH, 7), mats.woodDark, side * (halfW - 1.0), postH * 0.5, 1.05, true, true));
    const brace = mesh(new THREE.BoxGeometry(0.26, 0.26, 3.0), mats.wood, side * (halfW - 1.0), postH - 0.4, 2.15, true, true);
    brace.rotation.x = -0.42;
    brace.rotation.z = side * 0.08;
    g.add(brace);
    const lantern = mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb35c }), side * (halfW - 1.0), postH * 0.7, 1.35, false, false);
    g.add(lantern);
  }
  const beam = mesh(new THREE.CylinderGeometry(0.4, 0.4, W - 1.2, 7), mats.woodDark, 0, postH + 0.15, 1.05, true, true);
  beam.rotation.z = Math.PI / 2;
  g.add(beam);
  const innerBeam = mesh(new THREE.BoxGeometry(W - 2.4, 1.2, 0.22), mats.wood, 0, postH - 0.1, -3.4, true, true);
  g.add(innerBeam);

  // mining props: pickaxes leaning by the mouth, mine cart, rubble and cave mushrooms
  const px = halfW - 2.5;
  const pickA = makePickaxe(mats, 0.26, 1);
  pickA.position.set(px, 0.1, 2.7);
  pickA.rotation.y = -0.5;
  g.add(pickA);
  const pickB = makePickaxe(mats, 0.3, -1);
  pickB.position.set(-px, 0.1, -2.2);
  pickB.rotation.y = 0.65;
  g.add(pickB);

  const cart = new THREE.Group();
  cart.position.set(-halfW - 2.7, 0, 3.2);
  cart.rotation.y = 0.45;
  cart.add(mesh(new THREE.BoxGeometry(2.4, 0.35, 1.5), mats.woodDark, 0, 1.35, 0, true, true));
  cart.add(mesh(new THREE.BoxGeometry(2.14, 0.12, 1.24), mats.iron, 0, 1.5, 0, true, true));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    cart.add(mesh(new THREE.BoxGeometry(0.14, 1.15, 0.14), mats.woodDark, sx * 1.05, 1.9, sz * 0.62, true, true));
    const wheel = mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.18, 10), mats.iron, sx * 0.82, 0.76, sz * 0.79, true, true);
    wheel.rotation.x = Math.PI / 2;
    cart.add(wheel);
  }
  g.add(cart);

  for (let i = 0; i < 10; i++) {
    const side = rng() < 0.5 ? -1 : 1;
    const r = (0.35 + rng() * 0.65) * RS;
    const rb = rockAt(r, side * (halfW - 0.3 + rng() * 2.8), r * 0.5, 2.2 + rng() * 4.2, 800 + i * 5);
    rb.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    g.add(rb);
  }
  for (let i = 0; i < 3; i++) {
    const m = makeMushrooms(mats, rng);
    m.position.set((rng() < 0.5 ? -1 : 1) * (halfW - 1.8), 0.05, -2.4 - rng() * (D * 0.45));
    g.add(m);
  }
  for (let i = 0; i < 5; i++) {
    const st = mesh(new THREE.ConeGeometry(0.32 + rng() * 0.35, 1.5 + rng() * 1.8, 5), caveWallMat,
      (rng() - 0.5) * W * 0.5, H - 0.4, -2.5 - rng() * (D * 0.55), false, true);
    st.rotation.x = Math.PI;
    g.add(st);
  }
  return g;
}

export function buildMountains(mats, seed) {
  const rng = mulberry32((seed >>> 0) ^ 0x9e3779b9);
  const root = new THREE.Group();
  const rockMat = mats.grunge(0xffffff, { vertexColors: true, roughness: 0.96, metalness: 0.0, flatShading: false, normalScale: new THREE.Vector2(1.3, 1.3) });
  const ranges = [
    // north massif: foot runs right up to the cave mouths so they sit in the cliffs
    { x: -118, z: -146, w: 150, d: 100, h: 62 },
    { x: 0, z: -145, w: 172, d: 106, h: 76 },
    { x: 120, z: -139, w: 150, d: 100, h: 64 },
    { x: -208, z: -122, w: 124, d: 100, h: 66 },
    { x: 218, z: -124, w: 124, d: 100, h: 68 },
    // distant silhouettes
    { x: -52, z: -192, w: 160, d: 84, h: 88 },
    { x: 92, z: -196, w: 145, d: 82, h: 82 },
    // flanking side ridges
    { x: -232, z: -58, w: 104, d: 120, h: 50 },
    { x: 238, z: -56, w: 104, d: 120, h: 52 },
    // south-west outcrop holding the camp cave
    { x: -205, z: 54, w: 110, d: 46, h: 52 },
    // spurs rising immediately behind the north caves so the mouths sit in the cliffs
    { x: -52, z: -127, w: 58, d: 45, h: 48 },
    { x: 64, z: -128, w: 54, d: 44, h: 46 },
  ].map((r) => ({ x: r.x * MAP_SCALE, z: r.z * MAP_SCALE, w: r.w * MAP_SCALE, d: r.d * MAP_SCALE, h: r.h * MAP_SCALE }));
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    const openings = CAVES.map((c) => ({
      x: c.x - r.x, z: c.z - r.z, rot: c.rot || 0,
      halfW: c.width * 0.50, depth: c.depth + 1.5, height: c.height,
    }));
    const geo = makeRidgeGeometry(rng, { width: r.w, depth: r.d, height: r.h, seed: (seed >>> 0) + i * 131, openings });
    root.add(mesh(geo, rockMat, r.x, 0, r.z, false, true));
  }
  // talus boulders grounding the northern range
  const boulderMats = [mats.stoneDark, mats.stone];
  for (let i = 0; i < 58; i++) {
    const x = (-168 + rng() * 336) * MAP_SCALE;
    const z = (-104 - rng() * 22) * MAP_SCALE;
    if (CAVES.some((c) => Math.hypot(x - c.x, z - c.z) < c.width * 1.05)) continue;
    const r = (1.2 + rng() * 2.5) * MAP_SCALE;
    const b = mesh(new THREE.DodecahedronGeometry(r, 0), boulderMats[i % 2], x, r * 0.42, z, false, true);
    b.scale.set(1.1 + rng() * 0.5, 0.72 + rng() * 0.4, 1.0 + rng() * 0.5);
    b.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    root.add(b);
  }
  for (const cave of CAVES) root.add(makeCaveSite(mats, cave, rng, rockMat));
  return mergeStaticGroup(root);
}

// ── Central castle stronghold ─────────────────────────────────────────────────────────────────
function addWindow(parent, mats, x, y, z, ry, w, h, mode = 'warm', style = 'rect') {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const paneMat = mode === 'warm' ? mats.windowWarm : mode === 'dim' ? mats.windowDim : mode === 'lit' ? mats.window : mats.windowUnlit;
  if (style === 'slit') {
    g.add(mesh(new THREE.BoxGeometry(w + 0.42, h + 0.42, 0.16), mats.stoneDark, 0, 0, 0, false));
    g.add(mesh(new THREE.BoxGeometry(w + 0.12, h + 0.14, 0.1), mats.stoneTrim, 0, 0, 0.08, false));
    g.add(mesh(new THREE.BoxGeometry(w * 0.55, h * 0.92, 0.08), mats.darkRecess, 0, 0, 0.13, false));
    if (mode !== 'unlit') g.add(mesh(new THREE.BoxGeometry(w * 0.28, h * 0.72, 0.06), paneMat, 0, -h * 0.05, 0.17, false));
    g.add(mesh(new THREE.BoxGeometry(w * 0.78, 0.085, 0.1), mats.stoneTrim, 0, 0.02, 0.18, false));
    g.add(mesh(new THREE.BoxGeometry(w + 0.7, 0.16, 0.36), mats.stoneTrim, 0, -(h / 2 + 0.24), 0.14, false));
    parent.add(g);
    return;
  }
  g.add(mesh(new THREE.BoxGeometry(w + 0.52, h + 0.5, 0.2), mats.stoneDark, 0, 0, 0, false));
  g.add(mesh(new THREE.BoxGeometry(w + 0.2, h + 0.18, 0.16), mats.stoneTrim, 0, 0, 0.06, false));
  g.add(mesh(new THREE.BoxGeometry(w, h, 0.1), mats.darkRecess, 0, 0, 0.12, false));
  g.add(mesh(new THREE.BoxGeometry(w * 0.8, h * 0.84, 0.07), paneMat, 0, 0, 0.17, false));
  g.add(mesh(new THREE.BoxGeometry(0.1, h * 0.9, 0.1), mats.iron, 0, 0, 0.22, false));
  g.add(mesh(new THREE.BoxGeometry(w * 0.86, 0.085, 0.1), mats.iron, 0, 0, 0.22, false));
  g.add(mesh(new THREE.BoxGeometry(w + 0.86, 0.18, 0.48), mats.stoneTrim, 0, -(h / 2 + 0.28), 0.16, false));
  g.add(mesh(new THREE.BoxGeometry(w + 0.66, 0.22, 0.34), mats.stoneTrim, 0, h / 2 + 0.2, 0.11, false));
  g.add(mesh(new THREE.BoxGeometry(w * 0.72, 0.08, 0.12), mats.stone, 0, -(h / 2 + 0.4), 0.3, false));
  parent.add(g);
}

// ── Destructible perimeter: 8 timber gates (even segments) + 8 stone-block walls (odd) ───────
const WALL_SEG_N = WALL_SHAPE.length;
const CASTLE_SCALE = 1.5;
const KEEP_SCALE = 1.65;
const CASTLE_TOWER_SCALE = 1.75;
const WALL_Y_SCALE = 1.8;
const WALL_Z_SCALE = 1.5;
const BASE_SEG_WIDTH = 17.6;
const WALL_VERT_WORLD = WALL_SHAPE.map(([x, y]) => [x * S, y * S]);
const WALL_EDGES = WALL_VERT_WORLD.map((a, i) => {
  const b = WALL_VERT_WORLD[(i + 1) % WALL_SEG_N];
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  return {
    len,
    mx: (a[0] + b[0]) * 0.5,
    mz: (a[1] + b[1]) * 0.5,
    nx: dz / len,
    nz: -dx / len,
  };
});

function addGateFrame(g, mats, state) {
  const pier = new THREE.BoxGeometry(2.5, 8.5, 4.6);
  g.add(mesh(pier, mats.stone, -3.5, 4.25, 0.6));
  g.add(mesh(pier, mats.stone, 3.5, 4.25, 0.6));
  g.add(mesh(new THREE.BoxGeometry(9.5, 3.5, 4.6), mats.stone, 0, 10.25, 0.6));
  g.add(mesh(new THREE.BoxGeometry(9.7, 0.45, 4.85), mats.stoneTrim, 0, 8.55, 0.6));
  g.add(mesh(new THREE.BoxGeometry(10.2, 0.85, 5.2), mats.stoneTrim, 0, 12.35, 0.6));
  // arch shoulders stepping in at the top corners of the doorway
  g.add(mesh(new THREE.BoxGeometry(0.55, 0.55, 4.64), mats.stoneDark, -2.02, 8.3, 0.6));
  g.add(mesh(new THREE.BoxGeometry(0.55, 0.55, 4.64), mats.stoneDark, 2.02, 8.3, 0.6));
  // crenels on the gatehouse roof
  if (state <= 1) {
    g.add(mesh(new THREE.BoxGeometry(1.9, 1.7, 5.3), mats.stone, -3.75, 13.62, 0.6));
    g.add(mesh(new THREE.BoxGeometry(1.9, 1.7, 5.3), mats.stone, 3.75, 13.62, 0.6));
  } else {
    const cm = mesh(new THREE.BoxGeometry(1.9, 1.7, 5.3), mats.stone, -3.45, 13.45, 0.6);
    cm.rotation.z = state === 3 ? 0.32 : 0.15;
    g.add(cm);
  }
  // brazier bowl on the roof (flames come from the fire emitters)
  g.add(mesh(new THREE.CylinderGeometry(0.62, 0.45, 0.55, 8), mats.iron, 0, 13.04, 0.6));
  g.add(mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 8), mats.dark, 0, 13.33, 0.6, false));
  // dark stone sill through the doorway
  g.add(mesh(new THREE.BoxGeometry(4.9, 0.22, 4.9), mats.stoneDark, 0, 0.11, 0.6, false));
  // cracks spreading across the masonry as it gets battered
  if (state >= 1) {
    const cracks = state === 1
      ? [[-3.6, 5.4, 2.4, 0.3]]
      : [[-3.6, 5.4, 2.8, 0.34], [3.4, 4.2, 3.4, -0.28], [-2.9, 7.6, 1.6, -0.5], [2.9, 9.7, 2.2, 0.42]];
    for (const [cx, cy, ch, rot] of cracks) {
      const m = mesh(new THREE.BoxGeometry(0.11, ch, 0.05), mats.dark, cx, cy, 2.93, false, false);
      m.rotation.z = rot;
      g.add(m);
    }
  }
}

function addGateWood(g, mats, state, rng) {
  const zD = 1.85;
  const H = 7.85;
  const plankMat = [mats.gateWoodDark, mats.gateWood, mats.gateWood, mats.gateWoodDark, mats.gateWood, mats.gateWoodDark, mats.gateWood, mats.gateWoodDark];
  const xs = [-0.32, -0.87, -1.42, -1.97, 0.32, 0.87, 1.42, 1.97];
  const full = [
    [0, 1, 2, 3, 4, 5, 6, 7],
    [0, 2, 3, 4, 6, 7],
    [2, 3, 6],
    [],
  ][state];
  const stubs = [
    [],
    [[1, 1.3], [5, 1.0]],
    [[0, 0.7], [1, 1.5], [4, 1.1], [5, 0.6], [7, 1.3]],
    [[0, 0.5], [3, 0.85], [7, 0.65]],
  ][state];
  const hang = [
    [],
    [[1, 1.0]],
    [[0, 1.25]],
    [[2, 1.5]],
  ][state];
  const fullSet = new Set(full);
  for (let p = 0; p < 8; p++) {
    if (!fullSet.has(p)) continue;
    const h = H - (state === 0 ? 0 : rng() * 0.35);
    let z = zD + (rng() - 0.5) * 0.05;
    let rot = (rng() - 0.5) * 0.03;
    let x = xs[p] + (rng() - 0.5) * 0.03;
    if (state === 1 && p === 4) { z += 0.07; rot = 0.05; }
    if (state === 2) { rot = p === 2 ? -0.06 : 0.08; z += p === 6 ? -0.08 : 0.07; }
    const m = mesh(new THREE.BoxGeometry(0.51, h, 0.26), plankMat[p], x, 0.12 + h / 2, z);
    m.rotation.z = rot;
    g.add(m);
  }
  // splintered plank stumps left in the door frame
  for (const [p, h] of stubs) {
    const m = mesh(new THREE.BoxGeometry(0.5, h, 0.26), plankMat[p], xs[p], 0.12 + h / 2, zD + (state >= 2 ? 0.05 : 0));
    m.rotation.z = (rng() - 0.5) * (state >= 2 ? 0.35 : 0.18);
    if (state >= 2) m.rotation.x = (rng() - 0.5) * 0.25;
    g.add(m);
    const tip = mesh(new THREE.BoxGeometry(0.24, 0.42, 0.22), mats.gateWoodDark, xs[p] + (rng() - 0.5) * 0.15, 0.12 + h + 0.12, zD + 0.03);
    tip.rotation.z = (rng() - 0.5) * 0.9;
    g.add(tip);
  }
  // broken planks hanging from the lintel
  for (const [p, h] of hang) {
    const m = mesh(new THREE.BoxGeometry(0.5, h, 0.26), plankMat[p], xs[p], 7.98 - h / 2, zD + 0.06);
    m.rotation.z = 0.12 + (rng() - 0.5) * 0.3;
    g.add(m);
  }
  // iron bands across the leaves
  const bandRows = [1.55, 3.85, 6.15];
  if (state === 0) {
    for (const y of bandRows) for (const sx of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(2.12, 0.34, 0.13), mats.metalDark, sx * 1.13, y, 2.01));
    }
  } else if (state === 1) {
    for (const y of bandRows) g.add(mesh(new THREE.BoxGeometry(2.12, 0.34, 0.13), mats.metalDark, -1.13, y, 2.01));
    for (const y of [1.55, 3.85]) g.add(mesh(new THREE.BoxGeometry(1.25, 0.34, 0.13), mats.metalDark, 1.56, y, 2.01));
  } else if (state === 2) {
    g.add(mesh(new THREE.BoxGeometry(2.1, 0.34, 0.13), mats.metalDark, -1.13, 1.55, 2.01));
    const bent = mesh(new THREE.BoxGeometry(1.2, 0.32, 0.13), mats.metalDark, 1.55, 1.9, 2.02);
    bent.rotation.z = 0.3; g.add(bent);
  } else {
    const bent = mesh(new THREE.BoxGeometry(1.1, 0.32, 0.13), mats.metalDark, -1.75, 1.75, 2.04);
    bent.rotation.z = 0.55; g.add(bent);
  }
  // diagonal timber braces
  if (state === 0) {
    for (const sx of [-1, 1]) {
      const b = mesh(new THREE.BoxGeometry(0.27, 6.5, 0.14), mats.gateWoodDark, sx * 1.15, 4.05, 2.08);
      b.rotation.z = sx * 0.6; g.add(b);
    }
  } else if (state === 1) {
    const b = mesh(new THREE.BoxGeometry(0.27, 6.5, 0.14), mats.gateWoodDark, -1.15, 4.05, 2.08);
    b.rotation.z = -0.6; g.add(b);
    const b2 = mesh(new THREE.BoxGeometry(0.27, 4.4, 0.14), mats.gateWoodDark, 1.35, 2.5, 2.16);
    b2.rotation.z = 1.0; g.add(b2);
  }
  // centre iron strap
  if (state <= 1) {
    g.add(mesh(new THREE.BoxGeometry(0.3, H, 0.14), mats.metal, 0, 0.12 + H / 2, 2.03));
  } else if (state === 2) {
    const st = mesh(new THREE.BoxGeometry(0.28, 4.8, 0.14), mats.metalDark, 0.06, 2.7, 2.05);
    st.rotation.z = 0.16; g.add(st);
  }
  // dark splits in the surviving planks
  if (state >= 1) {
    const cracks = state === 1 ? [[-1.42, 5.0, 2.4, 0.32], [1.42, 2.6, 2.0, -0.35]]
      : [[-1.42, 4.8, 2.6, 0.4], [-1.97, 2.2, 1.8, -0.5], [1.42, 3.2, 2.4, -0.3]];
    for (const [cx, cy, ch, rot] of cracks) {
      const c = mesh(new THREE.BoxGeometry(0.085, ch, 0.05), mats.dark, cx, cy, 2.1, false, false);
      c.rotation.z = rot; g.add(c);
    }
  }
  // splinters scattered outside the threshold
  const debrisCount = [0, 2, 5, 9][state];
  for (let d = 0; d < debrisCount; d++) {
    const w = 0.7 + rng() * 1.2, h = 0.13 + rng() * 0.1, dd = 0.28 + rng() * 0.22;
    const m = mesh(new THREE.BoxGeometry(w, h, dd), rng() < 0.5 ? mats.gateWood : mats.gateWoodDark,
      (rng() - 0.5) * 4.6, 0.08 + rng() * 0.06, 2.7 + rng() * 2.2);
    m.rotation.set((rng() - 0.5) * 0.3, rng() * Math.PI, (rng() - 0.5) * 0.25);
    g.add(m);
  }
  if (state === 3) {
    // a torn-off leaf lying flat in front of the open gate, plus a hanging plank
    const leaf = mesh(new THREE.BoxGeometry(2.05, 0.22, 5.6), mats.gateWoodDark, 1.35, 0.14, 4.0);
    leaf.rotation.y = 0.35; g.add(leaf);
    const leafB = mesh(new THREE.BoxGeometry(0.5, 0.24, 4.6), mats.gateWood, -1.5, 0.16, 3.9);
    leafB.rotation.y = -0.55; g.add(leafB);
    const hangPlank = mesh(new THREE.BoxGeometry(0.52, 4.3, 0.26), mats.gateWood, -2.75, 2.2, 3.15);
    hangPlank.rotation.set(0.22, 0, 0.32); g.add(hangPlank);
  }
}

function addGateShoulders(g, mats, state, rng) {
  for (const side of [-1, 1]) {
    const cx = side * 6.82;
    for (let r = 0; r < 5; r++) {
      let present = true;
      if (state >= 2 && side === 1 && r >= 3) present = false;
      if (state === 3 && r >= 2) present = false;
      if (state === 3 && side === -1 && r >= 3) present = false;
      if (!present) continue;
      const y = 1.18 + r * 2.06;
      let tilt = 0, dy = 0, dz = 0;
      if (state >= 1) { tilt = (rng() - 0.5) * 0.08; dy = (rng() - 0.5) * 0.05; }
      if (state >= 2 && r >= 1) { tilt = (side > 0 ? 1 : -1) * 0.12; dy = -0.08; dz = 0.1; }
      if (state === 3) { tilt = side * 0.2; dy = -0.2; }
      const m = mesh(new THREE.BoxGeometry(3.9, 2.0, 2.0), rng() < 0.5 ? mats.stoneDark : mats.stone, cx, y + dy, -0.85 + dz);
      m.rotation.z = tilt;
      g.add(m);
    }
    if (state <= 1 || (state === 2 && side === -1)) {
      g.add(mesh(new THREE.BoxGeometry(4.0, 0.5, 2.5), mats.stoneTrim, cx, 10.68, -0.9));
    }
    if (state === 0) {
      g.add(mesh(new THREE.BoxGeometry(2.3, 1.7, 0.95), mats.stone, cx, 11.8, -0.25));
    } else if (state === 1 && side === -1) {
      const mm = mesh(new THREE.BoxGeometry(2.3, 1.7, 0.95), mats.stone, cx + 0.25, 11.65, -0.1);
      mm.rotation.z = 0.18; g.add(mm);
    }
  }
  // rubble from the battered shoulders
  const rub = [0, 0, 3, 5][state];
  for (let i = 0; i < rub; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const w = 0.6 + rng() * 0.6, h = 0.35 + rng() * 0.4, d = 0.5 + rng() * 0.5;
    const m = mesh(new THREE.BoxGeometry(w, h, d), i % 2 === 0 ? mats.stone : mats.stoneDark,
      side * (5.4 + rng() * 2.4), h / 2 + 0.03, 1.4 + rng() * 1.8);
    m.rotation.set((rng() - 0.5) * 0.6, rng() * Math.PI, (rng() - 0.5) * 0.6);
    g.add(m);
  }
}

function addStoneBlocks(g, mats, state, rng) {
  const colX = [-6.63, -2.21, 2.21, 6.63];
  const missing = [
    [],
    [[1, 3], [1, 4], [2, 3], [2, 2]],
    [[1, 1], [1, 2], [1, 3], [1, 4], [2, 1], [2, 2], [2, 3], [2, 4], [0, 4], [3, 4], [0, 3]],
    [[0, 1], [0, 2], [0, 3], [0, 4], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [3, 1], [3, 2], [3, 3], [3, 4]],
  ][state];
  const gone = new Set(missing.map(([c, r]) => c * 10 + r));
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 5; r++) {
      if (gone.has(c * 10 + r)) continue;
      const h = 2.0, w = 4.3, d = 2.0;
      const y = 1.18 + r * 2.06;
      let broken = false;
      if (state >= 1) {
        if (c === 1 && r === 2) broken = true;
        if (c === 2 && r === 1) broken = true;
        if (c === 1 && r === 0 && state >= 2) broken = true;
        if (c === 0 && r === 2 && state >= 2) broken = true;
        if (c === 3 && r === 2 && state >= 2) broken = true;
        if (state === 1) {
          for (const [mc, mr] of [[1, 3], [2, 2]]) {
            if (Math.abs(mc - c) + Math.abs(mr - r) === 1) broken = true;
          }
        }
      }
      let tilt = 0, dy = 0, dz = 0, dx = 0;
      if (broken) {
        const k = state === 1 ? 1 : state === 2 ? 2 : 3;
        tilt = (rng() - 0.5) * 0.16 * k;
        dy = -0.05 * k - rng() * 0.05;
        dz = 0.1 * k + rng() * 0.1;
        dx = (rng() - 0.5) * 0.25 * k;
      }
      if (state === 3) { tilt = (c < 2 ? -1 : 1) * (0.12 + rng() * 0.12); dy = -0.28; dz = 0.12; }
      const m = mesh(new THREE.BoxGeometry(w, h, d), (c + r) % 2 === 0 ? mats.stone : mats.stoneDark,
        colX[c] + dx, y + dy, -0.85 + dz);
      m.rotation.z = tilt;
      m.rotation.x = (rng() - 0.5) * (state >= 2 ? 0.08 : 0.02);
      g.add(m);
    }
  }
  // wall-walk cap slabs
  const slabSet = state === 0 ? [0, 1, 2, 3] : state === 1 ? [0, 3] : state === 2 ? [0] : [];
  for (const c of slabSet) {
    const sl = mesh(new THREE.BoxGeometry(4.3, 0.5, 2.5), mats.stoneTrim, colX[c], state === 2 ? 10.5 : 10.68, -0.9);
    if (state === 2) sl.rotation.z = -0.16;
    g.add(sl);
  }
  // merlons along the wall walk
  if (state <= 1) {
    for (const mx of [-4.42, 4.42]) {
      const m = mesh(new THREE.BoxGeometry(2.4, 1.7, 0.95), mats.stone, mx, 11.78, -0.25);
      if (state === 1 && mx > 0) { m.position.y = 11.6; m.rotation.z = 0.2; m.position.x += 0.3; }
      g.add(m);
    }
  }
  // fallen masonry outside the breach (kept low and to the sides so the gap stays passable)
  const rub = [0, 2, 6, 10][state];
  for (let i = 0; i < rub; i++) {
    const big = i < (state === 3 ? 3 : 1);
    const w = big ? 1.4 + rng() * 0.6 : 0.55 + rng() * 0.6;
    const h = big ? 0.85 + rng() * 0.35 : 0.3 + rng() * 0.3;
    const d = big ? 1.1 + rng() * 0.5 : 0.5 + rng() * 0.4;
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (2.6 + rng() * 3.2);
    const z = big ? 1.5 + rng() * 0.7 : 1.2 + rng() * 2.2;
    const m = mesh(new THREE.BoxGeometry(w, h, d), i % 2 === 0 ? mats.stone : mats.stoneDark, x, h / 2 + 0.02, z);
    m.rotation.set((rng() - 0.5) * 0.5, rng() * Math.PI, (rng() - 0.5) * 0.5);
    g.add(m);
  }
}

function buildWallSegment(mats, segIdx, kind) {
  const edge = WALL_EDGES[segIdx];
  const seg = new THREE.Group();
  seg.position.set(edge.mx, 0, edge.mz);
  seg.rotation.y = Math.atan2(edge.nx, edge.nz);
  // fit the segment tangent to its polygon edge while keeping tall, chunky walls
  seg.scale.set(edge.len / BASE_SEG_WIDTH, WALL_Y_SCALE, WALL_Z_SCALE);
  const states = [];
  for (let st = 0; st < 4; st++) {
    const raw = new THREE.Group();
    const rng = mulberry32(7117 + segIdx * 131 + st * 17);
    if (kind === 0) {
      addGateFrame(raw, mats, st);
      addGateWood(raw, mats, st, rng);
      addGateShoulders(raw, mats, st, rng);
    } else {
      addStoneBlocks(raw, mats, st, rng);
    }
    const merged = mergeStaticGroup(raw);
    merged.visible = st === 0;
    seg.add(merged);
    states.push(merged);
  }
  return {
    seg, states, kind,
    a0: Math.atan2(edge.mz, edge.mx),
    baseX: edge.mx, baseZ: edge.mz, nx: edge.nx, nz: edge.nz,
    state: 0, hitT: 0, jiggling: false,
  };
}

export function buildCastle(mats) {
  const g = new THREE.Group();
  const fires = [];
  const wallH = 10.5;
  // courtyard floor matching the irregular polygonal curtain wall
  const floorPos = [0, 0.25, 0];
  const floorUv = [0.5, 0.5];
  let fminX = Infinity, fmaxX = -Infinity, fminZ = Infinity, fmaxZ = -Infinity;
  for (const [vx, vz] of WALL_VERT_WORLD) {
    fminX = Math.min(fminX, vx); fmaxX = Math.max(fmaxX, vx);
    fminZ = Math.min(fminZ, vz); fmaxZ = Math.max(fmaxZ, vz);
  }
  for (const [vx, vz] of WALL_VERT_WORLD) {
    const ix = vx * 0.985, iz = vz * 0.985;
    floorPos.push(ix, 0.25, iz);
    floorUv.push((ix - fminX) / (fmaxX - fminX), (iz - fminZ) / (fmaxZ - fminZ));
  }
  const floorIdx = [];
  for (let i = 0; i < WALL_SEG_N; i++) floorIdx.push(0, 1 + ((i + 1) % WALL_SEG_N), 1 + i);
  const floorGeo = new THREE.BufferGeometry();
  floorGeo.setAttribute('position', new THREE.Float32BufferAttribute(floorPos, 3));
  floorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(floorUv, 2));
  floorGeo.setIndex(floorIdx);
  floorGeo.computeVertexNormals();
  g.add(mesh(floorGeo, mats.courtyard, 0, 0, 0, false, true));

  // Destructible perimeter: 16 separate segments (4 timber gates + 12 stone wall stretches),
  // each pre-built in four damage states (intact, cracked, heavily damaged, breached).
  const wallRoot = new THREE.Group();
  const wallSegs = [];
  for (let sgi = 0; sgi < WALL_SEG_N; sgi++) {
    const rec = buildWallSegment(mats, sgi, WALL_GATES.includes(sgi) ? 0 : 1);
    wallRoot.add(rec.seg);
    wallSegs.push(rec);
  }

  // eight wall towers (CASTLE_TOWERS are in sim coords, world x = wx, z = wz)
  for (let i = 0; i < CASTLE_TOWERS.length; i++) {
    const tw = CASTLE_TOWERS[i];
    const X = wx(tw.x), Z = wz(tw.y);
    const tg = new THREE.Group();
    tg.position.set(X, 0, Z);
    tg.scale.setScalar(CASTLE_TOWER_SCALE);
    tg.add(mesh(new THREE.CylinderGeometry(5.0, 5.7, 4.0, 14), mats.stoneDark, 0, 2.0, 0));
    tg.add(mesh(new THREE.CylinderGeometry(4.7, 5.0, wallH + 9, 14), mats.stoneTower, 0, 2 + (wallH + 9) / 2, 0));
    // corbelled top
    tg.add(mesh(new THREE.CylinderGeometry(5.7, 4.9, 2.2, 14), mats.stone, 0, wallH + 9 + 1.1, 0));
    // crenels
    for (let k = 0; k < 9; k++) {
      const a = k * (Math.PI * 2 / 9);
      const cm = mesh(new THREE.BoxGeometry(1.6, 1.5, 0.9), mats.stone, Math.sin(a) * 5.25, wallH + 9 + 2.9, Math.cos(a) * 5.25);
      cm.rotation.y = a;
      tg.add(cm);
    }
    // slate cone roof
    const roof = mesh(new THREE.ConeGeometry(6.6, 8.5, 16), mats.roof, 0, wallH + 9 + 2.2 + 4.25, 0);
    tg.add(roof);
    tg.add(mesh(new THREE.CylinderGeometry(0.12, 0.18, 3.0, 5), mats.gold, 0, wallH + 9 + 2.2 + 8.5 + 1.3, 0));
    tg.add(mesh(new THREE.SphereGeometry(0.32, 8, 6), mats.gold, 0, wallH + 9 + 2.2 + 8.5 + 2.9, 0, false));
    // narrow arrow-loop windows facing outward; only some are lit
    const a = tw.angle;
    const winYaw = Math.PI / 2 - a;
    const litModes = ['unlit', 'dim', 'unlit', 'lit', 'unlit', 'dim', 'warm', 'unlit'];
    addWindow(tg, mats, Math.cos(a) * 4.95, 9.1, Math.sin(a) * 4.95, winYaw, 0.44, 1.45, litModes[i % litModes.length], 'slit');
    addWindow(tg, mats, Math.cos(a) * 4.88, 14.2, Math.sin(a) * 4.88, winYaw, 0.4, 1.25, litModes[(i + 3) % litModes.length] === 'unlit' ? 'unlit' : 'dim', 'slit');
    // brazier shelf on the outer face (flames come from the particle emitters)
    const bx = Math.cos(a) * 5.6, bz = Math.sin(a) * 5.6;
    tg.add(mesh(new THREE.CylinderGeometry(1.0, 0.7, 1.0, 10), mats.iron, bx, 12.4, bz));
    tg.add(mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.2, 10), mats.dark, bx, 12.92, bz, false));
    g.add(tg);
    const fx = X + bx * CASTLE_TOWER_SCALE, fz = Z + bz * CASTLE_TOWER_SCALE;
    fires.push({ x: fx, y: 13.6 * CASTLE_TOWER_SCALE, z: fz, kind: 'castle', size: 0.95 * CASTLE_TOWER_SCALE, lightY: 13.8 * CASTLE_TOWER_SCALE, radius: 30 * CASTLE_TOWER_SCALE, intensity: 95, color: 0xffa64a });
  }

  // brazier fires on the four gatehouse roofs (the gatehouses live in the wall segments)
  for (const gateIdx of WALL_GATES) {
    const edge = WALL_EDGES[gateIdx];
    const gxw = edge.mx + edge.nx * 0.6 * WALL_Z_SCALE;
    const gzw = edge.mz + edge.nz * 0.6 * WALL_Z_SCALE;
    fires.push({ x: gxw, y: 13.5 * WALL_Y_SCALE, z: gzw, kind: 'flame', size: 0.9 * WALL_Y_SCALE, lightY: 13.5 * WALL_Y_SCALE, radius: 20 * WALL_Y_SCALE, intensity: 0, color: 0xffa64a });
  }

  // keep: massive tiered central donjon
  const keep = new THREE.Group();
  // lower drum / plinth
  keep.add(mesh(new THREE.CylinderGeometry(15.5, 17, 3.2, 24), mats.stoneDark, 0, 1.6, 0));
  keep.add(mesh(new THREE.BoxGeometry(15, 23, 15), mats.stone, 0, 2.2 + 11.5, 0));
  keep.add(mesh(new THREE.BoxGeometry(16.4, 1.4, 16.4), mats.stoneTrim, 0, 13.0, 0));
  // corner buttress towers
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    keep.add(mesh(new THREE.CylinderGeometry(2.5, 2.9, 25, 10), mats.stoneTower, sx * 8.2, 12.5, sz * 8.2));
    keep.add(mesh(new THREE.ConeGeometry(3.5, 6.5, 10), mats.roof, sx * 8.2, 28.2, sz * 8.2));
  }
  // upper hall and tower
  keep.add(mesh(new THREE.BoxGeometry(11.5, 12, 11.5), mats.stone, 0, 24.5 + 6, 0));
  keep.add(mesh(new THREE.BoxGeometry(12.8, 1.2, 12.8), mats.stoneTrim, 0, 30.8, 0));
  keep.add(mesh(new THREE.CylinderGeometry(6.0, 6.6, 9, 12), mats.stoneTower, 0, 36.5, 0));
  // pyramid-ish slate spire
  const spire = mesh(new THREE.ConeGeometry(8.6, 16, 8), mats.roof, 0, 48.2, 0);
  spire.rotation.y = Math.PI / 8;
  keep.add(spire);
  keep.add(mesh(new THREE.CylinderGeometry(0.15, 0.22, 4.4, 5), mats.gold, 0, 57.8, 0));
  keep.add(mesh(new THREE.SphereGeometry(0.45, 10, 8), mats.gold, 0, 60.3, 0, false));
  // framed windows on the keep — a lived-in mix of warm lit, dim and dark panes
  const winPos = [
    [-1.75, 18.2, 7.62, 0, 0.82, 2.25, 'warm'],
    [1.75, 18.2, 7.62, 0, 0.82, 2.25, 'lit'],
    [0, 11.4, 7.62, 0, 0.95, 1.9, 'dim'],
    [-3.1, 30.6, 5.88, 0, 0.95, 2.15, 'warm'],
    [3.1, 30.6, 5.88, 0, 0.95, 2.15, 'unlit'],
    [0, 38.2, 6.72, 0, 0.72, 1.85, 'lit'],
    [7.63, 17.3, 0.2, Math.PI / 2, 1.0, 2.4, 'dim'],
    [-7.63, 17.3, -1.2, -Math.PI / 2, 1.0, 2.4, 'unlit'],
    [7.63, 21.5, -3.2, Math.PI / 2, 0.85, 2.0, 'unlit'],
  ];
  for (const [x, y, z, ry, w, h, mode] of winPos) addWindow(keep, mats, x, y, z, ry, w, h, mode);
  // upper tower arrow slits
  addWindow(keep, mats, 5.98, 43.0, 0.4, Math.PI / 2, 0.42, 1.3, 'dim', 'slit');
  addWindow(keep, mats, -5.98, 43.0, -0.4, -Math.PI / 2, 0.42, 1.3, 'unlit', 'slit');
  // keep great door (south face +Z)
  keep.add(mesh(new THREE.BoxGeometry(5.7, 8.6, 0.45), mats.stoneTrim, 0, 4.3, 7.55));
  keep.add(mesh(new THREE.BoxGeometry(4.5, 7.6, 0.45), mats.woodDark, 0, 3.8, 7.75));
  keep.add(mesh(new THREE.CylinderGeometry(2.25, 2.25, 0.45, 16, 1, false, 0, Math.PI), mats.woodDark, 0, 7.6, 7.75, false).rotateX?.(Math.PI / 2));
  for (const hy of [2.4, 4.8, 6.8]) {
    keep.add(mesh(new THREE.BoxGeometry(4.2, 0.26, 0.5), mats.metalDark, 0, hy, 7.98, false));
  }
  keep.add(mesh(new THREE.TorusGeometry(0.32, 0.09, 6, 12), mats.iron, 1.35, 4.0, 8.04, false));
  keep.add(mesh(new THREE.BoxGeometry(0.8, 0.5, 0.16), mats.iron, 1.35, 4.0, 7.98, false));
  // banners on the keep front
  const banMat = mats.banner;
  for (const sx of [-4.4, 4.4]) {
    const b = mesh(new THREE.PlaneGeometry(3.0, 9.2), banMat, sx, 18.6, 7.7, false);
    keep.add(b);
    keep.add(mesh(new THREE.BoxGeometry(3.6, 0.25, 0.3), mats.metalDark, sx, 23.3, 7.7, false));
  }
  keep.scale.setScalar(KEEP_SCALE);
  g.add(keep);
  fires.push({ x: 0, y: 23.5 * KEEP_SCALE, z: 2.5 * KEEP_SCALE, kind: 'keep', size: 0.0, lightY: 22.0 * KEEP_SCALE, radius: 42 * KEEP_SCALE, intensity: 70, color: 0xffa050 });

  return { group: g, fires, wallRoot, wallSegs };
}

// ── Tower models ─────────────────────────────────────────────────────────────────────────────
export function createTowerModel(kind, level, mats, tex) {
  const g = new THREE.Group();
  const lvScale = 1 + 0.07 * (level - 1);
  g.scale.setScalar(lvScale);
  let refs = {};

  if (kind === 0) {
    // Watchtower — stone footing, timber tower, platform, archer + rotating crossbow
    g.add(mesh(new THREE.CylinderGeometry(4.0, 4.5, 2.2, 14), mats.stoneDark, 0, 1.1, 0));
    g.add(mesh(new THREE.CylinderGeometry(4.35, 4.35, 0.45, 14), mats.stoneTrim, 0, 2.2, 0));
    const towerH = 8.6 + level * 0.9;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      g.add(mesh(new THREE.BoxGeometry(0.52, towerH, 0.52), mats.woodDark, sx * 2.25, 2.1 + towerH / 2, sz * 2.25));
    }
    // cross braces
    for (const z of [-2.3, 2.3]) {
      const b = mesh(new THREE.BoxGeometry(0.34, 7.0, 0.34), mats.woodDark, 0, 5.6, z);
      b.rotation.z = Math.PI / 4;
      g.add(b);
      const b2 = mesh(new THREE.BoxGeometry(0.34, 7.0, 0.34), mats.woodDark, 0, 5.6, z);
      b2.rotation.z = -Math.PI / 4;
      g.add(b2);
    }
    const platY = 2.1 + towerH + 0.35;
    g.add(mesh(new THREE.BoxGeometry(6.7, 0.65, 6.7), mats.wood, 0, platY, 0));
    g.add(mesh(new THREE.BoxGeometry(7.0, 0.25, 7.0), mats.woodDark, 0, platY - 0.45, 0));
    // railing
    for (const [sx, sz, w, d] of [[0, 3.15, 6.6, 0.22], [0, -3.15, 6.6, 0.22], [3.15, 0, 0.22, 6.6], [-3.15, 0, 0.22, 6.6]]) {
      g.add(mesh(new THREE.BoxGeometry(w, 0.9, d), mats.wood, sx, platY + 0.7, sz));
    }
    // archer figure behind the bow
    const archer = new THREE.Group();
    archer.position.set(-0.9, platY + 0.35, -0.7);
    const cloakMat = mats.grunge(0x3b4a2f);
    const skinMat = mats.grunge(0xb0a48c);
    archer.add(mesh(new THREE.BoxGeometry(1.35, 2.1, 0.85), cloakMat, 0, 1.15, 0));
    archer.add(mesh(new THREE.CapsuleGeometry(0.48, 1.2, 3, 7), mats.grunge(0x3b4a2f), 0, 2.6, 0.25));
    const head = mesh(new THREE.SphereGeometry(0.56, 10, 8), skinMat, 0, 3.35, 0.25);
    head.scale.set(0.9, 1.05, 0.95);
    archer.add(head);
    const hood = mesh(new THREE.SphereGeometry(0.66, 10, 8), mats.grunge(0x314027), 0, 3.42, 0.12);
    hood.scale.set(1.05, 1.05, 1.08);
    archer.add(hood);
    g.add(archer);
    // quiver
    const quiver = mesh(new THREE.CylinderGeometry(0.24, 0.28, 1.7, 6), mats.woodDark, -1.45, platY + 2.2, -1.05);
    quiver.rotation.z = 0.3;
    g.add(quiver);

    // rotating crossbow
    const rotor = new THREE.Group();
    rotor.position.set(0.7, platY + 1.75, 0);
    const stock = mesh(new THREE.BoxGeometry(0.42, 0.4, 4.2), mats.wood, 0, 0, 1.0);
    rotor.add(stock);
    for (const sx of [-1, 1]) {
      const arm = mesh(new THREE.BoxGeometry(2.3, 0.2, 0.22), mats.metalDark, sx * 1.05, 0, 2.5);
      arm.rotation.y = sx * -0.3;
      rotor.add(arm);
    }
    rotor.add(mesh(new THREE.BoxGeometry(2.6, 0.07, 0.07), mats.solid(0xb8b6ae), 0, 0, 1.55, false));
    const bolt = mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.0, 5), mats.solid(0x9b8560), 0, 0.25, 1.2, false);
    bolt.rotation.x = Math.PI / 2;
    rotor.add(bolt);
    const tip = mesh(new THREE.ConeGeometry(0.18, 0.5, 5), mats.metal, 0, 0.25, 2.85, false);
    tip.rotation.x = Math.PI / 2;
    rotor.add(tip);
    g.add(rotor);
    // flag
    const pole = mesh(new THREE.CylinderGeometry(0.08, 0.11, 6.0, 5), mats.woodDark, 3.15, platY + 3.0, 3.0);
    g.add(pole);
    const flag = mesh(new THREE.PlaneGeometry(2.8, 1.5), mats.banner, 3.15 + 1.45, platY + 5.4, 3.0, false);
    g.add(flag);
    refs = { rotor, flag, muzzle: new THREE.Vector3(0.7, platY + 1.9, 5.0), flagBase: flag.position.clone() };
    // level trim
    for (let i = 1; i < level; i++) {
      g.add(mesh(new THREE.CylinderGeometry(4.1, 4.1, 0.32, 14), mats.gold, 0, 2.5 + i * 0.5, 0));
    }
  } else if (kind === 1) {
    // Bombard — stone bastion, timber carriage, big iron mortar on a rotating mount
    g.add(mesh(new THREE.CylinderGeometry(4.5, 5.0, 2.0, 16), mats.stoneDark, 0, 1.0, 0));
    g.add(mesh(new THREE.CylinderGeometry(4.75, 4.75, 0.45, 16), mats.stoneTrim, 0, 2.0, 0));
    g.add(mesh(new THREE.BoxGeometry(4.6, 1.1, 3.8), mats.woodDark, 0, 2.8, 0));
    for (const sx of [-2.75, 2.75]) {
      const wheel = mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.55, 14), mats.woodDark, sx, 2.1, 0);
      wheel.rotation.z = Math.PI / 2;
      g.add(wheel);
      const hub = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.62, 10), mats.metalDark, sx, 2.1, 0, false);
      hub.rotation.z = Math.PI / 2;
      g.add(hub);
      for (let s = 0; s < 4; s++) {
        const spoke = mesh(new THREE.BoxGeometry(0.16, 2.45, 0.16), mats.wood, sx, 2.1, 0, false);
        spoke.rotation.x = s * Math.PI / 4;
        spoke.rotation.z = 0.0;
        spoke.position.y = 2.1;
        // spokes approximated on wheel face
        const sp = mesh(new THREE.BoxGeometry(0.62, 0.16, 2.5), mats.wood, sx * 1.01, 2.1, 0, false);
        sp.rotation.x = s * Math.PI / 4;
        g.add(sp);
      }
    }
    const rotor = new THREE.Group();
    rotor.position.set(0, 4.45, 0);
    const breech = mesh(new THREE.SphereGeometry(1.55, 14, 10), mats.metalDark, 0, 0, -0.6);
    rotor.add(breech);
    const barrel = mesh(new THREE.CylinderGeometry(0.95, 1.32, 6.8, 16), mats.metal, 0, 0, 2.6);
    barrel.rotation.x = Math.PI / 2;
    rotor.add(barrel);
    const mring = mesh(new THREE.CylinderGeometry(1.16, 1.16, 0.6, 16), mats.gold, 0, 0, 5.8);
    mring.rotation.x = Math.PI / 2;
    rotor.add(mring);
    const bore = mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.3, 14), mats.dark, 0, 0, 6.02, false);
    bore.rotation.x = Math.PI / 2;
    rotor.add(bore);
    for (let i = 1; i < level; i++) {
      const band = mesh(new THREE.CylinderGeometry(1.12, 1.22, 0.4, 16), mats.gold, 0, 0, 1.2 + i * 1.8);
      band.rotation.x = Math.PI / 2;
      rotor.add(band);
    }
    const fuse = mesh(new THREE.SphereGeometry(0.24, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff7a2a }), 0.9, 0.9, -1.2, false);
    rotor.add(fuse);
    // muzzle glow disc shown while firing
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
    const flash = mesh(new THREE.ConeGeometry(1.8, 5.0, 8), flashMat, 0, 0, 8.2, false, false);
    flash.rotation.x = Math.PI / 2;
    rotor.add(flash);
    g.add(rotor);
    refs = { rotor, muzzle: new THREE.Vector3(0, 4.45, 8.0), flash };
  } else if (kind === 2) {
    // Frost Spire — stone plinth, glowing crystal cluster, orbiting shards
    g.add(mesh(new THREE.CylinderGeometry(4.0, 4.6, 1.8, 14), mats.stoneDark, 0, 0.9, 0));
    g.add(mesh(new THREE.CylinderGeometry(4.25, 4.25, 0.4, 14), mats.stoneTrim, 0, 1.75, 0));
    const rune = mesh(new THREE.TorusGeometry(3.1, 0.28, 6, 28), mats.crystal, 0, 2.05, 0, false);
    rune.rotation.x = Math.PI / 2;
    g.add(rune);
    const cluster = new THREE.Group();
    cluster.position.y = 1.9;
    const heights = [9.5 + level * 0.8, 6.2 + level * 0.4, 5.0 + level * 0.3, 6.8, 4.4];
    for (let i = 0; i < heights.length; i++) {
      const h = heights[i];
      const geo = new THREE.ConeGeometry(i === 0 ? 1.35 : 0.85, h, 5);
      const mat = i === 0 ? mats.crystalBright : mats.crystal;
      const c = mesh(geo, mat, i === 0 ? 0 : Math.cos(i * 2.1) * 1.55, h / 2, i === 0 ? 0 : Math.sin(i * 2.1) * 1.55);
      c.rotation.z = i === 0 ? 0 : Math.cos(i * 2.1) * 0.28;
      c.rotation.x = i === 0 ? 0 : Math.sin(i * 2.1) * 0.24;
      cluster.add(c);
    }
    g.add(cluster);
    const orbit = new THREE.Group();
    orbit.position.y = 7.8 + level * 0.3;
    const n = 3 + level;
    for (let i = 0; i < n; i++) {
      const a = i * (Math.PI * 2 / n);
      const shard = mesh(new THREE.OctahedronGeometry(0.62, 0), mats.crystalBright, Math.cos(a) * 4.4, Math.sin(i * 1.7) * 1.2, Math.sin(a) * 4.4, false);
      shard.scale.set(0.75, 1.7, 0.75);
      orbit.add(shard);
    }
    g.add(orbit);
    refs = { orbit, cluster, muzzle: new THREE.Vector3(0, 9.5, 0) };
  } else {
    // Storm Coil — iron-copper coil stack, crackling orb
    g.add(mesh(new THREE.CylinderGeometry(4.2, 4.7, 1.9, 14), mats.stoneDark, 0, 0.95, 0));
    g.add(mesh(new THREE.CylinderGeometry(4.45, 4.45, 0.4, 14), mats.stoneTrim, 0, 1.9, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.5, 0.62, 12.4, 8), mats.metalDark, 0, 8.0, 0));
    const rings = 4 + level;
    for (let i = 0; i < rings; i++) {
      const y = 2.7 + i * 1.2;
      const rr = 2.35 - i * 0.18;
      const ring = mesh(new THREE.TorusGeometry(rr, 0.34, 7, 24), i % 2 === 0 ? mats.copper : mats.metalDark, 0, y, 0);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
    }
    const orbMat = new THREE.MeshStandardMaterial({ color: 0xd8e4ff, emissive: 0x6f9cff, emissiveIntensity: 3.2, roughness: 0.2, metalness: 0.1 });
    const orb = mesh(new THREE.SphereGeometry(1.75, 18, 14), orbMat, 0, 14.0, 0, false);
    g.add(orb);
    for (let i = 0; i < 3; i++) {
      const a = i * (Math.PI * 2 / 3);
      const prong = mesh(new THREE.CylinderGeometry(0.16, 0.26, 3.2, 6), mats.metalDark, Math.cos(a) * 2.0, 12.8, Math.sin(a) * 2.0);
      prong.rotation.z = Math.cos(a) * 0.55;
      prong.rotation.x = -Math.sin(a) * 0.55;
      g.add(prong);
    }
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xa9c4ff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
    const burst = mesh(new THREE.SphereGeometry(3.4, 12, 8), glowMat, 0, 14.0, 0, false, false);
    g.add(burst);
    refs = { orb, orbMat, burst, orbit: null, muzzle: new THREE.Vector3(0, 14.0, 0) };
  }

  function update(opts) {
    const angle = opts.angle || 0;
    const rec = Math.max(0, Math.min(1, opts.rec || 0));
    const muzzle = Math.max(0, Math.min(1, opts.muzzle || 0));
    if (refs.rotor) {
      refs.rotor.rotation.y = yawForAngle(angle);
      refs.rotor.position.z = -rec * (kind === 1 ? 1.3 : 0.6);
    }
    if (refs.rotor && refs.rotor.position) {
      // barrel recoil
      if (kind === 1) {
        if (refs.flash) { refs.flash.material.opacity = muzzle * 0.95; refs.flash.scale.setScalar(0.6 + muzzle * 0.8); refs.flash.visible = muzzle > 0.01; }
      }
      if (kind === 0 && refs.flag) {
        refs.flag.rotation.y = Math.sin(opts.t * 3.7) * 0.22;
        refs.flag.position.y = refs.flagBase.y + Math.sin(opts.t * 4.3) * 0.08;
      }
    }
    if (kind === 2) {
      if (refs.orbit) refs.orbit.rotation.y = opts.t * (0.8 + (opts.level || 1) * 0.12);
      if (refs.cluster) refs.cluster.position.y = 1.9 + Math.sin(opts.t * 2.2) * 0.12;
    }
    if (kind === 3) {
      if (refs.burst) { refs.burst.material.opacity = 0.12 + muzzle * 0.5; refs.burst.visible = true; refs.burst.scale.setScalar(0.9 + Math.sin(opts.t * 7) * 0.06 + muzzle * 0.4); }
      if (refs.orb) { const s = 1 + Math.sin(opts.t * 9) * 0.04; refs.orb.scale.setScalar(s); }
    }
  }
  return { group: g, refs, update };
}

// ── Zombie character models (CC0 realistic walkers, loaded as GLB) ───────────
// Assets: web/assets/models/*.glb (Mint free library, CC0 1.0 Universal).
function resizeZombieTexture(tex, size, aniso) {
  const img = tex && tex.image;
  if (!img) return tex;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.flipY = tex.flipY;
  t.colorSpace = tex.colorSpace;
  t.wrapS = tex.wrapS; t.wrapT = tex.wrapT;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  tex.dispose();
  return t;
}

function geometryBounds(geo) {
  const p = geo.attributes.position;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minY, maxY, minZ, maxZ, height: maxY - minY };
}

// Remove the grey display plinth baked under the office-worker model (feet stay).
function stripWorkerPlate(geo) {
  const g = geo.clone();
  const pos = g.attributes.position, idx = g.index.array;
  const keep = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const xs = [pos.getX(a), pos.getX(b), pos.getX(c)];
    const ys = [pos.getY(a), pos.getY(b), pos.getY(c)];
    const zs = [pos.getZ(a), pos.getZ(b), pos.getZ(c)];
    const ymax = Math.max(ys[0], ys[1], ys[2]);
    const maxX = Math.max(Math.abs(xs[0]), Math.abs(xs[1]), Math.abs(xs[2]));
    const maxZ = Math.max(zs[0], zs[1], zs[2]), minZ = Math.min(zs[0], zs[1], zs[2]);
    if (ymax < -0.905 && (maxX > 0.33 || maxZ > 0.19 || minZ < -0.19)) continue;
    keep.push(a, b, c);
  }
  g.setIndex(keep);
  return g;
}

// Remove the round display plinth under the medieval town guard (the base sits below the feet plane).
function stripGuardPlate(geo) {
  const g = geo.clone();
  const pos = g.attributes.position, idx = g.index.array;
  const keep = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const ymax = Math.max(pos.getY(a), pos.getY(b), pos.getY(c));
    if (ymax < -0.872) continue;
    keep.push(a, b, c);
  }
  g.setIndex(keep);
  return g;
}

// Colour-grade a human texture into a risen-corpse look: desaturated grey-green skin, grimy cloth, dark mottling.
function gradeUndeadTexture(img, seed = 1) {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);
  const id = ctx.getImageData(0, 0, size, size);
  const d = id.data;
  const hash = (x, y) => {
    const v = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      // pull 55% toward luminance, then grade to cold grey-green and darken slightly
      let nr = r * 0.45 + lum * 0.55;
      let ng = g * 0.45 + lum * 0.55;
      let nb = b * 0.45 + lum * 0.55;
      nr = nr * 0.82 + 4;
      ng = ng * 0.93 + 9;
      nb = nb * 0.80 + 3;
      // mottled necrosis & grime blotches
      const n = 0.86 + 0.22 * hash(x * 0.035, y * 0.035) + 0.08 * hash(x * 0.12, y * 0.12);
      nr *= n; ng *= n; nb *= n;
      const blot = hash(x * 0.012 + 5, y * 0.012 + 9);
      if (blot > 0.86) {
        nr = nr * 0.62 + 18; ng = ng * 0.55 + 8; nb = nb * 0.55 + 8;
      }
      d[i] = Math.max(0, Math.min(255, nr));
      d[i + 1] = Math.max(0, Math.min(255, ng));
      d[i + 2] = Math.max(0, Math.min(255, nb));
    }
  }
  ctx.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Bulk up the walker into a heavy brute: broader torso, shoulders and arms.
function deformBruteGeometry(geo) {
  const g = geo.clone();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const torso = Math.exp(-Math.pow((y - 0.3) / 0.42, 2));
    const legs = Math.exp(-Math.pow((y + 0.55) / 0.35, 2));
    const arms = Math.exp(-Math.pow((y - 0.12) / 0.5, 2));
    x *= 1 + 0.25 * torso + 0.05 * legs;
    z *= 1 + 0.22 * torso;
    if (Math.abs(x) > 0.15) x += Math.sign(x) * 0.065 * arms;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

// Swell the worker's belly into a bloater while keeping head, arms and legs.
function deformBloaterGeometry(geo) {
  const g = geo.clone();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const dy = (y - 0.05) / 0.3, dx = x / 0.38;
    const k = Math.exp(-(dx * dx + dy * dy));
    if (k > 0.01) {
      const len = Math.hypot(x, z - 0.02) || 1;
      const push = 0.2 * k;
      x += (x / len) * push;
      z += ((z - 0.02) / len) * push * 1.45;
    }
    x *= 1 + 0.05 * Math.exp(-Math.pow((y - 0.02) / 0.3, 2));
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

export async function loadZombieModels(base = 'assets/models/', maxAniso = 4) {
  const loader = new GLTFLoader();
  const files = {
    man: 'zombie_man.glb', woman: 'zombie_woman.glb', worker: 'zombie_worker.glb',
    runner: 'runner_woman.glb', knight: 'undead_knight.glb',
    peasant: 'medieval_peasant.glb', monk: 'medieval_monk.glb', guard: 'medieval_guard.glb', shepherd: 'shepherd.glb',
  };
  const raw = await Promise.all(Object.entries(files).map(async ([key, file]) => [key, await loader.loadAsync(base + file)]));
  const out = {};
  for (const [key, gltf] of raw) {
    let mesh = null;
    gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    const geo = mesh.geometry; // indexed, smooth normals
    const mat = mesh.material;
    if (mat.map) mat.map = resizeZombieTexture(mat.map, 1024, maxAniso);
    if (mat.normalMap) mat.normalMap = resizeZombieTexture(mat.normalMap, 512, maxAniso);
    if (mat.metalnessMap) {
      const mr = resizeZombieTexture(mat.metalnessMap, 512, maxAniso);
      mat.metalnessMap = mr;
      mat.roughnessMap = mr;
    }
    mat.metalness = 1.0;
    mat.roughness = 1.0;
    out[key] = { geo, mat };
  }
  out.worker = { geo: stripWorkerPlate(out.worker.geo), mat: out.worker.mat };
  out.guard = { geo: stripGuardPlate(out.guard.geo), mat: out.guard.mat };
  out.brute = { geo: deformBruteGeometry(out.man.geo), mat: out.man.mat };
  out.bloater = { geo: deformBloaterGeometry(out.worker.geo), mat: out.worker.mat };
  for (const key of ['peasant', 'monk', 'guard', 'shepherd']) {
    const zm = out[key].mat.clone();
    zm.map = gradeUndeadTexture(out[key].mat.map.image, key.charCodeAt(0) + key.length * 17);
    zm.color.setHex(0xffffff);
    out[key + '_z'] = { geo: out[key].geo, mat: zm };
  }
  {
    const rm = out.runner.mat.clone();
    rm.map = gradeUndeadTexture(out.runner.mat.map.image, 91);
    rm.color.setHex(0xffffff);
    out.runner = { geo: out.runner.geo, mat: rm };
  }
  out.fallen = { geo: out.guard.geo, mat: out.guard_z.mat };
  for (const key of Object.keys(out)) {
    const b = geometryBounds(out[key].geo);
    out[key].minY = b.minY;
    out[key].height = b.height;
    out[key].width = b.maxX - b.minX;
  }
  return out;
}

// ── Character walk shader + zombie/civilian model factories ──────────────────────────────────
function installWalkShader(mat, walkU) {
  mat.customProgramCacheKey = () => 'zombie-gate-walk-v1';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, walkU);
    if (!shader.uniforms.uPanic) shader.uniforms.uPanic = { value: 0 };
    if (!shader.uniforms.uSit) shader.uniforms.uSit = { value: 0 };
    if (!shader.uniforms.uAttack) shader.uniforms.uAttack = { value: 0 };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
uniform float uWalkPhase; uniform float uWalkAmp; uniform float uStride; uniform float uArmSwing; uniform float uKnee;
uniform float uLegY; uniform float uKneeY; uniform float uArmY; uniform float uArmX; uniform float uSide; uniform float uLimp; uniform float uCrawl; uniform float uPanic; uniform float uSit; uniform float uAttack;
mat3 zgRX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
`);
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec3 zgPos = position;
vec3 zgNrm = objectNormal;
{
  float sw = sin(uWalkPhase);
  float stride = uStride * uWalkAmp * (1.0 - 0.82 * uAttack);
  if (uCrawl > 0.5) {
    // crawling ghoul: arms paddle forward alternately while the body lurches
    float sideT = smoothstep(-0.06, 0.06, position.x);
    float am = smoothstep(0.24, 0.34, abs(position.x)) * (1.0 - smoothstep(-0.12, 0.02, position.y));
    float aa = sin(uWalkPhase) * 0.42 * uWalkAmp;
    if (am > 0.001) {
      vec3 apL = vec3(-0.3, 0.02, 0.05);
      vec3 apR = vec3(0.3, 0.02, 0.05);
      float wl = (1.0 - sideT) * am;
      float wr = sideT * am;
      zgPos = mix(zgPos, apL + zgRX(-aa) * (zgPos - apL), wl);
      zgNrm = normalize(mix(zgNrm, zgRX(-aa) * zgNrm, wl));
      zgPos = mix(zgPos, apR + zgRX(aa) * (zgPos - apR), wr);
      zgNrm = normalize(mix(zgNrm, zgRX(aa) * zgNrm, wr));
    }
  }
  if (uSit > 0.001) {
    // sitting by the fire: thighs forward, shins down, forearms resting forward
    float legMaskS = 1.0 - smoothstep(uLegY - 0.07, uLegY + 0.05, position.y);
    if (legMaskS > 0.001) {
      vec3 piv = vec3(0.0, uLegY, 0.0);
      float hs = -1.42 * uSit;
      float ks = 1.32 * uSit;
      vec3 r = zgRX(hs) * (zgPos - piv);
      vec3 nr = zgRX(hs) * zgNrm;
      float km = 1.0 - smoothstep(uKneeY - 0.07, uKneeY + 0.05, position.y);
      vec3 kp = vec3(0.0, uKneeY, 0.0);
      vec3 kpR = piv + zgRX(hs) * (kp - piv);
      r = mix(r, kpR + zgRX(ks) * (r - kpR), km);
      nr = mix(nr, zgRX(ks) * nr, km);
      zgPos = mix(zgPos, piv + r, legMaskS);
      zgNrm = normalize(mix(zgNrm, nr, legMaskS));
    }
    float armMaskS = smoothstep(uArmX - 0.03, uArmX + 0.05, abs(position.x)) * smoothstep(-0.62, -0.45, position.y) * (1.0 - smoothstep(uArmY + 0.55, uArmY + 0.75, position.y));
    if (armMaskS > 0.001) {
      float sideS = smoothstep(-uSide, uSide, position.x);
      vec3 ap = vec3((sideS * 2.0 - 1.0) * uArmX, uArmY, 0.0);
      zgPos = mix(zgPos, ap + zgRX(-0.95 * uSit) * (zgPos - ap), armMaskS);
      zgNrm = normalize(mix(zgNrm, zgRX(-0.95 * uSit) * zgNrm, armMaskS));
    }
  }
  if (stride > 0.0001) {
    float legMask = 1.0 - smoothstep(uLegY - 0.07, uLegY + 0.05, position.y);
    float sideT = smoothstep(-uSide, uSide, position.x);
    float angL = sw * stride * (uLimp > 0.5 ? 0.62 : 1.0);
    float angR = -sw * stride * (uLimp > 0.5 ? 1.08 : 1.0);
    if (legMask > 0.001) {
      float wl = (1.0 - sideT) * legMask;
      if (wl > 0.001) {
        vec3 piv = vec3(0.0, uLegY, 0.0);
        vec3 r = zgRX(-angL) * (zgPos - piv);
        vec3 nr = zgRX(-angL) * zgNrm;
        float kb = max(0.0, sw) * uKnee;
        if (kb > 0.001) {
          float km = 1.0 - smoothstep(uKneeY - 0.07, uKneeY + 0.05, position.y);
          vec3 kp = vec3(0.0, uKneeY, 0.0);
          r = mix(r, kp + zgRX(kb) * (r - kp), km);
          nr = mix(nr, zgRX(kb) * nr, km);
        }
        zgPos = mix(zgPos, piv + r, wl);
        zgNrm = normalize(mix(zgNrm, nr, wl));
      }
      float wr = sideT * legMask;
      if (wr > 0.001) {
        vec3 piv = vec3(0.0, uLegY, 0.0);
        vec3 r = zgRX(-angR) * (zgPos - piv);
        vec3 nr = zgRX(-angR) * zgNrm;
        float kb = max(0.0, -sw) * uKnee;
        if (kb > 0.001) {
          float km = 1.0 - smoothstep(uKneeY - 0.07, uKneeY + 0.05, position.y);
          vec3 kp = vec3(0.0, uKneeY, 0.0);
          r = mix(r, kp + zgRX(kb) * (r - kp), km);
          nr = mix(nr, zgRX(kb) * nr, km);
        }
        zgPos = mix(zgPos, piv + r, wr);
        zgNrm = normalize(mix(zgNrm, nr, wr));
      }
    }
  }
  if (uArmSwing > 0.0001) {
    float aTmp = smoothstep(uArmX - 0.03, uArmX + 0.05, abs(position.x)) * smoothstep(-0.62, -0.45, position.y) * (1.0 - smoothstep(uArmY + 0.55, uArmY + 0.75, position.y));
    float sideT = smoothstep(-uSide, uSide, position.x);
    float aa = sin(uWalkPhase) * uArmSwing * uWalkAmp * (uLimp > 0.5 ? 0.7 : 1.0) * (1.0 + 2.4 * uAttack);
    float armsUp = uPanic * (2.15 + 0.22 * sin(uWalkPhase * 2.0)) + uAttack * 1.5;
    if (aTmp > 0.001) {
      float wl = (1.0 - sideT) * aTmp;
      if (wl > 0.001) {
        vec3 ap = vec3(-uArmX, uArmY, 0.0);
        zgPos = mix(zgPos, ap + zgRX(aa - armsUp) * (zgPos - ap), wl);
        zgNrm = normalize(mix(zgNrm, zgRX(aa - armsUp) * zgNrm, wl));
      }
      float wr = sideT * aTmp;
      if (wr > 0.001) {
        vec3 ap = vec3(uArmX, uArmY, 0.0);
        zgPos = mix(zgPos, ap + zgRX(-aa - armsUp) * (zgPos - ap), wr);
        zgNrm = normalize(mix(zgNrm, zgRX(-aa - armsUp) * zgNrm, wr));
      }
    }
  }
}
`);
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = zgPos;');
  };
}

const ZOMBIE_HEIGHTS = [6.2, 6.0, 7.2, 6.6, 8.3, 6.0, 5.9, 7.1];
const ZOMBIE_KEYS = ['man', 'woman', 'brute', 'bloater', 'knight', 'runner', 'peasant', 'fallen'];
const TURNED_KEYS = ['peasant', 'monk', 'guard', 'shepherd'];
const TURNED_KEYS_Z = ['peasant_z', 'monk_z', 'guard_z', 'shepherd_z'];
const ZOMBIE_FREQ = [0.28, 0.26, 0.289, 0.308, 0.322, 0.23, 0.31, 0.278];
const ZOMBIE_TINTS = {
  man: [0xffffff, 0xf2f0e8, 0xe9ece0, 0xf0e6dc],
  worker: [0xffffff, 0xeef0e6, 0xe8e0d8],
  woman: [0xf2f2ec, 0xe6e9e2, 0xf6efe8],
  runner: [0xffffff, 0xeff1e9, 0xe4e7dc],
  brute: [0xdcc8be],
  bloater: [0xc4cfb4],
  knight: [0xffffff],
  peasant: [0xffffff, 0xf2f4ec, 0xe6e9de],
  monk: [0xffffff, 0xeff1e8],
  guard: [0xffffff, 0xe9ebe2],
  shepherd: [0xffffff, 0xf0f2e8],
  fallen: [0xffffff, 0xe6e8e0],
};
const ZOMBIE_TRAIT_TINTS = [0x8f9c8a, 0xffffff, 0xf2d8cc]; // slow, normal, fast
const ZOMBIE_ANIM = {
  man: { stride: 0.5, armSwing: 0.36, knee: 0.62, legY: -0.02, kneeY: -0.47, armY: 0.42, armX: 0.2, side: 0.05 },
  worker: { stride: 0.5, armSwing: 0.3, knee: 0.58, legY: -0.03, kneeY: -0.47, armY: 0.4, armX: 0.22, side: 0.05 },
  woman: { stride: 0.55, armSwing: 0.42, knee: 0.45, legY: -0.05, kneeY: -0.45, armY: 0.4, armX: 0.22, side: 0.06 },
  runner: { stride: 0.62, armSwing: 0.5, knee: 0.52, legY: -0.03, kneeY: -0.47, armY: 0.41, armX: 0.22, side: 0.055 },
  knight: { stride: 0.32, armSwing: 0.1, knee: 0.42, legY: -0.02, kneeY: -0.47, armY: 0.42, armX: 0.22, side: 0.05 },
  brute: { stride: 0.42, armSwing: 0.26, knee: 0.55, legY: -0.02, kneeY: -0.47, armY: 0.42, armX: 0.25, side: 0.06 },
  bloater: { stride: 0.42, armSwing: 0.24, knee: 0.4, legY: -0.03, kneeY: -0.47, armY: 0.4, armX: 0.25, side: 0.05 },
  peasant: { stride: 0.44, armSwing: 0.28, knee: 0.45, legY: -0.04, kneeY: -0.46, armY: 0.41, armX: 0.22, side: 0.055 },
  monk: { stride: 0.4, armSwing: 0.22, knee: 0.0, legY: -0.04, kneeY: -0.46, armY: 0.41, armX: 0.22, side: 0.06 },
  guard: { stride: 0.42, armSwing: 0.1, knee: 0.42, legY: -0.03, kneeY: -0.46, armY: 0.41, armX: 0.23, side: 0.055 },
  shepherd: { stride: 0.4, armSwing: 0.08, knee: 0.35, legY: -0.04, kneeY: -0.46, armY: 0.41, armX: 0.22, side: 0.06 },
  fallen: { stride: 0.42, armSwing: 0.1, knee: 0.42, legY: -0.03, kneeY: -0.46, armY: 0.41, armX: 0.23, side: 0.055 },
};
const GAITS = [
  { roll: 0.05, r3: 0.028, pitch: 0.08, p2: 0.024, p3: 0.016, yaw: 0.05, yr: 0.5, yp: 0.4 },   // shambler
  { roll: 0.06, r3: 0.03, pitch: 0.11, p2: 0.026, p3: 0.0, yaw: 0.055, yr: 0.5, yp: 0.2 },      // runner
  { roll: 0.045, r3: 0.02, pitch: 0.07, p2: 0.026, p3: 0.0, yaw: 0.045, yr: 0.45, yp: 0.0 },   // brute
  { roll: 0.07, r3: 0.03, pitch: 0.05, p2: 0.024, p3: 0.0, yaw: 0.06, yr: 0.5, yp: 1.0 },      // bloater
  { roll: 0.035, r3: 0.018, pitch: 0.045, p2: 0.022, p3: 0.0, yaw: 0.04, yr: 0.4, yp: 0.0 },   // knight
  { roll: 0.06, r3: 0.03, pitch: 0.19, p2: 0.032, p3: 0.0, yaw: 0.055, yr: 0.5, yp: 0.2 },     // sprinter
  { roll: 0.05, r3: 0.026, pitch: 0.085, p2: 0.024, p3: 0.012, yaw: 0.05, yr: 0.5, yp: 1.4 },  // turned
  { roll: 0.04, r3: 0.02, pitch: 0.06, p2: 0.024, p3: 0.0, yaw: 0.04, yr: 0.45, yp: 0.3 },     // fallen guard
];

export function createZombieModel(kind, seed, mats, variant = 0, trait = 1) {
  const Z = mats.zombies;
  const rng = mulberry32(seed * 9176 + kind * 31 + 7);
  const H = (ZOMBIE_HEIGHTS[kind] || 6.2) * (0.95 + rng() * 0.1);
  const key = kind === 6 ? TURNED_KEYS_Z[(variant | 0) & 3] : (ZOMBIE_KEYS[kind] || 'man');
  const tpl = Z[key];
  const animKey = key.endsWith('_z') ? key.slice(0, -2) : key;
  const P = ZOMBIE_ANIM[animKey] || ZOMBIE_ANIM.man;
  const sc = H / tpl.height;
  const mat = tpl.mat.clone();
  const tints = ZOMBIE_TINTS[animKey] || ZOMBIE_TINTS[key] || [0xffffff];
  const tintC = new THREE.Color(tints[Math.floor(rng() * tints.length)]);
  tintC.multiply(new THREE.Color(ZOMBIE_TRAIT_TINTS[trait] ?? 0xffffff));
  mat.color.copy(tintC);
  mat.metalness = 1.0;
  mat.roughness = 1.0;

  const limp = (kind === 0 || kind === 2 || kind === 6) && rng() < 0.3;
  const walkU = {
    uWalkPhase: { value: 0 },
    uWalkAmp: { value: trait === 2 ? 1.15 : trait === 0 ? 0.84 : 1.0 },
    uStride: { value: P.stride },
    uArmSwing: { value: P.armSwing },
    uKnee: { value: P.knee },
    uLegY: { value: P.legY },
    uKneeY: { value: P.kneeY },
    uArmY: { value: P.armY },
    uArmX: { value: P.armX },
    uSide: { value: P.side },
    uLimp: { value: limp ? 1 : 0 },
    uCrawl: { value: P.crawl ? 1 : 0 },
    uAttack: { value: 0 },
  };
  installWalkShader(mat, walkU);

  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);
  const mesh = new THREE.Mesh(tpl.geo, mat);
  mesh.scale.setScalar(sc);
  mesh.position.y = -tpl.minY * sc;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  visual.add(mesh);

  const legLenWorld = Math.max(0, P.legY - tpl.minY) * sc;
  const parts = {
    baseY: 0, kind, H, key, mesh, visual,
    limp, legLenWorld, trait, variant,
  };

  function update(phase, t, opts = {}) {
    // Walk phase comes from distance travelled (Blood distanceWalked), so cadence follows real speed and slows under frost.
    const c = phase;
    walkU.uWalkPhase.value = c;
    const sw = Math.sin(c);
    const s2 = Math.sin(c * 2 + 0.7);
    const s3 = Math.sin(c * 0.37 + 1.3);
    const g = GAITS[kind] || GAITS[0];
    const roll = sw * g.roll + s3 * g.r3;
    const leanTrait = trait === 2 ? 0.045 : trait === 0 ? 0.012 : 0;
    const pitch = g.pitch + leanTrait + s2 * g.p2 + s3 * g.p3;
    const yaw = Math.sin(c * g.yr + g.yp) * g.yaw;
    let drop = 0;
    if (P.stride > 0) {
      const ampBack = limp ? (sw > 0 ? 1.08 : 0.62) : 1.0;
      drop = legLenWorld * (1 - Math.cos(P.stride * ampBack * Math.abs(sw))) * 0.96;
    }
    // clawing at a wall / the keep: arms rake forward alternately, body lunges rhythmically
    const atk = opts.attack || 0;
    walkU.uAttack.value = atk;
    if (atk > 0.001) {
      mat.emissive.setHex(0x5a2c12);
      mat.emissiveIntensity = atk * 0.85;
    } else if (mat.emissiveIntensity > 0) {
      mat.emissiveIntensity = 0;
    }
    const claw = Math.sin(c);
    visual.position.y = -drop;
    visual.position.z = atk * (0.22 + 0.16 * claw);
    visual.rotation.set(
      pitch * (1 - atk) + atk * (0.17 + 0.075 * Math.sin(c * 2.0 + 0.4)),
      yaw * (1 - atk) + atk * 0.12 * claw,
      roll * (1 - atk) + atk * 0.055 * Math.sin(c * 2.0)
    );
  }

  return { root, parts, update, kind, H };
}

// ── Villagers (normal humans by the outer campfires, can be infected and turn) ───────────────
const CIV_HEIGHTS = { peasant: 5.85, monk: 5.95, guard: 6.3, shepherd: 5.95 };
const CIV_TINTS = [0xffffff, 0xf6efe4, 0xf2eadc, 0xe9e6dc];
const CIV_SICK_COLOR = new THREE.Color(0x8fa382);

function createCivilianModel(variant, seed, mats) {
  const Z = mats.zombies;
  const v = (variant | 0) & 3;
  const key = TURNED_KEYS[v];
  const tpl = Z[key];
  const rng = mulberry32(seed * 733 + v * 19 + 3);
  const H = (CIV_HEIGHTS[key] || 5.95) * (0.97 + rng() * 0.06);
  const sc = H / tpl.height;
  const mat = tpl.mat.clone();
  mat.color.setHex(CIV_TINTS[Math.floor(rng() * CIV_TINTS.length)]);
  mat.metalness = 1.0;
  mat.roughness = 1.0;
  const P = ZOMBIE_ANIM[key] || ZOMBIE_ANIM.man;
  const walkU = {
    uWalkPhase: { value: 0 }, uWalkAmp: { value: 1 }, uStride: { value: P.stride }, uArmSwing: { value: P.armSwing },
    uKnee: { value: P.knee }, uLegY: { value: P.legY }, uKneeY: { value: P.kneeY }, uArmY: { value: P.armY },
    uArmX: { value: P.armX }, uSide: { value: P.side }, uLimp: { value: 0 }, uCrawl: { value: 0 },
    uPanic: { value: 0 }, uSit: { value: 0 },
  };
  installWalkShader(mat, walkU);
  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);
  const mesh = new THREE.Mesh(tpl.geo, mat);
  mesh.scale.setScalar(sc);
  mesh.position.y = -tpl.minY * sc;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  visual.add(mesh);
  // wooden club ("palo") for armed villagers; hidden unless their weapon is a club
  const club = new THREE.Group();
  const clubMat = mats.grunge(0x6b4a2d, { roughness: 0.82 });
  const clubShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 1.9, 6), clubMat);
  clubShaft.position.y = 0.85; clubShaft.castShadow = true; club.add(clubShaft);
  const clubKnob = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), clubMat);
  clubKnob.position.y = 1.78; clubKnob.castShadow = true; club.add(clubKnob);
  club.position.set(0.24 * sc, 0.87 * sc, 0.06 * sc);
  club.rotation.set(-0.5, 0, -0.2);
  club.visible = false;
  visual.add(club);
  return {
    root, visual, mesh, club, swingT: 0, mat, walkU, variant: v, key, H, P, sc,
    legLenWorld: Math.max(0, P.legY - tpl.minY) * sc,
    baseColor: mat.color.clone(), seedPhase: rng() * 6.283, phase: 0,
  };
}

function updateCivilianModel(m, c, time) {
  m.root.position.set(wx(c.x), 0, wz(c.y));
  m.root.rotation.y = yawForAngle(c.angle);
  const P = m.P;
  const W = m.walkU;
  const swing = m.swingT > 0 ? Math.sin(Math.min(1, 1 - m.swingT / 0.34) * Math.PI) : 0;
  W.uSit.value = 0;
  W.uPanic.value = 0;
  W.uWalkAmp.value = 1;
  // club carrier keeps his stick in hand; others swing with their built-in staff/spear
  if (m.club) {
    m.club.visible = c.weapon === 1 && c.state !== 2;
    if (m.club.visible) {
      m.club.rotation.set(-0.5 - swing * 1.75 + Math.sin(time * 1.1 + m.seedPhase) * 0.04, 0, -0.22 - swing * 0.35);
    }
  }
  let lunge = 0;
  if (c.state === 2) {
    // infected: shiver and stoop while the fever takes hold
    const k = c.countdownDuration > 0 ? Math.min(1, Math.max(0, 1 - c.countdownRemaining / c.countdownDuration)) : 1;
    W.uWalkPhase.value = m.phase;
    m.mat.color.copy(m.baseColor).lerp(CIV_SICK_COLOR, k * 0.85);
    m.visual.position.y = -m.legLenWorld * 0.06;
    m.visual.rotation.set(0.1 + k * 0.14 + Math.sin(time * 21 + m.seedPhase) * 0.035, Math.sin(time * 5 + m.seedPhase) * 0.12, Math.sin(time * 27 + m.seedPhase) * 0.06);
  } else if (c.state === 5) {
    if (m.moving) {
      // charging toward the threatened part of the wall / chasing an intruder
      const ph = c.distanceWalked * 0.27 + m.seedPhase * 0.3;
      m.phase = ph;
      W.uWalkPhase.value = ph;
      m.mat.color.copy(m.baseColor);
      const sw = Math.sin(ph), s2 = Math.sin(ph * 2 + 0.7);
      const drop = m.legLenWorld * (1 - Math.cos(P.stride * Math.abs(sw))) * 0.94;
      m.visual.position.y = -drop;
      m.visual.rotation.set(0.06 + s2 * 0.02, 0, sw * 0.035);
      lunge = swing * 0.35;
    } else {
      // fighting stance: stand ground, lunge and swing at the zombie
      W.uWalkPhase.value = 0.0;
      m.phase = 0.0;
      m.mat.color.copy(m.baseColor);
      W.uPanic.value = 0.2 * swing;
      m.visual.position.y = 0;
      m.visual.rotation.set(0.04 + swing * 0.24, 0, swing * 0.08);
      lunge = swing * 0.5;
    }
  } else if (c.state === 1) {
    // panic run: arms thrown up, longer flailing stride
    const ph = c.distanceWalked * 0.27 + m.seedPhase * 0.3;
    m.phase = ph;
    W.uWalkPhase.value = ph;
    W.uWalkAmp.value = 1.28;
    W.uPanic.value = 1;
    m.mat.color.copy(m.baseColor);
    const sw = Math.sin(ph), s2 = Math.sin(ph * 2 + 0.7);
    const drop = m.legLenWorld * (1 - Math.cos(P.stride * 1.28 * Math.abs(sw))) * 0.94;
    m.visual.position.y = -drop;
    m.visual.rotation.set(0.12 + s2 * 0.03, 0, sw * 0.055);
  } else if (c.state === 3) {
    // huddled in fear: arms half raised, trembling
    W.uWalkPhase.value = 0.0;
    m.phase = 0.0;
    W.uWalkAmp.value = 1;
    W.uPanic.value = 0.5;
    m.mat.color.copy(m.baseColor);
    m.visual.position.y = -m.legLenWorld * 0.03;
    m.visual.rotation.set(0.05 + Math.sin(time * 12 + m.seedPhase) * 0.012, Math.sin(time * 3 + m.seedPhase) * 0.1, Math.sin(time * 16 + m.seedPhase) * 0.022);
  } else if (c.state === 4) {
    // cautiously walking back to the fire
    const ph = c.distanceWalked * 0.27 + m.seedPhase * 0.3;
    m.phase = ph;
    W.uWalkPhase.value = ph;
    m.mat.color.copy(m.baseColor);
    const sw = Math.sin(ph), s2 = Math.sin(ph * 2 + 0.7);
    const drop = m.legLenWorld * (1 - Math.cos(P.stride * Math.abs(sw))) * 0.94;
    m.visual.position.y = -drop;
    m.visual.rotation.set(0.045 + s2 * 0.02, 0, sw * 0.03);
  } else if (c.state === 7) {
    // idle life: strolling to a chore spot or standing about at home
    if (m.moving) {
      const ph = c.distanceWalked * 0.22 + m.seedPhase * 0.3;
      m.phase = ph;
      W.uWalkPhase.value = ph;
      W.uWalkAmp.value = 0.92;
      m.mat.color.copy(m.baseColor);
      const sw = Math.sin(ph), s2 = Math.sin(ph * 2 + 0.7);
      const drop = m.legLenWorld * (1 - Math.cos(P.stride * Math.abs(sw))) * 0.94;
      m.visual.position.y = -drop;
      m.visual.rotation.set(0.04 + s2 * 0.02, 0, sw * 0.03);
    } else {
      W.uWalkPhase.value = 0.0;
      m.phase = 0.0;
      m.mat.color.copy(m.baseColor);
      m.visual.position.y = 0;
      const scan = Math.sin(time * 0.65 + m.seedPhase) * 0.28;
      m.visual.rotation.set(Math.sin(time * 0.8 + m.seedPhase) * 0.012, scan, Math.sin(time * 0.7 + m.seedPhase) * 0.014);
    }
  } else if (c.state === 6) {
    // dead body waiting to rise: lying still, drained of colour
    W.uWalkPhase.value = 0.0;
    m.phase = 0.0;
    m.mat.color.copy(m.baseColor).lerp(CIV_SICK_COLOR, 0.75);
    m.visual.position.y = 0.34;
    m.visual.rotation.set(-1.45, 0.25, 0.12);
  } else if (c.pose === 2) {
    // asleep by the fire: lying on his back, breathing slowly
    W.uWalkPhase.value = 0.0;
    m.phase = 0.0;
    m.mat.color.copy(m.baseColor);
    m.visual.position.y = 0.34;
    m.visual.rotation.set(-1.42 + Math.sin(time * 1.1 + m.seedPhase) * 0.018, 0, 0.06);
  } else if (c.pose === 1) {
    // sitting around the fire, knees up, hands toward the flames
    W.uWalkPhase.value = 0.0;
    W.uSit.value = 1;
    m.phase = 0.0;
    m.mat.color.copy(m.baseColor);
    m.visual.position.y = -m.legLenWorld * 0.52;
    m.visual.rotation.set(0.06 + Math.sin(time * 0.9 + m.seedPhase) * 0.018, Math.sin(time * 0.4 + m.seedPhase) * 0.07, 0.015 * Math.sin(time * 0.7 + m.seedPhase));
  } else {
    // standing by the fire / lookout scanning the dark
    W.uWalkPhase.value = 0.0;
    m.phase = 0.0;
    m.mat.color.copy(m.baseColor);
    m.visual.position.y = 0;
    const scan = c.role === 1 ? Math.sin(time * 0.7 + m.seedPhase) * 0.22 : Math.sin(time * 0.5 + m.seedPhase * 2) * 0.08;
    m.visual.rotation.set(Math.sin(time * 0.8 + m.seedPhase) * 0.012, scan, Math.sin(time * 0.7 + m.seedPhase) * 0.014);
  }
  m.visual.position.z = lunge;
}

// ── Canvas-generated decal textures ──────────────────────────────────────────────────────────
function makeSplatTexture(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const rng = mulberry32(kind === 'blood' ? 11 : kind === 'toxic' ? 23 : kind === 'scorch' ? 37 : 51);
  const cols = kind === 'blood'
    ? ['rgba(84,14,12,0.95)', 'rgba(115,20,16,0.85)', 'rgba(55,9,8,0.9)']
    : kind === 'toxic'
      ? ['rgba(72,105,34,0.85)', 'rgba(110,140,48,0.7)', 'rgba(45,68,22,0.85)']
      : ['rgba(8,7,6,0.92)', 'rgba(20,17,14,0.8)', 'rgba(4,4,4,0.95)'];
  // central pool
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 58);
  g.addColorStop(0, cols[0]); g.addColorStop(0.68, cols[1]); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // irregular blobs and streaks
  for (let i = 0; i < 18; i++) {
    const a = rng() * Math.PI * 2, r = 18 + rng() * 34;
    const x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
    const rr = 3 + rng() * 12;
    ctx.fillStyle = cols[Math.floor(rng() * cols.length)];
    ctx.beginPath();
    ctx.ellipse(x, y, rr * (0.7 + rng() * 0.8), rr * (0.5 + rng() * 0.6), rng() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 6; i++) {
    const a = rng() * Math.PI * 2, r0 = 22 + rng() * 12;
    ctx.strokeStyle = cols[1];
    ctx.lineWidth = 1 + rng() * 2.5;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0);
    ctx.lineTo(64 + Math.cos(a + (rng() - 0.5) * 0.5) * (56 + rng() * 6), 64 + Math.sin(a + (rng() - 0.5) * 0.5) * (56 + rng() * 6));
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ── Point particle pools (additive glow & soft smoke) ────────────────────────────────────────
class ParticlePool {
  constructor(scene, max, additive, fogTexture, opts = {}) {
    this.max = max;
    this.parts = [];
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setDrawRange(0, 0);
    const uniforms = { uScale: { value: 1200 }, uMap: { value: fogTexture } };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: additive ? `
        attribute vec4 aColor; attribute float aSize; varying vec4 vColor; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / max(1.0, -mv.z), 1.0, 256.0); vColor = aColor; }
      ` : `
        attribute vec4 aColor; attribute float aSize; varying vec4 vColor; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / max(1.0, -mv.z), 1.0, 320.0); vColor = aColor; }
      `,
      fragmentShader: additive ? `
        varying vec4 vColor;
        void main(){ vec2 p = gl_PointCoord - 0.5; float r = length(p);
          float a = smoothstep(0.5, 0.02, r); a *= a;
          if (a * vColor.a < 0.003) discard;
          gl_FragColor = vec4(vColor.rgb * vColor.a * a * 1.6, 1.0); }
      ` : `
        uniform sampler2D uMap; varying vec4 vColor;
        void main(){ vec2 p = gl_PointCoord - 0.5; float r = length(p);
          float cover = smoothstep(0.5, 0.06, r);
          float n = texture2D(uMap, gl_PointCoord * 0.85 + vec2(0.07)).r;
          float a = cover * cover * smoothstep(0.12, 0.72, n) * vColor.a;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColor.rgb, a); }
      `,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 4 : 3;
    this.uniforms = uniforms;
    scene.add(this.points);
    this.geo = geo;
  }
  spawn(p) {
    if (this.parts.length >= this.max) this.parts.shift();
    this.parts.push({
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, maxLife: 1,
      size: 2, sizeEnd: 0, r: 1, g: 0.6, b: 0.25, a: 1, gravity: 0, drag: 0.98, grow: false, ...p,
    });
  }
  update(dt) {
    const parts = this.parts;
    let w = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
      p.vz *= Math.pow(p.drag, dt * 60);
      p.vy += p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      parts[w++] = p;
    }
    parts.length = w;
    const n = Math.min(w, this.max);
    for (let i = 0; i < n; i++) {
      const p = parts[i];
      const k = Math.max(0, Math.min(1, p.life / p.maxLife));
      const age = 1 - k;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      const size = p.size + (p.sizeEnd - p.size) * age;
      this.size[i] = size;
      const fade = p.keyedFade ? k * k : Math.min(1, k * 1.8);
      this.col[i * 4] = p.r; this.col[i * 4 + 1] = p.g; this.col[i * 4 + 2] = p.b;
      this.col[i * 4 + 3] = p.a * fade;
    }
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }
}

// ── Ring shockwaves and decals ────────────────────────────────────────────────────────────────
class RingPool {
  constructor(scene, max = 18) {
    this.items = [];
    this.free = [];
    const geo = new THREE.RingGeometry(0.9, 1.0, 48);
    for (let i = 0; i < max; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.free.push(mesh);
    }
  }
  spawn(x, z, maxR, colorHex, dur = 0.5) {
    const mesh = this.free.pop();
    if (!mesh) return;
    mesh.visible = true;
    mesh.position.set(x, 0.14, z);
    mesh.material.color.setHex(colorHex);
    mesh.scale.setScalar(maxR * 0.4);
    mesh.material.opacity = 0.75;
    this.items.push({ mesh, age: 0, dur, maxR });
  }
  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const k = it.age / it.dur;
      if (k >= 1) {
        it.mesh.visible = false;
        this.free.push(it.mesh);
        this.items.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - k, 2.2);
      it.mesh.scale.setScalar(it.maxR * (0.25 + 0.75 * ease));
      it.mesh.material.opacity = 0.65 * (1 - k) * (1 - k);
    }
  }
}

class DecalPool {
  constructor(scene, max, mats, texs) {
    this.items = [];
    this.texs = texs;
    this.mats = mats;
    const geo = new THREE.PlaneGeometry(1, 1);
    this.free = [];
    for (let i = 0; i < max; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: texs.blood, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 1;
      scene.add(mesh);
      this.free.push(mesh);
    }
  }
  spawn(x, z, size, kind = 'blood', opacity = 0.85) {
    const mesh = this.free.pop();
    if (!mesh) return;
    mesh.visible = true;
    mesh.position.set(x, 0.075, z);
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.scale.set(size, size, size);
    mesh.material.map = this.texs[kind];
    mesh.material.opacity = opacity;
    mesh.material.needsUpdate = true;
    this.items.push({ mesh, age: 0 });
  }
  update(dt) {
    for (const it of this.items) it.age += dt;
  }
}

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, 1.09);
      c = (c - 0.5) * 1.09 + 0.5;
      c += vec3(-0.012, 0.0, 0.026) * (1.0 - l);
      c += vec3(0.022, 0.008, -0.014) * l;
      float vig = smoothstep(1.18, 0.32, length((vUv - 0.5) * vec2(1.12, 1.0)));
      c *= mix(0.52, 1.0, vig);
      float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 53.0, vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) * 0.024;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

// ── Animated flame cards (crossed additive quads, procedural flame shader) ───────────────────
const FlameVertex = `
  attribute float aSeed;
  varying vec2 vUv;
  varying float vSeed;
  void main() {
    vUv = uv;
    vSeed = aSeed;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const FlameFragment = `
  uniform float uTime;
  varying vec2 vUv;
  varying float vSeed;
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  void main() {
    float t = uTime * 1.55 + vSeed * 13.0;
    float y = vUv.y;
    float x = (vUv.x - 0.5) * 2.0;
    float sway = sin(t * 2.2 + y * 3.4) * 0.20 * y + sin(t * 5.3 + y * 7.0 + vSeed) * 0.09 * y;
    x -= sway;
    float wobble = 0.82 + 0.18 * sin(t * 5.7 + y * 9.0 + vSeed * 3.0);
    float width = 0.92 * pow(max(0.001, 1.0 - y), 0.6) * wobble;
    width *= smoothstep(0.0, 0.1, y);
    float dx = abs(x);
    float body = 1.0 - smoothstep(width * 0.45, max(width, 0.001), dx);
    float n1 = vnoise(vec2(vUv.x * 4.5 + vSeed * 7.0, y * 4.2 - t * 2.3));
    float n2 = vnoise(vec2(vUv.x * 9.0 - t * 1.2, y * 8.5 - t * 4.1));
    float bite = smoothstep(0.28, 0.86, n1 * 0.58 + n2 * 0.42) * (0.25 + 0.75 * y);
    float a = body * (1.0 - bite * 0.58);
    a *= smoothstep(1.0, 0.78, y) * smoothstep(0.0, 0.05, y);
    float core = smoothstep(0.7, 0.04, dx / max(width, 0.001)) * (1.0 - y * 0.9);
    vec3 deep = vec3(1.0, 0.16, 0.015);
    vec3 mid = vec3(1.0, 0.48, 0.05);
    vec3 hot = vec3(1.0, 0.86, 0.5);
    vec3 col = mix(deep, mid, smoothstep(0.0, 0.5, core));
    col = mix(col, hot, smoothstep(0.45, 1.0, core));
    col *= 2.1;
    if (a < 0.008) discard;
    gl_FragColor = vec4(col * a, a);
  }
`;

function buildFlameMesh(fires) {
  const pos = [], uvs = [], seeds = [], idx = [];
  for (const f of fires) {
    let h, w, baseY;
    if (f.kind === 'castle') { h = 4.3; w = 3.1; baseY = f.y - 0.4; }
    else if (f.kind === 'flame') { h = 3.2; w = 2.35; baseY = f.y - 0.4; }
    else if (f.kind === 'bonfire') { h = 4.6; w = 3.5; baseY = f.y - 0.7; }
    else continue;
    const seed = (f.x * 0.037 + f.z * 0.071) % 7.3 + (f.kind === 'bonfire' ? 1.3 : 0.0);
    const x = f.x, z = f.z;
    const planes = [
      [[-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0]],
      [[0, 0, -w / 2], [0, 0, w / 2], [0, h, w / 2], [0, h, -w / 2]],
    ];
    const uv4 = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const pl of planes) {
      const base = pos.length / 3;
      for (let i = 0; i < 4; i++) {
        pos.push(x + pl[i][0], baseY + pl[i][1], z + pl[i][2]);
        uvs.push(uv4[i][0], uv4[i][1]);
        seeds.push(seed);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: FlameVertex,
    fragmentShader: FlameFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  return m;
}

// ── World3D ───────────────────────────────────────────────────────────────────────────────────
export class World3D {
  constructor(canvas) {
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.36;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05070b);
    this.scene.fog = new THREE.FogExp2(0x0a0e15, 0.0025 / MAP_SCALE);
    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 1, 1600);
    this.baseCamPos = new THREE.Vector3(0, 250, 200);
    this.camTarget = new THREE.Vector3(0, 5, 7);
    this.camElev = THREE.MathUtils.degToRad(52);
    this.baseDistance = 336;
    this.zoom = 1;
    this.zoomTarget = 1;
    this.pan = new THREE.Vector2(0, 0);
    this.panTarget = new THREE.Vector2(0, 0);
    this.civilianMap = new Map();
    this.civilianPool = new Map();
    this.mountains = null;
    this.shake = 0;
    this.time = 0;
    this.activeZombies = new Map();
    this.zombiePool = new Map();
    this.towerMap = new Map();
    this.projMap = new Map();
    this.wallRoot = null;
    this.wallSegs = [];
    this.boltItems = [];
    this.fires = [];
    this.fireLights = [];
    this.towerLights = [];
    this.flashLights = [];
    this.flashIdx = 0;
    this.projLights = [];
    this.lightsList = [];
    this.hoverPad = -1;
    this.selectedPad = -1;
    this.buildKind = -1;
    this.padRings = [];
    this.w = 1600; this.h = 900; this.dpr = 1;
    this.projectV = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.bossLight = null;
    this.keepSmokeTimer = 0;
  }

  async init(tex) {
    const r = this.renderer;
    const maxAniso = Math.min(8, r.capabilities.getMaxAnisotropy());
    this.tex = tex;
    this.mats = createMaterials(tex, maxAniso);
    this.mats.zombies = await loadZombieModels('assets/models/', maxAniso);

    // lights
    const hemi = new THREE.HemisphereLight(0x8694b8, 0x4a3826, 6.2);
    this.scene.add(hemi);
    const amb = new THREE.AmbientLight(0x46506e, 1.5);
    this.scene.add(amb);
    const moon = new THREE.DirectionalLight(0xc2cdee, 11.5);
    moon.position.set(-70 * MAP_SCALE, 120 * MAP_SCALE, -55 * MAP_SCALE);
    moon.target.position.set(0, 0, 5 * MAP_SCALE);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    moon.shadow.camera.left = -115 * MAP_SCALE; moon.shadow.camera.right = 115 * MAP_SCALE;
    moon.shadow.camera.top = 100 * MAP_SCALE; moon.shadow.camera.bottom = -100 * MAP_SCALE;
    moon.shadow.camera.near = 30; moon.shadow.camera.far = 320 * MAP_SCALE;
    moon.shadow.bias = -0.0008;
    moon.shadow.normalBias = 0.06;
    this.scene.add(moon, moon.target);
    this.moon = moon;

    // build terrain, castle, pads — merged into a handful of static draw calls
    const terrain = buildTerrain(this.mats);
    const castle = buildCastle(this.mats);
    this.terrain = terrain;
    this.castle = castle;
    this.wallRoot = castle.wallRoot;
    this.wallSegs = castle.wallSegs;
    this.scene.add(castle.wallRoot);
    const homes = buildVillageHomes(this.mats);
    const staticRoot = new THREE.Group();
    staticRoot.add(terrain.group, castle.group, homes);

    // fire lights + particle emitters
    const allFires = [...terrain.fires, ...castle.fires];
    let castleLights = 0;
    for (let i = 0; i < allFires.length; i++) {
      const f = allFires[i];
      if (f.kind === 'flame') continue;
      if (f.kind === 'castle') {
        const ci = castleLights++;
        if (ci % 2 !== 0) continue;
      }
      const mult = f.kind === 'castle' ? 6.6 : f.kind === 'keep' ? 5.8 : 6.6;
      const light = new THREE.PointLight(f.color, f.intensity * mult, f.radius * 1.45, 1.8);
      light.position.set(f.x, f.lightY, f.z);
      this.scene.add(light);
      this.fireLights.push({ light, base: f.intensity * mult, phase: i * 1.73 });
      f.light = light;
    }
    // crossed-quad animated flames for every brazier / gate / bonfire
    this.flameMesh = buildFlameMesh(allFires);
    this.flameMat = this.flameMesh.material;
    this.scene.add(this.flameMesh);

    // one cold green spirit light in the graveyard (others are emissive particles only)
    if (SPIRIT_LIGHTS.length > 0) {
      const s = SPIRIT_LIGHTS[0];
      const l = new THREE.PointLight(s.color ? new THREE.Color(s.color[0], s.color[1], s.color[2]).getHex() : 0x55cc88, 240, 32, 1.8);
      l.position.set(wx(s.x), 3.5, wz(s.y));
      this.scene.add(l);
      this.fireLights.push({ light: l, base: 240, phase: Math.random() * 6 });
    }
    // static fire emitter entries for particles
    for (const f of allFires) this.fires.push({ x: f.x, y: f.y, z: f.z, kind: f.kind, size: f.size });
    for (const s of SPIRIT_LIGHTS) {
      this.fires.push({ x: wx(s.x), y: 1.5, z: wz(s.y), kind: 'spirit', size: 0 });
    }

    // build pads (stone rings)
    const padRingGeo = new THREE.CylinderGeometry(5.1, 5.5, 0.55, 20);
    const padInnerGeo = new THREE.CylinderGeometry(4.2, 4.2, 0.6, 20);
    for (let i = 0; i < PADS.length; i++) {
      const p = PADS[i];
      const X = wx(p.x), Z = wz(p.y);
      const outer = mesh(padRingGeo, this.mats.stone, X, 0.28, Z, false, true);
      const inner = mesh(padInnerGeo, this.mats.stoneDark, X, 0.31, Z, false, true);
      staticRoot.add(outer, inner);
    }
    const mergedStatic = mergeStaticGroup(staticRoot);
    this.scene.add(mergedStatic);

    // fixed tower point lights (one per pad, off until built)
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 26, 1.8);
      l.position.set(wx(PADS[i].x), 8, wz(PADS[i].y));
      this.scene.add(l);
      this.towerLights.push(l);
    }
    // fixed flash lights
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 28, 1.8);
      this.scene.add(l);
      this.flashLights.push({ light: l, life: 0, maxLife: 1, peak: 0 });
    }
    // projectile lights
    for (let i = 0; i < 1; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 18, 1.8);
      this.scene.add(l);
      this.projLights.push(l);
    }
    // boss red glow light
    this.bossLight = new THREE.PointLight(0xff2a18, 0, 28, 1.8);
    this.scene.add(this.bossLight);

    // particle pools & decal/ring pools
    this.addParticles = new ParticlePool(this.scene, 2400, true, tex.fog.map);
    this.smokeParticles = new ParticlePool(this.scene, 850, false, tex.fog.map);
    this.rings = new RingPool(this.scene, 20);
    const decalTex = { blood: makeSplatTexture('blood'), toxic: makeSplatTexture('toxic'), scorch: makeSplatTexture('scorch') };
    this.decalTex = decalTex;
    this.decals = new DecalPool(this.scene, 90, this.mats, decalTex);

    // selection / range rings on the ground
    const ringGeo = new THREE.RingGeometry(0.86, 1.0, 48);
    const mkRing = (color, opacity) => {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.12;
      m.visible = false;
      m.renderOrder = 2;
      this.scene.add(m);
      return m;
    };
    this.hoverRing = mkRing(0xffd98a, 0.65);
    this.selectRing = mkRing(0xffe2a0, 0.7);
    this.rangeRing = mkRing(0xffd27a, 0.5);
    this.insetRing = mkRing(0xffffff, 0.16);

    // postprocessing
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1600, 900), 0.56, 0.72, 0.8);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(GradeShader);
    this.composer.addPass(this.gradePass);

    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(w, h) {
    this.w = Math.max(320, w); this.h = Math.max(180, h);
    const dpr = Math.min(window.devicePixelRatio || 1, 1);
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.w, this.h, false);
    const aspect = this.w / this.h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    // frame the map (width 320, depth ~185) with a little margin; zoom is applied in update()
    const vSpan = Math.max(206 * MAP_SCALE, 342 * MAP_SCALE / aspect);
    const D = vSpan / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.baseDistance = D;
    this.camElev = THREE.MathUtils.degToRad(52);
    this.clampPan();
    this.applyCamera(0);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(this.w, this.h);
    }
    if (this.addParticles) {
      const uScale = (this.h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
      this.addParticles.uniforms.uScale.value = uScale;
      this.smokeParticles.uniforms.uScale.value = uScale;
    }
  }

  setZoomDelta(delta) {
    this.zoomTarget = Math.max(0.34, Math.min(1.75, this.zoomTarget * Math.exp(delta)));
    this.clampPan();
  }
  resetZoom() {
    this.zoomTarget = 1;
    this.panTarget.set(0, 0);
    this.pan.set(0, 0);
  }
  panBy(dx, dz) {
    this.panTarget.x += dx;
    this.panTarget.y += dz;
    this.clampPan();
  }
  panByScreen(dxPx, dyPx) {
    // Drag the ground with the pointer: screen right = +X, screen down = +Z.
    const hWorld = 2 * this.baseDistance * this.zoom * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const perPx = hWorld / Math.max(1, this.h);
    this.panBy(-dxPx * perPx, -dyPx * perPx / Math.sin(this.camElev));
  }
  clampPan() {
    const aspect = this.w / Math.max(1, this.h);
    const vSpan = Math.max(206 * MAP_SCALE, 342 * MAP_SCALE / aspect);
    const z = Math.max(0.3, this.zoomTarget);
    const halfX = (vSpan * z * aspect) * 0.5;
    const halfZ = (vSpan * z * 0.5) / Math.sin(this.camElev || 0.9076);
    const maxX = Math.max(0, 160 * MAP_SCALE - halfX + 10);
    const maxZ = Math.max(0, 92 * MAP_SCALE - halfZ + 8);
    this.panTarget.x = Math.max(-maxX, Math.min(maxX, this.panTarget.x));
    this.panTarget.y = Math.max(-maxZ, Math.min(maxZ, this.panTarget.y));
  }
  applyCamera(sh = 0) {
    const D = this.baseDistance * this.zoom;
    const tx = this.camTarget.x + this.pan.x, tz = this.camTarget.z + this.pan.y;
    const bx = tx, by = this.camTarget.y + D * Math.sin(this.camElev), bz = tz + D * Math.cos(this.camElev);
    this.baseCamPos.set(bx, by, bz);
    this.camera.position.set(
      bx + (Math.random() - 0.5) * sh,
      by + (Math.random() - 0.5) * sh * 0.7,
      bz + (Math.random() - 0.5) * sh
    );
    this.camera.lookAt(tx + (Math.random() - 0.5) * sh * 0.2, this.camTarget.y, tz);
    if (this.moon) {
      // keep the moon's shadow frustum centred on the viewed part of the map
      this.moon.position.set(-70 * MAP_SCALE + this.pan.x, 120 * MAP_SCALE, -55 * MAP_SCALE + this.pan.y);
      this.moon.target.position.set(this.pan.x, 0, 5 * MAP_SCALE + this.pan.y);
      this.moon.target.updateMatrixWorld();
    }
  }

  pickGround(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const nx = ((clientX - r.left) / r.width) * 2 - 1;
    const ny = -((clientY - r.top) / r.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const p = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, p);
    if (!hit) return null;
    return { x: p.x / S + CASTLE.x, y: p.z / S + CASTLE.y };
  }

  project(simX, simY, heightWorld = 0) {
    const v = this.projectV.set(wx(simX), heightWorld, wz(simY)).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, visible: v.z > -1 && v.z < 1 };
  }

  addShake(a) { this.shake = Math.max(this.shake, a); }

  fireLightFlash(simX, simY, height, color, intensity, life) {
    const fl = this.flashLights[this.flashIdx];
    this.flashIdx = (this.flashIdx + 1) % this.flashLights.length;
    fl.light.position.set(wx(simX), height, wz(simY));
    fl.light.color.setHex(color);
    fl.peak = intensity * 5;
    fl.life = life; fl.maxLife = life;
    fl.light.intensity = intensity * 5;
  }

  // ── particle helpers ────────────────────────────────────────────────────────────────────────
  spawnBurst(x, y, z, n, o = {}) {
    const pool = o.smoke ? this.smokeParticles : this.addParticles;
    for (let i = 0; i < n; i++) {
      const a = (o.dir !== undefined ? o.dir : Math.random() * Math.PI * 2) + (Math.random() - 0.5) * (o.spread || Math.PI * 2);
      const el = o.elev !== undefined ? o.elev : (Math.random() - 0.5) * 1.8;
      const sp = (o.speed || 6) * (0.35 + Math.random() * 0.95);
      const c = o.color || [1, 0.6, 0.25];
      const cr = o.colorJitter ? 0.7 + Math.random() * 0.6 : 1;
      pool.spawn({
        x: x + (Math.random() - 0.5) * (o.spreadPos || 0.5), y: y + (Math.random() - 0.5) * (o.spreadPos || 0.5) * 0.5, z: z + (Math.random() - 0.5) * (o.spreadPos || 0.5),
        vx: Math.cos(a) * Math.cos(el) * sp, vy: Math.sin(el) * sp + (o.vy || 0), vz: Math.sin(a) * Math.cos(el) * sp,
        gravity: o.gravity !== undefined ? o.gravity : -9, drag: o.drag || 0.97,
        life: (o.life || 0.6) * (0.55 + Math.random() * 0.8), maxLife: (o.life || 0.6) * 1.35,
        size: (o.size || 1.0) * (0.7 + Math.random() * 0.7), sizeEnd: o.sizeEnd !== undefined ? o.sizeEnd : 0.1,
        r: c[0] * cr, g: c[1] * cr, b: c[2] * cr, a: o.alpha !== undefined ? o.alpha : 1,
        keyedFade: o.keyedFade, grow: o.grow,
      });
    }
  }

  spawnSmoke(x, y, z, n, opts = {}) {
    const col = opts.color || [0.22, 0.22, 0.22];
    for (let i = 0; i < n; i++) {
      this.smokeParticles.spawn({
        x: x + (Math.random() - 0.5) * (opts.spreadPos || 1), y: y + (Math.random() - 0.5) * 0.6, z: z + (Math.random() - 0.5) * (opts.spreadPos || 1),
        vx: (Math.random() - 0.5) * (opts.speed || 1.4) + (opts.vx || 0), vy: (opts.vy || 1.4) * (0.6 + Math.random() * 0.7),
        vz: (Math.random() - 0.5) * (opts.speed || 1.4) + (opts.vz || 0),
        drag: 0.992, life: (opts.life || 2.6) * (0.7 + Math.random() * 0.7), maxLife: (opts.life || 2.6) * 1.4,
        size: (opts.size || 3.0) * (0.7 + Math.random() * 0.6), sizeEnd: (opts.sizeEnd || 9.0),
        r: col[0], g: col[1], b: col[2], a: opts.alpha || 0.32, gravity: opts.gravity || 0,
      });
    }
  }

  // ── event visuals ───────────────────────────────────────────────────────────────────────────
  eventShot(ev) {
    const pad = ev.a, pkind = ev.b;
    const tx = wx(ev.x), tz = wz(ev.y);
    const mx = wx(ev.z), mz = wz(ev.w);
    const tw = this.towerMap.get(pad);
    if (tw) { tw.anim.muzzle = 1; tw.anim.pulse = 0.6; }
    if (pkind === 0) {
      this.spawnBurst(mx, 9, mz, 5, { color: [1, 0.78, 0.4], speed: 4, life: 0.25, size: 0.7, grav: -4 });
      this.fireLightFlash(ev.z, ev.w, 9, 0xffc070, 45, 0.08);
    } else if (pkind === 1) {
      this.spawnBurst(mx, 6, mz, 12, { color: [1, 0.55, 0.2], speed: 8, life: 0.35, size: 1.2 });
      this.spawnSmoke(mx, 6, mz, 5, { size: 2.2, sizeEnd: 6, life: 1.2, alpha: 0.4, vy: 1.2 });
      this.fireLightFlash(ev.z, ev.w, 7, 0xff9a4a, 130, 0.16);
      this.addShake(0.22);
    } else if (pkind === 2) {
      this.spawnBurst(mx, 9, mz, 6, { color: [0.55, 0.88, 1.0], speed: 3.5, life: 0.3, size: 0.8, gravity: 0.5 });
      this.fireLightFlash(ev.z, ev.w, 8, 0x6fd0ff, 60, 0.12);
    } else {
      this.fireLightFlash(ev.z, ev.w, 10, 0x9bb8ff, 75, 0.1);
    }
  }

  eventHit(ev) {
    const src = ev.a, dmg = ev.b, ekind = ev.c;
    const X = wx(ev.x), Z = wz(ev.y);
    const cols = [[1.0, 0.84, 0.52], [1.0, 0.56, 0.24], [0.55, 0.86, 1.0], [0.68, 0.8, 1.0]];
    const c = cols[src] || cols[0];
    this.spawnBurst(X, 2.5, Z, src === 1 ? 4 : 6, { color: c, speed: src === 1 ? 5 : 3.2, life: 0.26, size: 0.65, gravity: -8 });
    // dark blood flecks
    if (src !== 2) this.spawnBurst(X, 2.1, Z, 2, { color: [0.3, 0.06, 0.05], speed: 2.6, life: 0.35, size: 0.9, gravity: -12 });
    if (dmg >= 18) this.fireLightFlash(ev.x, ev.y, 2.8, 0xffb070, 22, 0.08);
  }

  eventDie(ev) {
    const kind = ev.a, reward = ev.b;
    const X = wx(ev.x), Z = wz(ev.y);
    const big = kind === 2 || kind === 4 ? 1.7 : kind === 3 ? 1.5 : 1.0;
    this.spawnBurst(X, 2.3, Z, Math.round(12 * big), { color: [0.33, 0.06, 0.055], speed: 4.2 * big, life: 0.55, size: 0.75 * big, gravity: -13, colorJitter: true });
    this.spawnBurst(X, 2.0, Z, Math.round(5 * big), { color: [0.3, 0.3, 0.22], speed: 2.6 * big, life: 0.5, size: 0.8, gravity: -10, colorJitter: true });
    this.spawnSmoke(X, 1.4, Z, 3, { size: 1.4 * big, sizeEnd: 4.4 * big, life: 1.2, alpha: 0.28, vy: 0.7 });
    this.decals.spawn(X, Z, 2.6 * big, 'blood', 0.75);
    if (kind === 3) {
      this.spawnSmoke(X, 1.8, Z, 10, { color: [0.36, 0.48, 0.2], size: 2.2, sizeEnd: 8, life: 2.6, alpha: 0.4, vy: 1.3, speed: 2.4 });
      this.spawnBurst(X, 2.0, Z, 22, { color: [0.5, 0.68, 0.25], speed: 5, life: 0.55, size: 0.8, gravity: -6 });
      this.decals.spawn(X, Z, 5.2, 'toxic', 0.7);
      this.fireLightFlash(ev.x, ev.y, 2.6, 0x7fbf42, 85, 0.35);
      this.rings.spawn(X, Z, 9, 0x86c84a, 0.55);
      this.addShake(0.35);
    } else if (kind === 4) {
      this.spawnBurst(X, 4.2, Z, 45, { color: [1.0, 0.5, 0.2], speed: 9, life: 0.8, size: 1.1, gravity: -6 });
      this.spawnSmoke(X, 2.6, Z, 12, { color: [0.14, 0.13, 0.13], size: 3.2, sizeEnd: 11, life: 2.6, alpha: 0.45, vy: 1.9 });
      this.fireLightFlash(ev.x, ev.y, 5.0, 0xff5a30, 220, 0.5);
      this.rings.spawn(X, Z, 20, 0xff7a42, 0.8);
      this.decals.spawn(X, Z, 9, 'scorch', 0.8);
      this.addShake(1.0);
    }
  }

  eventExplosion(ev) {
    const r = ev.a || 50;
    const X = wx(ev.x), Z = wz(ev.y);
    const rw = r * S;
    this.spawnBurst(X, 3.5, Z, 34, { color: [1.0, 0.58, 0.2], speed: 10, life: 0.55, size: 1.3, gravity: 0.5, sizeEnd: 0.3 });
    this.spawnBurst(X, 3.0, Z, 12, { color: [1.0, 0.86, 0.45], speed: 6, life: 0.32, size: 1.6, gravity: 1 });
    this.spawnSmoke(X, 3.2, Z, 10, { color: [0.17, 0.16, 0.15], size: 3.2, sizeEnd: 11, life: 2.4, alpha: 0.42, vy: 1.8, speed: 2.4 });
    this.rings.spawn(X, Z, rw * 1.5, 0xff9a52, 0.5);
    this.fireLightFlash(ev.x, ev.y, 5, 0xff8a3a, 180, 0.34);
    this.decals.spawn(X, Z, rw * 1.5, 'scorch', 0.75);
    this.addShake(0.45);
  }

  eventFrostBurst(ev) {
    const r = (ev.a || 42) * S;
    const X = wx(ev.x), Z = wz(ev.y);
    this.spawnBurst(X, 2.1, Z, 16, { color: [0.6, 0.88, 1.0], speed: 5, life: 0.42, size: 0.75, gravity: 1.5 });
    this.spawnSmoke(X, 1.6, Z, 4, { color: [0.55, 0.72, 0.82], size: 1.8, sizeEnd: 6, life: 1.0, alpha: 0.2, vy: 0.5 });
    this.rings.spawn(X, Z, r * 1.5, 0x7fd0ff, 0.45);
    this.fireLightFlash(ev.x, ev.y, 4, 0x6fc8ff, 70, 0.24);
  }

  syncWalls(wallSegs, dt = 0.016) {
    if (!wallSegs || !this.wallSegs) return;
    for (let i = 0; i < this.wallSegs.length && i < wallSegs.length; i++) {
      const rec = this.wallSegs[i];
      // brief radial jolt when struck
      if (rec.hitT > 0) {
        rec.hitT = Math.max(0, rec.hitT - dt);
        const k = rec.hitT / 0.22;
        const push = Math.sin(k * 38.0) * 0.16 * k;
        rec.seg.position.set(rec.baseX + rec.nx * push, 0, rec.baseZ + rec.nz * push);
      } else if (rec.jiggling) {
        rec.seg.position.set(rec.baseX, 0, rec.baseZ);
        rec.jiggling = false;
      }
      const st = wallSegs[i].state;
      if (st === rec.state) continue;
      const prev = rec.state;
      rec.state = st;
      for (let s = 0; s < 4; s++) rec.states[s].visible = s === st;
      if (prev >= 0 && st > prev && st < 3) {
        const X = rec.baseX + rec.nx * 1.0, Z = rec.baseZ + rec.nz * 1.0;
        if (rec.kind === 0) {
          this.spawnBurst(X, 4.0, Z, 8 + st * 5, { color: [0.58, 0.42, 0.25], speed: 4.2, life: 0.55, size: 0.7, gravity: -11, colorJitter: true });
          this.spawnBurst(X, 6.5, Z, 5 + st * 2, { color: [1.0, 0.8, 0.5], speed: 3.2, life: 0.35, size: 0.55, gravity: -8 });
        } else {
          this.spawnBurst(X, 4.5, Z, 8 + st * 5, { color: [0.62, 0.61, 0.57], speed: 4.4, life: 0.6, size: 0.85, gravity: -12, colorJitter: true });
        }
        this.spawnSmoke(X, 3.0, Z, 4 + st * 2, { color: [0.32, 0.3, 0.26], size: 2.4, sizeEnd: 8, life: 1.6, alpha: 0.35, vy: 1.2, speed: 2.2 });
        this.addShake(0.18 + st * 0.16);
      }
    }
  }

  eventWallHit(ev) {
    const X = wx(ev.x), Z = wz(ev.y);
    const kind = ev.c;
    const outAng = Math.atan2(Z, X);            // chips bounce out toward the attackers
    // wall segment jolts and a bright impact flash lights up the wall top and the clawing zombies
    const rec = this.wallSegs && this.wallSegs[ev.a];
    if (rec) { rec.hitT = 0.24; rec.jiggling = true; }
    if (kind === 0) {
      // timber: splinters at hand height + glowing dust/embers above the wall line (visible from all sides)
      this.spawnBurst(X, 3.8, Z, 10, { color: [0.68, 0.47, 0.26], speed: 6.4, life: 0.55, size: 0.82, gravity: -11, colorJitter: true, dir: outAng, spread: 2.6, elev: 0.4, vy: 1.6, spreadPos: 1.2 });
      this.spawnBurst(X, 8.2, Z, 8, { color: [1.0, 0.86, 0.55], speed: 5.6, life: 0.38, size: 0.85, gravity: -7, dir: outAng, spread: 2.2, elev: 0.55, spreadPos: 1.4 });
      this.spawnBurst(X, 11.4, Z, 6, { color: [0.66, 0.46, 0.26], speed: 4.4, life: 0.65, size: 0.8, gravity: -13, colorJitter: true, dir: outAng, spread: 2.2, elev: 0.7, spreadPos: 1.6 });
      this.spawnSmoke(X, 10.6, Z, 5, { color: [0.48, 0.38, 0.26], size: 2.0, sizeEnd: 5.6, life: 1.0, alpha: 0.38, vy: 1.6, speed: 2.2, spreadPos: 1.8 });
      this.fireLightFlash(ev.x, ev.y, 9.0, 0xffb060, 56, 0.18);
      this.rings.spawn(X, Z, 2.2, 0xffc070, 0.26);
    } else {
      this.spawnBurst(X, 4.0, Z, 10, { color: [0.74, 0.73, 0.68], speed: 6.6, life: 0.6, size: 0.88, gravity: -12, colorJitter: true, dir: outAng, spread: 2.6, elev: 0.4, vy: 1.6, spreadPos: 1.2 });
      this.spawnBurst(X, 8.6, Z, 8, { color: [0.95, 0.97, 1.0], speed: 5.8, life: 0.36, size: 0.82, gravity: -8, dir: outAng, spread: 2.2, elev: 0.55, spreadPos: 1.4 });
      this.spawnBurst(X, 11.6, Z, 6, { color: [0.72, 0.71, 0.66], speed: 4.6, life: 0.7, size: 0.85, gravity: -13, colorJitter: true, dir: outAng, spread: 2.2, elev: 0.7, spreadPos: 1.6 });
      this.spawnSmoke(X, 10.8, Z, 5, { color: [0.52, 0.51, 0.48], size: 2.0, sizeEnd: 5.8, life: 1.05, alpha: 0.4, vy: 1.6, speed: 2.2, spreadPos: 1.8 });
      this.fireLightFlash(ev.x, ev.y, 9.2, 0xc8d8ff, 56, 0.18);
      this.rings.spawn(X, Z, 2.2, 0xcfd8ff, 0.26);
    }
    this.addShake(0.09 + (ev.b || 0) * 0.0007);
  }

  eventWallBreak(ev) {
    const kind = ev.b;
    const X = wx(ev.x), Z = wz(ev.y);
    const n = kind === 0 ? 26 : 30;
    if (kind === 0) {
      this.spawnBurst(X, 4.4, Z, n, { color: [0.58, 0.42, 0.25], speed: 6.2, life: 0.75, size: 0.95, gravity: -12, colorJitter: true });
      this.spawnBurst(X, 5.5, Z, 10, { color: [0.36, 0.26, 0.16], speed: 4.4, life: 0.6, size: 0.7, gravity: -10 });
    } else {
      this.spawnBurst(X, 5.2, Z, n, { color: [0.62, 0.61, 0.57], speed: 5.8, life: 0.85, size: 1.15, gravity: -13, colorJitter: true });
      this.spawnBurst(X, 3.0, Z, 8, { color: [0.46, 0.45, 0.42], speed: 4.0, life: 0.7, size: 0.9, gravity: -11 });
    }
    this.spawnSmoke(X, 3.4, Z, 12, { color: [0.34, 0.32, 0.28], size: 2.8, sizeEnd: 9, life: 2.2, alpha: 0.42, vy: 1.6, speed: 3.0 });
    this.rings.spawn(X, Z, 8.5, kind === 0 ? 0xd0a060 : 0xcfd0d4, 0.5);
    this.addShake(0.8);
  }

  eventGateHit(ev) {
    const dmg = ev.b;
    const hx = wx(ev.z !== undefined ? ev.z : ev.x), hz = wz(ev.w !== undefined ? ev.w : ev.y);
    this.spawnBurst(hx, 4, hz, 10, { color: [0.4, 0.28, 0.17], speed: 4.5, life: 0.45, size: 0.8, gravity: -10 });
    this.spawnBurst(hx, 4, hz, 5, { color: [0.6, 0.15, 0.1], speed: 3.2, life: 0.4, size: 0.7, gravity: -9 });
    this.spawnSmoke(hx, 2.4, hz, 4, { color: [0.22, 0.18, 0.15], size: 2.2, sizeEnd: 6, life: 1.3, alpha: 0.32, vy: 1.0 });
    this.fireLightFlash(ev.z !== undefined ? ev.z : 640, ev.w !== undefined ? ev.w : 350, 6, 0xff3a22, 150, 0.3);
    this.fireLightFlash(640, 350, 18, 0xff4028, 150, 0.25);
    this.addShake(0.55 + dmg * 0.007);
  }

  eventLightning(ev) {
    // ev: a=pad, b=jump, c=target id, x,y target sim, z,w source sim
    const sx = wx(ev.z), sz = wz(ev.w), sy = 8.5;
    const ex = wx(ev.x), ez = wz(ev.y), ey = 2.6;
    this.spawnBolt(sx, sy, sz, ex, ey, ez, 0x9fc0ff);
    this.spawnBurst(ex, ey, ez, 8, { color: [0.72, 0.86, 1.0], speed: 4.2, life: 0.3, size: 0.65 });
    this.fireLightFlash(ev.x, ev.y, 3.2, 0x90b6ff, 105, 0.16);
    const tw = this.towerMap.get(ev.a);
    if (tw) { tw.anim.muzzle = Math.max(tw.anim.muzzle, 0.9); tw.anim.pulse = 0.8; }
  }

  spawnBolt(x1, y1, z1, x2, y2, z2, colorHex) {
    const pts = [];
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const len = Math.hypot(dx, dy, dz);
    const segs = Math.max(3, Math.min(8, Math.floor(len / 7)));
    const seed = Math.random() * 10;
    for (let i = 0; i <= segs; i++) {
      const k = i / segs;
      const j = (i === 0 || i === segs) ? 0 : Math.sin(Math.PI * k) * Math.min(2.2, len * 0.05);
      pts.push(new THREE.Vector3(
        x1 + dx * k + (Math.random() - 0.5) * j,
        y1 + dy * k + (Math.random() - 0.5) * j * 0.7,
        z1 + dz * k + (Math.random() - 0.5) * j
      ));
    }
    const grp = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const glowMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      grp.add(this.beamBetween(a, b, 0.12, coreMat));
      grp.add(this.beamBetween(a, b, 0.42, glowMat));
    }
    this.scene.add(grp);
    this.boltItems.push({ grp, mats: [coreMat, glowMat], age: 0, life: 0.17 });
  }

  beamBetween(a, b, radius, mat) {
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(radius, radius, len, 5, 1, true);
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(mid);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    m.frustumCulled = false;
    return m;
  }

  eventBuild(pad, kind) {
    const tw = this.towerMap.get(pad);
    if (tw) { tw.anim.build = 1; tw.anim.pulse = 1; }
    const p = PADS[pad];
    const X = wx(p.x), Z = wz(p.y);
    this.spawnBurst(X, 2.5, Z, 16, { color: [0.8, 0.65, 0.35], speed: 5.5, life: 0.6, size: 1.0, gravity: -7 });
    this.spawnSmoke(X, 1.6, Z, 6, { color: [0.3, 0.27, 0.23], size: 2.2, sizeEnd: 6, life: 1.2, alpha: 0.35, vy: 1.2, speed: 2.2 });
    this.rings.spawn(X, Z, 9, 0xffd27a, 0.55);
    this.fireLightFlash(p.x, p.y, 5, 0xffc070, 70, 0.35);
  }

  eventUpgrade(pad) {
    const p = PADS[pad];
    const X = wx(p.x), Z = wz(p.y);
    this.spawnBurst(X, 3.8, Z, 22, { color: [1.0, 0.82, 0.4], speed: 5.2, life: 0.65, size: 0.9, gravity: 1.5, vy: 2.4 });
    this.rings.spawn(X, Z, 11, 0xffdf8a, 0.55);
    this.fireLightFlash(p.x, p.y, 6, 0xffd27a, 85, 0.35);
    const tw = this.towerMap.get(pad);
    if (tw) tw.anim.pulse = Math.max(tw.anim.pulse, 0.8);
  }

  eventSell(pad) {
    const p = PADS[pad];
    const X = wx(p.x), Z = wz(p.y);
    this.spawnBurst(X, 2.5, Z, 12, { color: [0.85, 0.7, 0.4], speed: 4, life: 0.5, size: 0.8, gravity: -6 });
    this.spawnSmoke(X, 1.5, Z, 5, { color: [0.28, 0.25, 0.22], size: 2.2, sizeEnd: 6, life: 1.1, alpha: 0.32, vy: 1.0, speed: 2 });
  }

  eventBossEnter() {
    this.addShake(0.9);
    this.fireLightFlash(640, 350, 24, 0xff3a22, 210, 0.7);
  }

  eventDefeat() {
    this.addShake(1.6);
    this.spawnBurst(0, 8, 0, 45, { color: [1.0, 0.45, 0.2], speed: 11, life: 0.8, size: 1.4 });
    this.spawnSmoke(0, 8, 0, 14, { color: [0.15, 0.13, 0.12], size: 4, sizeEnd: 14, life: 2.6, alpha: 0.45, vy: 2.2 });
    this.fireLightFlash(640, 350, 20, 0xff4a28, 260, 0.9);
    this.rings.spawn(0, 0, 48, 0xff7a42, 0.8);
  }

  // ── sync sim snapshot → scene ───────────────────────────────────────────────────────────────
  syncTowers(state, time, simDt) {
    for (let i = 0; i < state.towers.length; i++) {
      const tw = state.towers[i];
      let rec = this.towerMap.get(i);
      if (tw.kind < 0) {
        if (rec) {
          this.scene.remove(rec.group);
          rec.root.remove(rec.group);
          this.towerMap.delete(i);
          const l = this.towerLights[i % this.towerLights.length]; l.intensity = 0;
        }
        continue;
      }
      if (!rec || rec.kind !== tw.kind || rec.level !== tw.level) {
        if (rec) { rec.root.remove(rec.group); }
        else {
          const root = new THREE.Group();
          const pad = PADS[i];
          root.position.set(wx(pad.x), 0.58, wz(pad.y));
          this.scene.add(root);
          rec = { root, anim: { build: 1, muzzle: 0, pulse: 0 }, kind: -1, level: 0 };
          this.towerMap.set(i, rec);
        }
        const model = createTowerModel(tw.kind, tw.level, this.mats, this.tex);
        rec.group = model.group;
        rec.update = model.update;
        rec.refs = model.refs;
        rec.kind = tw.kind;
        rec.level = tw.level;
        rec.pad = i;
        rec.root.add(model.group);
        rec.anim.pulse = 1;
        // position light
        const l = this.towerLights[i % this.towerLights.length];
        const pad = PADS[i];
        const def = TOWERS[tw.kind];
        l.color.setRGB(def.light[0], def.light[1], def.light[2]);
        const ly = [16.0, 10.6, 12.0, 20.0][tw.kind] * (1 + 0.06 * (tw.level - 1));
        l.position.set(wx(pad.x), ly, wz(pad.y));
        l.userData.base = [420, 620, 780, 780][tw.kind] * (1 + 0.16 * (tw.level - 1));
      }
      const dt = simDt || 0;
      rec.anim.muzzle = Math.max(0, rec.anim.muzzle - dt * 5.5);
      rec.anim.pulse = Math.max(0, rec.anim.pulse - dt * 1.6);
      rec.anim.build = Math.max(0, rec.anim.build - dt * 2.0);
      let scale = 1.38 * (1 + 0.07 * (tw.level - 1));
      if (rec.anim.build > 0) {
        const x = 1 - rec.anim.build;
        const c1 = 1.70158, c3 = c1 + 1;
        const s = 0.25 + 0.75 * (1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2));
        scale *= Math.max(0.2, s);
      }
      rec.group.scale.setScalar(scale);
      rec.update({ angle: tw.angle, rec: tw.recoil, muzzle: Math.min(1, rec.anim.muzzle), t: time, level: tw.level });
      const l = this.towerLights[i % this.towerLights.length];
      const pulse = tw.kind >= 2 ? 0.84 + 0.16 * Math.sin(time * (tw.kind === 2 ? 3.1 : 7.3) + i) : 0.92 + 0.08 * Math.sin(time * 5 + i * 1.3);
      l.intensity = (l.userData.base || 0) * pulse * (0.75 + 0.3 * rec.anim.pulse) + Math.max(0, rec.anim.muzzle) * (tw.kind === 1 ? 80 : 40);
    }
  }

  syncZombies(state, time, dt) {
    const used = new Set();
    let bossFound = false;
    for (const e of state.enemies) {
      used.add(e.id);
      const variant = e.variant || 0;
      const trait = e.gait ?? 1;
      const poolKey = e.kind + ':' + variant + ':' + trait;
      let rec = this.activeZombies.get(e.id);
      if (!rec || rec.key !== poolKey) {
        if (rec) { this.releaseZombie(e.id, rec); }
        let model;
        const pool = this.zombiePool.get(poolKey) || [];
        if (pool.length > 0) {
          model = pool.pop();
        } else {
          model = createZombieModel(e.kind, e.id, this.mats, variant, trait);
        }
        model.root.visible = true;
        this.scene.add(model.root);
        rec = { model, kind: e.kind, key: poolKey, id: e.id };
        this.activeZombies.set(e.id, rec);
      }
      const m = rec.model;
      m.root.position.set(wx(e.x), 0, wz(e.y));
      const attacking = ((e.flags || 0) & 8) !== 0;
      // attackers square up to the wall / keep in front of them
      m.root.rotation.y = attacking
        ? yawForAngle(Math.atan2(CASTLE.y - e.y, CASTLE.x - e.x))
        : yawForAngle(e.angle);
      rec.atk = (rec.atk || 0) + ((attacking ? 1 : 0) - (rec.atk || 0)) * Math.min(1, (dt || 0.016) * 12);
      if (rec.atk < 0.02) rec.atk = 0;
      if (attacking) {
        // fast, time-driven clawing phase so zombies visibly hack at the wall while standing still
        const atkRate = (e.kind === 2 || e.kind === 3 || e.kind === 4) ? 7.6 : 11.8;
        const aphase = time * atkRate + (e.id % 97) * 1.91;
        m.update(aphase, time, { attack: rec.atk });
      } else {
        const freq = ZOMBIE_FREQ[e.kind] || 0.28;
        const phase = e.distanceWalked * freq + (e.id % 97) * 1.91;
        m.update(phase, time, { attack: rec.atk });
      }
      if (e.kind === 4) {
        bossFound = true;
        this.bossLight.position.set(wx(e.x), 5.6, wz(e.y));
        this.bossLight.intensity = 300 + Math.sin(time * 4) * 55;
      }
    }
    for (const [id, rec] of this.activeZombies) {
      if (!used.has(id)) this.releaseZombie(id, rec);
    }
    if (!bossFound) this.bossLight.intensity = 0;
  }

  releaseZombie(id, rec) {
    this.scene.remove(rec.model.root);
    rec.model.root.visible = false;
    const pool = this.zombiePool.get(rec.key) || [];
    pool.push(rec.model);
    this.zombiePool.set(rec.key, pool);
    this.activeZombies.delete(id);
  }

  syncCivilians(state, time, dt) {
    if (!state || !state.civilians) return;
    const used = new Set();
    for (const c of state.civilians) {
      used.add(c.id);
      let rec = this.civilianMap.get(c.id);
      if (!rec || rec.variant !== c.variant) {
        if (rec) {
          this.scene.remove(rec.root);
          const p0 = this.civilianPool.get(rec.variant) || [];
          p0.push(rec);
          this.civilianPool.set(rec.variant, p0);
        }
        const pool = this.civilianPool.get(c.variant) || [];
        rec = pool.length > 0 ? pool.pop() : createCivilianModel(c.variant, c.id, this.mats);
        rec.variant = c.variant;
        rec.root.visible = true;
        this.scene.add(rec.root);
        this.civilianMap.set(c.id, rec);
      }
      if (rec.swingT > 0) rec.swingT = Math.max(0, rec.swingT - (dt || 0));
      rec.moving = rec.px !== undefined && Math.hypot(c.x - rec.px, c.y - rec.py) > 0.02;
      rec.px = c.x; rec.py = c.y;
      updateCivilianModel(rec, c, time);
    }
    for (const [id, rec] of this.civilianMap) {
      if (!used.has(id)) {
        this.scene.remove(rec.root);
        rec.root.visible = false;
        const p = this.civilianPool.get(rec.variant) || [];
        p.push(rec);
        this.civilianPool.set(rec.variant, p);
        this.civilianMap.delete(id);
      }
    }
  }

  civilianSwing(id) {
    const rec = this.civilianMap.get(id);
    if (rec) rec.swingT = 0.34;
  }

  eventInfect(ev) {
    const X = wx(ev.x), Z = wz(ev.y);
    this.spawnBurst(X, 2.0, Z, 4, { color: [0.55, 0.18, 0.14], speed: 2.2, life: 0.35, size: 0.55, gravity: -9 });
    this.rings.spawn(X, Z, 2.4, 0xb03a2a, 0.4);
  }

  eventTurn(ev) {
    const X = wx(ev.x), Z = wz(ev.y);
    this.spawnBurst(X, 2.0, Z, 10, { color: [0.36, 0.1, 0.08], speed: 3.0, life: 0.5, size: 0.65, gravity: -10, colorJitter: true });
    this.spawnSmoke(X, 1.4, Z, 3, { color: [0.3, 0.36, 0.24], size: 1.4, sizeEnd: 4.2, life: 1.1, alpha: 0.28, vy: 0.7 });
    this.decals.spawn(X, Z, 1.7, 'blood', 0.6);
    this.rings.spawn(X, Z, 4.0, 0xff7a42, 0.5);
  }

  syncProjectiles(state, time, dt) {
    const used = new Set();
    let lightIdx = 0;
    for (const p of state.projectiles) {
      used.add(p.id);
      let rec = this.projMap.get(p.id);
      if (!rec) {
        rec = this.makeProjectile(p);
        this.projMap.set(p.id, rec);
        this.scene.add(rec.group);
      }
      const X = wx(p.x), Z = wz(p.y);
      const Y = rec.baseY + p.z * S;
      const px = rec.lastX !== undefined ? rec.lastX : X, pz = rec.lastZ !== undefined ? rec.lastZ : Z;
      const dx = X - px, dz = Z - pz;
      if (Math.abs(dx) + Math.abs(dz) > 0.001) rec.yaw = Math.atan2(dx, dz);
      rec.group.position.set(X, Y, Z);
      rec.group.rotation.y = rec.yaw;
      rec.lastX = X; rec.lastZ = Z;
      if (rec.spin) rec.group.rotation.x = time * rec.spin;
      if (p.kind === 1) {
        rec.trail = (rec.trail || 0) + dt;
        if (rec.trail > 0.045 && dt > 0) {
          rec.trail = 0;
          this.spawnSmoke(X, Y, Z, 1, { size: 1.4, sizeEnd: 4.2, life: 1.1, alpha: 0.3, vy: 0.6, speed: 0.8, spreadPos: 0.3 });
        }
        if (lightIdx < 1) {
          const l = this.projLights[lightIdx++];
          l.position.set(X, Y + 0.5, Z); l.intensity = 170; l.color.setHex(0xffa24a);
        }
      } else if (p.kind === 2) {
        rec.trail = (rec.trail || 0) + dt;
        if (rec.trail > 0.035 && dt > 0) {
          rec.trail = 0;
          this.spawnBurst(X, Y, Z, 1, { color: [0.55, 0.88, 1.0], speed: 0.8, life: 0.35, size: 0.7, gravity: 0.5 });
        }
        if (lightIdx < 1) {
          const l = this.projLights[lightIdx++];
          l.position.set(X, Y, Z); l.intensity = 210; l.color.setHex(0x6fc8ff);
        }
      } else if (p.kind === 0) {
        rec.trail = (rec.trail || 0) + dt;
        if (rec.trail > 0.07 && dt > 0) {
          rec.trail = 0;
          this.spawnBurst(X, Y, Z, 1, { color: [1, 0.84, 0.5], speed: 0.3, life: 0.22, size: 0.55, gravity: 0 });
        }
      }
    }
    for (let i = lightIdx; i < this.projLights.length; i++) this.projLights[i].intensity = 0;
    for (const [id, rec] of this.projMap) {
      if (!used.has(id)) {
        this.scene.remove(rec.group);
        this.projMap.delete(id);
      }
    }
  }

  makeProjectile(p) {
    const grp = new THREE.Group();
    if (p.kind === 0) {
      // arrow
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 3.4, 5), this.mats.woodDark);
      shaft.rotation.x = Math.PI / 2;
      shaft.castShadow = false;
      grp.add(shaft);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.8, 5), this.mats.metal);
      tip.rotation.x = Math.PI / 2;
      tip.position.z = 1.9;
      grp.add(tip);
      for (const sx of [-1, 1]) {
        const fl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.9), this.mats.solid(0xc9c2b0));
        fl.position.set(sx * 0.28, 0, -1.3);
        fl.rotation.z = sx * 0.35;
        grp.add(fl);
      }
      return { group: grp, baseY: 7.5, yaw: 0 };
    }
    if (p.kind === 1) {
      // cannonball
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 10), this.mats.metalDark);
      ball.castShadow = true;
      grp.add(ball);
      const fuse = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff7a2a }));
      fuse.position.set(0.45, 0.65, -0.3);
      grp.add(fuse);
      return { group: grp, baseY: 4.8, yaw: 0, spin: 4 };
    }
    // frost bolt
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.92, 0), this.mats.crystalBright);
    core.castShadow = false;
    grp.add(core);
    return { group: grp, baseY: 6.2, yaw: 0, spin: 3 };
  }

  // ── ambient emitters & particles update ────────────────────────────────────────────────────
  updateAmbient(time, dt) {
    // fires
    for (const f of this.fires) {
      if (f.kind === 'spirit') {
        if (Math.random() < dt * 1.2) {
          this.addParticles.spawn({
            x: f.x + (Math.random() - 0.5) * 3, y: f.y + Math.random() * 2, z: f.z + (Math.random() - 0.5) * 3,
            vx: (Math.random() - 0.5) * 0.8, vy: 0.9 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 0.8,
            life: 1.6 + Math.random() * 1.4, maxLife: 2.8, size: 1.1, sizeEnd: 0.15,
            r: 0.35, g: 0.85, b: 0.5, a: 0.6, gravity: 0.2, drag: 0.99,
          });
        }
        continue;
      }
      if (f.kind === 'keep') {
        // chimney smoke only
        this.keepSmokeTimer += dt;
        if (this.keepSmokeTimer > 0.16) {
          this.keepSmokeTimer = 0;
          this.spawnSmoke((Math.random() - 0.5) * 1.8, 48 * KEEP_SCALE + Math.random() * 3, 0.5 * KEEP_SCALE + (Math.random() - 0.5) * 1.8, 1, {
            size: 3.0, sizeEnd: 12, life: 4.2, alpha: 0.22, vy: 2.2, vx: 0.8, speed: 0.5,
          });
        }
        continue;
      }
      // flames: spawn fire particles
      if (Math.random() < dt * 1.8) {
        this.addParticles.spawn({
          x: f.x + (Math.random() - 0.5) * 1.6, y: f.y + 0.8, z: f.z + (Math.random() - 0.5) * 1.6,
          vx: (Math.random() - 0.5) * 1.5, vy: 2.4 + Math.random() * 2.6, vz: (Math.random() - 0.5) * 1.5,
          drag: 0.99, gravity: -0.5, life: 1.0 + Math.random() * 1.2, maxLife: 2.2, size: 0.34, sizeEnd: 0.08,
          r: 1.0, g: 0.5 + Math.random() * 0.3, b: 0.12, a: 0.85, keyedFade: true,
        });
      }
      const smokeRate = f.kind === 'bonfire' ? 2.2 : 0.55;
      if (Math.random() < dt * smokeRate) {
        const ssize = f.kind === 'bonfire' ? 2.6 : 1.4;
        this.spawnSmoke(f.x + (Math.random() - 0.5) * 1.0, f.y + 1.4, f.z + (Math.random() - 0.5) * 1.0, 1, {
          size: ssize, sizeEnd: f.kind === 'bonfire' ? 11 : 6, life: 2.8 + Math.random() * 1.6, alpha: 0.18, vy: 1.8, vx: 0.5, speed: 0.6,
        });
      }
    }
    // bloater toxic miasma
    for (const e of (this.state?.enemies || [])) {
      if (e.kind === 3 && Math.random() < dt * 2.6) {
        this.spawnSmoke(wx(e.x) + (Math.random() - 0.5) * 1.4, 3.2, wz(e.y) + (Math.random() - 0.5) * 1.4, 1, {
          color: [0.34, 0.44, 0.22], size: 2.0, sizeEnd: 6.5, life: 1.8 + Math.random() * 1.2, alpha: 0.22, vy: 1.2, speed: 0.7,
        });
      }
    }
    // ambient ash motes
    if (Math.random() < dt * 14) {
      const X = (Math.random() - 0.5) * 300, Z = (Math.random() - 0.5) * 170;
      this.addParticles.spawn({
        x: X, y: 8 + Math.random() * 16, z: Z, vx: 0.6 + Math.random() * 0.9, vy: 0.25 + Math.random() * 0.5, vz: 0.2 + Math.random() * 0.5,
        life: 4.5 + Math.random() * 3.2, maxLife: 8, size: 0.26, sizeEnd: 0.14, r: 0.5, g: 0.45, b: 0.38, a: 0.55, drag: 0.999,
      });
    }
    // fireflies around the forest
    if (Math.random() < dt * 6) {
      const a = Math.random() * Math.PI * 2, r = 55 + Math.random() * 95;
      const X = Math.cos(a) * r, Z = Math.sin(a) * r * 0.55;
      if (Math.hypot(X, Z) > 58) {
        this.addParticles.spawn({
          x: X, y: 2.5 + Math.random() * 5, z: Z, vx: (Math.random() - 0.5) * 1.0, vy: (Math.random() - 0.5) * 0.5, vz: (Math.random() - 0.5) * 1.0,
          life: 1.7 + Math.random() * 1.5, maxLife: 3.2, size: 0.42, sizeEnd: 0.15, r: 0.55, g: 0.95, b: 0.55, a: 0.65, drag: 0.995,
        });
      }
    }
  }

  update(dt, simDt, time, state) {
    this.time = time;
    this.state = state;
    this.shake = Math.max(0, this.shake - dt * (1.8 + this.shake * 3.2));
    // fire flicker
    for (const fl of this.fireLights) {
      const s = 0.82 + 0.13 * Math.sin(time * 8.3 + fl.phase) + 0.05 * Math.sin(time * 23.1 + fl.phase * 1.7);
      fl.light.intensity = fl.base * s;
    }
    // flash lights
    for (const fl of this.flashLights) {
      if (fl.life > 0) {
        fl.life -= dt;
        const k = Math.max(0, fl.life / fl.maxLife);
        fl.light.intensity = fl.peak * k * k;
      } else fl.light.intensity = 0;
    }
    // update selection rings
    this.updateSelection(state, time);
    // particles
    this.updateAmbient(time, dt);
    this.addParticles.update(dt);
    this.smokeParticles.update(dt);
    this.rings.update(dt);
    this.decals.update(dt);
    // bolts
    for (let i = this.boltItems.length - 1; i >= 0; i--) {
      const b = this.boltItems[i];
      b.age += dt;
      const k = 1 - b.age / b.life;
      if (k <= 0) {
        this.scene.remove(b.grp);
        for (const m of b.mats) m.dispose();
        b.grp.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
        this.boltItems.splice(i, 1);
      } else {
        b.mats[0].opacity = 0.95 * k;
        b.mats[1].opacity = 0.55 * k;
      }
    }
    // smooth zoom, pan + camera shake
    this.zoom += (this.zoomTarget - this.zoom) * Math.min(1, dt * 11);
    this.pan.x += (this.panTarget.x - this.pan.x) * Math.min(1, dt * 12);
    this.pan.y += (this.panTarget.y - this.pan.y) * Math.min(1, dt * 12);
    this.clampPan();
    this.applyCamera(this.shake * 1.1);
    // Keep atmospheric haze constant on screen: camera distance scales with zoom, so density
    // scales inversely or zooming out darkens the whole valley into the fog colour.
    if (this.scene.fog) this.scene.fog.density = (0.0025 / MAP_SCALE) / Math.max(0.34, this.zoom);
    if (this.flameMat) this.flameMat.uniforms.uTime.value = time;
  }

  updateSelection(state, time) {
    // hover / select pad rings
    const showRing = (ring, pad, colorHex, opacity) => {
      if (pad < 0 || !state) { ring.visible = false; return; }
      const p = PADS[pad];
      ring.visible = true;
      ring.position.set(wx(p.x), 0.12, wz(p.y));
      ring.scale.setScalar(5.6);
      ring.material.color.setHex(colorHex);
      ring.material.opacity = opacity * (0.82 + 0.18 * Math.sin(time * 4));
    };
    const hoverEmpty = this.hoverPad >= 0 && state && state.towers[this.hoverPad].kind < 0;
    const hoverColor = hoverEmpty && this.buildKind >= 0 ? 0xffd27a : 0xbfd0ff;
    showRing(this.hoverRing, this.hoverPad, hoverColor, 0.55);
    showRing(this.selectRing, this.selectedPad, 0xffd98a, 0.62);
    // range ring
    let rangeInfo = null;
    if (hoverEmpty && this.buildKind >= 0) rangeInfo = { pad: this.hoverPad, kind: this.buildKind, level: 1 };
    else if (this.selectedPad >= 0 && state && state.towers[this.selectedPad].kind >= 0) {
      const tw = state.towers[this.selectedPad];
      rangeInfo = { pad: this.selectedPad, kind: tw.kind, level: tw.level };
    }
    if (rangeInfo) {
      const pad = PADS[rangeInfo.pad];
      const rangeSim = [0, 155, 170, 132, 148][rangeInfo.kind + 1] || 150;
      // approximate with same towerStats formula
      const lv = rangeInfo.level;
      const base = [155, 170, 132, 148][rangeInfo.kind];
      const per = [0.08, 0.10, 0.08, 0.10][rangeInfo.kind];
      const rWorld = base * (1 + per * (lv - 1)) * S;
      this.rangeRing.visible = true;
      this.rangeRing.position.set(wx(pad.x), 0.13, wz(pad.y));
      this.rangeRing.scale.setScalar(rWorld);
      this.rangeRing.material.opacity = 0.34 + 0.08 * Math.sin(time * 2.6);
      this.rangeRing.material.color.setHex([0xe7c37a, 0xff8a4a, 0x7ad8f2, 0xaab6ff][rangeInfo.kind]);
      this.insetRing.visible = true;
      this.insetRing.position.copy(this.rangeRing.position);
      this.insetRing.scale.setScalar(rWorld * 0.985);
      this.insetRing.material.opacity = 0.08;
      this.insetRing.material.color.copy(this.rangeRing.material.color);
    } else {
      this.rangeRing.visible = false;
      this.insetRing.visible = false;
    }
  }

  regenMountains(seed) {
    if (this.mountains) {
      this.scene.remove(this.mountains);
      this.mountains.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
      this.mountains = null;
    }
    this.mountains = buildMountains(this.mats, seed);
    // warm lantern glow spilling out of the cave mouths
    for (const cave of CAVES) {
      const rot = cave.rot || 0;
      const l = new THREE.PointLight(0xffa24a, 360, 44, 1.8);
      l.position.set(cave.x + Math.sin(rot) * 3.4, 5.6, cave.z + Math.cos(rot) * 3.4);
      this.mountains.add(l);
    }
    this.scene.add(this.mountains);
  }

  clearFx() {
    this.addParticles.parts.length = 0;
    this.smokeParticles.parts.length = 0;
    for (const it of this.rings.items) { it.mesh.visible = false; this.rings.free.push(it.mesh); }
    this.rings.items.length = 0;
    for (const b of this.boltItems) { this.scene.remove(b.grp); for (const m of b.mats) m.dispose(); }
    this.boltItems.length = 0;
    for (const fl of this.flashLights) { fl.life = 0; fl.light.intensity = 0; }
    this.shake = 0;
  }

  render() {
    if (this.gradePass) this.gradePass.uniforms.uTime.value = this.time;
    this.composer.render();
  }
}
