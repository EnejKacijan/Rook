"""Generate the iOS home-screen launch images in public/startup/.

iOS ignores the manifest background color and shows a white screen while an
installed web app starts, unless it finds an apple-touch-startup-image for the
exact device size. These are plain ROOK backgrounds (Light and Dark), so the
system launch screen hands off to index.html's launch surface without a white
flash. The mark is drawn by the page itself, never baked into the image.

Run: python3 scripts/generate-launch-images.py  (prints the <link> tags)
"""
from pathlib import Path
from PIL import Image

# (CSS width, CSS height, device pixel ratio) — portrait iPhones in use.
DEVICES = [
    (440, 956, 3),  # 16 Pro Max, 17 Pro Max
    (430, 932, 3),  # 14 Pro Max, 15 Plus/Pro Max, 16 Plus
    (420, 912, 3),  # iPhone Air
    (402, 874, 3),  # 16 Pro, 17, 17 Pro
    (393, 852, 3),  # 14 Pro, 15, 15 Pro, 16
    (428, 926, 3),  # 12/13 Pro Max, 14 Plus
    (390, 844, 3),  # 12, 13, 14, 16e
    (414, 896, 3),  # XS Max, 11 Pro Max
    (414, 896, 2),  # XR, 11
    (375, 812, 3),  # X, XS, 11 Pro, 12/13 mini
    (414, 736, 3),  # 6/7/8 Plus
    (375, 667, 2),  # 6/7/8, SE 2nd/3rd gen
    (320, 568, 2),  # SE 1st gen
]
# Same values as the pre-paint colors in index.html (standard style).
SCHEMES = {"light": "#f6f5f2", "dark": "#111413"}

out = Path(__file__).resolve().parent.parent / "public" / "startup"
out.mkdir(parents=True, exist_ok=True)
links = []
for width, height, ratio in DEVICES:
    for scheme, color in SCHEMES.items():
        name = f"rook-{width}x{height}@{ratio}x-{scheme}.png"
        rgb = tuple(int(color[i:i + 2], 16) for i in (1, 3, 5))
        image = Image.new("P", (width * ratio, height * ratio), 0)
        image.putpalette(list(rgb))  # one exact color, no dithering
        image.save(out / name)
        links.append(
            f'    <link rel="apple-touch-startup-image" href="/startup/{name}" media="(device-width: {width}px) and '
            f'(device-height: {height}px) and (-webkit-device-pixel-ratio: {ratio}) and (orientation: portrait) and '
            f'(prefers-color-scheme: {scheme})" />'
        )
print("\n".join(links))
