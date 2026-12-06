"""Render the FitTwin Food Journal app icons into web/public.

The icon is a plate drawn as a portion gauge: the inner rim is a ruled ring and the
clay arc is how much of the serving was eaten, the same ink-on-a-rule motif the
journal uses for its daily ledger.

Requires Pillow: python3 -m pip install pillow
Usage: python3 scripts/make-icons.py
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

SIZE = 512
SCALE = 4
CLAY = (166, 61, 34, 255)
CLAY_DOT = (124, 42, 22, 255)
PAPER = (255, 252, 246, 255)
INK = (31, 28, 25, 255)

PLATE_RADIUS = 156
PLATE_LINE = 12
RIM_RADIUS = 96
RIM_LINE = 8
ARC_WIDTH = 26
PORTION = 0.68


def s(value):
    return int(round(value * SCALE))


def ellipse(draw, cx, cy, r, fill=None, outline=None, width=0):
    draw.ellipse([s(cx - r), s(cy - r), s(cx + r), s(cy + r)], fill=fill, outline=outline, width=s(width))


def arc(draw, cx, cy, r, start, end, fill, width):
    """Round-capped arc whose centre line sits at radius r."""
    outer = r + width / 2
    draw.arc([s(cx - outer), s(cy - outer), s(cx + outer), s(cy + outer)], start, end, fill=fill, width=s(width))
    for angle in (start, end):
        ellipse(draw, cx + r * math.cos(math.radians(angle)), cy + r * math.sin(math.radians(angle)), width / 2, fill=fill)


def render():
    image = Image.new('RGBA', (s(SIZE), s(SIZE)), CLAY)
    draw = ImageDraw.Draw(image)
    for y in range(16, SIZE, 32):
        for x in range(16, SIZE, 32):
            ellipse(draw, x, y, 1.5, fill=CLAY_DOT)
    centre = SIZE / 2
    ellipse(draw, centre, centre, PLATE_RADIUS, fill=PAPER, outline=INK, width=PLATE_LINE)
    ellipse(draw, centre, centre, RIM_RADIUS, outline=INK, width=RIM_LINE)
    arc(draw, centre, centre, RIM_RADIUS, -90, -90 + 360 * PORTION, CLAY, ARC_WIDTH)
    return image.resize((SIZE, SIZE), Image.LANCZOS)


def main():
    out = Path(__file__).resolve().parent.parent / 'web' / 'public'
    icon = render()
    icon.save(out / 'journal-512.png')
    icon.resize((192, 192), Image.LANCZOS).save(out / 'journal-192.png')
    print(f'Wrote journal-512.png and journal-192.png to {out}')


if __name__ == '__main__':
    main()
