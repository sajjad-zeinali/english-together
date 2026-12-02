"""Generate the small set of PNG icons used by the PWA manifest.

Run with: python scripts/generate_icons.py
Requires Pillow (only used at development time, never by the application).
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

BACKGROUND = (79, 70, 229, 255)  # indigo-600
FOREGROUND = (255, 255, 255, 255)


def font_for(size: int) -> ImageFont.ImageFont:
    for path in (
        "C:/Windows/Fonts/arialbd.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def make(size: int, maskable: bool, filename: str) -> None:
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    # Maskable icons must fill the whole canvas; regular icons get a margin.
    inset = int(size * 0.10) if maskable else 0
    radius = int((size - 2 * inset) * 0.22)
    draw.rounded_rectangle(
        (inset, inset, size - inset, size - inset),
        radius=radius,
        fill=BACKGROUND,
    )

    text = "ET"
    text_size = int(size * (0.34 if maskable else 0.40))
    font = font_for(text_size)
    box = draw.textbbox((0, 0), text, font=font)
    width = box[2] - box[0]
    height = box[3] - box[1]
    x = (size - width) / 2 - box[0]
    y = (size - height) / 2 - box[1]
    draw.text((x, y), text, font=font, fill=FOREGROUND)

    image.save(OUT / filename)
    print(f"wrote {filename} ({size}x{size})")


if __name__ == "__main__":
    make(192, False, "icon-192.png")
    make(512, False, "icon-512.png")
    make(192, True, "icon-maskable-192.png")
    make(512, True, "icon-maskable-512.png")
    make(180, False, "apple-touch-icon.png")
