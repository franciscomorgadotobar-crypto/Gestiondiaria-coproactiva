from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.recordingPen import DecomposingRecordingPen

# jsPDF requiere contornos TrueType estáticos; conservamos las familias originales.
root = Path(__file__).resolve().parents[1] / 'public' / 'fonts'
out = root / 'pdf'
out.mkdir(parents=True, exist_ok=True)
for weight in (300, 600, 700):
    f = TTFont(root / 'Montserrat-VariableFont_wght.ttf')
    f = instantiateVariableFont(f, {'wght': weight}, inplace=True, updateFontNames=True)
    f.save(out / f'Montserrat-{weight}.ttf')
    f.close()
for style, weight in [('Regular', 400), ('Bold', 700)]:
    f = TTFont(root / f'SourceSansPro-{style}.otf')
    order = f.getGlyphOrder()
    gs = f.getGlyphSet()
    glyphs = {}
    for name in order:
        rec = DecomposingRecordingPen(gs)
        gs[name].draw(rec)
        pen = TTGlyphPen(None)
        rec.replay(Cu2QuPen(pen, max_err=1.0, reverse_direction=True))
        glyphs[name] = pen.glyph()
    fb = FontBuilder(f['head'].unitsPerEm, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(f.getBestCmap())
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(f['hmtx'].metrics)
    h = f['hhea']
    fb.setupHorizontalHeader(ascent=h.ascent, descent=h.descent, lineGap=h.lineGap)
    fb.setupNameTable({'familyName':'Source Sans Pro', 'styleName':style, 'uniqueFontIdentifier':f'Coproactiva-PDF-SourceSansPro-{style}', 'fullName':f'Source Sans Pro {style}', 'psName':f'SourceSansPro-{style}'})
    os2 = f['OS/2']
    fb.setupOS2(sTypoAscender=os2.sTypoAscender,sTypoDescender=os2.sTypoDescender,sTypoLineGap=os2.sTypoLineGap,usWinAscent=os2.usWinAscent,usWinDescent=os2.usWinDescent,usWeightClass=weight,fsSelection=os2.fsSelection,fsType=os2.fsType)
    fb.setupPost()
    fb.font['head'].macStyle = f['head'].macStyle
    fb.save(out / f'SourceSansPro-{weight}.ttf')
    f.close()
