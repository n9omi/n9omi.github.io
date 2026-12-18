"""Build the window room's layers from Naomi's two pictures.

Inputs (sources/):
  room.jpg               the big-window room (city, HOTEL sign)
  desk.jpg               the retro desk
  *-disparity.png/.txt   relative inverse depth from Depth Anything V2 (base),
                         16-bit, half resolution; .txt holds the value range

Outputs:
  ../../src/assets/window/desk-layer.webp   desk cut out of its wall (RGBA)
  ../../src/assets/window/desk-depth.png    inverse depth grid for the desk mesh
  ../../src/assets/window/room-layer.webp   room with the glass cut out (RGBA)
  ../../src/assets/window/room-depth.png    inverse depth grid for the room mesh
  ../../src/assets/window/glass-mask.webp   where the glass is, for rain/code overlays
  bake/city.bin                              splat centres, scales, colours for bake.html

The frame is the desk picture: 1672 × 941, horizontal field of view 60°.
The room sits behind it, scaled by S and shifted so the window rises above the desk.
Depth is estimated from single pictures: the city is not a trained reconstruction.
"""
import json
import os

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "sources")
OUT = os.path.join(HERE, "..", "..", "src", "assets", "window")
BAKE = os.path.join(HERE, "bake")
os.makedirs(OUT, exist_ok=True)
os.makedirs(BAKE, exist_ok=True)

W, H = 1672, 941
F = (W / 2) / np.tan(np.radians(30))  # focal length in frame pixels
CX, CY = W / 2, H / 2
S, RX0, RY0, FX0, FY0 = 1.05, 860, 145, 836, 50  # room px -> frame px
DESK_Z = (0.35, 1.7)
ROOM_Z = (2.6, 6.5)
GLASS_Z = 4.6
GRID = 8  # one mesh vertex per GRID source pixels


def disparity(name, size):
    q = cv2.imread(os.path.join(SRC, f"{name}-disparity.png"), cv2.IMREAD_UNCHANGED).astype(np.float32) / 65535
    lo, hi = map(float, open(os.path.join(SRC, f"{name}-disparity.txt")).read().split())
    return cv2.resize(lo + q * (hi - lo), size, interpolation=cv2.INTER_LINEAR)


def inv_depth_png(z, lo, hi, path, size):
    """Store 1/z on 0..255 between 1/hi and 1/lo, sampled on the mesh grid."""
    zs = cv2.resize(z, size, interpolation=cv2.INTER_AREA)
    v = (1 / zs - 1 / hi) / (1 / lo - 1 / hi)
    cv2.imwrite(path, np.clip(np.round(v * 255), 0, 255).astype(np.uint8))


def fill_from_nearest(z, keep):
    """Give pixels outside `keep` the depth of the nearest kept pixel, so cut edges don't stretch."""
    _, labels = cv2.distanceTransformWithLabels((~keep).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(keep)
    lut = np.zeros(labels.max() + 1, np.int64)
    lut[labels[ys, xs]] = np.arange(len(ys))
    idx = lut[labels]
    return z[ys[idx], xs[idx]]


# ---------------------------------------------------------------- desk layer
desk = cv2.imread(os.path.join(SRC, "desk.jpg"))
dd = disparity("desk", (W, H))
yy, xx = np.mgrid[0:H, 0:W]
sel = np.zeros((H, W), bool)
sel[0:40, :] = True
sel[0:380, 1060:] = True
sel[0:120, 0:400] = True
sel[120:470, 0:30] = True
sel[0:330, 960:1060] = True
A = np.stack([xx[sel], yy[sel], np.ones(sel.sum())], 1)
b = dd[sel]
coef, *_ = np.linalg.lstsq(A, b, rcond=None)
for _ in range(3):
    keep = np.abs(A @ coef - b) < np.percentile(np.abs(A @ coef - b), 80)
    coef, *_ = np.linalg.lstsq(A[keep], b[keep], rcond=None)
resid = dd - (coef[0] * xx + coef[1] * yy + coef[2])
fg = (resid > 0.9).astype(np.uint8)
fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
n, lab = cv2.connectedComponents(fg, connectivity=8)
fg = np.isin(lab, list(set(np.unique(lab[-3:, :])) - {0})).astype(np.uint8)
ff = fg * 255
cv2.floodFill(ff, np.zeros((H + 2, W + 2), np.uint8), (W // 2, 0), 128)
fg[ff == 0] = 1
# The blue window sill left of the CRT belongs to the old room, not the desk.
sill = np.zeros_like(fg)
sill[380:485, 0:330] = 1
sill[380:485, 30:82] = 0  # keep the lamp pole
fg[(sill > 0) & (resid < 3.2)] = 0
fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
alpha = cv2.GaussianBlur(cv2.erode(fg, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 1.0)

# Clean CRT glass: the live directory sits on it, the poster shows it dark.
SCREEN = np.float32([[447, 142], [860, 133], [858, 445], [449, 452]])
glass = np.zeros((H, W), np.uint8)
cv2.fillConvexPoly(glass, SCREEN.astype(np.int32), 1)
gl = cv2.GaussianBlur(glass.astype(np.float32), (0, 0), 2.5)[..., None]
cx, cy = SCREEN[:, 0].mean(), SCREEN[:, 1].mean()
r = np.sqrt(((xx - cx) / 215) ** 2 + ((yy - cy) / 165) ** 2)[..., None]
tube = np.array([30, 24, 10], np.float32) * (1 - np.clip(r, 0, 1.3) / 1.3) + np.array([10, 8, 3], np.float32)
tube += ((yy % 3) == 0)[..., None] * -2.0
desk_c = desk.astype(np.float32) * (1 - gl) + tube * gl
rgba = np.dstack([np.clip(desk_c, 0, 255).astype(np.uint8), np.clip(alpha * 255, 0, 255).astype(np.uint8)])
cv2.imwrite(os.path.join(OUT, "desk-layer.webp"), rgba, [cv2.IMWRITE_WEBP_QUALITY, 88])

zd = 1 / np.clip(0.149 * dd - 0.097, 1 / DESK_Z[1], 1 / DESK_Z[0])
zd = fill_from_nearest(zd, fg > 0)
zd = cv2.GaussianBlur(zd, (0, 0), 1.5)
inv_depth_png(zd, *DESK_Z, os.path.join(OUT, "desk-depth.png"), (W // GRID + 1, H // GRID + 1))

# ---------------------------------------------------------------- room layer
room = cv2.imread(os.path.join(SRC, "room.jpg"))
RH, RW = room.shape[:2]
rd = disparity("room", (RW, RH))
panes = [(410, 150, 830, 660), (840, 150, 1335, 660), (410, 670, 830, 905), (840, 670, 1335, 905)]
rect = np.zeros((RH, RW), np.uint8)
for x0, y0, x1, y1 in panes:
    rect[y0:y1, x0:x1] = 1
gm = ((rect > 0) & (rd < 1.95)).astype(np.uint8)
gm = cv2.morphologyEx(gm, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
gm = cv2.morphologyEx(gm, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
ralpha = 1 - cv2.GaussianBlur(gm.astype(np.float32), (0, 0), 0.8)
rgba = np.dstack([room, np.clip(ralpha * 255, 0, 255).astype(np.uint8)])
cv2.imwrite(os.path.join(OUT, "room-layer.webp"), rgba, [cv2.IMWRITE_WEBP_QUALITY, 86])
cv2.imwrite(os.path.join(OUT, "glass-mask.webp"), np.dstack([np.full_like(gm, 255)] * 3 + [gm * 255]), [cv2.IMWRITE_WEBP_QUALITY, 90])

zr = 1 / (0.0434 * rd + 0.157)
zr = np.clip(zr, *ROOM_Z)
zr[gm > 0] = GLASS_Z
zr = cv2.GaussianBlur(zr, (0, 0), 2.0)
inv_depth_png(zr, *ROOM_Z, os.path.join(OUT, "room-depth.png"), (RW // GRID + 1, RH // GRID + 1))

# ---------------------------------------------------------------- city splats
# Depth from the picture: hazier, lower-contrast parts are further away;
# the HOTEL tower and its neighbour are placed by hand in front.
g = cv2.cvtColor(room, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
mu = cv2.GaussianBlur(g, (0, 0), 6)
sd = np.sqrt(np.maximum(cv2.GaussianBlur(g * g, (0, 0), 6) - mu * mu, 0))
c = np.clip(sd / np.percentile(sd[gm > 0], 95), 0, 1)
zc = 420 - 330 * c ** 0.6
layer = np.full_like(zc, np.inf)
layer[160:662, 1078:1192] = 75
layer[150:662, 1192:1340] = 95
layer[150:662, 405:640] = np.minimum(layer[150:662, 405:640], 140)
zc = np.minimum(zc, np.where(np.isinf(layer), zc, layer * (1 + 0.15 * (1 - c))))
zc = cv2.GaussianBlur(zc, (0, 0), 3)

STRIDE = 2
ys, xs = np.nonzero(gm[0:RH:STRIDE, 0:RW:STRIDE])
ys = ys * STRIDE
xs = xs * STRIDE
blur = cv2.blur(room, (STRIDE, STRIDE)).astype(np.float32) / 255
col = blur[ys, xs][:, ::-1]  # BGR -> RGB, sRGB values
rx = xs + STRIDE / 2
ry = ys + STRIDE / 2
fx = (rx - RX0) * S + FX0
fy = (ry - RY0) * S + FY0
z = zc[ys, xs]
px = (fx - CX) / F * z
py = -(fy - CY) / F * z
pz = -z
foot = STRIDE * S / F * z
sx = foot * 0.62
sz = foot * 0.25
arr = np.stack([px, py, pz, sx, sx, sz, col[:, 0], col[:, 1], col[:, 2]], 1).astype(np.float32)
arr.tofile(os.path.join(BAKE, "city.bin"))

meta = {"W": W, "H": H, "F": float(F), "S": S, "RX0": RX0, "RY0": RY0, "FX0": FX0, "FY0": FY0,
        "DESK_Z": DESK_Z, "ROOM_Z": ROOM_Z, "GLASS_Z": GLASS_Z, "GRID": GRID, "splats": int(len(arr)),
        "screen": SCREEN.tolist()}
json.dump(meta, open(os.path.join(BAKE, "meta.json"), "w"), indent=1)
print(json.dumps(meta))
for f in sorted(os.listdir(OUT)):
    print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, "KB")

# ---------------------------------------------------------------- poster
# First paint and no-GPU fallback: the rest view, flattened.
Mrf = np.float32([[S, 0, FX0 - RX0 * S], [0, S, FY0 - RY0 * S]])
bg = cv2.warpAffine(room, Mrf, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
a = cv2.imread(os.path.join(OUT, "desk-layer.webp"), cv2.IMREAD_UNCHANGED).astype(np.float32)
flat = a[..., :3] * (a[..., 3:] / 255) + bg * (1 - a[..., 3:] / 255)
x, y, w, h = 60, 8, 1552, 873
cv2.imwrite(os.path.join(OUT, "poster.webp"), np.clip(flat[y:y + h, x:x + w], 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 80])
print("poster", os.path.getsize(os.path.join(OUT, "poster.webp")) // 1024, "KB")
