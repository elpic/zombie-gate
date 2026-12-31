#!/usr/bin/env python3
"""Rebuild matching normal maps for the FAL/Qwen-enhanced 1024px albedo textures.

The albedo PNGs in web/assets/tex/ were enhanced from the original 256px procedural layers with
fal.ai `alibaba/qwen-image-3.5/edit` (image-consistency edits). This script derives tangent-space
normal maps from each albedo's periodic luminance height so every upgraded layer keeps its
original normal-map contract with world3d.js.
"""
import os
import numpy as np
from PIL import Image, ImageFilter

TEX = os.path.join(os.path.dirname(__file__), "..", "web", "assets", "tex")
STRENGTH = {
    "stone": 4.6, "roof": 4.2, "wood": 3.6, "cobble": 5.0,
    "grass": 3.0, "dirt": 4.2, "bark": 5.2, "metal": 2.8,
    "banner": 2.4, "crystal": 3.8, "plaster": 2.8, "thatch": 4.8,
}


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
    nx, ny, nz = -dx, -dy, np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / ln, ny / ln, nz / ln], axis=-1)
    return np.clip((n * 0.5 + 0.5) * 255, 0, 255).astype(np.uint8)


def main():
    for name, strength in STRENGTH.items():
        src = os.path.join(TEX, f"{name}_albedo.png")
        if not os.path.exists(src):
            continue
        im = Image.open(src).convert("RGB")
        lum = np.asarray(im.convert("L"), dtype=np.float32) / 255.0
        tile = np.tile(lum, (3, 3))
        blurred = np.asarray(
            Image.fromarray((tile * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.6)),
            dtype=np.float32,
        ) / 255.0
        base = blurred[im.height:2 * im.height, im.width:2 * im.width]
        height = 0.72 * base + 0.28 * lum
        out = normal_from_height(height, strength)
        Image.fromarray(out, "RGB").save(os.path.join(TEX, f"{name}_normal.png"))
        print(f"{name}: {im.size[0]}px normal rebuilt")


if __name__ == "__main__":
    main()
