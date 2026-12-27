"""Werkt de beelden van tools/fotos.js af: speler samenvoegen, ronde hoeken, kleiner. Resultaat in docs/."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).parent.parent
WIDE = 1800


def finish(im, to):
    im = im.convert('RGB').resize((WIDE, round(im.height * WIDE / im.width)), Image.LANCZOS)
    big = Image.new('L', (im.width * 2, im.height * 2), 0)
    ImageDraw.Draw(big).rounded_rectangle((0, 0, big.width - 1, big.height - 1), 40, fill=255)
    im.putalpha(big.resize(im.size, Image.LANCZOS))
    edge = Image.new('RGBA', im.size)
    ImageDraw.Draw(edge).rounded_rectangle((0, 0, im.width - 1, im.height - 1), 20, outline=(128, 128, 128, 70), width=2)
    Image.alpha_composite(im, edge).save(to, quality=84, method=4)


for lang in ('en', 'nl'):
    src, dst = root / 'shots' / 'readme' / lang, root / 'docs' / lang
    dst.mkdir(parents=True, exist_ok=True)
    for f in src.glob('*-*.png'):
        if f.stem.endswith(('-light', '-dark')):
            finish(Image.open(f), dst / f'{f.stem}.webp')
        elif f.stem.endswith('-beeld'):
            name = f.stem.removesuffix('-beeld')
            film, keys = Image.open(f).convert('RGBA'), Image.open(src / f'{name}-knoppen.png').convert('RGBA')
            finish(Image.alpha_composite(film.resize(keys.size), keys), dst / f'{name}.webp')
print(sum(f.stat().st_size for f in (root / 'docs').rglob('*.webp')) // 1024, 'kB')
