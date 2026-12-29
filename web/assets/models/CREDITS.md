# Zombie character models — credits & license

All models in this folder are from the Mint free 3D model library (https://mint.gg) and are
dedicated to the public domain under **CC0 1.0 Universal** (https://creativecommons.org/publicdomain/zero/1.0/).
No attribution is required; sources are recorded here for provenance.

| File | Source | Notes |
| --- | --- | --- |
| `zombie_man.glb` | https://mint.gg/free-3d-models/realistic-zombie-man | Realistic Zombie Man — walker, brute and bloater base |
| `zombie_woman.glb` | https://mint.gg/free-3d-models/zombie-woman-character | Zombie Woman Character — walker variant |
| `zombie_worker.glb` | https://mint.gg/free-3d-models/zombie-office-worker | Zombie Office Worker — walker variant; display plinth stripped at load |
| `zombie_crawler.glb` | https://mint.gg/free-3d-models/crawling-zombie | Crawling Zombie — fast crawler enemy |
| `undead_knight.glb` | https://mint.gg/free-3d-models/armored-skeleton-knight | Armored Skeleton Knight — Gatebreaker boss |

At runtime `loadZombieModels()` in `web/world3d.js` downscales the embedded textures, strips the
worker's plinth, and derives the brute/bloater geometry variants via vertex deformation.
`web/vendor/jsm/loaders/GLTFLoader.js` and `web/vendor/jsm/utils/BufferGeometryUtils.js` are
vendored from three.js r170 (MIT, see `web/vendor/THREE-LICENSE.txt`).
