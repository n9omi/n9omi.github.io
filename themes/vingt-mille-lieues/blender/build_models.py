"""Blender (bpy 5.3) script for the Vingt mille lieues theme. Builds three glTF files from scratch:

    models/nautilus.glb   the submarine, from Jules Verne's description (1870): an iron spindle with a spur
                          at the bow, a raised pilot-house, a lantern behind it, a platform, a four-bladed
                          screw, inclined planes and the glowing salon windows on each side
    models/salon.glb      the salon inside it: oval windows with sliding iron panels, specimen cases, an
                          organ, a bookcase, a chart table and a giant-clam basin with a pearl
    models/atlantis.glb   ruins on the sea floor: columns, drums, steps and an arch

Run:  python build_models.py [--preview]   (with the bpy module installed: pip install bpy)

All three share one frame: Blender X is the length of the ship (bow at +X), Z is up, the hull axis is
at the origin. The glTF exporter turns that into three.js Y-up (Blender +Y becomes three.js -Z).
Every design here is drawn from Verne's text, not from any film. Names of nodes and materials matter:
the page finds cases, panels and lights by name and replaces materials by name.
"""
import math
import sys
from pathlib import Path

import bpy  # must come before bmesh and mathutils
import bmesh
from mathutils import Euler, Matrix, Vector

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "models"
PREVIEW = "--preview" in sys.argv
L, RM = 70.0, 4.0          # hull length and midship radius, metres


# ------------------------------------------------------------------ helpers
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)


MATS = {}


def mat(name, rgb, metal=0.0, rough=0.5, emit=None, strength=0.0, alpha=1.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    MATS[name] = m
    return m


def palette():
    return {
        "iron": mat("iron", (0.055, 0.065, 0.07), metal=0.85, rough=0.55),
        "iron_band": mat("iron_band", (0.04, 0.045, 0.05), metal=0.9, rough=0.45),
        "brass": mat("brass", (0.55, 0.38, 0.14), metal=1.0, rough=0.32),
        "copper": mat("copper", (0.6, 0.27, 0.15), metal=1.0, rough=0.35),
        "wood": mat("wood", (0.16, 0.07, 0.03), rough=0.6),
        "wood_dark": mat("wood_dark", (0.07, 0.03, 0.015), rough=0.55),
        "wall": mat("wall", (0.05, 0.08, 0.07), rough=0.8),
        "carpet": mat("carpet", (0.18, 0.03, 0.03), rough=0.95),
        "ceiling_light": mat("ceiling_light", (1, 0.9, 0.7), emit=(1, 0.86, 0.62), strength=3.0),
        "lamp": mat("lamp", (1, 0.9, 0.7), emit=(1, 0.85, 0.55), strength=12.0),
        "window_glow": mat("window_glow", (1, 0.8, 0.5), emit=(1, 0.78, 0.45), strength=6.0),
        "glass": mat("glass", (0.8, 0.9, 0.95), rough=0.05, alpha=0.12),
        "window_glass": mat("window_glass", (0.6, 0.8, 0.9), rough=0.02, alpha=0.06),
        "chart": mat("chart", (0.82, 0.74, 0.58), rough=0.9),
        "paper": mat("paper", (0.86, 0.8, 0.66), rough=0.9),
        "plate": mat("plate", (0.55, 0.38, 0.14), metal=1.0, rough=0.3),
        "gold": mat("gold", (0.9, 0.62, 0.18), metal=1.0, rough=0.22),
        "pearl": mat("pearl", (0.92, 0.9, 0.86), rough=0.15, emit=(0.9, 0.95, 1.0), strength=0.6),
        "shell": mat("shell", (0.85, 0.72, 0.55), rough=0.4),
        "shell_stripe": mat("shell_stripe", (0.45, 0.18, 0.08), rough=0.45),
        "coral": mat("coral", (0.85, 0.22, 0.16), rough=0.7),
        "urchin": mat("urchin", (0.25, 0.08, 0.2), rough=0.6),
        "starfish": mat("starfish", (0.9, 0.42, 0.14), rough=0.75),
        "clam": mat("clam", (0.78, 0.74, 0.66), rough=0.55),
        "stone": mat("stone", (0.32, 0.3, 0.27), rough=0.95),
        "stone_dark": mat("stone_dark", (0.2, 0.19, 0.17), rough=0.95),
        "book_a": mat("book_a", (0.25, 0.05, 0.04), rough=0.7),
        "book_b": mat("book_b", (0.05, 0.12, 0.08), rough=0.7),
        "book_c": mat("book_c", (0.06, 0.07, 0.16), rough=0.7),
        "zinc": mat("zinc", (0.5, 0.52, 0.55), metal=0.9, rough=0.4),
        "carbon": mat("carbon", (0.03, 0.03, 0.03), rough=0.8),
        "leather": mat("leather", (0.22, 0.1, 0.04), rough=0.75),
    }


def link(ob, parent=None):
    bpy.context.collection.objects.link(ob)
    if parent is not None:
        ob.parent = parent
    return ob


def empty(name, loc=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    return link(e, parent)


def mesh_from_bm(name, bm, material, parent=None, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    # smooth shading, with edges sharper than 40 degrees kept sharp
    for p in me.polygons:
        p.use_smooth = True
    if not smooth:
        me.set_sharp_from_angle(angle=math.radians(40))
    me.materials.append(material)
    return link(bpy.data.objects.new(name, me), parent)


def clam_valve(name, P, parent, up, loc, rot):
    """One valve of a giant clam: a shell with five deep folds and a wavy lip, hinged at its origin."""
    bm = bmesh.new()
    seg, rings, t = 60, 12, 0.035
    d = 1 if up else -1                      # the top valve domes up, the bottom one is a bowl
    def surface(off):
        pole = bm.verts.new((0.75, 0, d * 0.24 - off))
        rows = []
        for k in range(1, rings + 1):
            phi = (math.pi / 2) * k / rings
            rho, dep = math.sin(phi), math.cos(phi)
            row = []
            for i in range(seg):
                th = 2 * math.pi * i / seg
                rib = math.cos(5 * th + (math.pi if up else 0)) * rho ** 2
                r = rho * (1 + 0.05 * abs(math.cos(5 * th)) * rho ** 6)
                row.append(bm.verts.new((0.75 * r * math.cos(th) + 0.75, 0.55 * r * math.sin(th), d * 0.24 * dep + 0.06 * rib - off)))
            rows.append(row)
        return pole, rows
    po, out = surface(0)
    pi_, inn = surface(d * t)
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((po, out[0][i], out[0][j]))
        bm.faces.new((pi_, inn[0][j], inn[0][i]))
        for k in range(rings - 1):
            bm.faces.new((out[k][i], out[k + 1][i], out[k + 1][j], out[k][j]))
            bm.faces.new((inn[k][j], inn[k + 1][j], inn[k + 1][i], inn[k][i]))
        bm.faces.new((out[-1][i], inn[-1][i], inn[-1][j], out[-1][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_from_bm(name, bm, P["clam"], parent)
    ob.location, ob.rotation_euler = loc, rot
    return ob


def prim(kind, name, material, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), parent=None, smooth=False, **kw):
    bm = bmesh.new()
    if kind == "cube":
        bmesh.ops.create_cube(bm, size=1.0)
    elif kind == "cyl":
        bmesh.ops.create_cone(bm, cap_ends=True, segments=kw.get("seg", 24), radius1=kw.get("r1", 0.5), radius2=kw.get("r2", 0.5), depth=kw.get("depth", 1.0))
    elif kind == "sphere":
        bmesh.ops.create_uvsphere(bm, u_segments=kw.get("seg", 24), v_segments=kw.get("rings", 12), radius=kw.get("r", 0.5))
    elif kind == "ico":
        bmesh.ops.create_icosphere(bm, subdivisions=kw.get("sub", 2), radius=kw.get("r", 0.5))
    elif kind == "torus":
        R, r, s1, s2 = kw.get("R", 1.0), kw.get("r", 0.1), kw.get("seg", 32), kw.get("seg2", 8)
        verts = []
        for i in range(s1):
            a = 2 * math.pi * i / s1
            ring = []
            for j in range(s2):
                b = 2 * math.pi * j / s2
                ring.append(bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b))))
            verts.append(ring)
        for i in range(s1):
            for j in range(s2):
                bm.faces.new((verts[i][j], verts[(i + 1) % s1][j], verts[(i + 1) % s1][(j + 1) % s2], verts[i][(j + 1) % s2]))
    m = Matrix.LocRotScale(Vector(loc), Euler(rot), Vector(scale))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return mesh_from_bm(name, bm, material, parent, smooth)


def lathe(name, profile, material, seg=40, axis="x", parent=None, loc=(0, 0, 0), smooth=True, close=True):
    """Revolve [(t, r), ...] around an axis. axis x: t runs along X; axis z: along Z."""
    bm = bmesh.new()
    rings = []
    for t, r in profile:
        ring = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            if axis == "x":
                co = (t, r * math.cos(a), r * math.sin(a))
            else:
                co = (r * math.cos(a), r * math.sin(a), t)
            ring.append(bm.verts.new(co))
        rings.append(ring)
    for k in range(len(rings) - 1):
        for i in range(seg):
            a, b = rings[k], rings[k + 1]
            if axis == "x":
                bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
            else:
                bm.faces.new((a[i], b[i], b[(i + 1) % seg], a[(i + 1) % seg]))
    if close:
        for ring, flip in ((rings[0], True), (rings[-1], False)):
            if ring[0].co.length > 1e-6 or True:
                f = bm.faces.new(list(reversed(ring)) if (flip ^ (axis != "x")) else ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return mesh_from_bm(name, bm, material, parent, smooth)


def boolean_cut(target, cutter):
    mod = target.modifiers.new("cut", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.object = cutter
    mod.solver = "EXACT"
    bpy.context.view_layer.objects.active = target
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    target.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter, do_unlink=True)


PROTECT = ("panel_", "plate_", "pearl", "window_glass_", "ceiling_light", "lantern_lens", "chart", "salon_window_")


def merge_children(parent):
    """Join each empty's direct mesh children that share a material, to cut draw calls. Nodes the page
    looks up by name (panels, plates, glass, lights) and objects with children are left alone."""
    for ch in list(parent.children):
        if ch.type == "EMPTY":
            merge_children(ch)
    groups = {}
    for ch in list(parent.children):
        if ch.type != "MESH" or ch.children or ch.name.startswith(PROTECT):
            continue
        groups.setdefault(ch.data.materials[0].name, []).append(ch)
    for key, obs in groups.items():
        if len(obs) < 2:
            continue
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        for o in obs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        bpy.ops.object.join()
        obs[0].name = f"{parent.name}__{key}"


def export(path):
    OUT.mkdir(exist_ok=True)
    for root in [o for o in bpy.context.scene.objects if o.parent is None and o.type == "EMPTY"]:
        merge_children(root)
    path = HERE / "raw" / path.name
    path.parent.mkdir(exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_apply=True, export_yup=True,
                              export_materials="EXPORT", export_cameras=False, export_lights=False,
                              export_extras=True, export_normals=True, export_texcoords=True)
    print("wrote", path, path.stat().st_size, "bytes")


def preview(path, cam_loc, look_at, lens=28, world=(0.02, 0.05, 0.08), sun=True, res=(640, 400)):
    if not PREVIEW:
        return
    scn = bpy.context.scene
    scn.render.engine = "CYCLES"
    scn.cycles.samples = 24
    scn.cycles.device = "CPU"
    scn.render.resolution_x, scn.render.resolution_y = res
    scn.world = bpy.data.worlds.new("w")
    scn.world.use_nodes = True
    scn.world.node_tree.nodes["Background"].inputs[0].default_value = (*world, 1)
    scn.world.node_tree.nodes["Background"].inputs[1].default_value = 1.5
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = lens
    bpy.context.collection.objects.link(cam)
    cam.location = cam_loc
    d = Vector(look_at) - Vector(cam_loc)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    scn.camera = cam
    if sun:
        s = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        s.data.energy = 3
        s.rotation_euler = (0.6, 0.3, 0.8)
        bpy.context.collection.objects.link(s)
    scn.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    if sun:
        bpy.data.objects.remove(s, do_unlink=True)


# ------------------------------------------------------------------ the submarine
def hull_radius(x):
    """Spindle profile: blunt-ish bow at +X, finer stern, conical tips."""
    t = x / (L / 2)
    if t >= 0:
        k = 1 - t ** 2.4
    else:
        k = 1 - (-t) ** 1.9
    return RM * max(k, 0.0) ** 0.55


def build_nautilus():
    reset()
    P = palette()
    root = empty("nautilus")
    xs = [-L / 2 + L * i / 90 for i in range(91)]
    prof = [(x, max(hull_radius(x), 0.02)) for x in xs]
    lathe("hull", prof, P["iron"], seg=48, parent=root)
    # iron bands where the plates meet
    for x in (-26, -18, -10, -2, 6, 14, 22, 28):
        r = hull_radius(x) + 0.05
        prim("cyl", f"band_{x}", P["iron_band"], loc=(x, 0, 0), rot=(0, math.pi / 2, 0), parent=root, smooth=True, seg=48, r1=r, r2=r, depth=0.35)
    # the spur
    lathe("spur", [(L / 2 - 0.5, 0.75), (L / 2 + 0.4, 0.55), (L / 2 + 3.0, 0.32), (L / 2 + 6.5, 0.02)], P["iron_band"], seg=16, parent=root)
    prim("torus", "spur_collar", P["brass"], loc=(L / 2 - 0.2, 0, 0), rot=(0, math.pi / 2, 0), parent=root, R=0.8, r=0.1, seg=24, seg2=6)
    # the platform
    prim("cube", "platform", P["iron_band"], loc=(0, 0, RM - 0.05), scale=(26, 2.6, 0.3), parent=root)
    for y in (-1.3, 1.3):
        prim("cube", f"rail_{y}", P["brass"], loc=(0, y, RM + 0.35), scale=(24, 0.05, 0.05), parent=root)
        for x in range(-12, 13, 3):
            prim("cyl", f"stanchion_{y}_{x}", P["brass"], loc=(x, y, RM + 0.2), parent=root, seg=6, r1=0.03, r2=0.03, depth=0.35)
    # pilot-house, forward, with lenticular glass all round
    ph = empty("pilot_house", (15, 0, RM + 0.1), root)
    prim("cyl", "pilot_body", P["iron_band"], loc=(0, 0, 0.6), parent=ph, seg=24, r1=1.0, r2=0.9, depth=1.2)
    prim("cyl", "pilot_cap", P["brass"], loc=(0, 0, 1.25), parent=ph, seg=24, r1=0.95, r2=0.6, depth=0.2)
    for i in range(8):
        a = 2 * math.pi * i / 8
        prim("cyl", f"pilot_lens_{i}", P["window_glow"], loc=(0.92 * math.cos(a), 0.92 * math.sin(a), 0.7), rot=(0, math.pi / 2, a), parent=ph, seg=16, r1=0.22, r2=0.22, depth=0.08)
    # the lantern, behind the pilot-house, throwing its beam forward
    ln = empty("lantern", (7, 0, RM + 0.1), root)
    prim("cyl", "lantern_body", P["iron_band"], loc=(0, 0, 0.5), parent=ln, seg=24, r1=0.8, r2=0.7, depth=1.0)
    prim("sphere", "lantern_dome", P["brass"], loc=(0, 0, 1.0), scale=(1, 1, 0.55), parent=ln, seg=24, rings=8, r=0.7)
    prim("cyl", "lantern_lens", P["lamp"], loc=(0.78, 0, 0.5), rot=(0, math.pi / 2, 0), parent=ln, seg=24, r1=0.5, r2=0.5, depth=0.08)
    empty("lantern_beam", (0.9, 0, 0.5), ln)
    # the boat, sunk in its recess
    prim("sphere", "boat", P["wood_dark"], loc=(-6, 0, RM + 0.25), scale=(3.2, 0.9, 0.35), parent=root, seg=24, rings=10, r=1.0)
    # inclined planes and the rudder
    for s in (-1, 1):
        prim("cube", f"plane_{'port' if s > 0 else 'starboard'}", P["iron_band"], loc=(21, s * (hull_radius(21) + 1.3), 0), rot=(0.08 * s, 0, 0), scale=(3.0, 2.6, 0.12), parent=root)
    prim("cube", "rudder", P["iron_band"], loc=(-L / 2 + 2.0, 0, 0), scale=(3.0, 0.15, 5.2), parent=root)
    # the screw: four blades on a hub
    sc = empty("screw", (-L / 2 - 0.8, 0, 0), root)
    prim("sphere", "hub", P["brass"], scale=(1.4, 1, 1), parent=sc, seg=16, rings=8, r=0.5)
    for i in range(4):
        a = i * math.pi / 2
        prim("cube", f"blade_{i}", P["brass"], loc=(0, 1.15 * math.cos(a), 1.15 * math.sin(a)), rot=(a + 0.0, 0.5, 0), scale=(0.12, 0.7, 1.8), parent=sc)
    # the salon's windows, glowing from inside, and cabin lights along the hull
    for s, side in ((1, "port"), (-1, "starboard")):
        y = s * (math.sqrt(hull_radius(0) ** 2 - 0.6 ** 2) - 0.08)
        prim("sphere", f"salon_window_{side}", P["window_glow"], loc=(0, y, 0.6), scale=(1.6, 0.18, 1.1), parent=root, seg=32, rings=12, r=1.0)
        prim("torus", f"salon_frame_{side}", P["brass"], loc=(0, y + s * 0.05, 0.6), rot=(math.pi / 2, 0, 0), scale=(1.65, 1.15, 1), parent=root, R=1.0, r=0.09, seg=40, seg2=6)
        for x in (-22, -16, -11, 9, 13, 18, 24):
            r = hull_radius(x)
            yy = s * (math.sqrt(max(r ** 2 - 0.4 ** 2, 0.1)) - 0.05)
            prim("cyl", f"port_{side}_{x}", P["window_glow"], loc=(x, yy, 0.4), rot=(math.pi / 2, 0, 0), parent=root, seg=16, r1=0.3, r2=0.3, depth=0.12)
    export(OUT / "nautilus.glb")
    preview(HERE / "preview_nautilus.png", (38, 40, 18), (0, 0, 0), lens=35)


# ------------------------------------------------------------------ the salon
ROOM = dict(x0=-5.0, x1=5.0, y0=-3.0, y1=3.0, z0=-2.0, z1=3.0)
WIN = dict(a=1.6, b=1.1, zc=0.6)     # oval window: half-width, half-height, centre height

CASES = [  # id, position (x, y), facing: the direction the label faces (towards the room)
    ("commodities", (-3.9, 2.6), "-y"), ("energy", (-2.65, 2.6), "-y"), ("econometrics", (2.65, 2.6), "-y"), ("ml", (3.9, 2.6), "-y"),
    ("labor", (-3.9, -2.6), "+y"), ("law", (-2.65, -2.6), "+y"), ("whb", (2.65, -2.6), "+y"), ("mathnotes", (3.9, -2.6), "+y"),
    ("film35", (-4.6, 1.75), "+x"), ("cv", (-4.6, -1.75), "+x"),
    ("github", (4.6, 1.75), "-x"), ("smile", (4.6, -1.75), "-x"),
]
FACE_ROT = {"-y": 0.0, "+y": math.pi, "+x": math.pi / 2, "-x": -math.pi / 2}


def specimen(sid, P, parent):
    """One object per case, sitting on the case floor at z=0 of the parent empty."""
    g = empty(f"spec_{sid}", (0, 0, 0), parent)
    if sid == "commodities":   # gold ingots from the galleons of Vigo Bay
        for i, (x, y, z, a) in enumerate([(-0.12, 0, 0.04, 0), (0.12, 0, 0.04, 0), (0, 0, 0.12, math.pi / 2), (0, 0.13, 0.04, 0.2)]):
            prim("cube", f"ingot_{i}", P["gold"], loc=(x, y, z), rot=(0, 0, a), scale=(0.2, 0.09, 0.07), parent=g)
    elif sid == "energy":      # a Bunsen cell: the Nautilus ran on electricity
        prim("cyl", "cell_jar", P["glass"], loc=(0, 0, 0.14), parent=g, seg=24, r1=0.11, r2=0.11, depth=0.28)
        prim("cyl", "cell_zinc", P["zinc"], loc=(0, 0, 0.16), parent=g, seg=24, r1=0.085, r2=0.085, depth=0.26)
        prim("cyl", "cell_carbon", P["carbon"], loc=(0, 0, 0.22), parent=g, seg=8, r1=0.03, r2=0.03, depth=0.34)
        prim("torus", "cell_wire", P["copper"], loc=(0.05, 0, 0.36), rot=(math.pi / 2, 0, 0), parent=g, R=0.07, r=0.008, seg=16, seg2=4)
    elif sid == "econometrics":  # a manometer: one gauge, one needle
        prim("cyl", "gauge_post", P["brass"], loc=(0, 0, 0.12), parent=g, seg=12, r1=0.02, r2=0.02, depth=0.24)
        prim("cyl", "gauge_case", P["brass"], loc=(0, 0, 0.34), rot=(math.pi / 2, 0, 0), parent=g, seg=32, r1=0.14, r2=0.14, depth=0.05)
        prim("cyl", "gauge_face", P["paper"], loc=(0, -0.027, 0.34), rot=(math.pi / 2, 0, 0), parent=g, seg=32, r1=0.12, r2=0.12, depth=0.005)
        prim("cube", "gauge_needle", P["carbon"], loc=(0.03, -0.032, 0.37), rot=(0, 0.8, 0), scale=(0.1, 0.004, 0.008), parent=g)
    elif sid == "ml":          # a chambered shell: a logarithmic spiral
        bm = bmesh.new()
        turns, steps, seg = 2.6, 90, 14
        rings = []
        for i in range(steps + 1):
            th = turns * 2 * math.pi * i / steps
            grow = math.exp(0.17 * th)
            R = 0.012 * grow
            rr = 0.0085 * grow
            cx, cz = R * math.cos(th), R * math.sin(th)
            ring = []
            for j in range(seg):
                b = 2 * math.pi * j / seg
                d = Vector((math.cos(th), 0, math.sin(th)))
                ring.append(bm.verts.new((cx + rr * math.cos(b) * d.x, rr * math.sin(b) * 0.85, cz + rr * math.cos(b) * d.z)))
            rings.append(ring)
        for k in range(steps):
            for j in range(seg):
                a, b2 = rings[k], rings[k + 1]
                bm.faces.new((a[j], a[(j + 1) % seg], b2[(j + 1) % seg], b2[j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.translate(bm, vec=Vector((0, 0, 0.2)), verts=bm.verts)
        mesh_from_bm("shell_spiral", bm, P["shell"], g, smooth=True)
    elif sid == "labor":       # a diving helmet, Rouquayrol's apparatus
        prim("sphere", "helmet", P["copper"], loc=(0, 0, 0.2), parent=g, seg=24, rings=12, r=0.15, smooth=True)
        prim("cyl", "helmet_collar", P["brass"], loc=(0, 0, 0.06), parent=g, seg=24, r1=0.15, r2=0.13, depth=0.08)
        for i, a in enumerate((0, math.pi / 2, -math.pi / 2)):
            prim("cyl", f"helmet_port_{i}", P["window_glass"], loc=(0.14 * math.sin(a), -0.14 * math.cos(a), 0.21), rot=(math.pi / 2, 0, a), parent=g, seg=16, r1=0.055, r2=0.055, depth=0.03)
            prim("torus", f"helmet_ring_{i}", P["brass"], loc=(0.15 * math.sin(a), -0.15 * math.cos(a), 0.21), rot=(math.pi / 2, 0, a), parent=g, R=0.058, r=0.01, seg=16, seg2=4)
    elif sid == "law":         # a balance
        prim("cyl", "scale_post", P["brass"], loc=(0, 0, 0.18), parent=g, seg=12, r1=0.012, r2=0.012, depth=0.36)
        prim("cube", "scale_beam", P["brass"], loc=(0, 0, 0.36), scale=(0.32, 0.012, 0.012), parent=g)
        for x in (-0.15, 0.15):
            prim("cyl", f"scale_pan_{x}", P["brass"], loc=(x, 0, 0.2), parent=g, seg=24, r1=0.06, r2=0.04, depth=0.02)
            prim("cyl", f"scale_cord_{x}", P["brass"], loc=(x, 0, 0.28), parent=g, seg=4, r1=0.002, r2=0.002, depth=0.16)
        prim("cyl", "scale_foot", P["wood_dark"], loc=(0, 0, 0.01), parent=g, seg=24, r1=0.08, r2=0.08, depth=0.02)
    elif sid == "whb":         # a conch: something to call with
        prof = [(0.0, 0.0), (0.04, 0.05), (0.1, 0.09), (0.18, 0.1), (0.26, 0.08), (0.33, 0.05), (0.4, 0.015), (0.42, 0.0)]
        c = lathe("conch", prof, P["shell"], seg=20, axis="z", parent=g)
        c.rotation_euler = (0, math.radians(70), 0.3)
        c.location = (-0.12, 0, 0.1)
    elif sid == "mathnotes":   # a sea urchin: five-fold symmetry
        prim("ico", "urchin_test", P["urchin"], loc=(0, 0, 0.14), scale=(1, 1, 0.75), parent=g, sub=2, r=0.1, smooth=True)
        bm = bmesh.new()
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=2, radius=0.1)
        for v in tmp.verts:
            n = v.co.normalized()
            if n.z < -0.6:
                continue
            base = Vector((n.x * 0.1, n.y * 0.1, n.z * 0.075 + 0.14))
            tip = base + n * 0.11
            side = n.cross(Vector((0, 0, 1))) if abs(n.z) < 0.99 else Vector((1, 0, 0))
            side.normalize()
            side *= 0.006
            a, b, c2 = bm.verts.new(base + side), bm.verts.new(base - side), bm.verts.new(tip)
            bm.faces.new((a, b, c2))
        tmp.free()
        mesh_from_bm("urchin_spines", bm, P["urchin"], g)
    elif sid == "film35":      # a brass lens on a stand
        prim("cyl", "lens_post", P["brass"], loc=(0, 0, 0.1), parent=g, seg=12, r1=0.015, r2=0.015, depth=0.2)
        prim("cyl", "lens_barrel", P["brass"], loc=(0, 0, 0.25), rot=(math.pi / 2, 0, 0), parent=g, seg=24, r1=0.075, r2=0.06, depth=0.24)
        prim("cyl", "lens_glass", P["window_glass"], loc=(0, -0.125, 0.25), rot=(math.pi / 2, 0, 0), parent=g, seg=24, r1=0.06, r2=0.06, depth=0.01)
        prim("cyl", "lens_foot", P["wood_dark"], loc=(0, 0, 0.01), parent=g, seg=24, r1=0.08, r2=0.08, depth=0.02)
    elif sid == "cv":          # the log, open
        prim("cube", "log_cover", P["leather"], loc=(0, 0, 0.02), scale=(0.42, 0.3, 0.02), parent=g)
        for x in (-0.1, 0.1):
            prim("cube", f"log_page_{x}", P["paper"], loc=(x, 0, 0.045), rot=(0, -0.08 if x < 0 else 0.08, 0), scale=(0.19, 0.27, 0.025), parent=g)
    elif sid == "github":      # branching coral
        import random
        rnd = random.Random(7)

        def branch(p, d, length, r, depth):
            end = p + d * length
            mid = (p + end) / 2
            rot = d.to_track_quat("Z", "Y").to_euler()
            prim("cyl", f"coral_{depth}_{rnd.randint(0, 99999)}", P["coral"], loc=tuple(mid), rot=tuple(rot), parent=g, seg=8, r1=r, r2=r * 0.7, depth=length)
            if depth < 4:
                for _ in range(2):
                    nd = (d + Vector((rnd.uniform(-0.7, 0.7), rnd.uniform(-0.7, 0.7), rnd.uniform(0.2, 0.7)))).normalized()
                    branch(end, nd, length * 0.72, r * 0.7, depth + 1)
        branch(Vector((0, 0, 0)), Vector((0, 0, 1)), 0.13, 0.022, 0)
    elif sid == "smile":       # a starfish
        bm = bmesh.new()
        c = bm.verts.new((0, 0, 0.03))
        ring = []
        for i in range(10):
            a = 2 * math.pi * i / 10
            r = 0.2 if i % 2 == 0 else 0.07
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), 0.015 if i % 2 == 0 else 0.02)))
        for i in range(10):
            bm.faces.new((c, ring[i], ring[(i + 1) % 10]))
        under = bm.verts.new((0, 0, 0.0))
        for i in range(10):
            bm.faces.new((under, ring[(i + 1) % 10], ring[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh_from_bm("starfish", bm, P["starfish"], g, smooth=True)
    return g


def build_salon():
    reset()
    P = palette()
    R = ROOM
    root = empty("salon")
    W, D, H = R["x1"] - R["x0"], R["y1"] - R["y0"], R["z1"] - R["z0"]
    zc = (R["z0"] + R["z1"]) / 2
    prim("cube", "floor", P["carpet"], loc=(0, 0, R["z0"] - 0.05), scale=(W, D, 0.1), parent=root)
    prim("cube", "ceiling", P["wall"], loc=(0, 0, R["z1"] + 0.05), scale=(W, D, 0.1), parent=root)
    # the luminous ceiling: one panel in a coffered frame
    prim("cube", "ceiling_light", P["ceiling_light"], loc=(0, 0, R["z1"] - 0.02), scale=(W - 2.4, D - 2.0, 0.02), parent=root)
    for x in (-3.0, -1.0, 1.0, 3.0):
        prim("cube", f"coffer_x_{x}", P["brass"], loc=(x, 0, R["z1"] - 0.05), scale=(0.08, D - 2.0, 0.06), parent=root)
    prim("cube", "coffer_y", P["brass"], loc=(0, 0, R["z1"] - 0.05), scale=(W - 2.4, 0.08, 0.06), parent=root)
    # walls: the two long walls carry the oval windows
    for s, side in ((1, "front"), (-1, "back")):
        y = s * (D / 2 + 0.05)
        wall = prim("cube", f"wall_{side}", P["wall"], loc=(0, y, zc), scale=(W, 0.1, H), parent=root)
        cut = prim("cyl", "cutter", P["wall"], loc=(0, y, WIN["zc"]), rot=(math.pi / 2, 0, 0), scale=(WIN["a"], WIN["b"], 1), seg=64, r1=1, r2=1, depth=0.6)
        boolean_cut(wall, cut)
        wain = prim("cube", f"wainscot_{side}", P["wood"], loc=(0, s * (D / 2 - 0.02), R["z0"] + 0.55), scale=(W, 0.06, 1.1), parent=root)
        prim("cube", f"dado_{side}", P["brass"], loc=(0, s * (D / 2 - 0.06), R["z0"] + 1.12), scale=(W, 0.05, 0.05), parent=root)
        prim("torus", f"window_frame_{side}", P["brass"], loc=(0, s * (D / 2 - 0.02), WIN["zc"]), rot=(math.pi / 2, 0, 0), scale=(WIN["a"] + 0.05, WIN["b"] + 0.05, 1), parent=root, R=1.0, r=0.07, seg=64, seg2=8)
        glass = prim("cyl", f"window_glass_{side}", P["window_glass"], loc=(0, s * (D / 2 + 0.02), WIN["zc"]), rot=(math.pi / 2, 0, 0), scale=(WIN["a"], WIN["b"], 1), parent=root, seg=64, r1=1, r2=1, depth=0.01)
        # the iron panels, just outside the glass; the page slides them apart
        for k, sx in (("L", -1), ("R", 1)):
            prim("cube", f"panel_{side}_{k}", P["iron_band"], loc=(sx * (WIN["a"] + 0.15) / 2, s * (D / 2 + 0.16), WIN["zc"]), scale=(WIN["a"] + 0.2, 0.06, 2 * WIN["b"] + 0.4), parent=root)
        # pilasters
        for x in (-4.45, -1.95, 1.95, 4.45):
            prim("cube", f"pilaster_{side}_{x}", P["wood_dark"], loc=(x, s * (D / 2 - 0.06), R["z0"] + H / 2), scale=(0.18, 0.08, H), parent=root)
            prim("cube", f"pilaster_cap_{side}_{x}", P["brass"], loc=(x, s * (D / 2 - 0.1), R["z1"] - 0.25), scale=(0.26, 0.06, 0.1), parent=root)
    for s, side in ((-1, "organ"), (1, "library")):
        x = s * (W / 2 + 0.05)
        prim("cube", f"wall_{side}", P["wall"], loc=(x, 0, zc), scale=(0.1, D, H), parent=root)
        prim("cube", f"wainscot_{side}", P["wood"], loc=(s * (W / 2 - 0.02), 0, R["z0"] + 0.55), scale=(0.06, D, 1.1), parent=root)
    # ribs across the ceiling, as in a hull
    for x in (-4.0, -2.0, 0.0, 2.0, 4.0):
        prim("cube", f"rib_{x}", P["iron_band"], loc=(x, 0, R["z1"] - 0.12), scale=(0.14, D, 0.16), parent=root)
    # lamps on the pilasters
    for s in (1, -1):
        for x in (-4.45, 4.45):
            prim("sphere", f"sconce_{s}_{x}", P["lamp"], loc=(x, s * (D / 2 - 0.25), 1.6), parent=root, seg=12, rings=6, r=0.09)
    # the organ, against the after wall
    og = empty("obj_radio", (R["x0"] + 0.45, 0, R["z0"]), root)
    prim("cube", "organ_case", P["wood_dark"], loc=(0, 0, 0.55), scale=(0.7, 2.4, 1.1), parent=og)
    prim("cube", "organ_keys", P["paper"], loc=(0.38, 0, 0.98), rot=(0, -0.25, 0), scale=(0.2, 1.6, 0.03), parent=og)
    prim("cube", "organ_bench", P["wood"], loc=(1.0, 0, 0.25), scale=(0.35, 1.2, 0.5), parent=og)
    n = 17
    for i in range(n):
        y = -1.1 + 2.2 * i / (n - 1)
        h = 1.4 + 1.3 * math.cos((i - (n - 1) / 2) / (n - 1) * math.pi) ** 2
        prim("cyl", f"pipe_{i}", P["brass"], loc=(-0.1, y, 1.1 + h / 2), parent=og, seg=12, r1=0.055, r2=0.055, depth=h)
    empty("anchor_radio", (1.6, 0, 1.2), og)
    # the bookcase, against the forward wall
    bk = empty("obj_publications", (R["x1"] - 0.25, 0, R["z0"]), root)
    prim("cube", "bookcase", P["wood_dark"], loc=(0, 0, 1.15), scale=(0.45, 2.4, 2.3), parent=bk)
    import random
    rnd = random.Random(3)
    for k in range(5):
        z = 0.25 + k * 0.45
        prim("cube", f"shelf_{k}", P["wood"], loc=(-0.05, 0, z - 0.02), scale=(0.42, 2.3, 0.03), parent=bk)
        y = -1.1
        while y < 1.05:
            w = rnd.uniform(0.04, 0.09)
            h = rnd.uniform(0.28, 0.38)
            prim("cube", f"book_{k}_{y:.2f}", P[rnd.choice(["book_a", "book_b", "book_c", "leather"])], loc=(-0.1, y + w / 2, z + h / 2), scale=(0.3, w * 0.95, h), parent=bk)
            y += w
    empty("anchor_publications", (-1.6, 0, 1.4), bk)
    # the chart table
    tb = empty("obj_maps", (1.7, 0, R["z0"]), root)
    prim("cube", "table_top", P["wood"], loc=(0, 0, 0.82), scale=(1.4, 0.9, 0.06), parent=tb)
    for x in (-0.6, 0.6):
        for y in (-0.38, 0.38):
            prim("cyl", f"table_leg_{x}_{y}", P["wood_dark"], loc=(x, y, 0.4), parent=tb, seg=10, r1=0.04, r2=0.035, depth=0.8)
    prim("cube", "chart", P["chart"], loc=(0, 0, 0.86), rot=(0, 0, 0.06), scale=(1.1, 0.72, 0.005), parent=tb)
    prim("cyl", "chart_weight", P["brass"], loc=(0.48, 0.25, 0.9), parent=tb, seg=16, r1=0.05, r2=0.05, depth=0.06)
    empty("anchor_maps", (-0.2, -1.6, 1.6), tb)
    # the giant clam, a basin with a pearl
    cl = empty("obj_contact", (-1.7, 0, R["z0"]), root)
    prim("cyl", "clam_stand", P["brass"], loc=(0, 0, 0.2), parent=cl, seg=24, r1=0.25, r2=0.15, depth=0.4)
    clam_valve("clam_valve_bottom", P, cl, up=False, loc=(-0.75, 0, 0.62), rot=(0, 0, 0))
    clam_valve("clam_valve_top", P, cl, up=True, loc=(-0.75, 0, 0.645), rot=(0, -0.4, 0))
    prim("sphere", "pearl", P["pearl"], loc=(0.05, 0, 0.54), parent=cl, seg=24, rings=12, r=0.12, smooth=True)
    empty("anchor_contact", (0.2, -1.6, 1.6), cl)
    # the specimen cases
    for sid, (x, y), face in CASES:
        c = empty(f"case_{sid}", (x, y, R["z0"]), root)
        c.rotation_euler = (0, 0, FACE_ROT[face])
        prim("cube", f"case_base_{sid}", P["wood_dark"], loc=(0, 0, 0.45), scale=(0.7, 0.6, 0.9), parent=c)
        prim("cube", f"case_trim_{sid}", P["brass"], loc=(0, 0, 0.91), scale=(0.74, 0.64, 0.03), parent=c)
        prim("cube", f"case_glass_{sid}", P["glass"], loc=(0, 0, 1.32), scale=(0.68, 0.58, 0.8), parent=c)
        prim("cube", f"case_lid_{sid}", P["brass"], loc=(0, 0, 1.73), scale=(0.72, 0.62, 0.03), parent=c)
        prim("cube", f"plate_{sid}", P["plate"], loc=(0, -0.306, 0.68), scale=(0.5, 0.01, 0.16), parent=c)
        sp = specimen(sid, P, c)
        sp.location = (0, 0, 0.93)
        empty(f"anchor_{sid}", (0, -1.6, 1.55), c)
    export(OUT / "salon.glb")
    preview(HERE / "preview_salon.png", (0, -2.4, 0.2), (0, 3, 0.3), lens=18, world=(0.0, 0.02, 0.05), sun=False)


# ------------------------------------------------------------------ Atlantis
def build_atlantis():
    reset()
    P = palette()
    import random
    rnd = random.Random(11)
    root = empty("atlantis")

    def column(name, x, y, h, lean=0.0, r=0.55):
        g = empty(name, (x, y, 0), root)
        g.rotation_euler = (lean, rnd.uniform(-0.05, 0.05), rnd.uniform(0, math.pi))
        prim("cube", f"{name}_plinth", P["stone_dark"], loc=(0, 0, 0.2), scale=(1.5, 1.5, 0.4), parent=g)
        # fluted shaft: alternate vertex radii
        bm = bmesh.new()
        seg, rings = 32, 6
        vs = []
        for k in range(rings + 1):
            z = 0.4 + h * k / rings
            ring = []
            for i in range(seg):
                a = 2 * math.pi * i / seg
                rr = r * (0.92 if i % 2 else 1.0) * (1 - 0.06 * k / rings)
                ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), z)))
            vs.append(ring)
        for k in range(rings):
            for i in range(seg):
                bm.faces.new((vs[k][i], vs[k][(i + 1) % seg], vs[k + 1][(i + 1) % seg], vs[k + 1][i]))
        top = bm.faces.new(vs[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh_from_bm(f"{name}_shaft", bm, P["stone"], g)
        if h > 5:
            prim("cube", f"{name}_capital", P["stone"], loc=(0, 0, 0.4 + h + 0.2), scale=(1.4, 1.4, 0.4), parent=g)
        return g

    pos = [(-9, -4, 7.5), (-4.5, -4, 3.2), (0, -4, 7.5), (4.5, -4, 5.1), (9, -4, 2.0), (-9, 4, 4.0), (-4.5, 4, 7.5), (4.5, 4, 1.4), (9, 4, 7.5)]
    for i, (x, y, h) in enumerate(pos):
        column(f"column_{i}", x, y, h, lean=rnd.uniform(-0.06, 0.06))
    # a lintel still resting on two columns, a broken one on the ground
    prim("cube", "lintel", P["stone"], loc=(-4.5, -4, 0.4 + 7.5 + 0.6), scale=(10.5, 1.3, 0.8), parent=root)
    prim("cube", "lintel_fallen", P["stone_dark"], loc=(6.5, 1.5, 0.4), rot=(0, 0, 0.5), scale=(5.0, 1.2, 0.8), parent=root)
    for i in range(7):
        prim("cyl", f"drum_{i}", P["stone"], loc=(rnd.uniform(-12, 12), rnd.uniform(-1.5, 9), 0.5), rot=(math.pi / 2, 0, rnd.uniform(0, math.pi)), parent=root, seg=24, r1=0.55, r2=0.55, depth=rnd.uniform(0.8, 1.4))
    # the steps of a temple
    for k in range(4):
        prim("cube", f"step_{k}", P["stone_dark"], loc=(0, -9 - k * 0.6, k * 0.3 + 0.15), scale=(22 - k * 1.2, 2.0, 0.3), parent=root)
    # an arch, half standing
    ar = empty("arch", (-14, 6, 0), root)
    for i in range(9):
        a = math.pi * i / 8
        if i > 6:
            break
        prim("cube", f"voussoir_{i}", P["stone"], loc=(3.2 * math.cos(a), 0, 5 + 3.2 * math.sin(a)), rot=(0, -a, 0), scale=(0.9, 1.0, 1.1), parent=ar)
    for x in (-3.2, 3.2):
        prim("cube", f"pier_{x}", P["stone"], loc=(x, 0, 2.5), scale=(1.0, 1.0, 5.0), parent=ar)
    export(OUT / "atlantis.glb")
    preview(HERE / "preview_atlantis.png", (22, -30, 12), (0, 0, 3), lens=30)


if __name__ == "__main__":
    build_nautilus()
    build_salon()
    build_atlantis()
