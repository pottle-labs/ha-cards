"""Red rock backgrounds for pottle-home-card: 7 weather kinds x light/dark, drawn as SVG.
No entity IDs or personal data here; tools/build.py embeds the output in ha-cards.js."""
import base64, random

KINDS = [  # key, label, HA weather states that map to it
    ('clear', 'Clear', 'sunny, clear-night'),
    ('partly', 'Partly cloudy', 'partlycloudy'),
    ('cloudy', 'Cloudy', 'cloudy, fog'),
    ('rain', 'Rain', 'rainy, pouring'),
    ('storm', 'Thunderstorm', 'lightning, lightning-rainy, hail'),
    ('snow', 'Snow', 'snowy, snowy-rainy'),
    ('windy', 'Windy / dust', 'windy, windy-variant, exceptional'),
]

SKY = {
    ('day', 'clear'): ('#4f93d6', '#9cc8ec', '#f6e7cf'),
    ('day', 'partly'): ('#5d9bd6', '#a9cdea', '#f0e3cf'),
    ('day', 'cloudy'): ('#8c9fb1', '#b7c3ce', '#dcd6cc'),
    ('day', 'rain'): ('#6c7d8e', '#95a3b0', '#bfc2c2'),
    ('day', 'storm'): ('#3c4658', '#66707f', '#9a948c'),
    ('day', 'snow'): ('#a6b4c3', '#d0d8e1', '#eef1f4'),
    ('day', 'windy'): ('#b99b78', '#d6b892', '#ead4b2'),
    ('night', 'clear'): ('#0a1330', '#1c2955', '#4a3a62'),
    ('night', 'partly'): ('#0d1633', '#212e58', '#463c62'),
    ('night', 'cloudy'): ('#191e2b', '#292f3f', '#3b3c49'),
    ('night', 'rain'): ('#121824', '#222a39', '#333848'),
    ('night', 'storm'): ('#0b0d16', '#1b1e2e', '#2c2a3a'),
    ('night', 'snow'): ('#1b2537', '#334158', '#4e5a6e'),
    ('night', 'windy'): ('#241b19', '#3a2a24', '#55392d'),
}
# rock palettes: far, mid, cap (white Navajo sandstone band), near, ground
ROCK = {
    'day': ('#d9a087', '#c4573a', '#efdcc8', '#9b3d26', '#b8774f'),
    'day_dull': ('#c3a293', '#a85d47', '#ddd2c6', '#86412f', '#9c7559'),
    'night': ('#4e3238', '#5c2c29', '#8a7b80', '#3c1c1b', '#2a1a18'),
}

W, H = 1400, 400   # wide panorama; phones show the middle (house), wide screens the whole cliff line
HX = 497           # shift of the house drawing so it sits in the middle

def clouds(rng, n, color, op, y0=40, y1=170):
    out = []
    for _ in range(n):
        x, y, w = rng.uniform(-40, W + 40), rng.uniform(y0, y1), rng.uniform(45, 100)
        out.append(f'<g fill="{color}" opacity="{op}"><ellipse cx="{x:.0f}" cy="{y:.0f}" rx="{w:.0f}" ry="{w*0.28:.0f}"/>'
                   f'<ellipse cx="{x+w*0.3:.0f}" cy="{y-w*0.18:.0f}" rx="{w*0.5:.0f}" ry="{w*0.3:.0f}"/>'
                   f'<ellipse cx="{x-w*0.35:.0f}" cy="{y-w*0.08:.0f}" rx="{w*0.4:.0f}" ry="{w*0.22:.0f}"/></g>')
    return ''.join(out)

def skyline(rng, top, var, step=(50, 130), slope=(14, 34), drop=(10, 26)):
    """Flat-topped mesa line across the width. Returns (path points, list of flat tops)."""
    pts, tops, x = [(0, top + rng.uniform(-var, var))], [], 0
    y = pts[0][1]
    while x < W:
        run = rng.uniform(*step); tops.append((x, min(x + run, W), y)); x += run; pts.append((x, y))
        if x >= W: break
        dy = rng.uniform(*drop) * rng.choice((1, -1)); ny = max(top - var, min(top + var, y + dy))
        x += rng.uniform(*slope); y = ny; pts.append((x, y))
    return pts, tops

def mix(a, b, t):
    """Blend two #rrggbb colors; t=0 gives a, t=1 gives b."""
    ca = [int(a[i:i + 2], 16) for i in (1, 3, 5)]; cb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return '#' + ''.join(f'{round(x + (y - x) * t):02x}' for x, y in zip(ca, cb))

def poly(pts, fill, extra=''):
    d = 'M' + ' L'.join(f'{x:.0f} {y:.0f}' for x, y in pts) + f' L{W} {H} L0 {H}Z'
    return f'<path d="{d}" fill="{fill}"{extra}/>'

def scene(mode, kind):
    rng = random.Random(mode + kind)
    geo = random.Random('stgeorge')          # same rocks in every picture
    s1, s2, s3 = SKY[(mode, kind)]
    day = mode == 'day'
    pal = ROCK['night'] if not day else (ROCK['day'] if kind in ('clear', 'partly', 'windy') else ROCK['day_dull'])
    far, mid, cap, near, ground = pal
    p = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMax slice">',
         f'<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{s1}"/><stop offset=".6" stop-color="{s2}"/><stop offset="1" stop-color="{s3}"/></linearGradient></defs>',
         f'<rect width="{W}" height="{H}" fill="url(#s)"/>']
    if not day and kind in ('clear', 'partly'):
        p.append('<g fill="#fff">' + ''.join(f'<circle cx="{rng.uniform(0,W):.0f}" cy="{rng.uniform(5,170):.0f}" r="{rng.uniform(.5,1.5):.1f}" opacity="{rng.uniform(.4,.9):.2f}"/>' for _ in range(150)) + '</g>')
        p.append('<circle cx="860" cy="70" r="16" fill="#f4efe2"/>')
    if day and kind in ('clear', 'partly', 'windy'):
        op = '.55' if kind == 'windy' else '1'
        p.append(f'<g opacity="{op}"><circle cx="860" cy="72" r="38" fill="#fff6d8" opacity=".25"/><circle cx="860" cy="72" r="22" fill="#fff6d8"/></g>')
    if day and kind == 'snow':
        p.append('<circle cx="860" cy="72" r="21" fill="#ffffff" opacity=".35"/>')
    cc = '#ffffff' if day else '#2e3649'
    if kind == 'partly': p.append(clouds(rng, 9, cc, .85 if day else .8))
    if kind == 'cloudy': p.append(clouds(rng, 26, '#e9edf1' if day else '#2a3142', .9, 20, 180))
    if kind in ('rain', 'snow'): p.append(clouds(rng, 28, '#c9d0d6' if day else '#262c3b', .95, 10, 160))
    if kind == 'storm': p.append(clouds(rng, 32, '#5a6170' if day else '#1d2030', .95, 0, 160))
    # the middle of the picture (what a phone shows, x ~460-940) gets its own landmarks:
    # a mountain behind, a tall red butte left of the house, a white sandstone dome right of it
    mtn = mix(far, s2, .45)
    p.append(f'<path d="M300 170 L420 150 L500 118 L560 104 L600 110 L655 88 L700 80 L742 92 L790 86 L850 104 L930 112 L1010 138 L1120 170 L1120 {H} L300 {H}Z" fill="{mtn}"/>')
    if kind == 'snow' or (kind in ('clear', 'partly', 'cloudy') and day):
        op = '.9' if kind == 'snow' else '.55'
        p.append(f'<path d="M640 94 L655 88 L700 80 L742 92 L790 86 L812 94 L790 100 L760 96 L735 104 L700 94 L672 102Z" fill="#fff" opacity="{op}"/>')
    # far ridge, then the red cliffs with white sandstone tops, then a near butte line
    fpts, ftops = skyline(geo, 150, 18, (80, 200), (20, 50), (8, 22))
    p.append(poly(fpts, far, ' opacity=".9"'))
    if kind == 'snow':
        p.append(''.join(f'<path d="M{a:.0f} {y:.0f} L{b:.0f} {y:.0f} L{b-8:.0f} {y+7:.0f} L{a+8:.0f} {y+7:.0f}Z" fill="#fff" opacity=".85"/>' for a, b, y in ftops))
    mpts, mtops = skyline(geo, 190, 20)
    p.append(poly(mpts, mid))
    p.append(''.join(f'<path d="M{a:.0f} {y:.0f} L{b:.0f} {y:.0f} L{b-3:.0f} {y+9:.0f} L{a+3:.0f} {y+9:.0f}Z" fill="{cap}" opacity="{.95 if kind == "snow" else .8}"/>' for a, b, y in mtops))
    p.append('<g stroke="#000" stroke-opacity=".12" stroke-width="1.4">' + ''.join(f'<path d="M0 {y} L{W} {y-14}"/>' for y in (232, 246, 262)) + '</g>')
    # tall butte left of the house: talus slopes, sheer walls, white cap, cross-bedded bands
    butte = mix(mid, near, .25)
    p.append(f'<path d="M420 236 L446 196 L462 172 L470 140 L478 128 L556 124 L566 136 L572 168 L590 194 L626 236Z" fill="{butte}"/>')
    p.append(f'<path d="M478 128 L556 124 L560 136 L474 140Z" fill="{cap}" opacity=".85"/>')
    p.append(f'<g fill="none" stroke="{cap}" stroke-opacity=".22" stroke-width="1.6"><path d="M472 152 Q510 146 566 150"/><path d="M468 164 Q520 156 570 162"/><path d="M466 176 Q500 170 574 176"/></g>')
    p.append('<g stroke="#000" stroke-opacity=".18" stroke-width="1.2"><path d="M500 142 L494 196"/><path d="M536 140 L540 190"/></g>')
    # rounded white sandstone dome (Snow Canyon look) right of the house
    dome = mix(cap, mid, .3 if day else .45)
    p.append(f'<path d="M820 262 C830 222 860 196 896 192 C930 190 954 214 972 262Z" fill="{dome}"/>')
    p.append(f'<g fill="none" stroke="{mid}" stroke-opacity=".35" stroke-width="1.3"><path d="M842 236 Q890 214 950 232"/><path d="M834 248 Q886 226 962 246"/><path d="M866 210 Q898 200 930 210"/></g>')
    # small red spire between them
    p.append(f'<path d="M640 238 L646 206 L650 190 L656 186 L660 200 L664 238Z" fill="{butte}"/>')
    npts, _ = skyline(geo, 272, 14, (60, 160), (30, 70), (6, 18))
    p.append(poly(npts, near))
    p.append(f'<rect x="0" y="322" width="{W}" height="{H-322}" fill="{ground}"/>')
    hc = '#0d1226' if not day else '#4a3a34'
    p.append(f'<g transform="translate({HX},0)">')
    p.append(f'<g fill="{hc}"><path d="M95 330 L95 285 L165 245 L235 285 L235 330Z"/><rect x="235" y="295" width="70" height="35"/><path d="M228 297 L270 272 L312 297Z"/></g>')
    p.append(f'<g fill="{hc}"><path d="M346 330 C347 300 349 280 352 262 L355 262 C353 282 351 302 351 330Z"/>'
             '<path d="M353 262 C340 256 328 258 318 266 C332 260 342 262 353 264Z"/><path d="M353 262 C366 254 378 256 388 264 C376 259 364 261 353 264Z"/>'
             '<path d="M353 262 C346 248 336 244 326 246 C338 248 346 254 352 263Z"/><path d="M353 262 C360 247 370 243 380 245 C368 248 360 254 354 263Z"/></g>')
    if not day:
        p.append('<g fill="#f6c46a"><rect x="115" y="290" width="16" height="14"/><rect x="140" y="290" width="16" height="14" opacity=".75"/><rect x="185" y="292" width="14" height="22"/><rect x="250" y="305" width="22" height="10" opacity=".8"/><rect x="155" y="262" width="12" height="10" opacity=".6"/></g>')
    else:
        p.append('<g fill="#e7d8c6" opacity=".9"><rect x="115" y="290" width="16" height="14"/><rect x="140" y="290" width="16" height="14"/><rect x="250" y="305" width="22" height="10"/><rect x="155" y="262" width="12" height="10"/></g><rect x="185" y="292" width="14" height="22" fill="#6b4a36"/>')
    if kind == 'snow':
        p.append('<path d="M95 287 L165 247 L235 287 L232 289 L165 251 L98 289Z" fill="#fff" opacity=".9"/>')
    p.append('</g>')
    p.append(f'<g fill="{hc}">' + f'<rect x="0" y="328" width="{W}" height="{H-328}"/>' + ''.join(
        f'<ellipse cx="{x:.0f}" cy="{326 + geo.uniform(-1, 2):.0f}" rx="{geo.uniform(8, 20):.0f}" ry="{geo.uniform(4, 8):.0f}"/>' for x in [geo.uniform(0, W) for _ in range(16)] if not (560 < x < 870)) + '</g>')
    if kind == 'snow':
        p.append(f'<rect x="0" y="322" width="{W}" height="5" fill="#fff" opacity=".7"/>')
    if kind in ('rain', 'storm'):
        col = '#dfe6ee' if day else '#8b97ad'
        p.append(f'<g stroke="{col}" stroke-opacity=".55" stroke-width="1.1" stroke-linecap="round">' + ''.join(
            f'<path d="M{x:.0f} {y:.0f} l-5 14"/>' for x, y in ((rng.uniform(0, W + 20), rng.uniform(60, H)) for _ in range(300 if kind == 'rain' else 400))) + '</g>')
    if kind == 'storm':
        for bx in (560, 1180, 230):
            p.append(f'<path d="M{bx+24} 70 L{bx+6} 120 L{bx+20} 120 L{bx} 170 L{bx+38} 108 L{bx+23} 108 L{bx+40} 70Z" fill="#fff4c2" opacity="{.95 if bx == 560 else .6}"/>')
        p.append(f'<rect width="{W}" height="{H}" fill="#fff4c2" opacity=".06"/>')
    if kind == 'snow':
        p.append('<g fill="#fff">' + ''.join(f'<circle cx="{rng.uniform(0,W):.0f}" cy="{rng.uniform(40,H):.0f}" r="{rng.uniform(1,2.4):.1f}" opacity="{rng.uniform(.5,.95):.2f}"/>' for _ in range(360)) + '</g>')
    if kind == 'windy':
        dust = '#e4c49a' if day else '#8a6047'
        p.append(f'<rect width="{W}" height="{H}" fill="{dust}" opacity="{.28 if day else .22}"/>')
        p.append(f'<g stroke="{"#fff3df" if day else "#b98b6c"}" stroke-opacity=".5" stroke-width="1.4" stroke-linecap="round" fill="none">' + ''.join(
            f'<path d="M{x:.0f} {y:.0f} q30 -6 60 0 t50 -2"/>' for x, y in ((rng.uniform(-60, W), rng.uniform(150, 330)) for _ in range(45))) + '</g>')
    if kind == 'cloudy' and day:
        p.append(f'<rect width="{W}" height="{H}" fill="#ffffff" opacity=".08"/>')
    p.append('</svg>')
    return ''.join(p)

def _uri(svg): return 'data:image/svg+xml;base64,' + base64.b64encode(svg.encode()).decode()
def svgs():
    return {'dark': {k: scene('night', k) for k, _, _ in KINDS}, 'light': {k: scene('day', k) for k, _, _ in KINDS}}

