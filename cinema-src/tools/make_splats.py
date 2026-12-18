"""Generate the three Gaussian rooms as real 3DGS .ply files (SH degree 0).

Every room is an original set built from code: surfaces are sampled into flat
Gaussians, lighting is baked into their colour, and text is typeset here.
Run:  python3 tools/make_splats.py  ->  splat-src/<room>.ply
Then: npx gsl-build-rad splat-src/<room>.ply -o public/rooms/<room>.rad
Coordinates are Y-up metres; the camera stands near z = +0.9 looking toward -z.
"""
import math, os, struct, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

C0 = 0.28209479177387814
OUT = os.path.join(os.path.dirname(__file__), '..', 'splat-src')
FONT = '/usr/share/fonts/truetype/dejavu/'


def norm(v):
    v = np.asarray(v, np.float64)
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


class Room:
    def __init__(self, seed):
        self.rng = np.random.default_rng(seed)
        self.parts = []          # (pos, normal, albedo, emissive, su, sv)
        self.lights = []         # (pos, rgb, radius)
        self.ambient = np.array([0.1, 0.1, 0.1])
        self.shadows = []        # floor rectangles darkened (x0, x1, z0, z1, strength)

    # -- primitives ---------------------------------------------------------
    def plane(self, o, u, v, step, col, emit=False, jitter=0.6, cover=0.85):
        o, u, v = (np.asarray(a, np.float64) for a in (o, u, v))
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        nu, nv = max(2, int(lu / step)), max(2, int(lv / step))
        gu, gv = np.meshgrid((np.arange(nu) + 0.5) / nu, (np.arange(nv) + 0.5) / nv, indexing='ij')
        gu = gu.ravel() + (self.rng.random(nu * nv) - 0.5) * jitter / nu
        gv = gv.ravel() + (self.rng.random(nu * nv) - 0.5) * jitter / nv
        gu, gv = np.clip(gu, 0, 1), np.clip(gv, 0, 1)
        pos = o + gu[:, None] * u + gv[:, None] * v
        n = norm(np.cross(u, v))
        c = col(gu, gv) if callable(col) else np.tile(np.asarray(col, np.float64), (len(gu), 1))
        c = np.broadcast_to(c, (len(gu), 3))
        su = np.full(len(gu), lu / nu * cover)
        sv = np.full(len(gu), lv / nv * cover)
        self.parts.append((pos, np.tile(n, (len(gu), 1)), np.array(c, np.float64), np.full(len(gu), emit), su, sv, np.tile(norm(u), (len(gu), 1))))

    def box(self, c, size, col, step=0.02, faces='xXyYzZ', emit=False):
        cx, cy, cz = c; sx, sy, sz = size
        x0, x1, y0, y1, z0, z1 = cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, cz - sz / 2, cz + sz / 2
        F = {
            'z': ([x1, y0, z0], [-sx, 0, 0], [0, sy, 0]),   # back face, normal -z
            'Z': ([x0, y0, z1], [sx, 0, 0], [0, sy, 0]),    # front face, normal +z
            'x': ([x0, y0, z0], [0, 0, sz], [0, sy, 0]),    # left face, normal -x
            'X': ([x1, y0, z1], [0, 0, -sz], [0, sy, 0]),   # right face, normal +x
            'y': ([x0, y0, z0], [sx, 0, 0], [0, 0, sz]),    # bottom, normal -y
            'Y': ([x0, y1, z1], [sx, 0, 0], [0, 0, -sz]),   # top, normal +y
        }
        for f in faces:
            o, u, v = F[f]
            cc = col[f] if isinstance(col, dict) else col
            self.plane(o, u, v, step, cc, emit=emit)

    def blob(self, c, r, col, n, emit=False, flat=1.0):
        """a soft ellipsoid of small round splats (pills, bulbs, fruit)."""
        d = norm(self.rng.normal(size=(n, 3)))
        pos = np.asarray(c) + d * np.asarray(r)
        s = np.full(n, np.mean(r) * 0.45)
        cc = np.tile(np.asarray(col, np.float64), (n, 1)) * (0.85 + 0.3 * self.rng.random((n, 1)))
        self.parts.append((pos, d, cc, np.full(n, emit), s, s * flat, norm(np.cross(d, [0, 1, 0.01]))))

    def line(self, a, b, col, width=0.004, step=0.004, emit=False):
        a, b = np.asarray(a, float), np.asarray(b, float)
        L = np.linalg.norm(b - a); n = max(2, int(L / step))
        t = np.linspace(0, 1, n)[:, None]
        pos = a + t * (b - a)
        d = norm(b - a)
        side = norm(np.cross(d, [0, 0, 1] if abs(d[2]) < 0.9 else [0, 1, 0]))
        self.parts.append((pos, np.tile(norm(np.cross(d, side)), (n, 1)), np.tile(col, (n, 1)).astype(float),
                           np.full(n, emit), np.full(n, L / n * 0.9), np.full(n, width), np.tile(d, (n, 1))))

    def light(self, p, rgb, radius):
        self.lights.append((np.asarray(p, float), np.asarray(rgb, float), radius))

    # -- bake + write -------------------------------------------------------
    def bake(self):
        pos = np.concatenate([p[0] for p in self.parts]); nrm = np.concatenate([p[1] for p in self.parts])
        alb = np.concatenate([p[2] for p in self.parts]); emit = np.concatenate([p[3] for p in self.parts]).astype(bool)
        su = np.concatenate([p[4] for p in self.parts]); sv = np.concatenate([p[5] for p in self.parts])
        tan = np.concatenate([p[6] for p in self.parts])
        L = np.tile(self.ambient, (len(pos), 1))
        for lp, rgb, rad in self.lights:
            d = lp - pos; dist = np.linalg.norm(d, axis=1, keepdims=True)
            lam = np.clip((nrm * d).sum(1, keepdims=True) / np.maximum(dist, 1e-4), 0, 1) * 0.8 + 0.2
            L += rgb * lam / (1 + (dist / rad) ** 2)
        for x0, x1, z0, z1, s in self.shadows:   # soft contact shadows on the floor
            m = (pos[:, 1] < 0.02)
            dx = np.maximum(np.maximum(x0 - pos[:, 0], pos[:, 0] - x1), 0)
            dz = np.maximum(np.maximum(z0 - pos[:, 2], pos[:, 2] - z1), 0)
            k = 1 - s * np.exp(-((dx ** 2 + dz ** 2) / 0.02))
            L[m] *= k[m, None]
        col = np.where(emit[:, None], alb, alb * L)
        col = col / (1 + 0.15 * col)                        # gentle highlight roll-off
        col *= 0.96 + 0.08 * self.rng.random((len(col), 1))  # film-like texture
        return pos, nrm, np.clip(col, 0, 1), su, sv, tan

    def write(self, name):
        pos, nrm, col, su, sv, tan = self.bake()
        n = len(pos)
        bit = norm(np.cross(nrm, tan))
        tan = norm(np.cross(bit, nrm))
        R = np.stack([tan, bit, nrm], axis=2)                    # columns: local x, y, z
        q = rot_to_quat(R)
        f_dc = (col - 0.5) / C0
        op = np.full(n, 0.97)
        logit = np.log(op / (1 - op))
        sc = np.stack([np.log(np.maximum(su, 1e-4)), np.log(np.maximum(sv, 1e-4)), np.full(n, np.log(0.0015))], 1)
        props = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity',
                 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3']
        data = np.concatenate([pos, nrm, f_dc, logit[:, None], sc, q], 1).astype('<f4')
        os.makedirs(OUT, exist_ok=True)
        with open(os.path.join(OUT, name + '.ply'), 'wb') as f:
            f.write(('ply\nformat binary_little_endian 1.0\nelement vertex %d\n' % n +
                     ''.join('property float %s\n' % p for p in props) + 'end_header\n').encode())
            f.write(data.tobytes())
        print(name, n, 'splats')


def rot_to_quat(R):
    """rotation matrices (n,3,3) -> quaternions (w, x, y, z)."""
    m00, m11, m22 = R[:, 0, 0], R[:, 1, 1], R[:, 2, 2]
    w = np.sqrt(np.maximum(0, 1 + m00 + m11 + m22)) / 2
    x = np.sqrt(np.maximum(0, 1 + m00 - m11 - m22)) / 2
    y = np.sqrt(np.maximum(0, 1 - m00 + m11 - m22)) / 2
    z = np.sqrt(np.maximum(0, 1 - m00 - m11 + m22)) / 2
    x = np.copysign(x, R[:, 2, 1] - R[:, 1, 2])
    y = np.copysign(y, R[:, 0, 2] - R[:, 2, 0])
    z = np.copysign(z, R[:, 1, 0] - R[:, 0, 1])
    q = np.stack([w, x, y, z], 1)
    return q / np.linalg.norm(q, axis=1, keepdims=True)


# -- textures -------------------------------------------------------------
def noise2(seed, res=64):
    r = np.random.default_rng(seed).random((res, res))
    return lambda u, v: r[(np.clip(v, 0, .999) * res).astype(int), (np.clip(u, 0, .999) * res).astype(int)]


def image_tex(img):
    a = np.asarray(img.convert('RGB'), np.float64) / 255
    h, w = a.shape[:2]
    return lambda u, v: a[((1 - np.clip(v, 0, .999)) * h).astype(int).clip(0, h - 1), (np.clip(u, 0, .999) * w).astype(int).clip(0, w - 1)]


def text_img(w, h, lines, bg, fg, font='DejaVuSansMono.ttf', size=40, pad=20, spacing=1.25):
    im = Image.new('RGB', (w, h), bg)
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype(FONT + font, size)
    y = pad
    for ln in lines:
        d.text((pad, y), ln, fill=fg, font=f)
        y += int(size * spacing)
    return im


def tint(base, amt, nz):
    base = np.asarray(base, float)
    return lambda u, v: base * (1 - amt + 2 * amt * nz(u, v))[:, None]


WORLDS = ['Matrix', 'Night Harbor', 'Departures', 'Harbor Hours', 'Case Files', 'Contact Sheets', 'Long Orbit', 'War Room']
if os.environ.get('CINEMA_SET') == 'first':   # first release: only the rooms that ship
    WORLDS = ['Matrix', 'Case Files']


# ======================================================================= Blue room
def bedroom():
    R = Room(1)
    X0, X1, Y1, Z0, Z1 = -2.0, 2.0, 2.7, -3.2, 1.6
    nz = noise2(3, 96)
    plank = lambda u, v: np.array([0.17, 0.115, 0.08]) * (0.75 + 0.5 * nz(u * 8, v * 0.6))[:, None] * (0.85 + 0.15 * ((u * 22).astype(int) % 2))[:, None]
    R.plane([X0, 0, Z1], [X1 - X0, 0, 0], [0, 0, Z0 - Z1], 0.022, plank)                       # floor
    R.plane([X0, Y1, Z0], [X1 - X0, 0, 0], [0, 0, Z1 - Z0], 0.06, [0.05, 0.06, 0.065])          # ceiling
    wall = tint([0.16, 0.2, 0.21], 0.12, noise2(4, 48))
    # back wall with a window cut-out (x -1.6..-0.2, y 1.0..2.2)
    R.plane([X0, 0, Z0], [-0.4 - X0, 0, 0], [0, Y1, 0], 0.03, wall)                               # left of window... (x -2..-0.4 handled below)
    R.parts.pop()
    for (xa, xb, ya, yb) in ((X0, -1.6, 0, Y1), (-0.2, X1, 0, Y1), (-1.6, -0.2, 0, 1.0), (-1.6, -0.2, 2.2, Y1)):
        R.plane([xa, ya, Z0], [xb - xa, 0, 0], [0, yb - ya, 0], 0.03, wall)
    blinds = lambda u, v: np.array([0.3, 0.45, 0.5]) * (0.12 + 0.88 * ((v * 16) % 1 < 0.55))[:, None] * (0.75 + 0.35 * v)[:, None]
    R.plane([-1.6, 1.0, Z0 + 0.01], [1.4, 0, 0], [0, 1.2, 0], 0.01, blinds, emit=True)
    for (a, b) in (([-1.62, 0.98, Z0 + 0.02], [-0.18, 0.98, Z0 + 0.02]), ([-1.62, 2.22, Z0 + 0.02], [-0.18, 2.22, Z0 + 0.02]), ([-1.62, 0.98, Z0 + 0.02], [-1.62, 2.22, Z0 + 0.02]), ([-0.18, 0.98, Z0 + 0.02], [-0.18, 2.22, Z0 + 0.02]), ([-0.9, 0.98, Z0 + 0.02], [-0.9, 2.22, Z0 + 0.02])):
        R.line(a, b, [0.05, 0.05, 0.05], 0.025, 0.008)
    R.plane([X0, 0, Z1], [0, 0, Z0 - Z1], [0, Y1, 0], 0.03, wall)                                # left wall
    R.plane([X1, 0, Z0], [0, 0, Z1 - Z0], [0, Y1, 0], 0.03, wall)                                # right wall
    R.plane([X1, 0, Z1], [X0 - X1, 0, 0], [0, Y1, 0], 0.05, wall)                                # wall behind camera
    # rabbit print on the left wall (the :) object)
    im = Image.new('RGB', (300, 420), (14, 14, 14)); d = ImageDraw.Draw(im)
    d.ellipse((90, 170, 230, 330), fill=(236, 236, 230)); d.ellipse((120, 110, 190, 180), fill=(236, 236, 230))
    d.ellipse((128, 20, 152, 120), fill=(236, 236, 230)); d.ellipse((158, 28, 182, 122), fill=(236, 236, 230))
    d.ellipse((215, 280, 250, 312), fill=(236, 236, 230)); d.rectangle((96, 318, 230, 334), fill=(236, 236, 230))
    R.plane([X0 + 0.01, 1.25, -0.4], [0, 0, -0.5], [0, 0.7, 0], 0.008, image_tex(im))
    # desk, monitor, keyboard, lamp, pills
    wood = tint([0.2, 0.13, 0.08], 0.15, nz)
    R.box([0.55, 0.735, -2.85], [1.5, 0.03, 0.7], wood, step=0.012)
    for lx in (-0.15, 1.25):
        R.box([lx, 0.36, -2.85], [0.04, 0.72, 0.6], [0.06, 0.05, 0.04], step=0.02, faces='xXZ')
    beige = [0.58, 0.56, 0.5]
    R.box([0.45, 0.98, -2.95], [0.46, 0.42, 0.42], beige, step=0.01, faces='xXYZ')
    scr = text_img(400, 300, ['Wake up, Naomi...', '', '> follow the', '  white rabbit_'], (4, 16, 8), (80, 255, 140), size=30)
    R.plane([0.25, 0.82, -2.735], [0.4, 0, 0], [0, 0.3, 0], 0.004, image_tex(scr), emit=True)
    R.box([0.45, 0.765, -2.6], [0.44, 0.025, 0.15], [0.42, 0.41, 0.38], step=0.008, faces='YZ')
    R.box([1.05, 0.8, -2.65], [0.09, 0.11, 0.09], [0.85, 0.84, 0.8], step=0.006, faces='xXYZ')        # mug
    R.line([-0.05, 0.75, -3.05], [-0.05, 1.15, -2.95], [0.1, 0.1, 0.1], 0.008)
    R.blob([0.02, 1.13, -2.9], [0.07, 0.04, 0.07], [0.2, 0.2, 0.2], 400)
    R.blob([0.02, 1.1, -2.88], [0.03, 0.02, 0.03], [1.0, 0.85, 0.55], 150, emit=True)
    R.box([0.9, 0.755, -2.55], [0.14, 0.01, 0.14], [0.55, 0.57, 0.6], step=0.004, faces='Y')         # dish
    R.blob([0.87, 0.772, -2.55], [0.024, 0.009, 0.009], [0.95, 0.12, 0.1], 260, emit=True)            # red pill
    R.blob([0.93, 0.772, -2.53], [0.024, 0.009, 0.009], [0.2, 0.45, 1.0], 260, emit=True)             # blue pill
    # stereo rack beside the desk
    R.box([1.6, 0.45, -2.9], [0.45, 0.9, 0.45], [0.07, 0.07, 0.07], step=0.012, faces='xXYZ')
    for i in range(3):
        R.box([1.6, 0.2 + i * 0.28, -2.67], [0.38, 0.02, 0.005], [0.2, 0.9, 0.45], step=0.004, faces='Z', emit=True)
    # bed against the left wall
    blank = tint([0.1, 0.17, 0.18], 0.25, noise2(9, 64))
    R.box([-1.3, 0.25, -1.45], [1.4, 0.5, 2.1], [0.12, 0.1, 0.09], step=0.02, faces='XZ')
    R.box([-1.3, 0.56, -1.4], [1.42, 0.14, 2.0], blank, step=0.012, faces='XYZ')
    R.box([-1.3, 0.68, -2.25], [1.0, 0.12, 0.38], [0.7, 0.7, 0.68], step=0.01, faces='XYZ')
    # bookshelf on the right wall with the Baudrillard book and seven tapes
    R.box([1.82, 1.15, -1.7], [0.36, 2.3, 2.2], [0.12, 0.08, 0.05], step=0.02, faces='xY')
    rng = np.random.default_rng(12)
    for k, sy in enumerate([0.02, 0.48, 0.94, 1.4, 1.86]):
        R.box([1.82, sy, -1.7], [0.36, 0.03, 2.2], [0.2, 0.13, 0.08], step=0.012, faces='Yx')
        z = -0.65
        while z > -2.75:
            w = rng.uniform(0.025, 0.05); h = rng.uniform(0.24, 0.4)
            if k == 4 and z < -1.9:
                break
            c = rng.choice([[0.45, 0.12, 0.1], [0.12, 0.2, 0.32], [0.55, 0.5, 0.4], [0.15, 0.3, 0.2], [0.6, 0.45, 0.2], [0.3, 0.3, 0.3]])
            R.box([1.72, sy + 0.015 + h / 2, z - w / 2], [0.22, h, w], np.array(c) * rng.uniform(0.35, 0.7), step=0.01, faces='xY')
            z -= w + 0.003
    cover = text_img(300, 420, ['Jean', 'Baudrillard', '', 'Simulacra', 'and', 'Simulation'], (18, 20, 24), (226, 224, 214), font='DejaVuSerif.ttf', size=38, pad=26)
    R.plane([1.6, 1.42, -1.25], [0, 0, -0.3], [0, 0.42, 0], 0.004, image_tex(cover))                  # reading-notes book
    names = [w for w in WORLDS if w != 'Matrix']
    for i in range(7):                      # seven tape slots; unreleased worlds are blank spines
        name = names[i] if i < len(names) else ''
        z = -2.0 - i * 0.07
        lab = text_img(60, 400, [], (8, 8, 8), (0, 0, 0))
        f = ImageFont.truetype(FONT + 'DejaVuSans.ttf', 22)
        if name:
            t = Image.new('RGB', (380, 40), (232, 229, 218)); ImageDraw.Draw(t).text((8, 6), name, fill=(20, 20, 20), font=f)
            lab.paste(t.rotate(90, expand=True), (10, 10))
        R.plane([1.6, 1.88, z + 0.03], [0, 0, -0.06], [0, 0.2, 0], 0.003, image_tex(lab))           # VHS spine
        R.box([1.72, 1.98, z], [0.24, 0.2, 0.06], [0.05, 0.05, 0.05], step=0.012, faces='Y')
    # lights
    R.ambient = np.array([0.07, 0.085, 0.095])
    R.light([0.02, 1.15, -2.85], [1.3, 0.95, 0.6], 0.9)
    R.light([-0.9, 1.6, -2.9], [0.35, 0.55, 0.62], 1.6)
    R.light([0.45, 1.0, -2.55], [0.1, 0.45, 0.2], 0.6)
    R.light([1.0, 2.2, -0.6], [0.12, 0.15, 0.17], 1.6)
    R.light([1.1, 1.75, -1.4], [0.5, 0.48, 0.42], 0.35)
    R.shadows += [(-2, -0.6, -2.5, -0.4, 0.6), (-0.2, 1.3, -3.2, -2.5, 0.45), (1.62, 2, -2.8, -0.6, 0.4)]
    R.write('blue-pill')


# ======================================================================= Case Files
def case_files():
    R = Room(2)
    X0, X1, Y1, Z0, Z1 = -2.2, 2.2, 2.6, -3.4, 1.4
    nz = noise2(21, 96)
    tile = lambda u, v: np.array([0.36, 0.37, 0.33]) * (0.85 + 0.15 * (((u * 14).astype(int) + (v * 16).astype(int)) % 2))[:, None] * (0.9 + 0.2 * nz(u * 4, v * 4))[:, None]
    R.plane([X0, 0, Z1], [X1 - X0, 0, 0], [0, 0, Z0 - Z1], 0.022, tile)
    R.plane([X0, Y1, Z0], [X1 - X0, 0, 0], [0, 0, Z1 - Z0], 0.06, [0.3, 0.31, 0.29])
    def block(u, v, w, h):
        row = (v * h / 0.2).astype(int)
        uu = u * w / 0.4 + 0.5 * (row % 2)
        mort = ((uu % 1) < 0.03) | (((v * h / 0.2) % 1) < 0.05)
        return np.array([0.44, 0.47, 0.42]) * np.where(mort, 0.78, 1.0)[:, None] * (0.9 + 0.2 * nz(u * 5, v * 5))[:, None]
    R.plane([X0, 0, Z0], [X1 - X0, 0, 0], [0, Y1, 0], 0.025, lambda u, v: block(u, v, X1 - X0, Y1))
    R.plane([X0, 0, Z1], [0, 0, Z0 - Z1], [0, Y1, 0], 0.03, lambda u, v: block(u, v, Z1 - Z0, Y1))
    R.plane([X1, 0, Z0], [0, 0, Z1 - Z0], [0, Y1, 0], 0.03, lambda u, v: block(u, v, Z1 - Z0, Y1))
    R.plane([X1, 0, Z1], [X0 - X1, 0, 0], [0, Y1, 0], 0.05, lambda u, v: block(u, v, X1 - X0, Y1))
    # corkboard with photos, pins and string
    cork = lambda u, v: np.array([0.55, 0.39, 0.24]) * (0.75 + 0.5 * noise2(22, 160)(u, v))[:, None]
    R.plane([-1.7, 0.95, Z0 + 0.01], [2.3, 0, 0], [0, 1.3, 0], 0.008, cork)
    rng = np.random.default_rng(23)
    pins = []
    for _ in range(11):
        x = rng.uniform(-1.55, 0.35); y = rng.uniform(1.05, 2.0); w, h = rng.uniform(0.12, 0.2), rng.uniform(0.1, 0.16)
        g = rng.uniform(0.15, 0.55)
        ph = Image.new('RGB', (120, 100), (225, 222, 212)); d = ImageDraw.Draw(ph)
        d.rectangle((8, 8, 112, 80), fill=tuple(int(255 * g * k) for k in (1, 1, 0.95)))
        for _ in range(5):
            cx, cy = rng.integers(10, 110), rng.integers(10, 80)
            d.ellipse((cx - 14, cy - 8, cx + 14, cy + 8), fill=tuple(int(255 * min(1, g + rng.uniform(-.15, .3))) for _ in range(3)))
        R.plane([x, y, Z0 + 0.015], [w, 0, 0], [0, h, 0], 0.005, image_tex(ph))
        pins.append((x + w / 2, y + h - 0.012))
    for i in range(len(pins) - 1):
        if rng.random() < 0.7:
            a, b = pins[i], pins[rng.integers(0, len(pins))]
            R.line([a[0], a[1], Z0 + 0.02], [b[0], b[1], Z0 + 0.02], [0.7, 0.05, 0.04], 0.0025)
    for p in pins:
        R.blob([p[0], p[1], Z0 + 0.025], [0.008, 0.008, 0.008], [0.75, 0.08, 0.06], 40)
    # filing cabinets on the left
    for i in range(2):
        z = -2.9 + i * 0.5
        R.box([X0 + 0.25, 0.68, z], [0.5, 1.36, 0.46], [0.32, 0.34, 0.33], step=0.015, faces='XY')
        for j in range(4):
            R.box([X0 + 0.505, 0.2 + j * 0.33, z], [0.005, 0.02, 0.18], [0.6, 0.6, 0.58], step=0.004, faces='X')
    # desk, lamp, recorder, folders
    wood = tint([0.22, 0.14, 0.09], 0.15, nz)
    R.box([1.15, 0.75, -2.75], [1.5, 0.04, 0.8], wood, step=0.012)
    R.box([1.15, 0.37, -2.4], [1.46, 0.74, 0.02], [0.14, 0.09, 0.06], step=0.02, faces='Z')
    R.box([0.75, 0.86, -2.95], [0.05, 0.2, 0.05], [0.6, 0.5, 0.2], step=0.006, faces='xXZ')
    R.box([0.75, 0.98, -2.88], [0.36, 0.08, 0.14], [0.05, 0.32, 0.12], step=0.006, faces='xXYZ')        # green banker's shade
    R.box([0.75, 0.935, -2.88], [0.32, 0.01, 0.1], [1.0, 0.9, 0.65], step=0.005, faces='y', emit=True)
    R.box([1.45, 0.81, -2.6], [0.32, 0.08, 0.2], [0.12, 0.12, 0.12], step=0.006, faces='xXYZ')         # recorder
    for dx in (-0.07, 0.07):
        R.blob([1.45 + dx, 0.852, -2.6], [0.03, 0.004, 0.03], [0.35, 0.33, 0.3], 120)
    folder = lambda u, v: np.array([0.83, 0.7, 0.42]) * (0.9 + 0.1 * nz(u, v))[:, None]
    for k in range(4):
        R.box([1.05 + k * 0.015, 0.775 + k * 0.012, -2.55 + k * 0.01], [0.34, 0.01, 0.25], folder, step=0.008, faces='YZ')
    # case cards: the doorways (typed index cards on the board)
    for i, name in enumerate([w for w in WORLDS if w != 'Case Files']):
        card = text_img(300, 120, ['CASE 0%d' % (i + 1), name.upper()], (236, 230, 214), (30, 28, 24), size=26, pad=14)
        x = -1.6 + (i % 4) * 0.27 if i < 4 else -1.6 + (i - 4) * 0.27
        y = 2.05 if i < 4 else 1.88
        R.plane([x + 0.85, y - 0.92, Z0 + 0.018], [0.22, 0, 0], [0, 0.09, 0], 0.003, image_tex(card))
    # fluorescent tube
    R.box([0, Y1 - 0.06, -1.6], [0.12, 0.04, 1.6], [0.92, 0.97, 0.95], step=0.01, faces='y', emit=True)
    R.ambient = np.array([0.07, 0.075, 0.07])
    R.light([0.75, 0.9, -2.85], [1.4, 1.1, 0.7], 0.8)
    R.light([0, 2.45, -1.6], [0.55, 0.62, 0.58], 1.8)
    R.light([-0.6, 1.6, -2.6], [0.3, 0.3, 0.28], 1.4)
    R.shadows += [(0.4, 1.9, -3.2, -2.35, 0.5), (X0, X0 + 0.5, -3.2, -2.2, 0.4)]
    R.write('case-files')


# ======================================================================= Contact Sheets
def contact_sheets():
    R = Room(3)
    X0, X1, Y1, Z0, Z1 = -2.2, 2.2, 2.8, -3.4, 1.4
    nz = noise2(31, 96)
    plank = lambda u, v: np.array([0.36, 0.22, 0.12]) * (0.75 + 0.4 * nz(u * 0.5, v * 9))[:, None] * (0.85 + 0.15 * ((u * 16).astype(int) % 2))[:, None]
    R.plane([X0, 0, Z1], [X1 - X0, 0, 0], [0, 0, Z0 - Z1], 0.022, plank)
    R.plane([X0, Y1, Z0], [X1 - X0, 0, 0], [0, 0, Z1 - Z0], 0.06, [0.2, 0.12, 0.07])
    pine = lambda w: (lambda u, v: np.array([0.5, 0.31, 0.16]) * (0.78 + 0.35 * nz(u * w * 6, v * 0.8))[:, None] * (0.88 + 0.12 * ((u * w / 0.16).astype(int) % 2))[:, None])
    for (xa, xb, ya, yb) in ((X0, -1.5, 0, Y1), (1.0, X1, 0, Y1), (-1.5, 1.0, 0, 0.9), (-1.5, 1.0, 2.3, Y1)):
        R.plane([xa, ya, Z0], [xb - xa, 0, 0], [0, yb - ya, 0], 0.028, pine(xb - xa))
    # window onto a fir forest at dusk
    sky = Image.new('RGB', (500, 280)); d = ImageDraw.Draw(sky)
    for y in range(280):
        t = y / 280; d.line((0, y, 500, y), fill=(int(40 + 40 * t), int(52 + 30 * t), int(72 + 22 * t)))
    rng = np.random.default_rng(32)
    for layer, col in ((0, (30, 40, 44)), (1, (16, 22, 22)), (2, (6, 9, 9))):
        for _ in range(16):
            x = rng.integers(-20, 520); h = rng.integers(110, 230) + layer * 25; w = h * 0.32
            d.polygon([(x, 280 - h), (x - w / 2, 280), (x + w / 2, 280)], fill=col)
    R.plane([-1.5, 0.9, Z0 + 0.005], [2.5, 0, 0], [0, 1.4, 0], 0.01, image_tex(sky), emit=True)
    velvet = lambda u, v: np.array([0.5, 0.04, 0.07]) * (0.55 + 0.45 * (0.5 + 0.5 * np.sin(u * 60)))[:, None]
    for xa in (-1.75, 0.85):
        R.plane([xa, 0.6, Z0 + 0.06], [0.4, 0, 0], [0, 2.1, 0], 0.01, velvet)
    R.plane([X0, 0, Z1], [0, 0, Z0 - Z1], [0, Y1, 0], 0.03, pine(Z1 - Z0))
    R.plane([X1, 0, Z0], [0, 0, Z1 - Z0], [0, Y1, 0], 0.03, pine(Z1 - Z0))
    R.plane([X1, 0, Z1], [X0 - X1, 0, 0], [0, Y1, 0], 0.05, pine(X1 - X0))
    # diner table, red vinyl booths, pie, coffee and the camera
    R.box([0, 0.75, -2.3], [1.3, 0.04, 0.75], [0.62, 0.58, 0.5], step=0.01)
    R.box([0, 0.37, -2.3], [0.08, 0.74, 0.08], [0.5, 0.5, 0.5], step=0.01, faces='xXZ')
    for side in (-1, 1):
        R.box([side * 0.95, 0.24, -2.3], [0.5, 0.48, 1.0], [0.55, 0.06, 0.06], step=0.012, faces='xXYZ')
        R.box([side * 1.15, 0.75, -2.3], [0.12, 0.6, 1.0], [0.6, 0.07, 0.07], step=0.012, faces='xXYZ')
    R.box([0.22, 0.775, -2.2], [0.22, 0.01, 0.22], [0.92, 0.92, 0.9], step=0.005, faces='Y')            # plate
    R.box([0.22, 0.8, -2.2], [0.14, 0.04, 0.1], {'Y': [0.62, 0.4, 0.18], 'Z': [0.55, 0.05, 0.08], 'x': [0.55, 0.05, 0.08], 'X': [0.55, 0.05, 0.08]}, step=0.004, faces='YZxX')
    R.box([-0.15, 0.82, -2.15], [0.085, 0.1, 0.085], [0.88, 0.87, 0.84], step=0.005, faces='xXZ')
    R.box([-0.15, 0.868, -2.15], [0.075, 0.005, 0.075], [0.06, 0.03, 0.02], step=0.004, faces='Y')
    R.box([-0.42, 0.81, -2.35], [0.14, 0.09, 0.06], [0.04, 0.04, 0.04], step=0.004, faces='xXYZ')      # 35mm camera
    R.box([-0.42, 0.85, -2.35], [0.14, 0.012, 0.06], [0.7, 0.7, 0.68], step=0.004, faces='YZ')
    R.blob([-0.42, 0.81, -2.31], [0.025, 0.025, 0.03], [0.1, 0.1, 0.1], 180)
    # contact sheets pegged on a line along the left wall (35mm)
    R.line([X0 + 0.02, 1.95, -0.4], [X0 + 0.02, 1.95, -3.0], [0.8, 0.78, 0.7], 0.002)
    for k in range(6):
        sh = Image.new('RGB', (210, 260), (238, 236, 230)); d = ImageDraw.Draw(sh)
        for r in range(5):
            for c in range(4):
                g = int(rng.uniform(40, 200)); d.rectangle((12 + c * 48, 14 + r * 48, 54 + c * 48, 52 + r * 48), fill=(g, g, g - 6))
        z = -0.6 - k * 0.42
        R.plane([X0 + 0.015, 1.55, z], [0, 0, -0.3], [0, 0.38, 0], 0.005, image_tex(sh))
    # "Tonight" menu card: the doorways
    menu = text_img(320, 440, ['   TONIGHT', ''] + [w for w in WORLDS if w != 'Contact Sheets'], (250, 240, 214), (97, 13, 32), font='DejaVuSerif.ttf', size=26, pad=24)
    R.plane([1.25, 1.2, Z0 + 0.012], [0.42, 0, 0], [0, 0.58, 0], 0.004, image_tex(menu))
    # floor lamp
    R.line([1.7, 0, -2.9], [1.7, 1.5, -2.9], [0.15, 0.12, 0.1], 0.012)
    R.box([1.7, 1.6, -2.9], [0.4, 0.25, 0.4], [1.0, 0.75, 0.45], step=0.01, faces='xXZz', emit=True)
    R.ambient = np.array([0.08, 0.065, 0.06])
    R.light([1.7, 1.6, -2.9], [1.3, 0.85, 0.5], 1.3)
    R.light([0, 2.0, -2.3], [0.8, 0.6, 0.42], 1.0)
    R.light([-0.25, 1.6, -3.3], [0.2, 0.25, 0.35], 1.6)
    R.shadows += [(-0.65, 0.65, -2.7, -1.9, 0.45), (-1.2, -0.7, -2.8, -1.8, 0.4), (0.7, 1.2, -2.8, -1.8, 0.4)]
    R.write('contact-sheets')


if __name__ == '__main__':
    which = sys.argv[1:] or ['bedroom', 'case_files', 'contact_sheets']
    for w in which:
        globals()[w]()
