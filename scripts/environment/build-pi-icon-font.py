"""Run with fonttools: build-pi-icon-font.py MESLO.ttf PHOSPHOR.ttf OUTPUT.ttf."""
import sys

from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

base, icons = (TTFont(path) for path in sys.argv[1:3])
codepoints = (
    0xeae8, 0xe7a0, 0xe860, 0xe278, 0xe282, 0xe47e, 0xe1c4, 0xe80e,
    0xe8f2, 0xe3ac, 0xebc6, 0xe256, 0xebe0, 0xe238, 0xe288, 0xe4b4,
    0xeadc, 0xe30c, 0xecbe, 0xe57e, 0xee80, 0xeba6, 0xe608, 0xe4e4,
    0xe4e0, 0xe184, 0xe11e, 0xe124,
)
glyphs = icons.getGlyphSet()
width, _ = base['hmtx'][base.getBestCmap()[ord('M')]]
for index, codepoint in enumerate(codepoints):
    source = icons.getBestCmap()[codepoint]
    outline = icons['glyf'][source]
    cells = 1.8 if index >= 26 else 2.95
    scale = cells * width / max(outline.xMax - outline.xMin, outline.yMax - outline.yMin)
    center_width = 2 if index >= 26 else cells
    left = (center_width * width - (outline.xMax + outline.xMin) * scale) / 2
    baseline = (base['OS/2'].sCapHeight - (outline.yMax + outline.yMin) * scale) / 2
    if index >= 26:
        baseline += width * 0.4
    pen = TTGlyphPen(glyphs)
    glyphs[source].draw(TransformPen(pen, (scale, 0, 0, scale, left, baseline)))
    name = f'phosphor{index}'
    glyph = pen.glyph()
    base['glyf'][name] = glyph
    glyph.recalcBounds(base['glyf'])
    base['hmtx'][name] = (width, glyph.xMin)
    for table in base['cmap'].tables:
        if table.isUnicode():
            table.cmap[0xf8c0 + index] = name

names = base['name']
for record in names.names:
    if record.nameID in (1, 3, 4, 6, 16):
        names.setName(record.toUnicode().replace('MesloLGSDZ', 'PiCardsXLInset' if record.nameID == 6 else 'Pi Cards XL Inset'), record.nameID,
                      record.platformID, record.platEncID, record.langID)
base.save(sys.argv[3])
