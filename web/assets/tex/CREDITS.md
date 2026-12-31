# Texture layer provenance

The 12 gameplay texture layers were enhanced from the original 256×256 procedural layers to
**1024×1024** with fal.ai **Qwen Image 3.5 Edit** (`alibaba/qwen-image-3.5/edit`) using the
original layer as the consistency reference image, keeping each layer's palette, pattern scale
and seamless tiling. Matching normal maps were rebuilt from the new albedos by
`tools/fal_texture_maps.py`.

| Layer | Size | Source | Notes |
| --- | --- | --- | --- |
| stone | 1024² | Qwen 3.5 edit (seed 101) | weathered medieval ashlar castle masonry |
| cobble | 1024² | Qwen 3.5 edit (seed 201) | worn cobblestone road |
| roof | 1024² | Qwen 3.5 edit (seed 202) | dark overlapping slate shingles |
| wood | 1024² | Qwen 3.5 edit (seed 203) | weathered oak planks / doors |
| grass | 1024² | Qwen 3.5 edit (seed 204) | dark mossy forest ground |
| dirt | 1024² | Qwen 3.5 edit (seed 214) | damp forest soil / path shoulders |
| bark | 1024² | Qwen 3.5 edit (seed 206) | dead oak bark |
| metal | 1024² | Qwen 3.5 edit (seed 207) | forged dark iron |
| banner | 1024² | Qwen 3.5 edit (seed 208) | worn heraldic crimson/gold cloth |
| crystal | 1024² | Qwen 3.5 edit (seed 209) | icy faceted crystal |
| plaster | 1024² | Qwen 3.5 edit (seed 215) | aged cream lime-plaster cottage walls |
| thatch | 1024² | Qwen 3.5 edit (seed 216) | golden-brown layered straw thatch |

`noise_*` and `fog_*` remain the original procedural utility sprites.
