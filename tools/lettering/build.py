"""Letter widths and outlines of the heading typeface, for the wheel and the server-drawn covers.

    python -m pip install fonttools brotli
    python tools/lettering/build.py
    pnpm exec prettier --write shared/constants/title-widths.ts
"""
import json
from collections import defaultdict
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).parents[2]
LETTERS = (
    'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'
    'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'
    'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
    '0123456789 .,:;!?-–—−+/%№₽&()«»„“”’'
)
FONTS = ROOT / 'node_modules/@fontsource-variable/geologica/files'

# The rouble sign lives in the extended Latin subset. Titles are set in one weight.
fonts = [
    instantiateVariableFont(TTFont(FONTS / f'geologica-{subset}-wght-normal.woff2'), {'wght': 400})
    for subset in ('cyrillic', 'latin', 'latin-ext')
]


def glyph(letter):
    for font in fonts:
        name = font.getBestCmap().get(ord(letter))
        if name:
            glyphs = font.getGlyphSet()
            scale = 1000 / font['head'].unitsPerEm
            pen = SVGPathPen(glyphs, ntos=lambda value: str(round(value)))
            # Downwards from the height of a capital, like the rest of the drawing.
            glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, 0, 700)))
            return round(glyphs[name].width * scale), pen.getCommands()


drawn = {letter: found for letter in LETTERS if (found := glyph(letter))}

groups = defaultdict(str)
for letter, (width, _) in drawn.items():
    groups[width] += letter
rows = '\n'.join(
    f'  [{width}, {json.dumps(letters, ensure_ascii=False)}],' for width, letters in sorted(groups.items())
)
(ROOT / 'shared/constants/title-widths.ts').write_text(
    '/** Letter widths of Geologica in 1/1000 em, written by tools/lettering/build.py. */\n'
    'export const TITLE_WIDTHS: ReadonlyArray<readonly [width: number, characters: string]> = [\n'
    f'{rows}\n]\n',
    encoding='utf-8',
    newline='\n',
)
(ROOT / 'server/data/title-letters.json').write_text(
    json.dumps(drawn, ensure_ascii=False, indent=0) + '\n', encoding='utf-8', newline='\n'
)
print(len(drawn), 'letters; missing:', ''.join(letter for letter in LETTERS if letter not in drawn) or 'none')
