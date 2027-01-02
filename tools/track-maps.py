# GroundsJS, https://github.com/maxliebscher/GroundsJS
# SPDX-FileCopyrightText: 2026 Max Liebscher
# SPDX-License-Identifier: Apache-2.0
"""Tileable maps for the loads in examples/reactive: colour, normal and roughness, computed from height fields.
Colour is a factor for the vertex colours unless noted. Grain always runs along U.
Usage: python tools/track-maps.py [timber] [bark] [endgrain] [iron] [paint] [rubber] [stone] [rope] [mud] [sod] [needles]
needles converts the two pictures that tools/bake-tracks.mjs leaves in output/."""
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates
from scipy.spatial import cKDTree
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../examples/reactive/maps'); os.makedirs(OUT, exist_ok=True)
what = sys.argv[1:] or ['timber', 'bark', 'endgrain', 'iron', 'paint', 'rubber', 'stone', 'rope', 'mud', 'sod']
N = 1024
Y, X = np.mgrid[0:N, 0:N]/N

def rank(a):
    o = np.empty(a.size, np.float32); o[np.argsort(a.ravel(), kind='stable')] = np.linspace(0, 1, a.size); return o.reshape(a.shape)
def noise(seed, lo, hi, k=1., sx=1., sy=1.):
    """Band-limited tiling noise, 0..1. sx stretches along U, sy along V."""
    r = np.random.default_rng(seed); fy = np.fft.fftfreq(N)[:, None]*N*sy; fx = np.fft.fftfreq(N)[None]*N*sx; f = np.hypot(fx, fy)
    return rank(np.fft.ifft2(np.fft.fft2(r.normal(size=(N, N)))*np.where((f >= lo) & (f <= hi), np.maximum(f, 1)**-k, 0)).real)
def blur(a, s):
    f = np.fft.fftfreq(N)[:, None]**2 + np.fft.fftfreq(N)[None]**2
    return np.fft.ifft2(np.fft.fft2(a)*np.exp(-2*np.pi**2*s*s*f)).real
def warp(a, dx, dy): return map_coordinates(a, [(Y + dy)*N, (X + dx)*N], order=1, mode='wrap')
def step(a, b, x): t = np.clip((x - a)/(b - a), 0, 1); return t*t*(3 - 2*t)
def mix(a, b, t): return a + (b - a)*t
def tint(*stops):
    """Blend linear colours over 0..1."""
    def f(t):
        p = np.linspace(0, 1, len(stops)); return np.stack([np.interp(t, p, [s[i] for s in stops]) for i in range(3)], -1)
    return f
srgb = lambda c: np.where(c <= .0031308, c*12.92, 1.055*np.maximum(c, 1e-9)**(1/2.4) - .055)
def save(name, rgb, height, rough, mm, strength=1., size=1024):
    """height in millimetres, mm is the width of the tile."""
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1))*N/(2*mm)*strength; gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0))*N/(2*mm)*strength
    n = np.stack([-gx, gy, np.ones_like(gx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    for part, a, q in [('', srgb(np.clip(rgb, 0, 1)), 82), ('-normal', n*.5 + .5, 88), ('-rough', np.repeat(np.clip(rough, 0, 1)[..., None], 3, -1), 75)]:
        im = Image.fromarray(np.uint8(np.clip(a, 0, 1)[::-1]*255 + .5)); k = size//2 if part == '-rough' else size
        if k != N: im = im.resize((k, k), Image.LANCZOS)
        f = os.path.join(OUT, name + part + '.webp'); im.save(f, quality=q, method=6); print(name + part, k, os.path.getsize(f)//1024, 'KB')
    print('   mean', rgb.reshape(-1, 3).mean(0).round(3))

if 'timber' in what: # sawn oak after some winters, 0.64 m
    bend = (noise(1, 1, 5, 1.6, 2, 1) - .5)*.05; fine = (noise(2, 2, 18, 1.2, 4, 1) - .5)*.008
    v = Y + bend + fine; knots = np.zeros((N, N)); r = np.random.default_rng(5)
    for cx, cy, s in [(.22, .31, .021), (.71, .78, .015), (.53, .12, .010)]: # fibres flow around a knot
        dx = (X - cx + .5) % 1 - .5; dy = (Y - cy + .5) % 1 - .5; d = np.hypot(dx*.45, dy)
        v = v + dy*1.1*np.exp(-(d/(s*2.6))**2); knots = np.maximum(knots, 1 - step(.75, 1.15, np.hypot(dx*.72, dy)/s + .12*noise(9, 4, 20)))
    rings = .5 + .5*np.sin(2*np.pi*(v*26 + 1.9*np.sin(2*np.pi*v*3) + .8*np.sin(2*np.pi*(v*7 + .2))))
    fibre = warp(noise(3, 24, 400, .55, 22, 1), 0, bend); coarse = warp(noise(4, 8, 90, .8, 16, 1), 0, bend)
    crack = warp(noise(6, 10, 120, .7, 20, 1), 0, bend); crack = step(.955, .992, crack)*step(.35, .7, noise(7, 1, 6, 1, 2, 1)); pores = step(.93, .99, noise(8, 90, 500, 0, 10, 1))
    h = .55*(1 - rings**3) + .45*fibre + .7*coarse - 2.6*crack - .25*pores + .5*knots
    grey = .55*noise(10, 1, 9, 1.3, 2, 1) + .45*coarse
    c = tint((.50, .42, .33), (.66, .59, .50), (.80, .75, .68))(np.clip(.25 + .5*grey + .35*(fibre - .5) - .28*rings**3, 0, 1))
    c *= (1 - .80*crack - .18*pores)[..., None]; c = mix(c, np.array([.25, .15, .085])*(.75 + .6*rings[..., None]), .78*knots[..., None])
    save('timber', c, h, .80 + .14*fibre - .10*rings + .1*crack, 640, .9)

if 'bark' in what: # spruce bark with lifted scales, 0.5 m, its own colour
    r = np.random.default_rng(12); n = 430; p = r.random((n, 2)); lean = r.normal(size=(n, 2))
    wx = X + (noise(21, 3, 30) - .5)*.030; wy = Y + (noise(22, 3, 30) - .5)*.030; asp = .62 # scales are longer along the stem
    tiles = np.concatenate([p + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)]); d, k = cKDTree(tiles*[asp, 1]).query(np.stack([wx*asp, wy], -1), k=3)
    idx = k[..., 0] % n; edge = (d[..., 1] - d[..., 0])*np.sqrt(n); q = np.stack([wx, wy], -1) - tiles[k[..., 0]]
    plate = step(.02, .30, edge + .10*(noise(23, 20, 160, .5) - .5)); lift = r.random(n)[idx]; dome = (q*lean[idx]).sum(-1)*np.sqrt(n)*.45
    flake = noise(24, 30, 300, .7, 2, 1); big = noise(25, 2, 10, 1.2)
    h = plate*(2.0 + 2.2*lift + 1.5*dome) + .9*flake*plate + 1.5*big
    t = np.clip(.18 + .40*lift + .30*flake + .22*(big - .5) + .18*dome, 0, 1)
    c = tint((.075, .047, .034), (.155, .103, .075), (.245, .185, .145), (.36, .32, .28))(t)*(.30 + .70*plate)[..., None]
    red = step(.62, .9, noise(26, 3, 24, 1))*plate; c = mix(c, np.array([.21, .095, .052])*(.7 + .6*flake[..., None]), .5*red[..., None])
    lichen = step(.86, .95, noise(27, 5, 40, .9))*plate; c = mix(c, np.array([.33, .36, .29])*(.75 + .5*flake[..., None]), .55*lichen[..., None])
    save('bark', c, h, .93 - .05*lift, 500, .85)

if 'endgrain' in what: # crosscut of a spruce stem, the disc fills the picture, its own colour
    dx = X - .5 + .012; dy = Y - .5 - .018; r0 = np.hypot(X - .5, Y - .5)*2; a = np.arctan2(dy, dx); rr = np.hypot(dx, dy)*2
    rr = rr*(1 + .025*np.sin(2*a + 1) + .015*np.sin(5*a)) + (noise(31, 2, 14, 1.2) - .5)*.022
    g = rr*34 + 1.6*np.sin(rr*9) + .8*np.sin(rr*23); late = (g % 1)**4; ray = noise(32, 60, 500, .2)
    kerf = .5 + .5*np.sin(2*np.pi*((X*.93 + Y*.36) + .010*np.sin(Y*9))*46); kerf = kerf*noise(33, 3, 30, .6)
    cr = np.zeros((N, N)); rg = np.random.default_rng(3)
    for i in range(11): # drying checks
        t0 = rg.random()*6.283; lo = rg.choice([0, .12, .35, .5]); hi = lo + .25 + .45*rg.random(); d = np.abs((a - t0 + .05*np.sin(rr*11 + i) + np.pi) % (2*np.pi) - np.pi)*rr
        cr = np.maximum(cr, (1 - step(.002, .011, d))*step(lo, lo + .1, rr)*(1 - step(hi - .2, hi, rr)))
    t = np.clip(.72 - .38*late + .22*(ray - .5) - .16*kerf + .15*(noise(34, 2, 9, 1) - .5), 0, 1)
    c = tint((.20, .12, .06), (.40, .27, .15), (.60, .45, .28))(t); c = mix(c, np.array([.31, .28, .24])*(.7 + .5*t[..., None]), .42*noise(35, 1, 8, 1)[..., None])
    c *= (1 - .88*cr)[..., None]; c = mix(c, np.array([.10, .062, .042]), step(.935, .955, r0 + .02*noise(36, 6, 60))[..., None])
    save('endgrain', c, 1.1*late + .8*kerf + .3*ray - 4*cr, .86 + .08*ray, 260, .8, 512)

if 'iron' in what: # forged iron with settled rust, 0.64 m
    hammer = noise(41, 14, 50, .4); pit = step(.70, .97, noise(42, 40, 380, .45)); blotch = noise(43, 3, 60, 1.1); scale = noise(44, 60, 500, .4)
    rust = step(.42, .70, blotch*.75 + .25*scale); c = tint((.42, .42, .44), (.62, .61, .60))(hammer*.5 + .5*scale)
    c = mix(c, tint((.44, .22, .11), (.80, .44, .22), (.95, .62, .36))(np.clip(.6*scale + .5*blotch - .1, 0, 1)), .72*rust[..., None]); c *= (1 - .45*pit)[..., None]
    save('iron', c, .9*hammer - .8*pit + .35*rust*scale, mix(.46 + .16*scale, .90, rust), 640, .7, 512)

if 'paint' in what: # brushed enamel worn to rust on steel, 0.64 m, its own colour
    chip = noise(51, 3, 200, .95); edge = step(.70, .715, chip); bare = step(.745, .80, chip); scale = noise(52, 50, 500, .4); fade = noise(53, 1, 8, 1.2); run = noise(54, 5, 60, .8, 1, 9)
    c = tint((.40, .045, .022), (.52, .085, .040), (.60, .17, .10))(np.clip(.55*fade + .3*scale + .1, 0, 1)); c = mix(c, np.array([.20, .085, .035]), .45*step(.72, .95, run)[..., None])
    c = mix(c, np.array([.30, .27, .25]), (edge*.6)[..., None]); c = mix(c, tint((.085, .036, .018), (.25, .10, .042), (.38, .18, .075))(scale), bare[..., None])
    save('paint', c, .35*scale*bare - .5*edge + .12*fade, mix(.44 + .22*fade + .08*scale, .93, edge), 640, .8, 512)

if 'rubber' in what: # old tyre rubber: crazing, scuffs and grey bloom, 0.4 m
    craze = noise(61, 20, 220, .5, 3, 1); craze = 1 - step(0, .07, np.abs(craze - .5)); scuff = noise(62, 4, 60, 1); grit = noise(63, 120, 500, 0)
    c = tint((.50, .49, .47), (.72, .70, .66), (.98, .92, .82))(np.clip(.55*scuff + .25*grit + .1, 0, 1))*(1 - .35*craze)[..., None]
    save('rubber', c, .25*grit - .35*craze*step(.4, .7, scuff) + .2*scuff, .80 + .14*scuff, 400, .8, 512)

if 'stone' in what: # split sandstone: bedding, grains, chisel scars, 0.9 m
    bed = noise(71, 2, 60, .9, 9, 1); big = noise(72, 1, 14, 1.3); grit = noise(73, 110, 512, -.1); pit = step(.90, .99, noise(74, 24, 180, .4)); frac = noise(75, 4, 90, 1.25)
    c = tint((.48, .40, .31), (.66, .58, .47), (.82, .76, .66))(np.clip(.30*bed + .25*big + .25*grit + .25*frac - .05, 0, 1)); iron = step(.66, .9, .6*bed + .4*big)
    c = mix(c, np.array([.62, .36, .18])*(.8 + .4*grit[..., None]), .45*iron[..., None]); c *= (1 - .5*pit)[..., None]
    save('stone', c, 5.5*frac + 1.3*bed + .55*grit - 1.6*pit, .90 + .07*grit, 900, .8)

if 'rope' in what: # three-strand hemp, U along one lay, V once around
    s = (X + Y) % 1; st = (s*3) % 1; prof = np.sqrt(np.clip(1 - (2*st - 1)**2, 0, 1)); yarn = .5 + .5*np.sin(2*np.pi*(st*5 - X*6)); hair = noise(81, 50, 500, .3)
    c = tint((.13, .085, .045), (.34, .245, .14), (.52, .41, .26))(np.clip(.10 + .55*prof + .2*yarn*prof + .3*(hair - .5), 0, 1))
    save('rope', c, 7*prof + 1.1*yarn*prof + .6*hair, .94*np.ones((N, N)), 130, 1, 256)

if 'mud' in what: # drying clay, 0.5 m. Lumps of many sizes lie in some places, other places are wiped smooth
    bend = .03*(noise(92, 2, 12, 1.4) - .5); big = noise(95, 2, 20, 1.7); body = warp(noise(96, 5, 200, 1.9), bend, -bend); wiped = step(.42, .74, noise(93, 2, 11, 1.6))
    clot = step(.62, .97, warp(noise(94, 7, 60, 1.7), -bend, bend)); smear = warp(noise(91, 3, 70, 1.7, 1, 5), bend, bend); grit = step(.90, .995, noise(97, 30, 260, .8))*(1 - .8*wiped)
    tear = np.abs(noise(98, 3, 60, 1.5) - .5); crack = (1 - step(.003, .016, tear))*step(.5, .8, noise(90, 2, 9, 1.4))
    t = .42*big + .38*body + .20*smear; c = tint((.36, .345, .32), (.58, .565, .54), (.86, .85, .83))(np.clip(1.5*t - .25, 0, 1)); c *= (1 - .42*crack)[..., None]; c = mix(c, np.array([.80, .78, .74]), .4*grit[..., None])*.91
    save('mud', c, 7*big + mix(7.5*body + 3.4*clot, 2.4*smear + 2*body, wiped) + .7*grit - 1.3*crack, np.clip(.60 + .34*t - .16*wiped + .06*grit, 0, 1), 500, .9, 512)

if 'sod' in what: # short pasture seen from above: blades over thatch and soil, 1.4 m, its own colour
    r = np.random.default_rng(91); top = np.zeros((N, N)); c = np.array([.050, .038, .024])*(.6 + .8*noise(92, 20, 300, .4))[..., None]; green = noise(93, 2, 12, 1.1)
    for i in range(26000): # later blades lie higher
        x0, y0 = r.random(2)*N; a = r.random()*2*np.pi; l = r.uniform(22, 62); bend = r.uniform(-.9, .9); w = r.uniform(.9, 1.9); z = .25 + .75*i/26000
        t = np.linspace(0, 1, int(l*1.3)); ang = a + bend*t; px = x0 + np.cumsum(np.cos(ang))*l/len(t); py = y0 + np.cumsum(np.sin(ang))*l/len(t)
        g = green[int(y0), int(x0)] + r.normal(0, .22); base = np.array([.088, .118, .036])*(1 - g) + np.array([.135, .165, .05])*g if r.random() < .74 else np.array([.25, .19, .10])*r.uniform(.6, 1.1)
        for o in np.arange(-w, w + .1, .7):
            ix = np.round(px - np.sin(ang)*o*(1 - t*.8)).astype(int) % N; iy = np.round(py + np.cos(ang)*o*(1 - t*.8)).astype(int) % N
            h = z*(.55 + .45*np.sin(np.pi*np.minimum(1, t + .1))); up = h >= top[iy, ix]; iy, ix, h, q = iy[up], ix[up], h[up], t[up]
            top[iy, ix] = h; c[iy, ix] = base*(.45 + .75*h)[:, None]*(1 - .18*abs(o)/w)*(.8 + .35*q)[:, None]
    save('sod', np.clip(c, 0, 1), 9*top, .86 + .08*(1 - top), 1400, .55, 512)

if 'needles' in what:
    for k in ('needles', 'needles-snow'):
        Image.open(os.path.join(OUT, '../../../output', k + '.png')).save(os.path.join(OUT, k + '.webp'), quality=84, alpha_quality=90, method=6)
