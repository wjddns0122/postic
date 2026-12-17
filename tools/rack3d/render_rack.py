import bpy, math, os, sys, json
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]
ONLY = sys.argv[sys.argv.index('--') + 2] if len(sys.argv) > sys.argv.index('--') + 2 else ''
SAMPLES = 160
PX_PER_CM = 7.6          # 렌더 해상도 (화면 2배) — 화면에서는 3.8px = 1cm
CM = 0.01

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices: d.use = True
    sc.cycles.device = 'GPU'
except Exception as e:
    print('GPU off', e)
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True
sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
sc.render.resolution_percentage = 100
sc.view_settings.view_transform = 'AgX'
for lk in ('AgX - Base Contrast', 'Base Contrast', 'None'):
    try:
        sc.view_settings.look = lk; break
    except Exception: pass
sc.view_settings.exposure = 0.0

# ---- 조명: 스튜디오 HDRI(반사용) + 위쪽 큰 소프트박스 + 앞쪽 보조광
world = bpy.data.worlds.new('W'); sc.world = world; world.use_nodes = True
nt = world.node_tree; nt.nodes.clear()
tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
ramp = nt.nodes.new('ShaderNodeValToRGB'); cr = ramp.color_ramp
cr.elements[0].position = 0.0; cr.elements[0].color = (0.20, 0.19, 0.18, 1)
cr.elements[1].position = 1.0; cr.elements[1].color = (1.05, 1.0, 0.94, 1)
e = cr.elements.new(0.47); e.color = (0.42, 0.40, 0.37, 1)
e = cr.elements.new(0.56); e.color = (0.78, 0.75, 0.70, 1)
mp = nt.nodes.new('ShaderNodeMapRange'); mp.inputs['From Min'].default_value = -1; mp.inputs['From Max'].default_value = 1
bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Strength'].default_value = 1.0
outn = nt.nodes.new('ShaderNodeOutputWorld')
nt.links.new(tc.outputs['Generated'], sep.inputs['Vector']); nt.links.new(sep.outputs['Z'], mp.inputs['Value'])
nt.links.new(mp.outputs['Result'], ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
nt.links.new(bg.outputs['Background'], outn.inputs['Surface'])

def area(name, loc, rot, size, power):
    l = bpy.data.lights.new(name, 'AREA'); l.shape = 'RECTANGLE'; l.size = size[0]; l.size_y = size[1]; l.energy = power
    o = bpy.data.objects.new(name, l); o.location = loc; o.rotation_euler = rot; sc.collection.objects.link(o); return o
def aim(o, target=(0, 0, 0)):
    d = Vector(target) - o.location; o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); return o
win = aim(area('Window', (-1.6, -1.4, 0.7), (0, 0, 0), (1.4, 1.8), 210)); win.data.color = (0.93, 0.96, 1.0)
ceil = area('Ceiling', (0.3, -0.3, 1.4), (0, 0, 0), (2.5, 1.2), 70); ceil.data.color = (1.0, 0.92, 0.82)
fill = aim(area('Fill', (1.4, -1.8, 0.2), (0, 0, 0), (1.5, 1.5), 25)); fill.data.color = (1.0, 0.96, 0.9)

# ---- 재질
def mat(name, color, metallic, rough, brushed=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n = m.node_tree.nodes; l = m.node_tree.links
    b = n['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Roughness'].default_value = rough
    if brushed:
        # 봉 길이 방향 결: X로는 변하지 않는 잔무늬 → 가로로 이어 붙여도 이음새가 안 생김
        tc = n.new('ShaderNodeTexCoord'); mp = n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.0, 900.0, 900.0)
        nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1.0; nz.inputs['Detail'].default_value = 6
        mr = n.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = rough - 0.06; mr.inputs['To Max'].default_value = rough + 0.06
        l.new(tc.outputs['Object'], mp.inputs['Vector']); l.new(mp.outputs['Vector'], nz.inputs['Vector'])
        l.new(nz.outputs['Fac'], mr.inputs['Value']); l.new(mr.outputs['Result'], b.inputs['Roughness'])
    return m
STEEL = mat('steel', (0.64, 0.64, 0.64), 1.0, 0.38, brushed=True)
CHROME = mat('chrome', (0.74, 0.74, 0.75), 1.0, 0.18)
WIRE = mat('wire', (0.55, 0.56, 0.58), 1.0, 0.35)
PLASTIC = mat('plastic', (0.003, 0.003, 0.0035), 0.0, 0.48)
PLASTIC.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0.22

def link(o, m=None):
    sc.collection.objects.link(o)
    if m: o.data.materials.append(m)
    return o

# ---- 봉: 지름 25mm 파이프, 끝은 평평하게 잘림
def tube(x0, x1):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.25 * CM, depth=(x1 - x0), location=((x0 + x1) / 2, 0, 0), rotation=(0, math.radians(90), 0))
    o = bpy.context.active_object; o.data.materials.append(STEEL)
    bev = o.modifiers.new('bev', 'BEVEL'); bev.width = 0.06 * CM; bev.segments = 3; bev.limit_method = 'ANGLE'
    bpy.ops.object.shade_smooth(); o.modifiers.new('wn', 'WEIGHTED_NORMAL')
    return o

def curve_obj(name, pts, radius, material):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = radius; cu.bevel_resolution = 8; cu.use_fill_caps = True
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts): sp.points[i].co = (*p, 1)
    o = bpy.data.objects.new(name, cu); return link(o, material)

def arc(cx, cy, r, a0, a1, n=48):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
def bez(p0, p1, p2, p3, n=40):
    out = []
    for i in range(n + 1):
        t = i / n; u = 1 - t
        out.append((u**3*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t**3*p3[0], u**3*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t**3*p3[1]))
    return out

# ---- S고리 (철사 지름 4mm): 위 고리가 봉을 감고, 아래 고리는 반대로 열려 옷걸이 갈고리를 받친다
R1, R2 = 1.62, 1.05
top = arc(0, 0, R1, -38, 200)
mid = bez(top[-1], (-1.75, -1.6), (1.05, -2.2), (1.05, -3.6))
bot = arc(0, -3.6 - 0.0, R2, 0, -200)  # 오른쪽에서 아래로 돌아 왼쪽 위로
bot = [(x, y) for (x, y) in arc(0, -3.6, R2, 0, -215)]
s_uv = top + mid[1:] + bot[1:]
S_BOTTOM = (0.0, -3.6 - R2)    # 아래 고리 맨 밑 (철사 중심)
S_TILT = math.radians(52)      # 고리 면을 카메라 쪽으로 틀어 S 모양이 보이게 (봉을 감는 건 그대로)
def s_hook(x):
    pts = [(x + u * CM * math.cos(S_TILT), -u * CM * math.sin(S_TILT), v * CM) for (u, v) in s_uv]
    return curve_obj('shook', pts, 0.22 * CM, CHROME)

# ---- 검은 플라스틱 옷걸이 (폭 42cm) + 플라스틱 갈고리
def hanger(x, neck_z, neck_only=False):
    import bmesh
    objs = []
    HALF, DROP = 15.0, 4.2
    def ztop(X):
        t = min(abs(X) / HALF, 1.0)
        return -DROP * (t ** 1.35) + 0.8 * math.sin(math.pi * t) * 0.5
    def thick(X):
        t = abs(X) / HALF
        return 1.3 + 0.9 * math.exp(-(X / 2.6) ** 2) + 1.0 * max(0.0, (t - 0.82) / 0.18) ** 2
    XE = 1.9 if neck_only else HALF   # neck_only: 옷 칼라 위로 보이는 목 부분만
    xs = [-XE + 2 * XE * i / 120 for i in range(121)]
    upper = [(X, ztop(X)) for X in xs]
    lower = [(X, ztop(X) - thick(X)) for X in reversed(xs)]
    def cap(cx, z0, z1, side, n=10):
        r = (z0 - z1) / 2; zc = (z0 + z1) / 2
        return [(cx + side * abs(r) * 0.8 * math.sin(math.pi * i / n), zc + r * math.cos(math.pi * i / n)) for i in range(1, n)]
    R_ = upper[-1]; L_ = upper[0]
    outline = upper + cap(XE, R_[1], R_[1] - thick(XE), 1) + lower + cap(-XE, L_[1] - thick(-XE), L_[1], -1)
    me = bpy.data.meshes.new('hbody'); bm = bmesh.new()
    vs = [bm.verts.new((px * CM, -0.45 * CM, pz * CM)) for px, pz in outline]
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [e for e in ext['geom'] if isinstance(e, bmesh.types.BMVert)]: v.co.y += 0.9 * CM
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('hbody', me); link(o, PLASTIC); o.location = (x, 0, neck_z)
    bev = o.modifiers.new('bev', 'BEVEL'); bev.width = 0.3 * CM; bev.segments = 4; bev.limit_method = 'ANGLE'
    o.modifiers.new('wn', 'WEIGHTED_NORMAL')
    bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.shade_smooth(); o.select_set(False)
    objs.append(o)
    # 갈고리: 플라스틱, 목 위에서 올라가 왼쪽으로 말림
    rh = 1.3
    hook = [(0.0, -0.6), (0.0, 2.6)] + arc(-rh, 2.6, rh, 0, 180, 40)[1:] + [(-2 * rh, 1.9)]
    objs.append(curve_obj('hhook', [(x + hx * CM, 0, neck_z + hz * CM) for hx, hz in hook], 0.3 * CM, PLASTIC))
    return objs, (-rh, 2.6 + rh)

def cam(name, cx, cz, w_px, h_px):
    c = bpy.data.cameras.new(name); c.type = 'ORTHO'
    w_cm, h_cm = w_px / PX_PER_CM, h_px / PX_PER_CM
    c.ortho_scale = max(w_cm, h_cm) * CM
    o = bpy.data.objects.new(name, c); o.location = (cx, -3.0, cz); o.rotation_euler = (math.radians(90), 0, 0)
    sc.collection.objects.link(o); sc.camera = o
    sc.render.resolution_x = int(w_px); sc.render.resolution_y = int(h_px)
    return o

def hide_all():
    for o in sc.objects:
        if o.type in ('MESH', 'CURVE'): o.hide_render = True; o.is_holdout = False
def render(path):
    sc.render.filepath = path; bpy.ops.render.render(write_still=True); print('WROTE', path)

meta = {'px_per_cm_2x': PX_PER_CM}

# 1) 봉 가운데 (반복 조각)
T_mid = tube(-2.0, 2.0)
# 2) 봉 끝 (와이어 + 볼): 끝은 x=0, 오른쪽으로 길게
T_end = tube(0.0, 1.5)
WIRE_X = 3.0 * CM
wire = curve_obj('wire', [(WIRE_X, 0, 0), (WIRE_X, 0, 60 * CM)], 0.07 * CM, WIRE)
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=0.55 * CM, location=(WIRE_X, 0, -1.25 * CM - 0.45 * CM))
ball = bpy.context.active_object; ball.data.materials.append(CHROME); bpy.ops.object.shade_smooth()
# 3) S고리 + 옷걸이 (봉은 홀드아웃: 봉 뒤로 지나가는 부분은 투명 → 화면의 봉이 비친다)
T_hook = tube(-1.0, 1.0)
SH = s_hook(0.0)
s_bot_x = S_BOTTOM[0] * CM * math.cos(S_TILT); s_bot_z = S_BOTTOM[1] * CM
# 옷걸이 갈고리 꼭대기 안쪽이 S고리 아래 고리 철사에 걸리게
hook_top_rel = None
H_objs, hook_top = hanger(0.0, 0.0)
dz = (s_bot_z + (0.22 + 0.3) * CM) - hook_top[1] * CM
dx = s_bot_x - hook_top[0] * CM
for o in H_objs: o.location.x += dx; o.location.z += dz
neck = (dx, dz)

if ONLY == 'scene':
    for o in [T_mid, T_end, T_hook, wire, ball, SH] + H_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    tube(-0.6, 0.6)
    for sx in (-1, 1):
        wx = sx * 0.57
        curve_obj('wire', [(wx, 0, 0), (wx, 0, 0.6)], 0.07 * CM, WIRE)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=0.55 * CM, location=(wx, 0, -1.7 * CM))
        b = bpy.context.active_object; b.data.materials.append(CHROME); bpy.ops.object.shade_smooth()
    for hx in (-0.40, -0.06, 0.28):
        s_hook(hx)
        hs, _ = hanger(hx, 0.0)
        for o in hs: o.location.x += dx; o.location.z += dz
    s_hook(0.48)
    c = bpy.data.cameras.new('Camera'); c.lens = 50
    co = bpy.data.objects.new('Camera', c); co.location = (0.0, -2.6, -0.05); co.rotation_euler = (math.radians(91.5), 0, 0)
    sc.collection.objects.link(co); sc.camera = co
    sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
    sc.render.film_transparent = False
    wall = bpy.data.materials.new('wall'); wall.use_nodes = True
    wall.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.86, 0.84, 0.81, 1)
    wall.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
    bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0.35, 0), rotation=(math.radians(90), 0, 0))
    bpy.context.active_object.data.materials.append(wall); bpy.context.active_object.name = 'Wall'
    sc.render.filepath = os.path.join(OUT, 'scene_preview.png'); bpy.ops.render.render(write_still=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(OUT), 'rack.blend'))
    print('SAVED scene'); raise SystemExit(0)

jobs = []
def job(name, show, holdout, cx_cm, cz_cm, w_px, h_px, anchor):
    jobs.append((name, show, holdout, cx_cm, cz_cm, w_px, h_px, anchor))

# 봉 가운데: 240x28px, 봉 중심 = 세로 가운데
job('rail_mid', [T_mid], [], 0, 0, 240, 28, {'tube_y': 14})
# 봉 왼쪽 끝: 폭 96px, 봉 중심 y=176 (위로 와이어 176px)
EW, EH, ETY = 96, 200, 176
job('rail_end_l', [T_end, wire, ball], [], (EW / 2 - 8) / PX_PER_CM, (EH / 2 - ETY) / PX_PER_CM * -1, EW, EH, {'tube_y': ETY, 'tube_x0': 8})
# S고리 + 옷걸이: 폭 340px, 봉 중심 y=22
HW, HH, HTY = 380, 250, 22
job('hook_hanger', [SH] + H_objs, [T_hook], neck[0] / CM, (HH / 2 - HTY) / PX_PER_CM * -1, HW, HH, {'tube_y': HTY, 'neck_y': HTY - neck[1] / CM * PX_PER_CM, 'center_x': HW / 2})
N_objs, _ = hanger(0.0, 0.0, neck_only=True)
for o in N_objs: o.location.x += dx; o.location.z += dz; o.hide_render = True
NW, NH = 120, 130
job('hook_neck', [SH] + N_objs, [T_hook], neck[0] / CM, (NH / 2 - HTY) / PX_PER_CM * -1, NW, NH, {'tube_y': HTY, 'neck_y': HTY - neck[1] / CM * PX_PER_CM, 'center_x': NW / 2})
job('hook_only', [SH], [T_hook], 0, (110 / 2 - HTY) / PX_PER_CM * -1, 120, 110, {'tube_y': HTY, 'hook_bottom_y': HTY - (s_bot_z / CM - 0.2) * PX_PER_CM, 'center_x': 60})

for name, show, holdout, cx, cz, w, h, anchor in jobs:
    if ONLY and name != ONLY: continue
    hide_all()
    for o in show: o.hide_render = False
    for o in holdout: o.hide_render = False; o.is_holdout = True
    cam('cam_' + name, cx * CM, cz * CM, w, h)
    render(os.path.join(OUT, name + '.png'))
    meta[name] = {'w': w, 'h': h, **anchor}
json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'), indent=1)
print('META', json.dumps(meta))
