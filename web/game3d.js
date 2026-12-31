// Zombie Gate — browser shell for the Three.js 3D world. Blood wasm remains the simulation core.
import { WORLD_W, WORLD_H, PADS, TOWERS, towerStats, WAVES, GATE_MAX_HP, GATE_POS } from './config.js?v=6';
import { World3D, loadAssets, wx, wz, S } from './world3d.js?v=11';
import { Audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl');
const overlay = $('overlay');
const octx = overlay.getContext('2d');
const audio = new Audio();
let world = null;

const SNAP_BYTES = 65536;
let ex = null, memory = null, handle = null, snapPtr = 0;
let state = null;
let gameSeed = 1;
let started = false, paused = false, helpOpen = false, muted = false, ended = false;
let speed = 1;
let simAcc = 0;
let realTime = 0, lastTs = 0;
let endTimer = -1, endResult = 0;
let buildKind = -1, selectedPad = -1, hoverPad = -1, selectedPersonId = -1;
let mouse = { x: -999, y: -999, sx: 0, sy: 0, inside: false };
let tipKind = null;
let dmgPulse = 0;
let panelKey = '';
let waveCleared = false;
let texts = [];
let nextFxSeed = 1;
let civTurnToastAt = -10;
let lastScreamAt = -10;
let lastWallSfxAt = 0;
let lastWallNumAt = 0;
let lastCullToastAt = 0;
const PROGRESS_KEY = 'zombie-gate:progress';
let replayPtr = 0;
let saveElapsed = 0;
let resumedSave = false;
const heldKeys = new Set();
let dragPan = null;
let touchPan = null;

const EV = {
  SHOT: 1, HIT: 2, DIE: 3, EXPLOSION: 4, GATE_HIT: 5, WAVE_START: 6, WAVE_CLEAR: 7,
  BUILD: 8, UPGRADE: 9, SELL: 10, LIGHTNING: 11, SPLIT: 12, VICTORY: 13, DEFEAT: 14,
  FROST_BURST: 15, BOSS_ENTER: 16, INFECT: 17, TURN: 18, PANIC: 19, SWING: 20,
  WALL_BREAK: 21, WALL_HIT: 22, VILLAGER_CULLED: 23, VILLAGER_RESISTED: 24,
};
const TOWER_HEX = ['#e7b65a', '#f07a3a', '#7ad8f2', '#aab6ff'];

// Mirrors packages/civilians/src/types/{civilian_role,weapon,experience,activity}.blood.
const PERSON_ROLES = [
  { title: 'Villager', tag: 'Camper' },
  { title: 'Lookout', tag: 'Camp watch' },
  { title: 'Sleeper', tag: 'Camp sleeper' },
  { title: 'Castle Guard', tag: 'Courtyard guard' },
];
const PERSON_WEAPONS = [
  { name: 'Unarmed', damage: 0, reach: 0, cooldown: 1.0 },
  { name: 'Club', damage: 12, reach: 25, cooldown: 1.0 },
  { name: 'Staff', damage: 16, reach: 30, cooldown: 1.2 },
  { name: 'Spear', damage: 22, reach: 34, cooldown: 1.35 },
];
function personLevel(xp) {
  return Math.max(1, Math.min(8, 1 + Math.floor(xp / 60)));
}
function personConditionText(c) {
  if (c.state === 2) return `Infected · ${Math.max(0, c.countdownRemaining).toFixed(1)}s`;
  if (c.state === 6) return `Dead body · rises in ${Math.max(0, c.countdownRemaining).toFixed(1)}s`;
  if (c.state === 1) return 'Panicked';
  if (c.state === 3) return 'Huddled';
  if (c.state === 4) return 'Returning';
  if (c.state === 5) return 'Fighting';
  if (c.state === 7) return 'Strolling / chores';
  if (c.pose === 2) return 'Sleeping';
  if (c.role === 1) return 'On watch';
  return 'At ease';
}

// ── Icons & shop ──────────────────────────────────────────────────────────────────────────────
function towerIcon(kind) {
  const c = TOWER_HEX[kind];
  if (kind === 0) {
    return `<svg class="card-icon" viewBox="0 0 32 32" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 26V13l9-7 9 7v13"/><path d="M4 26h24M11 26v-6h10v6"/><path d="M16 10v7M12 13l4-3 4 3" stroke="${c}"/><circle cx="16" cy="7" r="1.4" fill="${c}"/></svg>`;
  }
  if (kind === 1) {
    return `<svg class="card-icon" viewBox="0 0 32 32" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22h22l-2 4H7z"/><circle cx="10" cy="23" r="3.2" fill="#1a1d24"/><path d="M13 21l11-8 3 2-10 9z"/><path d="M24 13l3 1.5" stroke-width="2.4"/><path d="M23 9c1.5-2 3-1.5 3-1.5M26 7.5l1-2" stroke="${c}"/><circle cx="24.5" cy="7" r="1.2" fill="${c}" stroke="none"/></svg>`;
  }
  if (kind === 2) {
    return `<svg class="card-icon" viewBox="0 0 32 32" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round"><path d="M16 3l7 10-4 15h-6l-4-15z" fill="rgba(122,216,242,0.18)"/><path d="M16 3l-1 25M9 13l7 5 7-5"/><path d="M5 28h22" stroke-width="2"/><path d="M24 5l1.5 3 3 1.5-3 1.5L24 14l-1.5-3-3-1.5 3-1.5z" fill="${c}" stroke="none"/></svg>`;
  }
  return `<svg class="card-icon" viewBox="0 0 32 32" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3l-7 12h5l-3 12 10-15h-5l4-9z" fill="rgba(170,182,255,0.22)"/><ellipse cx="16" cy="25" rx="8" ry="3.2"/><path d="M10 27v2M22 27v2"/><circle cx="16" cy="10" r="1.5" fill="${c}" stroke="none"/></svg>`;
}

function buildShop() {
  const wrap = $('shopCards');
  wrap.innerHTML = TOWERS.map((tw) => `
    <button class="shop-card" data-kind="${tw.id}">
      <span class="card-stripe" style="background:${TOWER_HEX[tw.id]}"></span>
      ${towerIcon(tw.id)}
      <span class="card-key">${tw.id + 1}</span>
      <span class="card-name">${tw.name}</span>
      <span class="card-tag">${tw.tag}</span>
      <span class="card-cost">${tw.cost}</span>
    </button>`).join('');
  wrap.querySelectorAll('.shop-card').forEach((el) => {
    const kind = Number(el.dataset.kind);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.init();
      buildKind = buildKind === kind ? -1 : kind;
      audio.play('click');
      if (world) world.buildKind = buildKind;
    });
    el.addEventListener('mouseenter', () => { tipKind = kind; });
    el.addEventListener('mouseleave', () => { if (tipKind === kind) tipKind = null; });
  });
}

function resize() {
  if (world) world.resize(window.innerWidth, window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  overlay.width = Math.round(window.innerWidth * dpr);
  overlay.height = Math.round(window.innerHeight * dpr);
}

function toWorld(clientX, clientY) {
  if (!world) return { x: -999, y: -999 };
  const w = world.pickGround(clientX, clientY);
  return w || { x: -999, y: -999 };
}

function findPad(wx_, wy_) {
  let best = -1, bd = 40 * 40;
  for (let i = 0; i < PADS.length; i++) {
    const p = PADS[i];
    const dx = p.x - wx_, dy = (p.y - wy_) * 1.25;
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// ── Wasm / snapshot ───────────────────────────────────────────────────────────────────────────
async function initWasm() {
  const bytes = await fetch('zombie_gate.wasm?v=32').then((r) => r.arrayBuffer());
  const { instance } = await WebAssembly.instantiate(bytes, {});
  ex = instance.exports;
  memory = ex.memory;
  if (typeof ex.__wasm_call_ctors === 'function') ex.__wasm_call_ctors();
  snapPtr = ex.blood_alloc(SNAP_BYTES, 16) >>> 0;
  replayPtr = ex.blood_alloc(65536, 16) >>> 0;
  gameSeed = (Math.random() * 1e9) >>> 0;
  handle = ex.new_game(gameSeed);
  // Resume saved progress: the saved replay is the seed + the player commands that happened.
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) {
      const bin = atob(raw);
      if (bin.length > 28 && bin.length <= 65536) {
        const dst = new Uint8Array(memory.buffer, replayPtr, bin.length);
        for (let i = 0; i < bin.length; i++) dst[i] = bin.charCodeAt(i);
        const restored = ex.load_progress(replayPtr, bin.length);
        if (restored && restored !== 0n) {
          ex.dispose_game(handle);
          handle = restored;
          resumedSave = true;
        }
      }
    }
  } catch (e) { /* storage unavailable: start fresh */ }
}

function saveProgress() {
  if (!ex || !handle || !started || ended) return;
  try {
    const n = ex.save_progress(handle, replayPtr, 65536);
    if (n <= 0) return;
    const view = new Uint8Array(memory.buffer, replayPtr, n);
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(view[i]);
    localStorage.setItem(PROGRESS_KEY, btoa(s));
  } catch (e) { /* ignore quota / privacy errors */ }
}

function clearSavedProgress() {
  try { localStorage.removeItem(PROGRESS_KEY); } catch (e) { /* ignore */ }
  resumedSave = false;
}

function readSnapshot() {
  const n = ex.capture_snapshot(handle, snapPtr, SNAP_BYTES);
  if (n <= 0) return null;
  const u = new Uint32Array(memory.buffer, snapPtr, n >>> 2);
  const header = {
    magic: u[0], version: u[1], seq: u[2], timeMs: u[3], phase: u[4], wave: u[5],
    gold: u[6], gateHp: u[7], gateMax: u[8], kills: u[9], score: u[10],
    aliveCount: u[11], spawnRemaining: u[12], waveTotal: u[13], evCount: u[14],
    projCount: u[15], padCount: u[16], bossSpawned: u[18], civCount: u[19], wallCount: u[20],
  };
  let o = 21;
  const towers = [];
  for (let i = 0; i < 12; i++) {
    towers.push({
      kind: u[o] - 1, level: u[o + 1], angle: (u[o + 2] / 65536) * Math.PI * 2,
      recoil: u[o + 3] / 1000, cd: u[o + 4] / 1000, invested: u[o + 5],
    });
    o += 6;
  }
  const events = [];
  for (let i = 0; i < header.evCount; i++) {
    events.push({
      kind: u[o], a: u[o + 1], b: u[o + 2], c: u[o + 3],
      x: u[o + 4] / 32 - 1024, y: u[o + 5] / 32 - 1024,
      z: u[o + 6] / 32 - 1024, w: u[o + 7] / 32 - 1024,
    });
    o += 8;
  }
  const enemies = [];
  for (let i = 0; i < header.aliveCount; i++) {
    enemies.push({
      id: u[o], kind: u[o + 1], flags: u[o + 2],
      x: u[o + 3] / 32 - 1024, y: u[o + 4] / 32 - 1024,
      health: u[o + 5] / 16, maxHealth: u[o + 6] / 16,
      angle: (u[o + 7] / 65536) * Math.PI * 2, distanceWalked: u[o + 8] / 32,
      slowRemainingMs: u[o + 9], flashRemainingMs: u[o + 10], rewardGold: u[o + 11], keepDamage: u[o + 12],
      gait: u[o + 13], variant: u[o + 14],
    });
    o += 16;
  }
  const projectiles = [];
  for (let i = 0; i < header.projCount; i++) {
    projectiles.push({
      id: u[o], kind: u[o + 1], srcPad: u[o + 2],
      x: u[o + 3] / 32 - 1024, y: u[o + 4] / 32 - 1024, z: u[o + 5] / 32,
      tx: u[o + 6] / 32 - 1024, ty: u[o + 7] / 32 - 1024,
      t: u[o + 8] / 1000, aoe: u[o + 9] / 32, flags: u[o + 10],
    });
    o += 12;
  }
  const civilians = [];
  for (let i = 0; i < header.civCount; i++) {
    const packed = u[o + 1];
    civilians.push({
      id: u[o], variant: packed & 7, state: (packed >> 3) & 7, role: (packed >> 6) & 3, pose: (packed >> 8) & 3, weapon: (packed >> 10) & 3, miedoso: (packed >> 12) & 1, willCullInfected: (packed >> 13) & 1, level: (packed >> 14) & 15,
      x: u[o + 2] / 32 - 1024, y: u[o + 3] / 32 - 1024,
      angle: (u[o + 4] / 65536) * Math.PI * 2,
      distanceWalked: u[o + 5] / 32,
      countdownRemaining: u[o + 6] / 1000, countdownDuration: u[o + 7] / 1000,
      xp: u[o + 8],
    });
    o += 10;
  }
  const walls = [];
  for (let i = 0; i < header.wallCount; i++) {
    const packed = u[o];
    walls.push({ kind: packed & 3, state: (packed >> 2) & 7, healthFraction: u[o + 1] / 1000 });
    o += 3;
  }
  return { header, towers, events, enemies, projectiles, civilians, walls };
}

// ── Commands ──────────────────────────────────────────────────────────────────────────────────
function cmdPlace(pad, kind) {
  const rc = ex.build_tower(handle, pad, kind);
  if (rc === 0) { saveProgress(); return true; }
  const msgs = { [-1]: 'Invalid pad', [-3]: 'That pad is occupied', [-4]: 'Not enough gold', [-6]: 'The gate has fallen' };
  toast(msgs[rc] || 'Cannot build there');
  audio.play('error');
  return false;
}
function cmdUpgrade(pad) {
  const rc = ex.upgrade_tower(handle, pad);
  if (rc === 0) { saveProgress(); return true; }
  const msgs = { [-2]: 'No tower here', [-4]: 'Not enough gold', [-5]: 'Already max level', [-6]: 'The gate has fallen' };
  toast(msgs[rc] || 'Cannot upgrade');
  audio.play('error');
  return false;
}
function cmdSell(pad) {
  const rc = ex.sell_tower(handle, pad);
  if (rc === 0) { saveProgress(); return true; }
  toast('No tower to sell');
  audio.play('error');
  return false;
}
function cmdStartWave() {
  if (!started || ended || paused || helpOpen || !state) return;
  if (state.header.phase !== 0 || state.header.wave >= WAVES) return;
  if (ex.start_wave(handle) === 0) { waveCleared = false; saveProgress(); }
  else audio.play('error');
}

// ── Floating text / announcements ──────────────────────────────────────────────────────────────
let announceTimer = 0, toastTimer = 0;
function announce(title, sub, danger = false, dur = 2.2) {
  const el = $('announce');
  $('announceTitle').textContent = title;
  $('announceTitle').className = danger ? 'danger' : '';
  $('announceSub').textContent = sub || '';
  el.classList.remove('hidden', 'out');
  el.style.animation = 'none';
  el.querySelectorAll('div').forEach((d) => { d.style.animation = 'none'; });
  void el.offsetWidth;
  el.style.animation = '';
  el.querySelectorAll('div').forEach((d) => { d.style.animation = ''; });
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.classList.add('hidden'), 360);
  }, dur * 1000);
}
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 1500);
}
function fxRand() {
  nextFxSeed = (nextFxSeed * 16807) % 2147483647;
  return (nextFxSeed & 0xffff) / 65536;
}
function addText(simX, simY, height, text, color, size = 13, life = 0.85) {
  if (texts.length > 70) texts.splice(0, 8);
  texts.push({
    x: simX, y: simY, h: height, text, color, size, life, maxLife: life,
    dx: (fxRand() - 0.5) * 16, rise: 10 + fxRand() * 8,
  });
}

// ── Events ────────────────────────────────────────────────────────────────────────────────────
function processEvents(events) {
  for (const ev of events) handleEvent(ev);
}

function handleEvent(ev) {
  if (!world) return;
  switch (ev.kind) {
    case EV.SHOT: {
      const pkind = ev.b;
      audio.play(pkind === 0 ? 'arrow' : pkind === 1 ? 'cannon' : pkind === 2 ? 'frost' : 'tesla');
      world.eventShot(ev);
      break;
    }
    case EV.HIT: {
      const src = ev.a, dmg = ev.b, ekind = ev.c;
      world.eventHit(ev);
      if (src !== 1 && src !== 4) audio.play('hit');
      if (dmg > 0 && (src >= 1 || fxRand() < 0.24)) {
        const big = dmg >= 35;
        addText(ev.x, ev.y, ekind === 2 ? 6.9 : ekind === 4 ? 7.6 : ekind === 7 ? 6.2 : 4.6, String(dmg),
          src === 2 ? '#aee8ff' : src === 3 ? '#c9d4ff' : src === 1 ? '#ffbf7a' : '#f2e6c8',
          big ? 13 : 10.5, big ? 0.95 : 0.7);
      }
      break;
    }
    case EV.SWING: {
      world.civilianSwing(ev.a);
      if (fxRand() < 0.85) audio.play('whack');
      break;
    }
    case EV.WALL_HIT: {
      world.eventWallHit(ev);
      if (realTime - lastWallSfxAt > 0.07) {
        lastWallSfxAt = realTime;
        audio.play(ev.c === 0 ? 'thud' : 'stoneHit');
      }
      if (realTime - lastWallNumAt > 0.16) {
        lastWallNumAt = realTime;
        addText(ev.x, ev.y, 12.6, '-' + Math.round(ev.b / 10), ev.c === 0 ? '#ffd9a0' : '#dfe6f5', 12.5, 0.8);
      }
      break;
    }
    case EV.VILLAGER_RESISTED: {
      audio.play('hit');
      addText(ev.x, ev.y, 6.9, 'RESISTED!', '#b8e8a8', 11.5, 1.0);
      break;
    }
    case EV.VILLAGER_CULLED: {
      audio.play('hit');
      addText(ev.x, ev.y, 6.9, 'CULLED', '#ffb066', 11.5, 1.0);
      if (realTime - lastCullToastAt > 2.5) {
        lastCullToastAt = realTime;
        toast('A suspected villager was put down');
      }
      break;
    }
    case EV.WALL_BREAK: {
      world.eventWallBreak(ev);
      audio.play('crash');
      dmgPulse = Math.min(1.4, dmgPulse + 0.7);
      toast(ev.b === 0 ? 'A gate has been smashed open!' : 'The wall has been breached!');
      break;
    }
    case EV.PANIC: {
      audio.play('scream');
      if (realTime - lastScreamAt > 0.32) {
        lastScreamAt = realTime;
        const phrase = ['AAAH!', 'HELP!', 'RUN!', 'NO!', 'GET AWAY!'][Math.floor(fxRand() * 5)];
        addText(ev.x, ev.y, 7.4, phrase, '#ffe3a8', 11.5, 0.95);
      }
      break;
    }
    case EV.INFECT: {
      world.eventInfect(ev);
      audio.play('hit');
      addText(ev.x, ev.y, 6.9, 'BITTEN', '#ff8a6a', 10.5, 0.95);
      break;
    }
    case EV.TURN: {
      world.eventTurn(ev);
      audio.play('die');
      addText(ev.x, ev.y, 7.1, 'TURNED', '#ffb066', 13, 1.25);
      if (realTime - civTurnToastAt > 2.4) {
        civTurnToastAt = realTime;
        toast('A villager has turned!');
      }
      break;
    }
    case EV.DIE: {
      const kind = ev.a, reward = ev.b;
      world.eventDie(ev);
      if (kind === 4) { audio.play('boss'); toast('Gatebreaker has fallen!'); }
      else audio.play(kind === 3 ? 'splat' : 'die');
      addText(ev.x, ev.y, kind === 4 ? 8.1 : (kind === 2 || kind === 7) ? 6.2 : 5.9, '+' + reward, '#ffd77a', kind === 4 ? 16 : 11, kind === 4 ? 1.5 : 0.9);
      break;
    }
    case EV.EXPLOSION: {
      world.eventExplosion(ev);
      audio.play('explosion');
      break;
    }
    case EV.GATE_HIT: {
      const dmg = ev.b;
      world.eventGateHit(ev);
      dmgPulse = Math.min(1.4, dmgPulse + 0.55 + dmg * 0.004);
      const hx = ev.z !== undefined ? ev.z : GATE_POS.x, hy = ev.w !== undefined ? ev.w : GATE_POS.y;
      addText(hx, hy, 8.5, '-' + dmg, '#ff7b6a', 17, 1.1);
      audio.play('gate');
      break;
    }
    case EV.WAVE_START: {
      const w = ev.a;
      waveCleared = false;
      const subs = {
        1: 'The graveyard stirs', 2: 'Runners in the mist', 3: 'Sprinters on the wind',
        4: 'The villagers are turning', 5: 'Brutes and fallen guards', 6: 'The horde grows',
        7: 'No quarter', 8: 'They are everywhere', 9: 'One last breath', 10: 'The Gatebreaker comes',
      };
      announce('WAVE ' + w, subs[w] || 'They are coming', w >= 10 || w === 5, 2.1);
      audio.play('wave');
      break;
    }
    case EV.WAVE_CLEAR: {
      waveCleared = true;
      announce('WAVE CLEARED', '+' + ev.b + ' gold', false, 1.75);
      audio.play('clear');
      break;
    }
    case EV.BUILD: {
      const pad = ev.a, kind = ev.b;
      world.syncTowersNow = true;
      world.eventBuild(pad, kind);
      audio.play('build');
      break;
    }
    case EV.UPGRADE: {
      world.eventUpgrade(ev.a);
      audio.play('upgrade');
      break;
    }
    case EV.SELL: {
      world.eventSell(ev.a);
      audio.play('sell');
      break;
    }
    case EV.LIGHTNING: {
      world.eventLightning(ev);
      audio.play('tesla');
      break;
    }
    case EV.SPLIT: {
      const X = wx(ev.x), Z = wz(ev.y);
      world.spawnBurst(X, 2.1, Z, 8, { color: [0.45, 0.62, 0.25], speed: 3.6, life: 0.4, size: 0.65, gravity: -7 });
      break;
    }
    case EV.FROST_BURST: {
      world.eventFrostBurst(ev);
      break;
    }
    case EV.BOSS_ENTER: {
      announce('GATEBREAKER', 'The walls tremble', true, 2.7);
      audio.play('boss');
      world.eventBossEnter();
      break;
    }
    case EV.VICTORY: {
      if (!ended) {
        ended = true; endResult = 1; endTimer = 1.5;
        audio.play('victory');
      }
      break;
    }
    case EV.DEFEAT: {
      if (!ended) {
        ended = true; endResult = 2; endTimer = 1.5;
        audio.play('defeat');
        world.eventDefeat();
      }
      break;
    }
  }
}

// ── Reset / flow ──────────────────────────────────────────────────────────────────────────────
function clearEffects() {
  texts = [];
  dmgPulse = 0; simAcc = 0; waveCleared = false;
  panelKey = '';
}
function resetGame() {
  clearSavedProgress();
  const seed = (Math.random() * 1e9) >>> 0;
  gameSeed = seed;
  ex.restart_game(handle, seed);
  clearEffects();
  if (world) {
    world.clearFx();
    world.regenMountains(seed);
  }
  buildKind = -1; selectedPad = -1; hoverPad = -1; selectedPersonId = -1;
  paused = false; speed = 1; ended = false; endTimer = -1; endResult = 0; helpOpen = false;
  updateSpeedButton(); updatePauseButton();
  $('endScreen').classList.add('hidden');
  $('helpModal').classList.add('hidden');
  $('bossBar').classList.add('hidden');
  state = readSnapshot();
  processEvents(state.events);
  announce('DEFEND THE CASTLE', 'The dead close in from every side', false, 2.3);
}
function startGame() {
  audio.init();
  started = true;
  document.body.classList.add('playing');
  $('titleScreen').classList.add('hidden');
  $('loading').classList.add('hidden');
  if (resumedSave) {
    // The wasm handle was already rebuilt from the saved seed + command log during init.
    resumedSave = false;
    clearEffects();
    if (world) world.clearFx();
    buildKind = -1; selectedPad = -1; hoverPad = -1; selectedPersonId = -1;
    paused = false; speed = 1; ended = false; endTimer = -1; endResult = 0; helpOpen = false;
    updateSpeedButton(); updatePauseButton();
    $('endScreen').classList.add('hidden');
    $('helpModal').classList.add('hidden');
    $('bossBar').classList.add('hidden');
    state = readSnapshot();
    announce('WELCOME BACK', 'The night resumes where you left it', false, 1.9);
  } else {
    resetGame();
  }
  updateDOM();
}
function endGameScreen() {
  const victory = endResult === 1;
  const scr = $('endScreen');
  scr.classList.remove('hidden');
  scr.querySelector('.end-inner').classList.toggle('defeat', !victory);
  $('endKicker').textContent = victory ? 'DAWN BREAKS OVER THE WALL' : 'THE NIGHT CLAIMS THE CASTLE';
  $('endTitle').textContent = victory ? 'GATE CLEARED' : 'THE CASTLE FALLS';
  $('endText').textContent = victory
    ? 'Ten waves broke upon the walls and the keep still stands. The valley is quiet — for now.'
    : 'The dead poured over the broken walls. Rebuild the towers, sharpen the defences, and try again.';
  const st = state ? state.header : { wave: 0, kills: 0, score: 0 };
  $('endWaves').textContent = victory ? String(WAVES) : String(Math.max(0, st.wave - 1));
  $('endKills').textContent = String(st.kills);
  $('endScore').textContent = String(st.score);
}

// ── Input ─────────────────────────────────────────────────────────────────────────────────────
function findPersonAt(clientX, clientY) {
  if (!state || !world) return null;
  let best = null, bestDist = Infinity;
  for (const c of state.civilians || []) {
    const prone = c.state === 6 || c.pose === 2;
    const foot = world.project(c.x, c.y, 0.2);
    const head = world.project(c.x, c.y, prone ? 2.6 : 6.6);
    if (!foot.visible || !head.visible) continue;
    const top = Math.min(foot.y, head.y) - 8;
    const bottom = Math.max(foot.y, head.y) + 8;
    const cx = (foot.x + head.x) / 2;
    const halfWidth = prone ? 28 : 18;
    if (clientX < cx - halfWidth || clientX > cx + halfWidth || clientY < top || clientY > bottom) continue;
    const dist = Math.abs(clientX - cx) + Math.abs(clientY - (top + bottom) / 2) * 0.35;
    if (dist < bestDist) { bestDist = dist; best = c; }
  }
  return best;
}
function onMouseMove(e) {
  mouse.sx = e.clientX; mouse.sy = e.clientY; mouse.inside = true;
  const w = toWorld(e.clientX, e.clientY);
  mouse.x = w.x; mouse.y = w.y;
  if (!started) { hoverPad = -1; return; }
  hoverPad = findPad(w.x, w.y);
}
function onClick(e) {
  if (!started || helpOpen) return;
  audio.init();
  if (buildKind < 0) {
    const person = findPersonAt(e.clientX, e.clientY);
    if (person) {
      selectedPersonId = person.id;
      selectedPad = -1;
      panelKey = '';
      audio.play('click');
      return;
    }
  }
  const w = toWorld(e.clientX, e.clientY);
  const pad = findPad(w.x, w.y);
  if (pad < 0) { selectedPad = -1; selectedPersonId = -1; buildKind = -1; return; }
  const tw = state ? state.towers[pad] : null;
  if (!tw) return;
  selectedPersonId = -1;
  if (buildKind >= 0 && tw.kind < 0) {
    cmdPlace(pad, buildKind);
    selectedPad = pad;
    return;
  }
  if (tw.kind >= 0) {
    if (buildKind >= 0) buildKind = -1;
    selectedPad = pad;
    audio.play('click');
  } else {
    selectedPad = pad;
    buildKind = -1;
    audio.play('click');
  }
}
function onKey(e) {
  const k = e.key;
  if (k.startsWith('Arrow')) e.preventDefault();
  if (k === 'Escape') {
    if (helpOpen) { toggleHelp(false); return; }
    if (buildKind >= 0) { buildKind = -1; return; }
    selectedPad = -1;
    selectedPersonId = -1;
    return;
  }
  if (!started) return;
  if (k >= '1' && k <= '4') {
    const kind = Number(k) - 1;
    buildKind = buildKind === kind ? -1 : kind;
    audio.init(); audio.play('click');
    return;
  }
  if (k === ' ' || k === 'Spacebar') { e.preventDefault(); cmdStartWave(); return; }
  if (k === 'p' || k === 'P') { togglePause(); return; }
  if (k === 'f' || k === 'F') { cycleSpeed(); return; }
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (k === '+' || k === '=') { if (world) world.setZoomDelta(-0.2); return; }
  if (k === '-' || k === '_') { if (world) world.setZoomDelta(0.2); return; }
  if (k === '0') { if (world) world.resetZoom(); return; }
  if (k === 'u' || k === 'U') { if (selectedPad >= 0 && state.towers[selectedPad].kind >= 0) cmdUpgrade(selectedPad); return; }
  if (k === 'x' || k === 'X' || k === 's' || k === 'S') { if (selectedPad >= 0 && state.towers[selectedPad].kind >= 0) cmdSell(selectedPad); return; }
  if (k === 'r' || k === 'R') { if (started) resetGame(); return; }
  if (k === '?' || k === 'h' || k === 'H') { toggleHelp(!helpOpen); return; }
}
function togglePause() {
  if (!started || ended) return;
  paused = !paused;
  updatePauseButton();
}
function updatePauseButton() {
  const b = $('btnPause');
  b.textContent = paused ? '▶' : '❚❚';
  b.classList.toggle('active', paused);
}
function cycleSpeed() {
  speed = speed === 1 ? 2 : speed === 2 ? 3 : 1;
  updateSpeedButton();
  audio.play('click');
}
function updateSpeedButton() {
  const b = $('btnSpeed');
  b.textContent = speed + '×';
  b.classList.toggle('active', speed > 1);
}
function toggleMute() {
  muted = !muted;
  audio.init();
  audio.setEnabled(!muted);
  $('btnMute').textContent = muted ? '✕' : '♪';
  $('btnMute').classList.toggle('active', muted);
}
function toggleHelp(show) {
  helpOpen = show;
  $('helpModal').classList.toggle('hidden', !show);
}

// ── Overlay canvas (health bars, floating text, damage vignette, pause) ───────────────────────
function drawOverlay(time) {
  const ctx = octx;
  const dpr = overlay.width / Math.max(1, window.innerWidth);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = window.innerWidth, H = window.innerHeight;
  ctx.clearRect(0, 0, W, H);

  // damage vignette
  if (dmgPulse > 0.01) {
    const a = Math.min(0.75, dmgPulse * 0.55);
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, Math.max(W, H) * 0.68);
    g.addColorStop(0, 'rgba(180,20,10,0)');
    g.addColorStop(0.72, `rgba(160,18,10,${a * 0.35})`);
    g.addColorStop(1, `rgba(140,12,8,${a})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (!started || !world) return;

  // selected person ground ring
  if (selectedPersonId >= 0) {
    const sel = (state.civilians || []).find((c) => c.id === selectedPersonId);
    if (sel) {
      const p = world.project(sel.x, sel.y, 0.2);
      if (p.visible) {
        ctx.save();
        const pulse = 1 + Math.sin(time * 4.2) * 0.06;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 22 * pulse, 9 * pulse, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,217,138,0.14)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,217,138,0.92)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // enemy health bars
  const hs = [6.2, 6.0, 7.2, 6.6, 8.3, 6.0, 5.9, 7.1];
  for (const e of state.enemies) {
    if (e.health >= e.maxHealth - 0.01 && e.kind !== 4) continue;
    const hWorld = (hs[e.kind] || 6) * 1.02 + 1.13;
    const p = world.project(e.x, e.y, hWorld);
    if (!p.visible) continue;
    const boss = e.kind === 4;
    const bw = boss ? 46 : e.kind === 2 ? 34 : e.kind === 3 ? 32 : e.kind === 7 ? 32 : 24;
    const bh = boss ? 4 : 3;
    const bx = p.x - bw / 2, by = p.y;
    const ratio = Math.max(0, Math.min(1, e.health / e.maxHealth));
    ctx.save();
    ctx.fillStyle = 'rgba(4,5,8,0.78)';
    rr(ctx, bx - 1.5, by - 1.5, bw + 3, bh + 3, 2.5); ctx.fill();
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    if (boss) { grad.addColorStop(0, '#8d1a14'); grad.addColorStop(1, '#ff6a3a'); }
    else if ((e.flags & 1) !== 0) { grad.addColorStop(0, '#2b7d96'); grad.addColorStop(1, '#9be4f5'); }
    else { grad.addColorStop(0, '#9a241d'); grad.addColorStop(1, '#ef5a3d'); }
    ctx.fillStyle = grad;
    rr(ctx, bx, by, Math.max(1, bw * ratio), bh, 1.5); ctx.fill();
    if ((e.flags & 1) !== 0) {
      ctx.strokeStyle = 'rgba(140,220,255,0.8)'; ctx.lineWidth = 1;
      rr(ctx, bx - 1.5, by - 1.5, bw + 3, bh + 3, 2.5); ctx.stroke();
    }
    ctx.restore();
  }

  // villager state cues: infected countdown bars, panic exclamations, sleeping z z
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const c of state.civilians || []) {
    if (c.state === 2 || c.state === 6) {
      const p = world.project(c.x, c.y, 6.75);
      if (!p.visible) continue;
      const bw = 24, bh = 3;
      const bx = p.x - bw / 2, by = p.y;
      const ratio = Math.max(0, Math.min(1, 1 - c.countdownRemaining / Math.max(0.01, c.countdownDuration)));
      ctx.fillStyle = 'rgba(4,5,8,0.78)';
      rr(ctx, bx - 1.5, by - 1.5, bw + 3, bh + 3, 2.5); ctx.fill();
      const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      if (c.state === 6) { grad.addColorStop(0, '#51624a'); grad.addColorStop(1, '#9fc48a'); }
      else { grad.addColorStop(0, '#6d8f3a'); grad.addColorStop(0.6, '#c9b24a'); grad.addColorStop(1, '#e04a2a'); }
      ctx.fillStyle = grad;
      rr(ctx, bx, by, Math.max(1, bw * ratio), bh, 1.5); ctx.fill();
    } else if (c.state === 1) {
      const p = world.project(c.x, c.y, 7.4);
      if (!p.visible) continue;
      ctx.font = '800 15px "Avenir Next", system-ui, sans-serif';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText('!', p.x, p.y);
      ctx.fillStyle = '#ffd27a';
      ctx.fillText('!', p.x, p.y);
    } else if (c.pose === 2 && c.state !== 6) {
      const p = world.project(c.x, c.y, 2.3);
      if (!p.visible) continue;
      const bob = Math.sin(time * 1.4 + c.id) * 2;
      ctx.font = '600 11px "Avenir Next", system-ui, sans-serif';
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = '#b9cdf0';
      ctx.fillText('z z', p.x + 6, p.y - 4 + bob);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();

  // floating combat text
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const tx of texts) {
    const k = tx.life / tx.maxLife;
    const age = 1 - k;
    const p = world.project(tx.x, tx.y, tx.h + tx.rise * age);
    if (!p.visible) continue;
    const sx = p.x + tx.dx * age;
    const alpha = Math.min(1, k * 2.2);
    const size = Math.max(9, tx.size * (0.85 + 0.25 * Math.min(1, age * 4)));
    ctx.font = `700 ${size}px "Avenir Next", system-ui, sans-serif`;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(tx.text, sx, p.y);
    ctx.fillStyle = tx.color;
    ctx.fillText(tx.text, sx, p.y);
  }
  ctx.restore();

  if ((paused || helpOpen) && started && !ended) {
    ctx.save();
    ctx.fillStyle = 'rgba(4,6,10,0.35)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.font = '600 14px "Avenir Next", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(231,195,122,0.8)';
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 8;
    ctx.fillText('PAUSED', W / 2, 92);
    ctx.restore();
  }
}
function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// ── DOM HUD ───────────────────────────────────────────────────────────────────────────────────
function updateDOM() {
  if (!state) return;
  const h = state.header;
  $('goldText').textContent = String(Math.max(0, h.gold));
  const ratio = Math.max(0, Math.min(1, h.gateHp / Math.max(1, h.gateMax)));
  $('gateFill').style.width = (ratio * 100).toFixed(1) + '%';
  $('gateText').textContent = `${h.gateHp} / ${h.gateMax}`;
  $('killsText').textContent = `${h.kills} slain`;
  $('scoreText').textContent = `${h.score} pts`;
  const civEl = $('civText');
  if (civEl) {
    const civs = state.civilians || [];
    const villagers = civs.filter((c) => c.role !== 3 && c.state !== 6).length;
    const guards = civs.filter((c) => c.role === 3 && c.state !== 6).length;
    const parts = [];
    if (villagers > 0) parts.push(`${villagers} villager${villagers === 1 ? '' : 's'}`);
    if (guards > 0) parts.push(`${guards} guard${guards === 1 ? '' : 's'}`);
    civEl.textContent = parts.length ? parts.join(' · ') : 'no villagers left';
    civEl.style.color = parts.length ? '' : '#c96a5a';
  }
  $('waveLabel').textContent = `WAVE ${Math.min(WAVES, Math.max(1, h.wave === 0 ? 1 : h.wave))} / ${WAVES}`;
  let phaseTxt = 'Prepare your defenses';
  let progress = 0;
  if (h.phase === 1) {
    phaseTxt = 'The horde advances';
    progress = h.waveTotal > 0 ? 1 - h.spawnRemaining / h.waveTotal : 0;
  } else if (h.phase === 2) { phaseTxt = 'The castle holds'; progress = 1; }
  else if (h.phase === 3) { phaseTxt = 'The castle has fallen'; progress = 1; }
  else if (h.wave > 0) { phaseTxt = 'Wave cleared — build and prepare'; progress = 1; }
  $('phaseLabel').textContent = phaseTxt;
  $('waveFill').style.width = (Math.max(0, Math.min(1, progress)) * 100).toFixed(1) + '%';

  const waveWrap = $('startWaveWrap');
  const canStart = started && h.phase === 0 && h.wave < WAVES && !ended;
  waveWrap.classList.toggle('hidden', !canStart);
  if (canStart) {
    $('btnWaveLabel').textContent = `Start Wave ${h.wave + 1}`;
    $('btnWave').classList.add('pulse');
  }
  const boss = state.enemies.find((e) => e.kind === 4);
  $('bossBar').classList.toggle('hidden', !boss);
  if (boss) $('bossFill').style.width = (Math.max(0, Math.min(1, boss.health / boss.maxHealth)) * 100).toFixed(1) + '%';

  document.querySelectorAll('.shop-card').forEach((el) => {
    const kind = Number(el.dataset.kind);
    const tw = TOWERS[kind];
    el.classList.toggle('selected', buildKind === kind);
    el.classList.toggle('cant', h.gold < tw.cost);
  });

  const panel = $('towerPanel');
  let key = '';
  let renderPanel = null;
  if (selectedPersonId >= 0) {
    const person = (state.civilians || []).find((c) => c.id === selectedPersonId);
    if (!person) selectedPersonId = -1;
    else {
      key = `p|${person.id}|${person.state}|${person.role}|${person.weapon}|${person.miedoso}|${person.willCullInfected}|${person.xp || 0}|${Math.ceil(person.countdownRemaining * 10)}`;
      renderPanel = () => renderPersonPanel(person);
    }
  }
  if (!key) {
    const pad = selectedPad;
    const tw = pad >= 0 ? state.towers[pad] : null;
    if (pad >= 0 && tw) {
      if (tw.kind >= 0) key = `t|${pad}|${tw.kind}|${tw.level}|${h.gold}|${h.phase}`;
      else key = `b|${pad}|${h.gold}|${h.phase}`;
      renderPanel = () => renderTowerPanel(pad, tw, h);
    }
  }
  if (key !== panelKey) {
    panelKey = key;
    if (!key) panel.classList.add('hidden');
    else {
      panel.classList.remove('hidden');
      renderPanel();
    }
  }
  updateTip();
}

function updateTip() {
  const tip = $('tip');
  let html = '';
  if (tipKind !== null) {
    const tw = TOWERS[tipKind];
    const st = towerStats(tipKind, 1);
    const special = tipKind === 0 ? 'Rapid single-target bolts'
      : tipKind === 1 ? `Splash · AoE ${st.aoe}`
      : tipKind === 2 ? `Slow ${Math.round((1 - st.slow) * 100)}% for 2.2s`
      : `Chains to ${st.chains} targets`;
    html = `<b>${tw.name}</b><span class="tip-cost">◆${tw.cost}</span><br>${tw.desc}<br><span style="color:#9a927f">DMG ${Math.round(st.dmg)} · Range ${Math.round(st.range)} · ${special}</span>`;
  } else if (hoverPad >= 0 && buildKind >= 0 && state && state.towers[hoverPad].kind < 0) {
    const tw = TOWERS[buildKind];
    const st = towerStats(buildKind, 1);
    html = `<b>${tw.name}</b><span class="tip-cost">◆${tw.cost}</span><br>Click the pad to build.<br><span style="color:#9a927f">Range ${Math.round(st.range)}</span>`;
  }
  if (!html || !mouse.inside) { tip.classList.add('hidden'); return; }
  tip.innerHTML = html;
  tip.classList.remove('hidden');
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let left = mouse.sx + 16, top = mouse.sy + 16;
  if (left + tw > window.innerWidth - 8) left = mouse.sx - tw - 14;
  if (top + th > window.innerHeight - 8) top = mouse.sy - th - 14;
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
}

function renderPersonPanel(c) {
  const panel = $('towerPanel');
  const role = PERSON_ROLES[c.role] || PERSON_ROLES[0];
  const weapon = PERSON_WEAPONS[c.weapon] || PERSON_WEAPONS[0];
  const xp = c.xp || 0;
  const level = personLevel(xp);
  const multiplier = 1 + 0.12 * (level - 1);
  const biteResist = Math.min(0.4, 0.05 * (level - 1));
  const damage = weapon.damage * multiplier;
  const xpLabel = level >= 8 ? `${xp} XP · MAX` : `${xp} / ${level * 60} XP`;
  const condition = personConditionText(c);
  const traits = [];
  traits.push(c.miedoso
    ? '<b>Miedoso</b> — too scared to fight; flees when threatened.'
    : '<b>Brave</b> — stands their ground when the dead close in.');
  if (c.willCullInfected) traits.push('Willing to cull neighbours who might be infected.');
  if (c.role === 3) traits.push('Defends the curtain wall and hunts intruders inside the courtyard.');
  else if (c.role === 1) traits.push('Spots the dead from afar and raises the alarm.');
  else if (c.role === 2) traits.push('Sleeps by the fire — the dead seek them first.');
  else traits.push('Camps by the fire and runs when the dead approach.');
  panel.innerHTML = `
    <button class="side-close" id="personClose">✕</button>
    <div class="side-title">${role.title}</div>
    <div class="side-tag">${role.tag} · Person #${c.id}</div>
    <div class="stat-grid" style="margin-top:10px">
      <div class="stat"><label>Level</label><b>Lv ${level}</b></div>
      <div class="stat"><label>Experience</label><b>${xpLabel}</b></div>
      <div class="stat"><label>Weapon</label><b>${weapon.name}</b></div>
      <div class="stat"><label>Damage</label><b>${weapon.damage > 0 ? damage.toFixed(1) : '—'}</b></div>
      <div class="stat"><label>Bite Resistance</label><b>${Math.round(biteResist * 100)}%</b></div>
      <div class="stat" style="grid-column:1 / -1"><label>Condition</label><b>${condition}</b></div>
    </div>
    <p class="side-desc">${traits.join(' ')}</p>`;
  $('personClose').onclick = () => { selectedPersonId = -1; };
}

function renderTowerPanel(pad, tw, h) {
  const panel = $('towerPanel');
  if (tw.kind < 0) {
    const opts = TOWERS.map((t) => {
      const cant = h.gold < t.cost;
      return `<button class="build-opt ${cant ? 'cant' : ''}" data-build="${t.id}"><b>${t.name}</b><span>◆ ${t.cost}</span></button>`;
    }).join('');
    panel.innerHTML = `<button class="side-close" id="sideClose">✕</button><div class="side-title">Empty Pad</div><div class="side-tag">Choose a defence</div><div class="build-list">${opts}</div>`;
    $('sideClose').onclick = () => { selectedPad = -1; };
    panel.querySelectorAll('[data-build]').forEach((b) => {
      b.onclick = () => { const k = Number(b.dataset.build); cmdPlace(pad, k); buildKind = -1; };
    });
    return;
  }
  const def = TOWERS[tw.kind];
  const st = towerStats(tw.kind, tw.level);
  const nextStats = tw.level < 3 ? towerStats(tw.kind, tw.level + 1) : null;
  const upCost = tw.level < 3 ? def.upgrade[tw.level - 1] : 0;
  const refund = Math.floor((tw.invested || 0) * 0.7);
  const canUp = tw.level < 3 && h.gold >= upCost;
  const special = tw.kind === 0 ? 'Rapid fire' : tw.kind === 1 ? `AoE ${Math.round(st.aoe)}`
    : tw.kind === 2 ? `Slow ${Math.round((1 - st.slow) * 100)}%` : `Chain ${st.chains}`;
  let pips = '';
  for (let i = 1; i <= 3; i++) pips += `<i class="${i <= tw.level ? 'on' : ''}"></i>`;
  panel.innerHTML = `
    <button class="side-close" id="sideClose">✕</button>
    <div class="side-title">${def.name}</div>
    <div class="side-tag">${def.tag} · Level ${tw.level}</div>
    <div class="pips">${pips}</div>
    <p class="side-desc">${def.desc}</p>
    <div class="stat-grid">
      <div class="stat"><label>Damage</label><b>${Math.round(st.dmg)}${nextStats ? ` <span style="color:#8f8777;font-weight:400">→ ${Math.round(nextStats.dmg)}</span>` : ''}</b></div>
      <div class="stat"><label>Rate</label><b>${(1 / st.cd).toFixed(2)}/s</b></div>
      <div class="stat"><label>Range</label><b>${Math.round(st.range)}</b></div>
      <div class="stat"><label>${tw.kind === 1 || tw.kind === 2 ? 'Burst' : 'Special'}</label><b>${special}</b></div>
    </div>
    <div class="side-actions">
      ${tw.level < 3
        ? `<button class="action-btn upgrade ${canUp ? '' : 'cant'}" id="btnUpgrade">Upgrade ◆${upCost}<br><small style="opacity:.65;font-weight:400">U</small></button>`
        : `<button class="action-btn" disabled style="opacity:.55">MAX LEVEL</button>`}
      <button class="action-btn sell" id="btnSell">Sell ◆${refund}<br><small style="opacity:.65;font-weight:400">X</small></button>
    </div>`;
  $('sideClose').onclick = () => { selectedPad = -1; };
  const bu = $('btnUpgrade');
  if (bu) bu.onclick = () => { if (canUp) cmdUpgrade(pad); else { toast('Not enough gold'); audio.play('error'); } };
  $('btnSell').onclick = () => { cmdSell(pad); };
}

// ── Main loop ─────────────────────────────────────────────────────────────────────────────────
function simulateFrame(dt) {
  if (!started || ended || paused || helpOpen) return;
  simAcc += dt * speed;
  let steps = 0;
  while (simAcc >= 1 / 60 && steps < 10) {
    ex.advance_simulation(handle, 17);
    simAcc -= 1 / 60;
    steps++;
  }
}

function frame(ts) {
  requestAnimationFrame(frame);
  if (!ex || !world) return;
  const now = ts / 1000;
  let dt = lastTs ? now - lastTs : 1 / 60;
  lastTs = now;
  if (dt > 0.06) dt = 0.06;
  if (dt <= 0) dt = 1 / 60;
  realTime += dt;

  saveElapsed += dt;
  if (saveElapsed > 3 && started && !ended && !paused) {
    saveElapsed = 0;
    saveProgress();
  }
  if (started) {
    simulateFrame(dt);
    const snap = readSnapshot();
    if (snap) {
      state = snap;
      processEvents(snap.events);
    }
  }
  const fxRunning = started && !paused && !helpOpen && (!ended || endTimer > 0);
  const fxDt = fxRunning ? dt * speed : 0;
  // texts
  if (fxDt > 0) {
    for (let i = texts.length - 1; i >= 0; i--) {
      texts[i].life -= fxDt;
      if (texts[i].life <= 0) texts.splice(i, 1);
    }
    dmgPulse = Math.max(0, dmgPulse - fxDt * 1.55);
  }
  if (ended && endTimer > 0) {
    endTimer -= dt;
    if (endTimer <= 0) endGameScreen();
  }

  // camera pan from held keys (WASD / arrows)
  if (started && !paused && !helpOpen && !dragPan) {
    let px = 0, pz = 0;
    if (heldKeys.has('ArrowLeft') || heldKeys.has('a') || heldKeys.has('A')) px -= 1;
    if (heldKeys.has('ArrowRight') || heldKeys.has('d') || heldKeys.has('D')) px += 1;
    if (heldKeys.has('ArrowUp') || heldKeys.has('w') || heldKeys.has('W')) pz -= 1;
    if (heldKeys.has('ArrowDown') || ((heldKeys.has('s') || heldKeys.has('S')) && selectedPad < 0)) pz += 1;
    if (px || pz) {
      const l = Math.hypot(px, pz) || 1;
      const spd = 150 * Math.max(0.3, world.zoom) * dt;
      world.panBy((px / l) * spd, (pz / l) * spd);
    }
  }
  world.hoverPad = hoverPad;
  world.selectedPad = selectedPad;
  world.buildKind = buildKind;
  world.syncTowers(state, realTime, fxDt);
  world.syncZombies(state, realTime, fxDt);
  world.syncCivilians(state, realTime, fxDt);
  world.syncProjectiles(state, realTime, fxDt);
  world.syncWalls(state.walls, fxDt);
  world.update(dt, fxDt, realTime, state);
  world.render();
  drawOverlay(realTime);
  if (state) updateDOM();
}

// ── Boot ──────────────────────────────────────────────────────────────────────────────────────
async function boot() {
  buildShop();
  world = new World3D(canvas);
  const tex = await loadAssets('assets/tex/');
  await world.init(tex);
  resize();
  window.addEventListener('resize', resize);
  await initWasm();
  world.regenMountains(gameSeed);
  state = readSnapshot();
  // camera zoom: wheel + touch pinch
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    world.setZoomDelta(e.deltaY * 0.0015);
  }, { passive: false });
  let pinchDist = 0;
  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      touchPan = null;
    } else if (e.touches.length === 1) {
      pinchDist = 0;
      touchPan = { x: e.touches[0].clientX, y: e.touches[0].clientY, moved: 0 };
    }
  }, { passive: true });
  canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      if (pinchDist > 0 && d > 0) world.setZoomDelta(Math.log(pinchDist / d));
      pinchDist = d;
    } else if (e.touches.length === 1 && touchPan && started && !helpOpen) {
      const t = e.touches[0];
      const dx = t.clientX - touchPan.x, dy = t.clientY - touchPan.y;
      if (touchPan.moved || Math.hypot(dx, dy) >= 7) {
        e.preventDefault();
        touchPan.moved = 1;
        world.panByScreen(dx, dy);
        touchPan.x = t.clientX; touchPan.y = t.clientY;
      }
    }
  }, { passive: false });
  canvas.addEventListener('touchend', (e) => {
    pinchDist = 0;
    if (touchPan && !touchPan.moved && e.changedTouches.length) {
      const t = e.changedTouches[0];
      onClick({ clientX: t.clientX, clientY: t.clientY });
    }
    touchPan = null;
  });
  window.addEventListener('mousemove', (e) => {
    onMouseMove(e);
    if (!dragPan) return;
    const dx = e.clientX - dragPan.x, dy = e.clientY - dragPan.y;
    if (!dragPan.moved && Math.hypot(dx, dy) < 4) return;
    dragPan.moved = 1;
    if (e.buttons === 0) { dragPan = null; return; }
    if (started && !helpOpen) world.panByScreen(dx, dy);
    dragPan.x = e.clientX; dragPan.y = e.clientY;
  });
  window.addEventListener('mouseleave', () => { mouse.inside = false; });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0 || e.button === 1 || e.button === 2) {
      dragPan = { x: e.clientX, y: e.clientY, moved: 0, button: e.button };
      if (e.button === 2) buildKind = -1;
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (!dragPan) return;
    const d = dragPan;
    dragPan = null;
    if (d.button === 0 && !d.moved) onClick(e);
  });
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!started) { buildKind = -1; selectedPad = -1; } });
  window.addEventListener('keydown', (e) => { heldKeys.add(e.key); onKey(e); });
  window.addEventListener('keyup', (e) => { heldKeys.delete(e.key); });
  window.addEventListener('blur', () => { heldKeys.clear(); dragPan = null; touchPan = null; });
  $('btnStart').addEventListener('click', startGame);
  $('btnWave').addEventListener('click', () => { audio.init(); cmdStartWave(); });
  $('btnAgain').addEventListener('click', () => { started = true; document.body.classList.add('playing'); resetGame(); });
  $('btnSpeed').addEventListener('click', () => { audio.init(); cycleSpeed(); });
  $('btnPause').addEventListener('click', () => { audio.init(); togglePause(); });
  $('btnMute').addEventListener('click', () => { toggleMute(); });
  $('btnHelp').addEventListener('click', () => { audio.init(); toggleHelp(!helpOpen); });
  $('btnCloseHelp').addEventListener('click', () => { toggleHelp(false); });
  $('btnRestart').addEventListener('click', () => { audio.init(); resetGame(); });
  $('loading').classList.add('hidden');
  lastTs = 0;
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  const lb = document.querySelector('#loading .loading-box');
  if (lb) lb.innerHTML = `<div style="max-width:600px;text-align:center;line-height:1.6;text-transform:none;letter-spacing:0;color:#ff9c8d">Failed to start: ${String(err && err.message || err)}<br><small style="color:#9a927f">Serve this folder over HTTP (python3 -m http.server) so fetch/WebAssembly can load.</small></div>`;
});
