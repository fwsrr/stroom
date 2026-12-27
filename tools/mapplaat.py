# Tekent de plaatjes voor de mappen in Infuse: de golf uit het logo als duin. python tools/mapplaat.py
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), '..', 'build', 'tv')
hexa = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

def scene(w, h, name, sky, sun, back, front, at, people, dark):
    S = 2
    W, H = w * S, h * S
    y, x = np.mgrid[0:H, 0:W].astype(float)
    u, v = x / W, y / H
    r = min(W, H)
    mix = lambda a, b, t: a + (b - a) * t[..., None]

    # Lucht: donker boven, gloed achter de duinen
    cx, cy, rad = at[0] * W, at[1] * H, at[2] * r
    d = np.hypot(x - cx, y - cy)
    img = mix(hexa(sky[0]), hexa(sky[1]), smooth(.1, .95, v))
    img = mix(img, hexa(sky[2]), .62 * np.exp(-(np.maximum(d - rad, 0) / (.42 * r)) ** 1.25))
    # Zon: van licht naar koraal
    t = smooth(cy - rad, cy + rad, y)
    disc = mix(hexa(sun[0]), hexa(sun[1]), t)
    img = mix(img, disc, smooth(rad + S, rad - S, d))

    def wave(base, amp, phase, freq): return base + amp * np.sin((u[0] * freq + phase) * 2 * np.pi)
    # Verre duin
    b = wave(*back[2]) * H
    c = mix(hexa(back[0]), hexa(back[1]), smooth(0, .4, v - b[None] / H))
    img = mix(img, c, smooth(-S, S, y - b[None]))
    # Voorste duin, met het verloop uit het logo
    f = wave(*front[3]) * H
    glow = smooth(.05, .95, u * .8 + (v - f[None] / H) * .7)
    c = np.where(glow[..., None] < .5, mix(hexa(front[0]), hexa(front[1]), glow * 2), mix(hexa(front[1]), hexa(front[2]), glow * 2 - 1))
    corner = np.exp(-(((u - 1.02) / .5) ** 2 + ((v - 1.04) / .34) ** 2))
    c = mix(c, hexa(dark[0]), .8 * corner)
    img = mix(img, c, smooth(-S, S, y - f[None]))
    pic = Image.fromarray(np.clip(img, 0, 255).astype('uint8'))

    # Figuurtjes op de top, met een lange schaduw naar je toe
    size = .115 * r
    for px, k in people:
        X = px * W; Y = f[int(X)] + size * .03; s = size * k
        shade = Image.new('L', (W, H), 0)
        ImageDraw.Draw(shade).polygon([(X - s * .1, Y), (X + s * .1, Y), (X - s * .12, Y + s * 2.6), (X - s * .75, Y + s * 2.6)], fill=120)
        fade = np.asarray(shade.filter(ImageFilter.GaussianBlur(s * .035)), float) * np.clip(1 - (y - Y) / (s * 2.6), 0, 1)
        fade *= y > f[None]
        pic.paste(Image.new('RGB', (W, H), dark[1]), mask=Image.fromarray(fade.astype('uint8')))
        g = ImageDraw.Draw(pic); ink = '#1b1412'
        g.ellipse([X - s * .075, Y - s, X + s * .075, Y - s * .83], fill=ink)
        g.polygon([(X - s * .055, Y - s * .84), (X + s * .055, Y - s * .84), (X + s * .13, Y - s * .7), (X + s * .19, Y - s * .2), (X - s * .17, Y - s * .2), (X - s * .13, Y - s * .7)], fill=ink)
        g.polygon([(X - s * .1, Y - s * .25), (X - s * .005, Y - s * .25), (X - s * .03, Y), (X - s * .11, Y)], fill=ink)
        g.polygon([(X + s * .1, Y - s * .25), (X + s * .005, Y - s * .25), (X + s * .03, Y), (X + s * .11, Y)], fill=ink)

    pic = pic.resize((w, h), Image.LANCZOS)
    grain = np.random.default_rng(7).normal(0, 2.2, (h, w, 1)) # tegen strepen in het verloop op een grote tv
    Image.fromarray(np.clip(np.asarray(pic, float) + grain, 0, 255).astype('uint8')).save(os.path.join(OUT, name), quality=93, subsampling=0)

os.makedirs(OUT, exist_ok=True)
warm = dict(sky=('#151010', '#2a1815', '#b9523f'), sun=('#ffe6c8', '#ee8a6b'), dark=('#3a1f1a', '#5a2a22'))
cool = dict(sky=('#0f1116', '#181e2b', '#4f6fa8'), sun=('#f4f1ea', '#9db7e0'), dark=('#161c30', '#26345c'))
F = ('#fddcbb', '#e9866b', '#a8473a')
G = ('#d9e4f4', '#7f9fd0', '#34487a')
scene(1228, 692, 'films-breed.jpg', **warm, back=('#8d3f34', '#5a2822', (.67, .05, .60, .8)), front=(*F, (.775, .085, .16, .92)), at=(.66, .42, .31), people=[(.605, 1.15)])
scene(1000, 1500, 'films-staand.jpg', **warm, back=('#8d3f34', '#5a2822', (.635, .03, .60, .8)), front=(*F, (.735, .055, .16, .92)), at=(.62, .50, .30), people=[(.605, 1.15)])
scene(1228, 692, 'series-breed.jpg', **cool, back=('#2f436f', '#1d2a48', (.67, .05, .60, .8)), front=(*G, (.775, .085, .16, .92)), at=(.66, .42, .31), people=[(.565, 1.15), (.615, .92), (.655, .72)])
scene(1000, 1500, 'series-staand.jpg', **cool, back=('#2f436f', '#1d2a48', (.635, .03, .60, .8)), front=(*G, (.735, .055, .16, .92)), at=(.62, .50, .30), people=[(.52, 1.15), (.62, .92), (.70, .72)])
