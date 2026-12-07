"""Render the FitTwin Food Journal app icons into web/public.

The icon is the FitTwin viewfinder (four corner brackets) framing a plate. The plate's
inner rim is a progress ring: a light track, a clay arc for the share eaten, and a
slider knob at the leading end. A fork and spoon sit on the plate. Behind everything,
a huge F set in the journal's own typeface fills the background in a lighter shade of
the same clay, flush to the left edge. Colours are the journal's own: clay, paper
white and ink.

Requires Pillow: python3 -m pip install pillow
Usage: python3 scripts/make-icons.py
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SIZE = 512
SCALE = 4
CLAY = (166, 61, 34, 255)
CLAY_LIGHT = (182, 96, 74, 255)
TRACK = (228, 195, 182, 255)
PAPER = (255, 252, 246, 255)
INK = (31, 28, 25, 255)

CENTRE = SIZE / 2
# Background letter: full icon height, flush to the left edge
FONT = ROOT / 'web' / 'src' / 'fonts' / 'BalsamiqSans-Bold.woff2'
# Viewfinder
BRACKET_HALF = 140
BRACKET_ARM = 46
BRACKET_THICK = 16
BRACKET_LINE = 5
# Plate and progress ring
PLATE_RADIUS = 100
PLATE_LINE = 10
RING_RADIUS = 70
RING_WIDTH = 20
PORTION = 0.68
KNOB_RADIUS = 12
KNOB_LINE = 5.5
# Cutlery
UTENSIL_LENGTH = 84
UTENSIL_HEAD = 27
UTENSIL_GAP = 22
UTENSIL_LINE = 4.5


def s(value):
    return int(round(value * SCALE))


def ellipse(draw, cx, cy, rx, ry=None, fill=None, outline=None, width=0):
    ry = rx if ry is None else ry
    draw.ellipse([s(cx - rx), s(cy - ry), s(cx + rx), s(cy + ry)], fill=fill, outline=outline, width=s(width))


def box(draw, x0, y0, x1, y1, radius, fill):
    draw.rounded_rectangle([s(x0), s(y0), s(x1), s(y1)], radius=s(radius), fill=fill)


def outlined(draw, shapes, line):
    """Draw a union of shapes with one ink outline: ink expansions first, paper fills second."""
    for kind, *values in shapes:
        if kind == 'box':
            x0, y0, x1, y1, radius = values
            box(draw, x0 - line, y0 - line, x1 + line, y1 + line, radius + line, INK)
        else:
            cx, cy, rx, ry = values
            ellipse(draw, cx, cy, rx + line, ry + line, fill=INK)
    for kind, *values in shapes:
        if kind == 'box':
            x0, y0, x1, y1, radius = values
            box(draw, x0, y0, x1, y1, radius, PAPER)
        else:
            cx, cy, rx, ry = values
            ellipse(draw, cx, cy, rx, ry, fill=PAPER)


def fork(cx, top, length, head):
    tine = head * 0.2
    gap = (head - 3 * tine) / 2
    handle = head * 0.42
    shapes = [('box', cx - head / 2 + i * (tine + gap), top, cx - head / 2 + i * (tine + gap) + tine, top + length * 0.3, tine / 2) for i in range(3)]
    shapes.append(('box', cx - head / 2, top + length * 0.24, cx + head / 2, top + length * 0.45, head * 0.24))
    shapes.append(('box', cx - handle / 2, top + length * 0.38, cx + handle / 2, top + length, handle / 2))
    return shapes


def spoon(cx, top, length, head):
    handle = head * 0.42
    return [('ellipse', cx, top + length * 0.25, head * 0.5, length * 0.25),
            ('box', cx - handle / 2, top + length * 0.42, cx + handle / 2, top + length, handle / 2)]


def brackets(cx, cy, half, arm, thick):
    shapes = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = cx + sx * half, cy + sy * half
            shapes.append(('box', min(x, x - sx * arm), min(y, y - sy * thick), max(x, x - sx * arm), max(y, y - sy * thick), thick * 0.45))
            shapes.append(('box', min(x, x - sx * thick), min(y, y - sy * arm), max(x, x - sx * thick), max(y, y - sy * arm), thick * 0.45))
    return shapes


def progress_ring(draw, cx, cy, radius, width, share, knob, knob_line):
    ellipse(draw, cx, cy, radius + width / 2, outline=TRACK, width=width)
    start, end = -90, -90 + 360 * share
    outer = radius + width / 2
    draw.arc([s(cx - outer), s(cy - outer), s(cx + outer), s(cy + outer)], start, end, fill=CLAY, width=s(width))
    for angle in (start, end):
        ellipse(draw, cx + radius * math.cos(math.radians(angle)), cy + radius * math.sin(math.radians(angle)), width / 2, fill=CLAY)
    ellipse(draw, cx + radius * math.cos(math.radians(end)), cy + radius * math.sin(math.radians(end)), knob, fill=PAPER, outline=INK, width=knob_line)


def background_letter(image):
    """A full-height F in the journal's typeface, in a lighter clay, flush to the left edge."""
    probe = ImageFont.truetype(str(FONT), 400)
    _, top, _, bottom = probe.getbbox('F')
    font = ImageFont.truetype(str(FONT), round(400 * SCALE * SIZE / (bottom - top)))
    canvas = Image.new('L', (s(SIZE) * 2, s(SIZE) * 2), 0)
    ImageDraw.Draw(canvas).text((s(SIZE) // 2, s(SIZE) // 2), 'F', font=font, fill=255)
    glyph = canvas.crop(canvas.getbbox())
    image.paste(CLAY_LIGHT, (0, (s(SIZE) - glyph.height) // 2), glyph)


def render():
    image = Image.new('RGBA', (s(SIZE), s(SIZE)), CLAY)
    draw = ImageDraw.Draw(image)
    background_letter(image)
    outlined(draw, brackets(CENTRE, CENTRE, BRACKET_HALF, BRACKET_ARM, BRACKET_THICK), BRACKET_LINE)
    ellipse(draw, CENTRE, CENTRE, PLATE_RADIUS, fill=PAPER, outline=INK, width=PLATE_LINE)
    progress_ring(draw, CENTRE, CENTRE, RING_RADIUS, RING_WIDTH, PORTION, KNOB_RADIUS, KNOB_LINE)
    top = CENTRE - UTENSIL_LENGTH / 2
    outlined(draw, fork(CENTRE - UTENSIL_GAP, top, UTENSIL_LENGTH, UTENSIL_HEAD) + spoon(CENTRE + UTENSIL_GAP, top, UTENSIL_LENGTH, UTENSIL_HEAD), UTENSIL_LINE)
    return image.resize((SIZE, SIZE), Image.LANCZOS)


def round_corners(image, radius_ratio=0.225):
    """Apply smooth supersampled iOS-style rounded corners for README/web display."""
    w, h = image.size
    hi_w, hi_h = w * SCALE, h * SCALE
    mask = Image.new('L', (hi_w, hi_h), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, hi_w - 1, hi_h - 1],
        radius=int(round(min(hi_w, hi_h) * radius_ratio)),
        fill=255,
    )
    mask = mask.resize((w, h), Image.LANCZOS)
    rounded = image.copy()
    rounded.putalpha(mask)
    return rounded


def main():
    out = ROOT / 'web' / 'public'
    icon = render()
    icon.save(out / 'journal-512.png')
    icon.resize((192, 192), Image.LANCZOS).save(out / 'journal-192.png')
    round_corners(icon).save(out / 'journal-icon-rounded.png')
    print(f'Wrote journal-512.png, journal-192.png, and journal-icon-rounded.png to {out}')


if __name__ == '__main__':
    main()
