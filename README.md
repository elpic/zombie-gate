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
  random points on the castle wall; each one that reaches the walls damages the keep. At 0 HP
  the castle falls.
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
people inside.

### Villagers & campfire

All twelve villagers gather organically around the **south-west campfire** (the other three outer
braziers are just watch-fires): four sit close to the flames with knees up, a couple of pairs and
singles stand chatting, a **lookout** stands apart on one side scanning the dark, and one lies
**asleep** stretched out by the embers (`z z` above him).

- **The undead go for the sleeper first.** While someone sleeps, every zombie shuffles toward them;
  the sleeper sleeps right through it and is bitten where he lies.
- When a zombie comes near, the lookout spots it from 95 px and shouts; the whole awake camp
  **freaks out** — arms thrown overhead, screaming (`AAAH!`/`HELP!` text, `!` markers and a scream
  synth) and sprinting in a weaving panic run (80 px/s). They run until the dead are 150 px away,
  then **huddle together trembling** where they stopped instead of snapping back to their seats.
- After a long calm (14 s) they cautiously walk back to the fire, and resume sitting / standing /
  sleeping. If danger returns they bolt again.
- A villager who is bitten shivers through a 3-second infection countdown (bar above head) and
  turns into a **Turned** walker that joins the horde; the biter pauses to feed for ~3.4 s.
- Fresh survivors refill empty spots at each new wave.
- Terrain scatter keeps clear of the camp and braziers, and the two braziers that used to sit
  right next to the mausoleums were moved to open ground.

## Architecture

```
src/zombie_gate.blood     Blood simulation: 8 radial lanes, waves, targeting, projectiles, statuses, events
web/zombie_gate.wasm      compiled freestanding wasm32 cdylib (no host imports)
web/config.js             shared layout/rules constants mirrored from Blood (castle, lanes, pads, towers, lights)
web/world3d.js            Three.js world: procedural castle/terrain/props, towers, GLB zombie characters
                          with shader walk cycles, particle systems, decal/ring pools, dynamic lights, post-processing
web/game3d.js             wasm bridge, snapshot decoder, input/raycasting, HUD/DOM, overlay health bars/text
web/audio.js              procedural WebAudio SFX (no audio files)
web/assets/models/        CC0 realistic zombie/knight GLBs (see assets/models/CREDITS.md)
web/vendor/               vendored three.js 0.170.0 + post-processing & GLTFLoader addons (MIT, see THREE-LICENSE.txt)
tools/gen_textures.py     seamless albedo + normal-map generator for all 12 texture layers
web/assets/tex/           generated PNGs (dead forest floor, dirt, cobble, stone, wood, roof, metal,
                          banner, grunge noise, crystal, bark, fog)
```

### Blood → Three.js bridge

The Blood core keeps its state behind an opaque `std.hot` handle. Exports (`zg_new`,
`zg_reset`, `zg_place`, `zg_upgrade`, `zg_sell`, `zg_start_wave`, `zg_step`, `zg_snapshot`)
take plain C ABI arguments. Each frame JS decodes a compact little-endian snapshot (HUD
numbers, 12 tower records, enemies, projectiles, drained events) and drives the 3D scene:
towers/projectiles/zombies are synced by id, events spawn muzzle flashes, explosions, frost
bursts, lightning bolts, blood/toxic gas, decals and screen shake.

Zombies roam freely: Blood spawns each enemy at a random point on the map perimeter, assigns a
random target point on the castle wall ring (192 px radius), and steers it toward that point
with cheap per-neighbour separation so crowds spread out naturally. `t` tracks distance walked
for walk-cycle animation and towers prioritise enemies closest to the castle. Only two cobbled
roads exist in the world geometry (to the west and south-east gates), using the same cobble
texture/scale as the courtyard floor. Procedural seeded low-poly mountain ridges frame the
horizon and change every restart.

### 3D rendering

- **Scene & camera** — perspective three-quarter camera framing a 320×200-unit world scaled 0.25
  from sim coordinates, with smooth mouse-wheel/pinch/keyboard zoom (0.62×–1.75× distance). Fog,
  ACES tone mapping, shadow-mapped cool moon directional light, hemisphere + ambient fill, and
  ~18 dynamic point lights (castle tower braziers, keep, four roadside bonfires, a graveyard
  spirit light, built tower glows, muzzle/explosion/lightning flashes, projectile light, boss aura).
- **Castle & terrain** — procedural 3D curtain wall with merlons, eight round wall towers with
  crenellations, arrow-loop windows and slate cone roofs, eight gatehouses with timber doors and
  braziers, a tiered central keep with turrets, banners and framed mullioned windows (warm/dim/
  unlit mix); two complete cobbled roads with shoulders/kerbs, circular courtyard; dead forest
  props and seeded procedural mountain ridges framing the horizon, merged by material into a
  handful of static draw calls.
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
  follows the wall face (178.5 px) and the protruding gatehouses (188 px) at each of the 8 gates,
  separation (14 px) matches the smaller bodies, and steering slides around raised tower pads and
  the four walled crypts (`CRYPTS` in config.js, mirrored in the wasm core) instead of clipping
  through them.
- **Performance** — static geometry merged by material; one draw call and shared geometry/textures
  per zombie template; fixed light pools; pixel ratio capped at 1 for speed (~60 fps in headless
  Chrome/Metal with active waves; uncapped 70–180 fps).

World textures are generated by `tools/gen_textures.py` (periodic Worley/fBm noise → albedo +
derived normal maps). Character models live in `web/assets/models/` and are CC0 (see
`web/assets/models/CREDITS.md`).

## Tests

`blood test` runs the native simulation suite: eight-lane road construction, build/upgrade/sell
economy, wave spawning and combat resolution, snapshot wire format, and defeat handling.
`blood check` and `blood lint` are clean (`blood-lint.json` allows intentional `Copy` on the
fixed-size simulation records used with the hot-box snapshot path).
