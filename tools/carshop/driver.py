"""The driver of a closed or open racing car: overall with folds, gloves round the wheel, boots, helmet with visor, neck restraint, belts over the chest.

   driver(C, eye, hip, wheel, tilt, grips, feet)      everything in metres over the road, x to the left, z ahead

Bone 11 carries the body, bone 12 the head, so that a cockpit view can leave both out and a head can turn. Paints: suit, suit2 (sides), glove, boot,
helm, helm2 (band), visor, hans, tether and the paints of the car for belts and buckle.
"""
import numpy as np
from shop import *
from parts import *

def joint(a, b, la, lb, pole):
    """Where an elbow or a knee is: between a and b, as far to the side of pole as bones of the length la and lb need."""
    d = b - a; l = np.linalg.norm(d); l = min(l, (la + lb) * .999); u = unit(d); x = (la * la - lb * lb + l * l) / (2 * l); h = np.sqrt(max(la * la - x * x, 0)); p = pole - u * (pole @ u); return a + u * x + unit(p) * h
def limb(a, b, ra, rb, fold=(), wave=.0032, seed=0.):
    """Sleeve between two places. fold: shares of its length round which the cloth lies in folds."""
    a, b = np.array(a, float), np.array(b, float); d = b - a; L = np.linalg.norm(d); u = d / L; x = unit(np.cross(u, [.31, .2, .93])); y = np.cross(u, x)
    def f(P):
        q = P - a; t = q @ u; s = np.clip(t / L, 0, 1); c = q - np.outer(np.clip(t, 0, L), u); r = np.linalg.norm(c, axis=1); w = np.arctan2(c @ y, c @ x); R = ra + (rb - ra) * s
        for k, (at, wide) in enumerate(fold): g = np.exp(-((s - at) / wide) ** 2); R = R + wave * g * np.sin(t * 210 + 2.2 * np.sin(w + k * 1.7 + seed) + seed * 3)
        return (r - R) * .9
    return f
def ball(c, h, R=None, e=2.0):
    c, h = np.array(c, float), np.array(h, float)
    def f(P): q = (P - c) @ R if R is not None else P - c; k = (np.abs(q / h) ** e).sum(1) ** (1 / e); return (k - 1) * h.min() * .9
    return f

def helmet(C, H, lean=.10):
    """H: middle of the head. lean: how far the face looks up from the level."""
    T = rot(rx=-lean); put = lambda m, p, **k: C.add(m.turn(T, H), p, bone=12, **k)
    def shell(P): # wider behind, the chin drawn forward, a flat brow
        x, y, z = P[:, 0], P[:, 1], P[:, 2]; a = .124 + .006 * step(.05, -.08, z); b = np.where(y > 0, .142, .150); c = np.where(z > 0, .150 + .018 * step(-.02, -.10, y), .158)
        d = ((np.abs(x / a) ** 2.35 + np.abs(y / b) ** 2.35 + np.abs(z / c) ** 2.35) ** (1 / 2.35) - 1) * .115
        d = smax(d, -.140 - y + .10 * np.abs(z) ** 1.5, .012); neck = np.hypot(x / .088, (z + .012) / .098) - 1; return smax(d, -np.maximum(neck * .085, y + .100), .006)
    m = mesh(shell, (-.15, -.17, -.19), (.15, .17, .19), .0038, 15000, 1.8)
    yaw = lambda P: np.arctan2(np.abs(P[:, 0]), P[:, 2] + .020); top_ = lambda a: .058 - .010 * (a / 1.3) ** 2; low_ = lambda a: -.040 + .018 * (a / 1.3) ** 2 # the port of the visor
    port = lambda P: np.maximum.reduce([P[:, 1] - top_(yaw(P)), low_(yaw(P)) - P[:, 1], (yaw(P) - 1.22) * .12, -P[:, 2] - .03])
    pane, rest = cut(m, lambda P: -port(P)); band, rest = cut(rest, lambda P: .019 - np.abs(P[:, 1] - .088 + .24 * (P[:, 2] - .02) * (P[:, 2] < .30) * .35 + .03 * np.cos(P[:, 2] * 18)))
    put(rest, "helm"); put(band, "helm2"); vis = Mesh(pane.V + pane.N * .0022, pane.F, pane.N); put(vis, "visor"); strip, _ = cut(vis, lambda P: P[:, 1] - top_(yaw(P)) + .021); put(Mesh(strip.V + strip.N * .0006, strip.F, strip.N), "helmStrip")
    edge = [settle(shell, np.array([[.13 * np.sin(a) * s, h(np.array([abs(a)]))[0], .13 * np.cos(a) - .02]]), 20)[0] for s, h, A in ((1, top_, np.linspace(-1.22, 1.22, 31)), (1, low_, np.linspace(1.22, -1.22, 31))) for a in A]
    put(tube(way(np.array(edge), 150, True), .0030, 7, closed=True), "seal", see=False)
    for s in (1, -1): # pivots, vents of chin and brow, lip at the back
        p = settle(shell, np.array([[s * .13, .010, -.018]]), 20)[0]; put(spun([[.0, -.002], [.0185, -.002], [.0185, .003], [.0150, .005], [.0, .006]], 28, .001).turn(rot(ry=0 if s > 0 else np.pi), p), "helmTrim"); put(spun([[.0, .005], [.0045, .005], [.0045, .0075], [.0, .008]], 14, .0006).turn(rot(ry=0 if s > 0 else np.pi), p), "steel", small=True)
        for x, y, w, h in ((.020, -.078, .013, .0055), (.046, -.074, .010, .0050), (.026, .104, .012, .0045)):
            q = settle(shell, np.array([[s * x, y, .16]]), 20)[0]; n = unit(grad(shell, q[None]))[0]; X = unit(np.cross([0, 1, 0], n)); put(board(rounded([[-w, -h], [w, -h], [w, h], [-w, h]], h * .9, 4), "z", -.003, .0012, .0006).turn(np.c_[X, np.cross(n, X), n], q), "dark", small=True)
    k = np.linspace(-1, 1, 21); L = np.array([settle(shell, np.array([[.088 * t, .118 - .018 * t * t, -.13]]), 20)[0] for t in k]); O = np.tile([0, .005, -.026], (21, 1)) * (1 - .55 * k[:, None] ** 2); w = np.vstack([L, L + O]); i = np.arange(20); nn = np.tile(unit(np.array([0, .98, .19])), (42, 1)); lip = facing(Mesh(w, np.vstack([np.c_[i, i + 1, i + 22], np.c_[i, i + 22, i + 21]]), nn)); put(lip, "helmTrim"); put(Mesh(lip.V - [0, .0035, 0], lip.F[:, ::-1], -lip.N), "helmTrim"); put(tube(L + O - [0, .0018, 0], .0019, 6), "helmTrim", small=True)
    return T, shell

def fist(C, at, axis, palm, side, bone):
    """Glove closed round a grip. at: middle of the grip there, axis: along the grip (upwards), palm: from the grip to the driver, side: 1 left hand."""
    a = unit(np.array(axis, float)); p = unit(np.array(palm, float) - a * (np.array(palm, float) @ a)); o = np.cross(a, p) * side; R = np.c_[o, a, p] # o: to the outside of the wheel
    fs = []; r = .0215
    for k, (y, rf, end) in enumerate(((.033, .0098, 3.9), (.012, .0104, 4.1), (-.009, .0101, 4.0), (-.029, .0088, 3.7))): # four fingers from the knuckles round the front of the grip
        w = np.linspace(.55, end, 6); Q = np.c_[np.cos(np.pi / 2 - w) * r, np.full(6, y) + .004 * np.sin(w), np.sin(np.pi / 2 - w) * r]; fs += [capsule(Q[i], Q[i + 1], rf * (1 - .035 * i), rf * (1 - .035 * (i + 1))) for i in range(5)]
    th = np.array([[-.012, -.012, .030], [-.027, .010, .020], [-.030, .028, .002], [-.020, .038, -.017]]); fs += [capsule(th[i], th[i + 1], .0125 - .001 * i, .0115 - .001 * i) for i in range(3)]
    back_ = ball((.016, .000, .030), (.024, .046, .019), e=2.6); wrist = capsule((.006, -.020, .046), (.004, -.040, .088), .0265, .0290); f = lambda P: join(join(*fs, k=.0035), join(back_, wrist, k=.018), k=.008)(P)
    m = mesh(f, (-.06, -.08, -.045), (.065, .075, .115), .0026, 3600, 1.6); knuck, m = cut(m, lambda P: np.minimum(P[:, 0] - .022, P[:, 2] - .012)); T = np.c_[R[:, 0], R[:, 1], R[:, 2]]
    flip = np.linalg.det(T) < 0
    def put(q, paint):
        q = q.turn(T, at); C.add(Mesh(q.V, q.F[:, ::-1] if flip else q.F, q.N), paint, bone=bone)
    put(m, "glove"); put(knuck, "glove2"); ring = np.array([[.004 + .0315 * np.cos(w), -.043 - .010 * np.sin(w), .094 + .012 * np.sin(w) * 0 + .0] for w in np.linspace(0, 2 * np.pi, 25)[:-1]])
    return at + T @ np.array([.004, -.041, .088])

def driver(C, eye, hip, wheel, tilt, grips, feet, belts=None):
    """eye, hip, wheel: places. grips: half the distance between the hands, how high they hold over the middle of the wheel. feet: two places of the balls of the feet."""
    eye, hip, wheel = (np.array(v, float) for v in (eye, hip, wheel)); head = eye + [0, .004, -.088]; neck = head + [0, -.150, -.022]; Tw = rot(rx=tilt)
    chest = hip + (neck - hip) * .62 + [0, -.012, -.034]; belly = hip + (neck - hip) * .28 + [0, .0, -.006]; spine = unit(neck - hip); R = np.c_[[1.0, 0, 0], spine, np.cross([1.0, 0, 0], spine)]
    hands = {}; fw = {}; parts = []
    for s in (1, -1):
        g = wheel + Tw @ np.array([s * grips[0], grips[1], 0]); wr = fist(C, g, Tw @ unit(np.array([-.10 * s, 1, 0])), Tw @ np.array([.10 * s, -.05, -1.0]), s, 11); sh = neck + R @ np.array([s * .178, -.070, .012]); el = joint(sh, wr, .300, .275, np.array([s * .55, -1.0, .05])); hands[s] = (sh, el, wr)
        parts += [limb(sh, el, .060, .049, ((.16, .16), (.95, .22)), .0034, s), limb(el, wr + (el - wr) * .04, .047, .0335, ((.05, .22), (.72, .14)), .0030, 2 * s)]
        ft = np.array(feet[0 if s > 0 else 1], float); hp = hip + [s * .088, -.006, .030]; an = ft + [0, -.040, -.115]; kn = joint(hp, an, .425, .405, np.array([s * .22, 1.0, .0])); parts += [limb(hp, kn, .084, .061, ((.10, .16), (.97, .14)), .0042, 4 * s), limb(kn, an, .058, .043, ((.05, .14), (.86, .10)), .0034, 5 * s)]
        bt = mesh(join(capsule(an + [0, .030, -.010], an + [0, -.012, .0], .041, .037), capsule(an + [0, -.030, .012], ft + [0, -.002, .012], .034, .028), k=.016), np.minimum(an, ft) - .07, np.maximum(an, ft) + .07, .0042, 2200); C.add(bt, "boot", bone=11); C.add(tube(np.array([an + [.0415 * np.cos(w), .036 + .004 * np.sin(w), -.011 + .0415 * np.sin(w)] for w in np.linspace(0, 2 * np.pi, 25)[:-1]]), .0045, 7, closed=True), "suit2", bone=11, small=True)
    body_ = [ball(hip + [0, .010, .0], (.168, .118, .130), R, 2.4), ball(belly, (.152, .130, .112), R, 2.5), ball(chest, (.176, .165, .126), R, 2.6), capsule(hands[1][0] + [-.030, .006, -.002], hands[-1][0] + [.030, .006, -.002], .064), capsule(neck + R @ np.array([0, -.075, .0]), neck + R @ np.array([0, .020, .008]), .066, .058)]
    def creases(P): q = (P - hip) @ R; h = q[:, 1]; w = np.arctan2(q[:, 0], q[:, 2]); return .0034 * np.exp(-((h - .135) / .055) ** 2) * np.sin(h * 190 + 1.8 * np.sin(2 * w)) + .0022 * np.exp(-((h - .36) / .09) ** 2) * np.sin(h * 120 + 3 * w)
    trunk = join(*body_, k=.060); limbs = [join(parts[i], parts[i + 1], k=.018) for i in range(0, 8, 2)]; suit = lambda P: smin(trunk(P) - creases(P), np.minimum.reduce([l(P) for l in limbs]), .034); pts = np.array([hip, neck, *[v for k in hands.values() for v in k], *np.array(feet, float)]); lo, hi = pts.min(0) - .15, pts.max(0) + .15
    m = mesh(suit, lo, hi, .0058, 30000, 1.9)
    for s in (1, -1): _, m = cut(m, lambda P, s=s: .012 - ((P - hands[s][2] - (hands[s][1] - hands[s][2]) * .055) @ unit(hands[s][1] - hands[s][2])) - 9.0 * (np.linalg.norm(P - hands[s][2], axis=1) > .075)) # sleeves end at the wrist
    for k in (0, 1): ft = np.array(feet[k], float); _, m = cut(m, lambda P, ft=ft: .135 - np.linalg.norm(P - ft - [0, -.020, .0], axis=1)) # and legs over the boots
    def side(P): # stripe along trunk and sleeves, yoke over the shoulders
        q = (P - hip) @ R; t = np.minimum(np.abs(np.abs(q[:, 0]) - .150 + .05 * np.clip(q[:, 1], 0, .4)) - .022, 9); arm = np.minimum.reduce([np.linalg.norm((P - h[0]) - np.outer(np.clip((P - h[0]) @ unit(h[1] - h[0]), 0, .3), unit(h[1] - h[0])), axis=1) for h in hands.values()]); up = .395 - q[:, 1]
        return -np.where((arm < .085) & (q[:, 1] > .2), up + .012, np.maximum(t, .05 - q[:, 1]))
    a, b = cut(m, side); C.add(a, "suit2", bone=11); C.add(b, "suit", bone=11)
    collar = [neck + R @ np.array([.0615 * np.cos(w), .030 - .008 * np.sin(w), .006 + .0615 * np.sin(w)]) for w in np.linspace(0, 2 * np.pi, 33)[:-1]]; C.add(tube(np.array(collar), .0105, 9, closed=True, r2=.019), "suit2", bone=11); C.add(mesh(capsule(neck + [0, -.02, 0], head + [0, -.03, .0], .056, .060), head - .24, head + .12, .008, 500), "balaclava", bone=12)
    zl = np.array([R @ np.array([0, h, .2]) + hip for h in np.linspace(.06, .47, 24)]); zl = way(settle(lambda P: trunk(P) - .002, zl, 30), 60); C.add(tube(zl, .0030, 6), "zip", bone=11, small=True)
    T, _ = helmet(C, head)
    # neck restraint: a yoke of carbon over the shoulders with its collar behind the helmet, two tethers to the helmet
    N = neck + R @ np.array([0, -.012, -.012]); U = lambda x, y, z: N + R @ np.array([x, y, z]); arc = [U(.098 * np.sin(w), .012 + .085 * np.cos(w * .0), -.020 - .078 * np.cos(w)) for w in np.linspace(-1.45, 1.45, 21)]
    coll = np.array(arc); top = coll + R[:, 1] * np.array([.052 * np.cos(w) ** .5 if np.cos(w) > 0 else 0 for w in np.linspace(-1.45, 1.45, 21)])[:, None] * 1.0; low = coll - R[:, 1] * .075; i = np.arange(20); nn = unit(np.array([np.sin(w) * R[:, 0] - np.cos(w) * R[:, 2] for w in np.linspace(-1.45, 1.45, 21)])); V = np.vstack([low, top]); q = facing(Mesh(V, np.vstack([np.c_[i, i + 1, i + 22], np.c_[i, i + 22, i + 21]]), np.vstack([nn, nn]))); C.add(q.shift(0 * nn[0]), "hans", bone=11); C.add(Mesh(q.V - q.N * .006, q.F[:, ::-1], -q.N), "hans", bone=11); C.add(tube(top - nn * .003, .0042, 8), "hans", bone=11)
    for s in (1, -1):
        arm = settle(suit, np.array([U(s * .088, .0, -.07), U(s * .092, .01, -.03), U(s * .092, .0, .03), U(s * .088, -.05, .10), U(s * .080, -.12, .13), U(s * .074, -.19, .14)]), 30); arm = arm + unit(grad(suit, arm)) * .007; C.add(tube(way(arm, 40), .024, 10, r2=.0055), "hans", bone=11)
        C.add(ribbon(way(np.array([U(s * .092, .078, -.070), head + T @ np.array([s * .122, -.060, -.045])]), 6), .016, .002, across=R[:, 1]), "tether", bone=11, small=True)
        B = way(settle(suit, np.array([U(s * .080, -.01, -.09), U(s * .082, .02, -.02), U(s * .080, -.06, .10), U(s * .072, -.17, .14), U(s * .050, -.29, .12), hip + R @ np.array([s * .020, .105, .135])]), 30), 60); B = settle(trunk, B, 10); gN = unit(grad(suit, B)); C.add(ribbon(B + gN * .0185, .050, .0022, across=np.cross(unit(np.gradient(B, axis=0)), gN)), "belt", bone=11)
        L = way(settle(suit, hip + np.array([[s * .172, .020, .010], [s * .150, .055, .070], [s * .095, .085, .110], [s * .028, .098, .125]]), 30), 36); L = way(L[[0, 9, 18, 27, 35]], 36); gN = unit(grad(trunk, L)); C.add(ribbon(L + gN * .0085, .048, .0022, across=np.cross(unit(np.gradient(L, axis=0)), gN)), "belt", bone=11)
        kn_ = unit(grad(suit, B[30:31]))[0]; tt = unit(B[32] - B[28]); C.add(mesh_box((0, 0, 0), (.032, .020, .0045)).turn(np.c_[np.cross(tt, kn_), tt, kn_], B[30] + kn_ * .0215), "steel", bone=11, small=True)
    b0 = settle(suit, (hip + R @ np.array([0, .098, .16]))[None], 30)[0]; bn = unit(grad(suit, b0[None]))[0]; X = unit(np.cross([0, 1, 0], bn)); Q = np.c_[bn, X, np.cross(bn, X)]; C.add(spun([[.0, .0], [.033, .0], [.033, .014], [.027, .020], [.0, .021]], 36, .002).turn(Q, b0 + bn * .004), "buckle", bone=11)
    for w in (0, np.pi / 2): C.add(mesh_box((0, 0, 0), (.003, .024, .0055)).turn(Q @ rot(rx=w), b0 + bn * .026), "btnRed", bone=11, small=True)

if __name__ == "__main__": # on its own: python driver.py <out.bin>
    import sys, time; t = time.time(); C = Car(); driver(C, (.37, 1.045, -.30), (.35, .300, -.26), (.34, .735, .225), .30, (.139, .004), ((.425, .30, .665), (.295, .30, .665))); print(C.count(), round(time.time() - t, 1)); print(C.save(sys.argv[1]))
