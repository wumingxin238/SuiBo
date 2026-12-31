"""Generate the SuiBo app icon (PNG + multi-resolution Windows ICO).

Uses Pillow + numpy only. The artwork is drawn at 1024px and downsampled with
Lanczos so the ring and play mark stay crisp at every Windows icon size.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)
SIZE = 1024


def gradient(size: int, stops: list[tuple[float, str]]) -> Image.Image:
    """A diagonal top-left -> bottom-right gradient."""
    rows, cols = np.mgrid[0:size, 0:size].astype(np.float32) / (size - 1)
    t = np.clip((rows * 0.52 + cols * 0.48), 0, 1)
    positions = [item[0] for item in stops]
    colors = np.array(
        [[int(item[1][i : i + 2], 16) for i in (1, 3, 5)] for item in stops],
        dtype=np.float32,
    )
    out = np.zeros((size, size, 3), dtype=np.float32)
    for channel in range(3):
        out[..., channel] = np.interp(t, positions, colors[:, channel])
    return Image.fromarray(out.astype(np.uint8), "RGB")


def radial_glow(base: Image.Image, center: tuple[float, float], radius: float, color: tuple[int, int, int], strength: float) -> None:
    """Screen a soft radial glow onto a base RGBA image."""
    size = base.width
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    dist = np.sqrt((xx - center[0]) ** 2 + (yy - center[1]) ** 2) / radius
    alpha = np.clip(1 - dist, 0, 1) ** 2.2 * strength
    arr = np.asarray(base, dtype=np.float32).copy()
    for channel in range(3):
        arr[..., channel] = arr[..., channel] * (1 - alpha) + color[channel] * alpha
    base.paste(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA"))


# Rounded-square body
mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle((56, 56, 968, 968), radius=228, fill=255)
body = gradient(SIZE, [(0.0, "#29203a"), (0.48, "#141729"), (1.0, "#090d19")]).convert("RGBA")
radial_glow(body, (805, 232), 520, (255, 144, 98), 0.36)
radial_glow(body, (212, 830), 500, (133, 98, 255), 0.34)

# Soft halo behind the badge
halo = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
halo_draw = ImageDraw.Draw(halo)
halo_draw.ellipse((202, 206, 822, 826), fill=(255, 98, 112, 105))
halo = halo.filter(ImageFilter.GaussianBlur(54))

# Main warm-gradient ring badge
badge_mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(badge_mask).ellipse((206, 206, 818, 818), fill=255)
badge = gradient(SIZE, [(0.0, "#ffbd70"), (0.42, "#ff7e62"), (0.78, "#f44778"), (1.0, "#b052e8")]).convert("RGBA")
badge.putalpha(badge_mask)
# Subtle highlight arc at the top-left and a shade at the bottom
highlight = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
hd = ImageDraw.Draw(highlight)
hd.arc((228, 228, 796, 796), 195, 305, fill=(255, 255, 255, 120), width=16)
highlight = highlight.filter(ImageFilter.GaussianBlur(3))
badge = Image.alpha_composite(badge, highlight)

# Inner dark disc creates the vinyl-like ring
inner_mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(inner_mask).ellipse((300, 300, 724, 724), fill=255)
inner = gradient(SIZE, [(0.0, "#1e1b32"), (1.0, "#111222")]).convert("RGBA")
inner.putalpha(inner_mask)
# Thin inner rim
rim = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
ImageDraw.Draw(rim).ellipse((300, 300, 724, 724), outline=(255, 255, 255, 54), width=8)
# Faint groove marks on the ring (kept subtle at app-icon sizes)
grooves = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
gd = ImageDraw.Draw(grooves)
for inset in (44, 72, 100):
    gd.ellipse((242 - inset / 2, 242 - inset / 2, 782 + inset / 2, 782 + inset / 2), outline=(24, 20, 48, 32), width=5)

art = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
art.alpha_composite(halo)
art.alpha_composite(badge)
art.alpha_composite(grooves)
art.alpha_composite(inner)
art.alpha_composite(rim)

# Rounded play mark, slightly right of center for optical balance
play_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
pd = ImageDraw.Draw(play_layer)
polygon = [(454, 390), (454, 634), (684, 512)]
pd.polygon(polygon, fill=(255, 253, 249, 255))
# Round the three vertices explicitly so the mark reads as a soft "play" glyph.
glow_color = (255, 253, 249, 255)
for index, point in enumerate(polygon):
    nxt = polygon[(index + 1) % len(polygon)]
    pd.line([point, nxt], fill=glow_color, width=48)
for px, py in polygon:
    pd.ellipse((px - 24, py - 24, px + 24, py + 24), fill=glow_color)
art.alpha_composite(play_layer)

# Small accent sparkle (top right) echoing the "auto" flow of the playlist
spark = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
sd = ImageDraw.Draw(spark)
sd.ellipse((812, 152, 888, 228), fill=(255, 252, 239, 240))
spark_glow = spark.filter(ImageFilter.GaussianBlur(12))
art.alpha_composite(spark_glow)
art.alpha_composite(spark)

# Compose over transparent canvas, apply rounded body mask.
canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
canvas.alpha_composite(art)
canvas.putalpha(mask)
# Add a soft inner border
border = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
ImageDraw.Draw(border).rounded_rectangle((58, 58, 966, 966), radius=226, outline=(255, 255, 255, 44), width=5)
canvas = Image.alpha_composite(canvas, Image.composite(border, Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0)), mask))

master = canvas.resize((512, 512), Image.Resampling.LANCZOS)
master.save(ASSETS / "icon.png", optimize=True)

# Multi-resolution ICO: hand-drawn 1024 master is downsampled for each size.
ico_sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)]
frames = [canvas.resize(size, Image.Resampling.LANCZOS) for size in ico_sizes]
frames[0].save(ASSETS / "icon.ico", format="ICO", sizes=ico_sizes, append_images=frames[1:])
print("icon.png and icon.ico written to", ASSETS)
