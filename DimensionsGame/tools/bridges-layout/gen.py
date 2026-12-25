import os
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
# generates the constant block of bridges.wgsl: family bases, keep-out code, hero lanes.
# The tour spline is re-evaluated here exactly like main.js so keep-out capsules follow the real curve
# and hero arches can be phase-aligned to where the path threads them.
import json, math, sys
J = json.load(open(os.path.join(ROOT, 'src/dims/bridges.json')))
OUT = J['out']
R2D = math.pi / 180

# family: yaw, pitch, roll, off, hc, wc, dens, flipP
FAMS = [
  (0.0, 0.0, 0.0, (13, 21, 17), 54, 84, 0.19, 0.0),
  (math.pi/2, 0.0, 0.0, (-7, 2, 31), 62, 100, 0.15, 0.0),
  (0.63, 0.0, 0.0, (5, 37, -11), 66, 104, 0.17, 0.0),
  (-0.91, 0.0, math.pi/2, (3, 9, 23), 78, 100, 0.10, 0.5),
  (2.23, 0.47, 0.0, (-19, 45, 7), 60, 116, 0.12, 0.0),
]

def basis(y, p, r):
    cy, sy, cp, sp = math.cos(y), math.sin(y), math.cos(p), math.sin(p)
    X = (cp*cy, sp, cp*sy); Y0 = (-sp*cy, cp, -sp*sy)
    Z0 = (X[1]*Y0[2]-X[2]*Y0[1], X[2]*Y0[0]-X[0]*Y0[2], X[0]*Y0[1]-X[1]*Y0[0])
    cr, sr = math.cos(r), math.sin(r)
    Y = tuple(Y0[i]*cr + Z0[i]*sr for i in range(3)); Z = tuple(Z0[i]*cr - Y0[i]*sr for i in range(3))
    return X, Y, Z
dot = lambda a, b: sum(a[i]*b[i] for i in range(3))
sub = lambda a, b: tuple(a[i]-b[i] for i in range(3))

# ---- tour spline (centripetal Catmull-Rom, as main.js) ----
pts = [(0, 0, -60), (0, 0, 0), (0, 0, 60)] + [tuple(p) for p in J['path']] + \
      [(OUT[0], OUT[1], OUT[2]-60), tuple(OUT), (OUT[0], OUT[1], OUT[2]+60)]
def spl(u):
    ns = len(pts) - 3
    s = min(int(u), ns - 1); f = min(max(u - s, 0), 1)
    P = pts[s:s+4]
    K = [0]
    for k in range(1, 4):
        K.append(K[-1] + max(math.sqrt(math.dist(P[k-1], P[k])), 1e-3))
    t0, t1, t2, t3 = K; t = t1 + f*(t2-t1)
    out = []
    for c in range(3):
        p0, p1, p2, p3 = (q[c] for q in P)
        a1 = ((t1-t)*p0 + (t-t0)*p1)/(t1-t0); a2 = ((t2-t)*p1 + (t-t1)*p2)/(t2-t1); a3 = ((t3-t)*p2 + (t-t2)*p3)/(t3-t2)
        b1 = ((t2-t)*a1 + (t-t0)*a2)/(t2-t0); b2 = ((t3-t)*a2 + (t-t1)*a3)/(t3-t1)
        out.append(((t2-t)*b1 + (t-t1)*b2)/(t2-t1))
    return tuple(out)
NS = len(pts) - 3
curve = [spl(i / 400 * NS) for i in range(401)]
plen = sum(math.dist(a, b) for a, b in zip(curve[:-1], curve[1:]))

# ---- hero lanes ----
# yaw/pitch/roll in degrees; org = world point on the deck-top centre line; x range in lane x (None = infinite)
LAY = json.load(open(os.path.join(HERE, 'layout.json')))
HEROES = LAY.get('_heroes', [])

# ---- keep-out capsules: portal tubes + resampled tour ----
caps = [((0, 0, -85), (0, 0, 85), 30.0), ((OUT[0], OUT[1], OUT[2]-85), (OUT[0], OUT[1], OUT[2]+85), 30.0)]
step = LAY.get('_koStep', 40.0); R = LAY.get('_pathR', 15.0)
acc = 0; last = curve[0]
samp = [curve[0]]
for p in curve[1:]:
    acc += math.dist(last, p); last = p
    if acc >= step: samp.append(p); acc = 0
if samp[-1] != curve[-1]: samp.append(curve[-1])
for a, b in zip(samp[:-1], samp[1:]):
    if a[2] > 60 and b[2] < OUT[2] - 60 or True:
        caps.append((a, b, R))
capF = [None] * len(caps)
for c in LAY.get('_keep', []):
    caps.append((tuple(c[0]), tuple(c[1]), c[2])); capF.append(c[3] if len(c) > 3 else None)

f6 = lambda v: f"{v:.6f}"
o = []
o.append(f"const OUTP = vec3f({OUT[0]:.1f}, {OUT[1]:.1f}, {OUT[2]:.1f});")
fb = []; kos = []; aabb = []
for i, (y, p, r, off, hc, wc, dens, flip) in enumerate(FAMS):
    X, Y, Z = basis(y, p, r)
    fb.append(f"    case {i}: {{ return Fam(mat3x3f({','.join(f6(v) for v in X+Y+Z)}), vec3f({off[0]:.1f}, {off[1]:.1f}, {off[2]:.1f}), {hc:.1f}, {wc:.1f}, {dens:.3f}, {flip:.2f}); }}")
    lo = [1e9, 1e9]; hi = [-1e9, -1e9]
    for ci, (a, b, rad) in enumerate(caps):
        if capF[ci] is not None and i not in capF[ci]:
            kos.append((1e5, 1e5, 1e5, 1e5)); continue      # capsule does not apply to this family
        la = [dot(X, a)+off[0], dot(Y, a)+off[1], dot(Z, a)+off[2]]
        lb = [dot(X, b)+off[0], dot(Y, b)+off[1], dot(Z, b)+off[2]]
        kos.append((la[1], la[2], lb[1], lb[2]))
        for j, (u, v) in enumerate([(la[1], lb[1]), (la[2], lb[2])]):
            lo[j] = min(lo[j], min(u, v) - rad); hi[j] = max(hi[j], max(u, v) + rad)
    aabb.append((lo[0], lo[1], hi[0], hi[1]))
o.append("fn fam(f: i32) -> Fam {\n  switch f {")
o += [l if i < len(fb)-1 else l.replace(f"case {i}:", "default:") for i, l in enumerate(fb)]
o.append("  }\n}")
nk = len(caps)
o.append(f"const NK: i32 = {nk};")
o.append(f"const KO_R = array<f32, {nk}>({', '.join(f'{c[2]:.1f}' for c in caps)});")
o.append(f"const KO_YZ = array<vec4f, {len(kos)}>(\n  " + ",\n  ".join(f"vec4f({k[0]:.2f}, {k[1]:.2f}, {k[2]:.2f}, {k[3]:.2f})" for k in kos) + ");")
o.append(f"const KO_BOX = array<vec4f, {len(aabb)}>({', '.join(f'vec4f({b[0]:.1f}, {b[1]:.1f}, {b[2]:.1f}, {b[3]:.1f})' for b in aabb)});")
# heroes
# stairways: {"connect": [upper, lower, sLower]} -> solve org/yaw/x so the stair runs from the lower hero's deck edge
# (facing the upper one) to the upper hero's deck edge at the given pitch, and cut parapet gaps where it lands
byname = {h['name']: h for h in HEROES}
for h in HEROES:
    if 'connect' not in h: continue
    up, lo, sB = byname[h['connect'][0]], byname[h['connect'][1]], h['connect'][2]
    XA, _, ZA = basis(up['yaw']*R2D, 0, 0); XB, _, ZB = basis(lo['yaw']*R2D, 0, 0)
    eB = math.copysign(lo['wh'] + 0.45, dot(ZB, sub(up['org'], lo['org'])))
    B = tuple(lo['org'][k] + XB[k]*sB + ZB[k]*eB for k in range(3))
    eA = math.copysign(up['wh'] + 0.45, dot(ZA, sub(B, up['org'])))
    dy = up['org'][1] - lo['org'][1]
    run = dy / math.tan(h['pitch']*R2D)
    PA = lambda t: tuple(up['org'][k] + XA[k]*t + ZA[k]*eA for k in range(3))
    f = lambda t: math.hypot(PA(t)[0] - B[0], PA(t)[2] - B[2]) - run
    ts = [i * 0.25 for i in range(-1600, 1601)]
    roots = [t for t0, t in zip(ts[:-1], ts[1:]) if f(t0) * f(t) <= 0]
    t = min(roots, key=lambda r: abs(r - h.get('near', 0))) if roots else 0.0
    A = PA(t)
    if h.get('perp'):
        # stair square to the upper deck (no overhanging corner); solve the landing sB on the lower deck instead
        cands = []
        for sg in (1, -1):
            hh = tuple(-sg*z for z in ZA)
            for es in (1, -1):
                eB2 = es*(lo['wh'] + 0.45)
                a = dot(XB, ZA)
                if abs(a) < 1e-3 or dot(hh, ZB)*eB2 <= 0: continue
                sB2 = (sg*(up['wh'] + 0.45 + run) - dot(sub(lo['org'], up['org']), ZA) - eB2*dot(ZB, ZA)) / a
                B2 = tuple(lo['org'][k] + XB[k]*sB2 + ZB[k]*eB2 for k in range(3))
                A2 = tuple(B2[k] + hh[k]*run for k in range(3)); A2 = (A2[0], up['org'][1], A2[2])
                t2 = dot(sub(A2, up['org']), XA)
                cands.append((abs(t2 - h.get('near', 0)), t2, sB2, eB2, B2, A2, sg))
        _, t, sB, eB, B, A, sg = min(cands)
        eA = sg*(up['wh'] + 0.45)
    yaw = math.degrees(math.atan2(A[2] - B[2], A[0] - B[0]))
    h['yaw'] = yaw; h['org'] = list(B)
    L = math.hypot(run, dy)
    h['x'] = [-0.4, L + 0.4]
    hd = ((A[0]-B[0])/run, 0, (A[2]-B[2])/run)
    sinA = abs(hd[0]*XA[2] - hd[2]*XA[0]); sinB = abs(hd[0]*XB[2] - hd[2]*XB[0])
    # the foot runs on into the lower deck (sinking into its solid) so no corner overhangs the edge
    ovB = (h['wh'] + 0.45) * math.sqrt(max(1 - sinB*sinB, 0)) / max(sinB, 0.2)
    h['x'] = [-(ovB + 0.6) / math.cos(h['pitch']*R2D), L + 0.4]
    gw = (h['wh'] + 0.5)
    up['gap'] = [math.copysign(1, eA), t - gw/max(sinA, 0.2), t + gw/max(sinA, 0.2)]
    lo['gap'] = [math.copysign(1, eB), sB - gw/max(sinB, 0.2), sB + gw/max(sinB, 0.2)]
    print(f"// stair {h['name']}: B={tuple(round(v,1) for v in B)} A={tuple(round(v,1) for v in A)} yaw {yaw:.1f} len {L:.1f} angles {math.degrees(math.asin(min(sinA,1))):.0f}/{math.degrees(math.asin(min(sinB,1))):.0f}", file=sys.stderr)
o.append(f"const NH: i32 = {len(HEROES)};\nconst NHU: u32 = {len(HEROES)}u;")
o.append("fn hero(i: i32) -> Hero {\n  switch i {")
report = []
for i, h in enumerate(HEROES):
    X, Y, Z = basis(h['yaw']*R2D, h.get('pitch', 0)*R2D, h.get('roll', 0)*R2D)
    org = tuple(h['org'])
    P = h['P']; a = 0.0 if h.get('stair') else 0.34*P
    ys = -1.3 - (1.1 + 0.06*P) - a
    ph = h.get('ph', 0.0)
    # path crossing of the lane's wall mid-plane (lane z = 0)
    loc = [(dot(X, sub(p, org)), dot(Y, sub(p, org)), dot(Z, sub(p, org))) for p in curve]
    cross = None
    for q0, q1 in zip(loc[:-1], loc[1:]):
        if q0[2] * q1[2] <= 0 and q0[2] != q1[2]:
            s = q0[2] / (q0[2] - q1[2]); cross = tuple(q0[k] + (q1[k]-q0[k])*s for k in range(3)); break
    if h.get('align') and cross:
        ph = cross[0] % P
    mind = min(math.hypot(max(abs(q[2]) - h['wh'], 0), max(q[1] - 2.5, 0, (h['ybot'] - q[1]))) for q in loc) if loc else 0
    report.append(f"// hero {i} {h.get('name','')}: path crossing lane-local {tuple(round(v,1) for v in cross) if cross else None}, tunnel top {ys + a:.1f}, half width {a:.1f}")
    x0, x1 = h.get('x', [-1e6, 1e6])
    o.append(f"    {'default' if i == len(HEROES)-1 else 'case ' + str(i)}: {{ return Hero(mat3x3f({','.join(f6(v) for v in X+Y+Z)}), vec3f({org[0]:.2f}, {org[1]:.2f}, {org[2]:.2f}), "
             f"Lane({h['wh']:.2f}, {P:.2f}, {ph:.3f}, {a:.3f}, {ys:.3f}, {h['ybot']:.2f}, {x0:.1f}, {x1:.1f}, {math.sin(h.get('pitch',0)*R2D) if h.get('stair') else 0.0:.4f}, {h.get('gap',[0,0,0])[0]:.1f}, {h.get('gap',[0,0,0])[1]:.2f}, {h.get('gap',[0,0,0])[2]:.2f}), {h.get('landed', 0):.1f}, {h.get('tint', 0.5):.2f}); }}")
if not HEROES:
    o.append("    default: { return Hero(mat3x3f(), vec3f(0.0), Lane(1.0, 1.0, 0.0, 0.0, -2.0, -2.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0), 1.0, 0.5); }")
o.append("  }\n}")
o += report
o.append(f"// path length {plen:.0f} m, {len(caps)} keep-out capsules")
print("\n".join(o))
