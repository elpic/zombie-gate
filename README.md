# Zombie Gate — Hold the Castle

A 3D isometric horde-defence game set around a walled castle in a dark valley. The dead spawn
all around the perimeter and roam freely across open ground toward the castle walls, while two
cobbled roads lead to the west and south-east gates. The keep's watchtowers, bombards, frost
spires and storm coils hold the walls.

The simulation core is **Blood** compiled to **WebAssembly**. The presentation is a real
**Three.js / WebGL2 3D scene**: PBR-rendered procedural models, shadow-mapped moon lighting and
warm fire pools, particle fire/smoke/embers, ground decals, bloom, ACES tone mapping and a
cinematic post grade — in the spirit of Deadswell (the reference game in the video).

## Run it

```sh
./serve.sh                 # http://localhost:8765
./build.sh                 # native Blood tests + rebuild web/zombie_gate.wasm
```

Needs a WebGL2 browser. Serving over HTTP is required for module imports, wasm and textures.
Requires Blood `0.0.26` (`~/.blood/bin/blood`) and `wasm-ld` (`brew install lld`) only when
rebuilding the simulation core. Three.js 0.170.0 is vendored under `web/vendor/` (MIT).

## Play

- **Goal:** survive 10 waves. Zombies spawn around the whole perimeter and steer freely toward
  random points on the castle wall. They do **not** vanish on contact: they stop and tear at the
  gate or wall segment in front of them until it breaks, pour through the breach and attack the
  keep. At 0 keep HP the castle falls.
- **Build:** click a tower card (or press `1`–`4`), then click an empty stone pad. Click a built
  tower to inspect / upgrade / sell it. Pads ring the outside walls and four sit in the courtyard.
- **Controls:** `1`–`4` choose tower · `Click` build/select · `Space` start wave · `U` upgrade ·
  `X`/`S` sell · `F` cycle speed 1×/2×/3× · `Wheel`/pinch/`+`/`-` zoom (`0` reset view) ·
  `Drag` the ground / hold `WASD` or arrow keys / touch-drag to pan across the valley · `P` pause ·
  `M` mute · `R` restart · `?` help · `Esc` cancel.

### Defences

| Tower | Cost | Role |
| --- | --- | --- |
| Watchtower (Ranger) | 70 | Fast single-target bolts, picks the zombie nearest the castle |
| Bombard (Mortar) | 115 | Lobs arcing iron shot with splash damage |
| Frost Spire (Control) | 85 | Shatters into hoarfrost bursts that slow everything caught in them |
| Storm Coil (Chain) | 140 | Instant lightning that chains between nearby zombies |

### Breakable walls & gates

The curtain wall is an **irregular 16-vertex convex polygon** (`WALL_SHAPE` in `web/config.js`,
mirrored by `WALL_VERTEX_X/Y` in `packages/walls/src/wall_geometry.blood`) — a lopsided chamfered
rectangle with unequal sides, not a circle. Its perimeter is **16 destructible segments**:
**four timber gates** (edges 4, 7, 12 and 15, 180 HP) and **twelve stone-block wall stretches**
(280 HP). Every attack on a segment
throws splinters/stone chips and shakes the camera, and each segment has four visible damage
states:

1. **Intact** — full timber double doors with iron bands, braces and strap; or a complete stone
   block wall with cap slabs and merlons.
2. **Cracked** — planks torn out with broken stumps hanging from the lintel, bent bands and a
   knocked-out patch of stone blocks; one merlon tilts.
3. **Heavily damaged** — only a few planks left, the doorway half open, blocked-up rubble; the
   stone stretch has a ragged gap with tumbling blocks.
4. **Breached** — the gate hangs in splinters / the wall stretch is open from ground to sky, with
   fallen leaves, blocks and splinters piled outside. Zombies funnel through the middle of the
   breach and head for the keep.

Zombies claw at the walls in full view: attackers turn to face the masonry and rake their arms
forward in an alternating overhead claw with a lunging body sway, lit by a brief warm/cool impact
flash. Every landed blow jolts the whole segment outward, throws splinters or stone chips and
glowing dust above the wall line, pops a small damage number over the rampart and plays a
wooden thud or stone clack.

Brutes, Fallen Guards and the Gatebreaker smash masonry fastest (18–30 damage per hit vs 4–6 for
walkers/runners). The moment anything gets **inside** the walls, every tower — even one far across
the valley — switches to shoot the intruders at the keep.

### Enemies

- **Shambler** — walker in a torn coat or stained shirt; steady, cheap, appears from wave 1.
- **Runner** — fast walker in a torn grey dress with reaching arms; runs with a normal stride (wave 2+).
- **Brute** — broad, heavy undead that soaks damage (wave 3+).
- **Bloater** — plague-swollen corpse that bursts into toxic gas and splits into two walkers (wave 4+).
- **Sprinter** — pale, lean undead sprinter with a long leaning stride (wave 3+).
- **Turned** — a freshly infected villager (peasant, monk, guard or shepherd) that rises after
  being bitten; also shambles in from wave 4+.
- **Fallen Guard** — armoured undead town guard with 25% damage resistance (wave 5+).
- **Gatebreaker** — wave-10 boss: a caped undead knight with a glowing visor, sword and shield.

Every non-boss zombie also rolls an individual gait trait at spawn: **slow** (×0.8 speed, +12% HP,
darker carrion tint), **normal**, or **fast** (×1.3 speed, −12% HP, paler bloodied tint and a
longer, leaning stride). The walk-cycle cadence is driven by distance travelled in Blood, so
faster and slower zombies genuinely step faster or slower (and Frost Spire slows both movement
and stride).

**Horde priorities** — zombies want to eat people, not walls. While a villager sleeps they all
shuffle toward that easy prey; once they reach the camp they bite, then **stop to feed for a few
seconds** before looking for another awake villager within ~130 px (lurching at 0.8× speed while
chasing live prey). When no one is within reach they press on to the castle, because there may be
people inside — and there they hack at the wall segment they reach rather than dying on it.

The valley map is **1920×1120** sim px (480×280 world units), with the castle centre at
`(960, 560)`. The stronghold is deliberately massive next to the human-scale (6-unit-tall)
cottages: an irregular polygon curtain wall spanning roughly 190×126 world units (radial contact
`237–377` sim px), wall segments scaled **1.8× tall** and fitted tangent to their polygon edge,
eight round wall towers at **1.75×**, and a central keep at `KEEP_SCALE = 1.65` matching its
111 px collision radius; its great oak door is ~13 world units tall. Collision/targeting follows
the same polygon through `wall_contact_radius(angle)`, `wall_segment_point(idx)`,
`wall_segment_inward_point(idx)` and `wall_inside(x,y)`; guards clamp against the polygon wall and
defend just inside it. The geometry constants live in `web/world3d.js` + `web/config.js` and are
mirrored by `CASTLE_X/Y`, `KEEP_RADIUS`, pad/crypt/spawn tables and guard radii in Blood.

### Villagers & campfire

All twelve villagers gather organically around the **south-west campfire** (the other three outer
braziers are just watch-fires): four sit close to the flames with knees up, a couple of pairs and
singles stand chatting, a **lookout** stands apart on one side scanning the dark, and one lies
**asleep** stretched out by the embers (`z z` above him).

- **Idle life.** Even with no zombies, awake villagers stroll from their seats to nearby chore spots,
  stand about for a few seconds, then wander home; guards pace short arcs along the courtyard
  around their posts. Only the sleeper stays in place (and crowd separation moves neighbours
  around the sleeper instead of nudging him). Walking uses a dedicated `Strolling` state (snapshot
  code 7) so the renderer stands/walks instead of dragging a seated pose across the ground.
- **Timber-framed village homes.** Six plaster-and-timber cottages: three **inside** the expanded
  curtain-wall bailey facing the courtyard, and three in the hamlet around the camp. Steep
  6.8–7.2-unit thatched roofs (one slate), rough stone plinths, exposed dark oak frame, leaded
  windows glowing warm, and 7.2-unit-tall plank doors — properly scaled so the 6-unit villagers
  could walk inside. Benches, barrels, crates, firewood and door lanterns make them lived-in.
- **The undead go for the sleeper first.** While someone sleeps, every zombie shuffles toward them;
  the sleeper sleeps right through it and is bitten where he lies.
- When a zombie comes near, the lookout spots it from 95 px and shouts; the whole awake camp
  **freaks out** — arms thrown overhead, screaming (`AAAH!`/`HELP!` text, `!` markers and a scream
  synth) and sprinting in a weaving panic run (80 px/s). They run until the dead are 150 px away,
  then **huddle together trembling** where they stopped instead of snapping back to their seats.
- After a long calm (14 s) they cautiously walk back to the fire, and resume sitting / standing /
  sleeping. If danger returns they bolt again.
- **Armed villagers fight back.** Six of the twelve carry weapons: two **spears** (including the
  lookout, 34 px reach, 22 dmg), two **staves** (30 px, 16 dmg) and two wooden **clubs/palos**
  (25 px, 12 dmg). Brave armed villagers hold their ground: when a zombie closes within 46 px
  they turn on it, swing with a visible lunge (the club is a real 3D stick in hand), knock it
  back and **stun it for 0.6 s** — enough to kill a Shambler in a few blows and save the camp.
  They still get bitten if the dead swarm them.
- **Experience & inspection.** Kill zombies with a weapon or survive a cleared wave and a person
  gains XP (level every 60 XP, cap 8); each level raises damage and gives a chance to resist a
  bite, never immunity. No badge floats above people — **click a villager or guard** to select
  them and open their stats panel (role, level, XP, weapon, damage, bite resistance, condition,
  temperament) with a ring at their feet.
- **Miedoso (fearfulness).** Every person — camp villager or castle guard — rolls whether they
  are *miedoso* when they spawn (~38%). A miedoso armed villager **will not use their weapon**:
  they bolt with the rest of the panicking camp, huddle, and only come back after the calm.
  Miedoso guards do the same inside the walls: they flee around the courtyard, cower, and creep
  back to their post once it is quiet.
- **Castle guards.** Four medieval guards are posted in the courtyard. Brave ones sprint to
  whichever stretch of wall is under attack (stopping just inside the curtain wall to thrust
  spears/staves/clubs out at the attackers, knocking them back and stunning them), chase zombies
  that have breached inside, and walk back to their posts when the walls are quiet again. Like
  everyone else they can be bitten and turn.
- A villager who is bitten shivers through a 3-second infection countdown (bar above head) and
  turns into a **Turned** walker that joins the horde; the biter pauses to feed for ~3.4 s.
- Fresh survivors refill empty spots at each new wave.
- Terrain scatter keeps clear of the camp and braziers, and the two braziers that used to sit
  right next to the mausoleums were moved to open ground.

## Architecture

```
workspace.blood                  Workspace { members: ["packages/*"] }

packages/kernel/       zombie-gate-kernel      (no deps)  namespace zombie_gate.core
  kernel.blood autonomous? no — kernel.blood values/* events/* commands/*
packages/walls/        zombie-gate-walls       -> kernel             namespace zombie_gate.walls
  wall_kind wall_segment wall_geometry
packages/civilians/    zombie-gate-civilians   -> kernel             namespace zombie_gate.civilians
  civilian + types/{civilian_role,pose,weapon,activity,infection,condition,threat,person_traits,cull_target}
packages/enemies/      zombie-gate-enemies     -> kernel,walls,civilians   namespace zombie_gate.enemies
  enemy + kinds/{enemy_kind,gait,enemy_blueprint} + attributes/{enemy_mission,movement,enemy_attack,armor,bounty,enemy_status}
packages/towers/       zombie-gate-towers      -> kernel             namespace zombie_gate.towers
  tower tower_kind tower_stats tower_blueprint tower_model + kinds/{watchtower,bombard,frost_spire,storm_coil}
packages/projectiles/  zombie-gate-projectiles -> kernel,enemies,towers  namespace zombie_gate.projectiles
  projectile (Projectile + ProjectileKind) projectile_id pad_reference target_enemy
  slow_effect projectile_path projectile_motion projectile_impact
packages/game/         zombie-gate-game        -> kernel,walls,civilians,enemies,towers,projectiles
  namespace zombie_gate.game (game_state, autonomous, emit, state, population, combat, events,
  waves, commands, replay, tick, enemy_behavior, tower_behavior, projectile_behavior, civilian_behavior)
packages/snapshot/     zombie-gate-snapshot    -> kernel,walls,civilians,enemies,towers,projectiles,game
  snapshot.blood replay.blood
packages/api/          zombie-gate-api         -> kernel,enemies,towers,game,snapshot
  api.blood (entry zombie_gate.api.main, ffi symbols)
packages/tests/        zombie-gate-tests       -> all packages
  civilians_tests enemies_tests replay_tests snapshot_tests towers_tests
web/zombie_gate.wasm      compiled freestanding wasm32 cdylib (no host imports)
web/config.js             shared layout/rules constants mirrored from Blood (castle, lanes, pads, towers, lights)
web/world3d.js            Three.js world: procedural castle/terrain/props/homes/caves, towers, GLB zombie characters
                          with shader walk cycles, particle systems, decal/ring pools, dynamic lights, post-processing
web/game3d.js             wasm bridge, snapshot decoder, input/raycasting, HUD/DOM, overlay health bars/text
web/audio.js              procedural WebAudio SFX (no audio files)
web/assets/models/        CC0 realistic zombie/knight GLBs (see assets/models/CREDITS.md)
web/assets/concepts/      Qwen Image 3.5 consistent turnaround studies of the castle & cottage
                          (front/side/back/cutaway; see assets/concepts/CREDITS.md, web/concepts.html)
web/vendor/               vendored three.js 0.170.0 + post-processing & GLTFLoader addons (MIT, see THREE-LICENSE.txt)
tools/gen_textures.py     original procedural seamless albedo + normal-map generator (256px base)
tools/fal_texture_maps.py rebuilds matching normal maps for the 1024px FAL/Qwen-enhanced albedos
web/assets/tex/           1024px Qwen-enhanced albedo/normal PNG pairs (stone, cobble, roof, wood,
                          grass, dirt, bark, metal, banner, crystal, plaster, thatch) + noise/fog
```

### Blood → Three.js bridge

The Blood core keeps its state behind an opaque `std.hot` handle. The driving port in
`src/api/api.blood` exposes meaningful use-case names — `protocol_version`, `new_game`,
`dispose_game`, `restart_game`, `build_tower`, `upgrade_tower`, `sell_tower`, `start_wave`,
`advance_simulation`, `capture_snapshot` — taking plain C ABI arguments. Each frame JS decodes a compact little-endian snapshot (HUD
numbers, 12 tower records, enemies, projectiles, 10 civilians, 16 wall-segment records and
drained events) and drives the 3D scene: towers/projectiles/zombies are synced by id, wall
segments swap damage meshes when their state changes, and events spawn muzzle flashes,
explosions, frost bursts, lightning bolts, wall chips/collapses, blood/toxic gas, decals and
screen shake.

Zombies roam freely: Blood spawns each enemy at a random point on the map perimeter, assigns a
random wall segment and target point on its face, and steers it toward that point with cheap
per-neighbour separation so crowds spread out naturally. Once a segment is breached, intruders
slide to the breach centre, step through the gap and claw the keep. `t` tracks distance walked
for walk-cycle animation and towers prioritise enemies closest to the castle. Only two cobbled
roads exist in the world geometry (to the west and south-east gates), using the same cobble
texture/scale as the courtyard floor. Procedural seeded low-poly mountain ridges frame the
horizon and change every restart.

### Autonomous actors & tower models

- `Projectile` is composed of typed attributes: `ProjectileId`, `PadReference`, `TargetEnemy`,
  `ProjectilePath { origin, destination, current, height, arc_height }`,
  `ProjectileMotion { speed, flight }`, `ProjectileImpact { damage, splash_radius, slowdown: SlowEffect }`.
- `zombie_gate.core.Autonomous` trait: `Enemy`, `Civilian`, `Tower` and `Projectile` each implement
  `advance(mut this, world, index, delta)`; the tick loops just call
  `Autonomous.advance(...)` for whatever actors are in the list.
- `zombie_gate.towers.TowerModel` trait with one implementation per kind (`Watchtower`, `Bombard`,
  `FrostSpire`, `StormCoil`): each owns its `cost`, `upgrade_cost`, `stats(level)` and
  `blueprint()`; a `Tower` stores its blueprint and answers `stats()`/`upgrade_cost()` from its own
  fields (no stats switch at runtime).
- **Culling suspected infected**: each person rolls `PersonTraits { is_miedoso, will_cull_infected }`.
  A willing healthy villager/guard (not miedoso) who sees an infected neighbour or a dead body
  within 90 px walks over and puts them down before they rise (new `Condition.Executed`, swings,
  `VillagerCulled` event, toast "A suspected villager was put down"); unwilling people leave them
  alone.

### One type per file & dependency tracking

Every domain type/object has its own file under its namespace folder. Blood 0.0.26 has no
`import`/`use` keyword (the compiler rejects both). Files in the same namespace/package folder
resolve each other directly (`pub fn Bombard.stats(this: Bombard, level: i32) -> TowerStats`);
references into another namespace are written fully qualified at the use site
(`zombie_gate.core.Position`, `zombie_gate.dynamics.apply_damage(...)`). The compiler tracks
these symbol references itself, so `blood test src/towers/kinds/storm_coil.blood` selects only the
tests that reach it. The project is a Blood workspace of ten packages with explicit `deps` (see tree above).
World-dependent behaviour (`*_behavior.blood`, `GameState`, `emit`/`publish`, `Autonomous`
impls) lives in `zombie-gate-game`, keeping the package graph acyclic so builds/tests only reach
what they declare. The compiler tracks
these symbol references to build the dependency graph, so targeted test runs are fast, e.g.
`blood test src/towers/storm_coil.blood` picks only the tests that reach `StormCoil`.

### Event-driven core & replay

- Entities publish **domain events** (`EnemyDefeated`, `WallDamaged`, `WallBreached`, `KeepStruck`,
  `VillagerInfected`, `VillagerTurned`, `WaveCleared`) instead of mutating global consequences; the
  dispatcher in `dynamics/events.blood` reacts (gold/score, bloater splits, feeding pause, corpse
  reanimation, keep damage/defeat, wave bonuses & victory).
- Progress is saved as **what happened**, not as a state dump: the replay log is the seed plus
  every player command (`BuildTower`/`UpgradeTower`/`SellTower`/`StartWave`) stamped with the tick
  it occurred on. Character positions, wave spawns and combat all derive deterministically from
  that log, so loading rebuilds the exact same battle.
- Driving port: `save_progress(game, out)` / `load_progress(bytes)`; the web shell autosaves to
  `localStorage` every few seconds and after each command, and resumes on reload.
- Distances are written as natural radii (`NOTICE_RADIUS = 62`, `BITE_RADIUS = 12`, …) with
  `Position.within_distance`/`Threat.is_within` instead of pre-squared magic numbers; shared
  attributes (`Position`, `Heading`, `Health`, `Life`, `Timer`) are reused across enemies,
  civilians, towers, projectiles, walls and the keep.

### 3D rendering

- **Scene & camera** — perspective three-quarter camera framing a 320×200-unit world scaled 0.25
  from sim coordinates, with smooth mouse-wheel/pinch/keyboard zoom (0.62×–1.75× distance). Fog,
  ACES tone mapping, shadow-mapped cool moon directional light, hemisphere + ambient fill, and
  ~18 dynamic point lights (castle tower braziers, keep, four roadside bonfires, a graveyard
  spirit light, built tower glows, muzzle/explosion/lightning flashes, projectile light, boss aura).
- **Castle & terrain** — a destructible **polygonal** perimeter of 16 separate segments
  (4 stone piers-and-lintel gatehouses with timber doors and braziers, and 12 stone-block wall
  stretches), each pre-built in four damage-state meshes and swapped live as Blood reports damage; eight round wall towers placed on polygon vertices with
  crenellations, arrow-loop windows and slate cone roofs; a tiered central keep with turrets,
  banners and framed mullioned windows (warm/dim/unlit mix); two complete cobbled roads with
  shoulders/kerbs, polygonal cobbled courtyard; dead forest props and seeded procedural mountain ridges
  framing the horizon. Static geometry is merged by material into a handful of draw calls.
- **Fire & windows** — crossed-quad procedural flame shader with layered orange/yellow/white
  tongues, sway and turbulence on every brazier/bonfire, embers/smoke, flickering pooled lights;
  framed castle windows with stone sills/lintels, recesses, iron mullions and arrow slits.
- **Towers** — each is a real 3D model: timber watchtower with archer + rotating crossbow and
  pennant; iron bombard on a wheeled carriage with recoiling barrel and muzzle flash; crystal
  Frost Spire cluster with orbiting shards; copper/iron Storm Coil with glowing orb and arcs.
  Models scale/pop on build, recoil, and pulse with level.
- **Characters** — realistic textured CC0 GLBs (Mint free library): zombie man, zombie woman
  (Runner), office worker (plinth stripped), graded realistic woman (Sprinter), armoured
  undead knight (Gatebreaker), plus medieval peasant/monk/guard/shepherd villagers with
  undead-graded textures for Turned and Fallen Guard. Brutes are a vertex-bulked walker;
  Bloaters are a vertex-swollen worker in a stretched shirt. A vertex-shader walk/pose rig
  (`onBeforeCompile`) swings legs with knee bend, shoulders/arms, dresses/cloaks, sits
  villagers by the fire (`uSit`) and raises arms overhead for panicking/huddled villagers
  (`uPanic`), while distance-driven phase, limp, trait tint/lean/stride and a foot-planted
  bob give every walker its own gait. Textures are downscaled at load (1024 albedo, 512
  normal/metal-rough) and shared per template; everyone casts and receives real shadows.
- **Effects** — GPU point particle pools (additive fire/sparks/embers/ash/fireflies and textured
  smoke/toxic miasma), expanding ring shockwaves, jagged additive lightning cylinders, pooled
  blood/toxic/scorch ground decals, and a final ShaderPass with filmic contrast, teal-shadow /
  warm-highlight grade, vignette and grain.
- **Camera pan** — the view can be dragged with the mouse/touch or moved with `WASD`/arrow keys
  within the map bounds; zoom range extended to 0.34×–1.75× so you can zoom right in and pan
  across the valley and outer fires; the moon shadow frustum follows the view.
- **Physics & scale** — zombies are human-sized against the architecture (walkers ~6.2 units vs a
  7-unit gate door, 10.5-unit curtain wall, 38-unit towers); feet are planted on the ground with a
  stride-synced drop instead of a float, and the GLSL walk phase is driven by distance travelled
  (`e.t`), so cadence matches real speed and slows under frost. In Blood, a walker's contact radius
  follows the polygon wall face (radial contact via `wall_contact_radius(angle)`),
  separation (14 px) matches the smaller bodies, and steering slides around raised tower pads and
  the four walled crypts (`CRYPTS` in config.js, mirrored in the wasm core) instead of clipping
  through them.
- **Performance** — static geometry merged by material; one draw call and shared geometry/textures
  per zombie template; fixed light pools; pixel ratio capped at 1 for speed (~60 fps in headless
  Chrome/Metal with active waves; uncapped 70–180 fps).

The 12 gameplay texture layers were enhanced from the original 256px procedural maps to 1024px with
fal.ai `alibaba/qwen-image-3.5/edit` (image-consistency edits using each original layer as the
reference), with matching normals rebuilt by `tools/fal_texture_maps.py`. See
`web/assets/tex/CREDITS.md`. The castle and village cottage multi-view turnarounds (11 studies: front/side/back/cutaway plus
expanded-bailey, keep and gatehouse close-ups) live in `web/assets/concepts/` and are viewable at
`/concepts.html`; the in-game cottages inside and outside the walls use the same human-scale
proportions (7.2-unit doors, 10-unit ceilings, steep thatch roofs).
Character models live in `web/assets/models/` and are CC0 (see `web/assets/models/CREDITS.md`).

## Tests

`blood test` runs the native simulation suite: eight-lane road construction, build/upgrade/sell
economy, wave spawning and combat resolution, snapshot wire format, and defeat handling.
`blood check` and `blood lint` are clean (`blood-lint.json` allows intentional `Copy` on the
fixed-size simulation records used with the hot-box snapshot path).
