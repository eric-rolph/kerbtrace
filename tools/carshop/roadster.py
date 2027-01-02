"""The roadster of the cup. Shapes of our own; sizes from the technical rules of its class (docs/CLASSES.md)."""
import sys, time
from shop import *
from parts import *

AXF, AXR, WR, ARCH = 1.155, -1.155, 0.305, 0.347
# ------------------------------------------------------------ the body as one smooth function
top0 = spline([[-2.05, .800], [-1.95, .858], [-1.75, .897], [-1.40, .919], [-1.05, .922], [-.68, .896], [-.30, .850], [.10, .846], [.45, .884], [.72, .893], [1.0, .858], [1.35, .778], [1.62, .690], [1.84, .592], [2.05, .48]])
crown = table([[-2.05, .022], [-1.5, .030], [-.6, .020], [.1, .020], [.6, .034], [1.2, .046], [1.9, .050]])
halfW = spline([[-2.05, .700], [-1.80, .780], [-1.50, .852], [-1.15, .868], [-.80, .852], [-.35, .832], [.10, .828], [.55, .842], [.95, .864], [1.20, .870], [1.50, .868], [1.80, .815], [2.05, .72]])
sideY = spline([[.10, -.050], [.20, -.022], [.30, -.006], [.42, .000], [.54, .004], [.66, -.004], [.76, -.022], [.86, -.056], [.96, -.11], [1.05, -.17]])
frontZ = spline([[.08, 1.800], [.16, 1.868], [.26, 1.908], [.38, 1.922], [.48, 1.917], [.56, 1.888], [.64, 1.830], [.75, 1.70]])
rearZ = spline([[.15, -1.79], [.24, -1.890], [.34, -1.958], [.46, -1.990], [.58, -1.992], [.70, -1.968], [.80, -1.948], [.90, -1.955], [1.0, -1.96]])
ridge = table([[-2.05, .000], [-1.75, .006], [-1.15, .034], [-.75, .022], [-.35, .0], [.25, .0], [.60, .012], [1.0, .046], [1.25, .056], [1.55, .040], [1.85, .0], [2.1, 0]])
ridgeX = table([[-2.05, .58], [-1.15, .675], [-.3, .70], [.5, .715], [1.0, .680], [1.3, .655], [1.6, .600], [1.9, .55]])
def body(P):
    x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]
    rf, rr = np.hypot(z - AXF, y - WR), np.hypot(z - AXR, y - WR)
    W = halfW(z) + sideY(y) + .013 * bump(rf, .365, .050) + .014 * bump(rr, .365, .055)                                  # lips round the wheels
    W = W - .022 * bump(y, .355, .080) * step(-.74, -.45, z) * (1 - step(.50, .80, z))                                   # the hollow low on the door
    W = W + .0075 * bump(y, .700 + .03 * bump(z, AXR, .5), .050) * step(-1.95, -1.3, z) * (1 - step(.9, 1.5, z))          # the line along the shoulder
    u = x / .78; T = top0(z) - crown(z) * u * u - .022 * u ** 6 + ridge(z) * np.exp(-((x - ridgeX(z)) / np.where(x < ridgeX(z), .150, .115)) ** 2)
    T = T + .012 * bump(x, 0, .19) * step(.80, 1.05, z) * (1 - step(1.45, 1.72, z)) - .010 * bump(x, .34, .09) * step(.80, 1.1, z) * (1 - step(1.35, 1.65, z)) # power dome
    Fz = frontZ(y) - .200 * (x / .70) ** 2.4 + .010 * bump(y, .205, .03)
    Rz = rearZ(y) + .150 * (x / .70) ** 2.6 + .016 * step(.615, .665, y) * (1 - step(.86, .93, y)) - .024 * bump(y, .885, .034)   # a step above the bumper, the lip on the tail
    d = smax(x - W, (z - Fz) * .93, .135); d = smax(d, (Rz - z) * .95, .16); d = smax(d, y - T, .150 - .105 * step(-1.72, -1.90, z))
    return smax(d, .135 + .05 * step(1.5, 1.9, np.abs(z)) - y, .05)

def line(pts, n=300): # a seam: points near the body, drawn onto it
    return settle(body, way(pts, n), 8)
def seam(*lines, w=.0042):
    t = cKDTree(np.vstack([settle(body, way(np.vstack([l]), int(np.ceil(np.linalg.norm(np.diff(l, axis=0), axis=1).sum() / .0006)), even=True), 2) for l in lines])); return lambda P: t.query(P, workers=4)[0] - w / 2
def flip(l): return l * np.array([-1, 1, 1.0])
def yaw(P, a): c, s = np.cos(a), np.sin(a); return np.c_[np.abs(P[:, 0]) * c - P[:, 2] * s, P[:, 1]] # seen from a to the outside of straight ahead

# outlines
GRILLE = rounded([[-.43, .285], [.43, .285], [.475, .372], [.38, .455], [-.38, .455], [-.475, .372]], .045)
DUCT = rounded([[.520, .235], [.665, .262], [.655, .345], [.560, .330]], .022)
LAMP = rounded([[-.575, .596], [-.330, .552], [-.238, .600], [-.250, .630], [-.350, .642], [-.490, .662]], [.012, .03, .010, .014, .05, .05])      # in the turned view
TAIL = rounded([[-.800, .672], [-.560, .664], [-.265, .700], [-.262, .742], [-.540, .790], [-.800, .792]], [.045, .03, .016, .016, .06, .045])
COCKPIT = rounded([[-.690, -.700], [.690, -.700], [.706, .30], [.640, .600], [-.640, .600], [-.706, .30]], [.12, .12, .25, .20, .20, .25])
PLATE = rounded([[-.27, .415], [.27, .415], [.29, .545], [-.29, .545]], .022)
YF, YR = .62, .62

def panels(q=1.0):
    t0 = time.time(); m = mesh(body, (-.01, .08, -2.08), (.93, .98, 2.02), .0145 if q > .5 else .020); print("skin", len(m), round(time.time() - t0, 1)); flat = lambda P: P[:, 0] + 1e-5
    m, _ = cut(m, flat); m.V[np.abs(m.V[:, 0]) < 3e-5, 0] = 0; m = m + m.mirror(); g = {}
    wheel_ = lambda P: np.where(np.abs(P[:, 0]) > .42, np.minimum(np.hypot(P[:, 2] - AXF, P[:, 1] - WR), np.hypot(P[:, 2] - AXR, P[:, 1] - WR)) - ARCH, .2)
    m, _ = cut(m, wheel_, body)
    ck = inside(COCKPIT); m, _ = cut(m, lambda P: np.where(P[:, 1] > .70, ck(P[:, [0, 2]]), .2), body)
    m, _ = cut(m, lambda P: P[:, 1] - .143, body)                                                                        # open below: the floor is a part of its own
    gr = inside(GRILLE); m, g["grille"] = cut(m, lambda P: np.where(P[:, 2] > 1.5, gr(P[:, :2]), .2), body)
    du = inside(DUCT); m, g["duct"] = cut(m, lambda P: np.where(P[:, 2] > 1.4, du(np.c_[np.abs(P[:, 0]), P[:, 1]]), .2), body)
    la = inside(LAMP); m, g["lamp"] = cut(m, lambda P: np.where(P[:, 2] > 1.1, la(yaw(P, YF)), .2), body)
    ta = inside(TAIL); m, g["tail"] = cut(m, lambda P: np.where(P[:, 2] < -1.3, ta(np.c_[np.abs(P[:, 0]) * np.cos(YR) + P[:, 2] * np.sin(YR), P[:, 1]]), .2), body)
    L = lambda *p: line(p, 500)
    pl = inside(PLATE); m, g["plate"] = cut(m, lambda P: np.where(P[:, 2] < -1.5, pl(P[:, :2]), .2), body)
    half = [L([-.02, .70, 1.700], [.15, .70, 1.692], [.34, .69, 1.648], [.50, .675, 1.555], [.588, .70, 1.430], [.620, .78, 1.20], [.648, .84, .90], [.676, .86, .66], [.700, .87, .47], [.70, .87, .40]),
        L([.70, .86, .440], [.80, .85, .452], [.84, .78, .470], [.845, .60, .488], [.84, .40, .480], [.825, .285, .430], [.820, .262, .33], [.82, .258, 0], [.82, .260, -.38], [.825, .285, -.47], [.84, .40, -.540], [.85, .60, -.640], [.84, .76, -.680], [.80, .87, -.672], [.74, .91, -.655], [.66, .92, -.650]),
        L([-.02, .92, -1.270], [.35, .92, -1.270], [.50, .91, -1.300], [.555, .90, -1.40], [.570, .89, -1.62], [.560, .87, -1.80], [.535, .83, -1.91], [.50, .760, -1.94], [.47, .705, -1.95], [.42, .668, -1.97], [.25, .660, -1.98], [-.02, .660, -1.98]),
        L([.515, .680, 1.545], [.60, .655, 1.50], [.67, .638, 1.45], [.74, .615, 1.39], [.82, .580, 1.35], [.87, .535, 1.33]), L([.66, .69, -1.76], [.74, .670, -1.68], [.81, .645, -1.58], [.85, .60, -1.50], [.87, .55, -1.45]),
        L([.82, .222, .84], [.815, .220, .3], [.815, .220, -.4], [.82, .224, -.84]), L([-.02, .93, -1.04], [.40, .93, -1.04], [.58, .93, -1.02], [.665, .93, -.95], [.685, .93, -.82], [.68, .92, -.66])]
    m = slit(m, body, half + [flip(l)[::-1] for l in half], .0052)
    c = settle(body, np.array([[.80, .76, -1.30]]), 8)[0]; ring = np.array([[c[0], c[1] + .074 * np.cos(a), c[2] + .074 * np.sin(a)] for a in np.linspace(0, 2 * np.pi, 400)]); m = slit(m, body, [settle(body, ring, 8)], .003); print("cut", len(m), round(time.time() - t0, 1))
    return m, g, None

def build(q=1.0):
    C = Car(); m, g, _ = panels(q); t0 = time.time(); m = thin(m, body, int(64000 * q), 2.0); print("thin", len(m), round(time.time() - t0, 1)); C0 = Car(); C0.add(m, "body")
    isarch = lambda P: (np.abs(np.minimum(np.hypot(P[:, 2] - AXF, P[:, 1] - WR), np.hypot(P[:, 2] - AXR, P[:, 1] - WR)) - ARCH) < .004) & (P[:, 1] > .16); ck = inside(COCKPIT); iscock = lambda P: (np.abs(ck(P[:, [0, 2]])) < .004) & (P[:, 1] > .7)
    C0.add(flange(m, r=.0045, deep=.030, want=isarch, along=lambda P: np.c_[-np.sign(P[:, 0]), 0 * P[:, 0], 0 * P[:, 0]]), "body"); C0.add(flange(m, r=.007, deep=.045, want=iscock, along=(0, -1, 0)), "trim"); C0.add(flange(m, r=.0016, deep=.016, turns=2, want=lambda P: ~isarch(P) & ~iscock(P)), "gapEdge")
    livery(C, C0); front(C, g, q); rear(C, g, q); screen(C, q); below(C, q); wheels(C, q); trimmings(C, q)
    from roadster_in import inside_; inside_(C, q, body, pane, COCKPIT); return C

def livery(C, parts):
    """Three zones of paint: the car's colour, a fine line, the second colour over tail and sill. The lines run over gaps and edges as on a real car."""
    def zone(P): a = (P[:, 2] + .62 - .95 * (P[:, 1] - .22)) * .72; b = P[:, 1] - .300 - .055 * P[:, 2] - .02 * np.sin(P[:, 2] * 1.6); return smin(a, np.where(P[:, 2] < 1.45, b, b + .6 * (P[:, 2] - 1.45)), .10) # > 0: ahead of the slanted line and above the sill
    for m, p, *_ in parts.parts:
        if p != "body": C.add(m, p); continue
        a, r = cut(m, zone); l, b = cut(r, lambda P: zone(P) + .016); C.add(a, "body"); C.add(l, "pin"); C.add(b, "body2")
def set_back(m, d, along): return m.shift(np.array(along, float) * d)
def front(C, g, q):
    gz = lambda xy, back: settle_z(xy, 1.95) - back
    # honeycomb: every cell a short six-sided tube that follows the nose
    a = .0135; cells = [(i * a * np.sqrt(3) + (j % 2) * a * np.sqrt(3) / 2, .37 + j * a * 1.5) for i in range(-24, 25) for j in range(-7, 8)]; ins = inside(GRILLE); c = np.array(cells); c = c[ins(c) < .010]; w = np.arange(6) * np.pi / 3 + np.pi / 6; ring = np.c_[np.cos(w), np.sin(w)]
    V, F, N, o = [], [], [], 0
    for p in c:
        out_, in_ = p + ring * a, p + ring * (a - .0016); zo, zi = gz(out_, .030), gz(in_, .030); zb = zi - .012; A = np.c_[out_, zo]; B = np.c_[in_, zi]; D = np.c_[in_, zb]; n = -np.c_[ring, np.zeros(6)]
        V += [A, B, B, D]; N += [np.tile([0, 0, 1.0], (12, 1)), n, n]; k = np.arange(6); k2 = (k + 1) % 6; F += [np.c_[k, k2, k2 + 6] + o, np.c_[k, k2 + 6, k + 6] + o, np.c_[k + 12, k2 + 12, k2 + 18] + o, np.c_[k + 12, k2 + 18, k + 18] + o]; o += 24
    C.add(Mesh(np.vstack(V), np.vstack(F), np.vstack(N)), "grille", see=False)
    C.add(set_back(thin(g["grille"], body, 300), -.085, (0, 0, 1)), "dark"); C.add(set_back(thin(g["duct"], body, 120), -.075, (0, 0, 1)), "dark")
    for nm, e in (("grille", GRILLE), ("duct", DUCT)): C.add(flange(thin(g[nm], body, 1200), r=.0005, deep=.085, along=(0, 0, -1)).flip(), "trim", see=False)
    # lamps: clear cover flush with the wing, a housing behind it, two lenses and a strip of light
    L = thin(g["lamp"], body, 900); C.add(L, "lens", see=False); dirn = np.array([np.sin(YF) * .6, -.12, np.cos(YF)]); dirn /= np.linalg.norm(dirn)
    for s in (1, -1):
        l, _ = cut(L, lambda P: P[:, 0] * s); d = dirn * [s, 1, 1]; C.add(l.shift(-d * .075), "lampIn", see=False); C.add(flange(l, r=.0005, deep=.078, along=-d).flip(), "lampIn", see=False)
        R = np.c_[unit(np.cross([0, 1, 0], d)), unit(np.cross(d, unit(np.cross([0, 1, 0], d)))), d]
        for u, v, r in ((.455, .617, .0215), (.385, .605, .0185)): bowl(C, r, R, ray_lamp(s, u, v) - d * .026)
        strip = np.array([ray_lamp(s, u, v) - d * .010 for u, v in way([[.552, .602], [.500, .586], [.420, .572], [.345, .565], [.262, .604]], 24)]); C.add(tube(strip, .0045, 8), "drl", see=False)
    # splitter: a plate that follows the nose, and tow strap
    k = np.linspace(-1, 1, 41); xs = .785 * np.sign(k) * np.abs(k) ** .9; zs = frontZ(.16) + .022 - .205 * (np.abs(xs) / .70) ** 2.4; zs = zs + .02 * np.abs(k) ** 4; e1 = zs[-1]; edge = np.r_[np.c_[xs, zs], [[.800, e1 - .03], [.806, e1 - .07], [.796, 1.545], [.765, 1.515], [-.765, 1.515], [-.796, 1.545], [-.806, e1 - .07], [-.800, e1 - .03]]]; C.add(board(edge, "y", .1385, .1505, .004), "carbon")
    loop = way([[.30, .245, 1.840], [.302, .242, 1.935], [.302, .216, 1.965], [.302, .190, 1.935], [.30, .186, 1.805]], 26); C.add(ribbon(loop, .030, .003), "strap", small=True)
def settle_z(xy, z, way_=1): # how far ahead (or back, -1) the skin reaches above (x, y)
    P = np.c_[xy, np.full(len(xy), z)]
    for _ in range(24): d = body(P); e = way_ * (body(P + [0, 0, 1e-3]) - body(P - [0, 0, 1e-3])) / 2e-3; P[:, 2] -= way_ * np.clip(d / np.maximum(e, .25), -.05, .05)
    return P[:, 2]
def ray(s, a, u, v, back=False):
    """Where the body lies behind the point (u, v) of a view turned by a."""
    c, q = np.cos(a), np.sin(a); d = np.array([q, 0, c]) * (1 if not back else -1); o = np.array([u * c, v, -u * q]) if not back else None; P = (o + d * 2.6)[None]
    for _ in range(60): P = P - d * np.clip(body(P), -.1, .1)[:, None] * .9
    return P[0] * [s, 1, 1]
def ray_lamp(s, u, v): return ray(s, YF, -u, v)
def rear(C, g, q):
    PL = thin(g["plate"], body, 500); C.add(set_back(PL, .022, (0, 0, 1)), "body2"); C.add(flange(PL, r=.0005, deep=.0225, along=(0, 0, 1)).flip(), "body2")
    pf = lambda u, v: (lambda X_: np.c_[X_, settle_z(X_, -2.05, -1) + .017])(np.c_[(u - .5) * .42, .480 + (v - .5) * .105]); pm = sheet(pf, 16, 4); C.add(pm if pm.N[:, 2].mean() < 0 else pm.flip(), "plate", see=False)
    T = thin(g["tail"], body, 900); C.add(T, "lensRed", see=False)
    for s in (1, -1):
        l, _ = cut(T, lambda P: P[:, 0] * s); d = np.array([s * np.sin(YR), 0, -np.cos(YR)]); C.add(l.shift(-d * .035), "tailIn", see=False); C.add(flange(l, r=.0005, deep=.037, along=-d).flip(), "tailIn", see=False)
        for off, r in ((0, .0042),): # one line of light round the inside of the lamp
            P = l.V; k = rims(l); ring = P[max(k, key=len)]; c = ring.mean(0); C.add(tube(way(thread(ring[:-1], tol=.004) * .80 + c * .20 - d * .014, 90, True), r, 7, closed=True), "tailBar", see=False)
        n_ = unit(grad(body, settle(body, np.array([[.66 * s, .730, -1.80]]), 8)))[0]; x_ = unit(np.cross([0, 1, 0], n_)); D = np.c_[x_, np.cross(n_, x_), n_]; e = np.array([.66 * s, .730, -1.80]); e = e + d * (((l.V - e) * d).sum(1)[np.argmin(np.linalg.norm(np.cross(l.V - e, d), axis=1))] - .030)
        C.add(spun([[.046, -.018], [.046, 0], [.043, .002], [.040, -.002], [.030, -.012], [.0015, -.014], [.0015, -.018]], 40, .001).turn(AZ).turn(D, e), "chrome", see=False)
        for r0 in (.036, .020): C.add(tube(np.array([e + D @ np.array([np.cos(w) * r0, np.sin(w) * r0, 0]) for w in np.linspace(0, 2 * np.pi, 41)[:-1]]), .0045, 8, closed=True), "tailBar", see=False)
        C.add(mesh(rod((0, 0, -.004), (0, 0, .004), .012), (-.02, -.02, -.01), (.02, .02, .01), .003, 120).turn(D, e), "turn", see=False)
    # diffuser, exhaust, lamp for rain, tow strap, aerial
    prof = lambda v: .140 + .125 * np.clip(v, 0, 1) ** 1.6; fn = lambda u, v: np.c_[(u - .5) * 1.32 * (1 - .06 * v), prof(v), -1.60 - v * (.385 - .115 * (np.abs(u - .5) * 2) ** 2.6)]; D = sheet(fn, 24, 10); C.add(D, "carbon"); C.add(D.flip().shift((0, -.005, 0)), "carbon"); C.add(tube(fn(np.linspace(0, 1, 41), np.ones(41)) - [0, .0025, 0], .004, 8), "carbon")
    for x in (-.50, -.30, -.10, .10, .30, .50): C.add(board(rounded([[.118, -1.64], [.140, -1.62], [.255, -1.955 + .1 * abs(x) ** 2], [.196, -1.965 + .1 * abs(x) ** 2], [.118, -1.80]], .008, 4), "x", x - .0025, x + .0025, .001), "carbon", small=True)
    for x in (.46,): C.add(spun([[.0385, 0], [.0430, 0], [.0430, .20], [.0385, .20]], 56, .0016).turn(AZ).shift((x, .222, -1.962)), "exhaust"); C.add(spun([[.001, .06], [.0385, .06], [.0385, .064], [.001, .064]], 24, .0005).turn(AZ).shift((x, .222, -1.962)), "dark", see=False)
    loop = way([[-.36, .335, -1.890], [-.362, .332, -1.985], [-.362, .306, -2.015], [-.362, .280, -1.985], [-.36, .276, -1.865]], 26); C.add(ribbon(loop, .030, .003), "strap", small=True)
    zr = settle_z(np.array([[0., .735]]), -2.05, -1)[0]; C.add(mesh(box((0, .735, zr + .004), (.11, .014, .010), .005), (-.13, .70, zr - .02), (.13, .77, zr + .03), .003, 700), "rain"); C.add(mesh(box((0, .735, zr + .008), (.118, .021, .010), .006), (-.14, .70, zr - .02), (.14, .77, zr + .03), .004, 400), "trim", small=True)

# ------------------------------------------------------------ windscreen: a frame on curved posts, glass, wipers
def header(s): return None
BASE = way([[.700, .842, .330], [.690, .860, .455], [.610, .872, .560], [.40, .880, .620], [0, .884, .645], [-.40, .880, .620], [-.610, .872, .560], [-.690, .860, .455], [-.700, .842, .330]], 200)
def pane(u, v): # u from left to right, v from the cowl to the header
    k = (u - .5) * 2; x0 = .686 * k; z0 = .640 - .170 * np.abs(k) ** 2.6; y0 = .912 - .034 * np.abs(k) ** 2.2; x1 = .565 * k; z1 = .060 - .105 * np.abs(k) ** 2.4; y1 = 1.222 - .026 * np.abs(k) ** 2.2
    return np.c_[x0 + (x1 - x0) * v, y0 + (y1 - y0) * v, z0 + (z1 - z0) * v + .035 * v * (1 - v)]
def screen(C, q):
    n = 60; path = np.vstack([pane(np.ones(n) * 1.0, np.linspace(-.06, .90, n)), corner(1), pane(np.linspace(.94, .06, n), np.ones(n)), corner(0), pane(np.zeros(n), np.linspace(.90, -.06, n))]); path = way(path[::6], 260)
    t = Track(path)
    def frame(P): # flat towards the glass, round outside
        _, v, _, _ = t(P); n = np.array([0, .735, .678]); a = v @ n; return (np.sqrt(np.maximum((v * v).sum(1) - a * a, 0) + (a * 2.3) ** 2) - .0265 - .018 * step(.935, .875, P[:, 1])) * .8
    lo, hi = (-.76, .80, -.12), (.76, 1.25, .68); fr = lambda P: smax(frame(P), .835 - P[:, 1], .01); C.add(mesh(fr, lo, hi, .007, int(9000 * q)), "frame")
    G = sheet(lambda u, v: pane(.025 + .95 * u, .01 + .965 * v), 30, 14); G = G if G.N[:, 2].mean() > 0 else G.flip(); C.add(G, "glass", see=False)
    inner = lambda u, v: pane(.03 + .94 * u, .775 + .195 * v) + np.array([0, .0022, .0020]); B = sheet(inner, 30, 2); C.add(B if B.N[:, 2].mean() > 0 else B.flip(), "band", see=False)
    # cowl under the glass
    f = lambda P: smax(np.abs(body(P) + .016) - .004, np.maximum(ck_(P), .46 - P[:, 2]), .004); ck = inside(COCKPIT); ck_ = lambda P: np.maximum(ck(P[:, [0, 2]]) - .004, .78 - P[:, 1]); C.add(mesh(f, (-.74, .76, .42), (.74, .92, .66), .006, 2200), "trim")
    for x0, x1 in ((.30, -.28), (-.30, -.66)): a, b = pane(np.array([.5 + x0 / 1.5]), np.array([.05]))[0], pane(np.array([.5 + x1 / 1.5]), np.array([.09]))[0]; u = np.array([0, .010, .012]); C.add(tube(np.array([a + u * .5, (a + b) / 2 + u * 1.3, b + u]), np.array([.007, .005, .003]), 7), "trim", small=True); C.add(tube(np.array([a * .4 + b * .6 + u * .3 - [.16, 0, 0], a * .4 + b * .6 + u * .3 + [.16, 0, 0]]), .0035, 6), "trim", small=True)
def corner(u):
    e = 1.0 if u else 0.0; i = .94 if u else .06; a, b, c = pane(np.array([e]), np.array([.90]))[0], pane(np.array([e]), np.array([1.0]))[0], pane(np.array([i]), np.array([1.0]))[0]; t = np.linspace(.1, .9, 30)[:, None]; r = (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c; return r if u else r[::-1]

def trimmings(C, q):
    """What sits on the skin: mirrors, handles, pins of the bonnet, side lamps, badge, washers' nozzles, the switch one can reach from outside."""
    sidemirror(C, (.905, .935, .395), stalk=(.775, .812, .430)); on = lambda p: settle(body, np.array([p], float), 10)[0]
    def frame_(p, ahead=(0, 0, 1)): n = unit(grad(body, p[None]))[0]; x = unit(np.cross(ahead, n)); return np.c_[x, n, np.cross(x, n)] # y out of the skin, z ahead along it
    for s in (1, -1):
        p = on([s * .85, .742, -.50]); C.add(mesh(less(box((0, .006, 0), (.014, .012, .088), .010), box((0, .001, .004), (.010, .010, .060), .006), k=.003), (-.025, -.006, -.10), (.025, .03, .10), .003, 1300).turn(frame_(p), p), "body2")
        p = on([s * .42, .74, 1.46]); R = frame_(p); C.add(mesh(join(turned([[0, -.002], [.024, -.002], [.024, .002], [.020, .004], [0, .004]], "y"), rod((0, 0, 0), (0, .020, 0), .0045, .001), box((0, .013, 0), (.002, .002, .018), .0015)), (-.03, -.004, -.03), (.03, .025, .03), .0024, 800).turn(R, p), "steel", small=True); cable(C, [p + R @ np.array(v) for v in ([.0, .013, .018], [.02, .006, .04], [.045, .004, .03], [.05, .003, .0])], .0012, "steel", 5)
        p = on([s * .79, .82, .43]); Q = frame_(p); Q = np.c_[Q[:, 1], Q[:, 0], np.cross(Q[:, 1], Q[:, 0])]; C.add(spun([[.0, -.004], [.031, -.004], [.031, .003], [.026, .006], [.019, .012], [.0, .012]], 36, .0015).turn(Q, p), "mirrorPod", small=True)
        for w in (.8, 2.4, 3.9, 5.5): C.add(spun([[.0, .003], [.0036, .003], [.0036, .0058], [.0, .0062]], 12, .0005).turn(Q, p + Q[:, 1] * .0265 * np.cos(w) + Q[:, 2] * .0265 * np.sin(w)), "steel", small=True)
        for z, c in ((1.560, "turn"), (-1.640, "marker")): p = on([s * .83, .535 if z > 0 else .560, z]); C.add(mesh(box((0, 0, 0), (.015, .004, .040), .004), (-.02, -.006, -.05), (.02, .008, .05), .003, 200).turn(frame_(p), p), c, small=True)
        p = on([s * .30, .88, .70]); C.add(mesh(box((0, .003, 0), (.010, .005, .014), .004), (-.015, -.004, -.02), (.015, .012, .02), .003, 120).turn(frame_(p), p), "trim", small=True)
    p = on([0, .615, 1.84]); C.add(mesh(turned([[0, -.004], [.034, -.004], [.034, .002], [.030, .005], [.026, .003], [0, .004]], "y"), (-.04, -.006, -.04), (.04, .01, .04), .0028, 900).turn(frame_(p), p), "chrome", small=True)
    p = on([-.36, .90, .715]); C.add(mesh(join(turned([[0, -.002], [.022, -.002], [.022, .004], [0, .006]], "y"), box((0, .012, 0), (.005, .008, .016), .003)), (-.03, -.004, -.03), (.03, .025, .03), .003, 400).turn(frame_(p), p), "btnRed", small=True)
def below(C, q):
    """The flat floor, the tubs over the wheels."""
    edge = lambda P: body(np.c_[P[:, 0], np.full(len(P), .205), P[:, 2]]) + .012; rw = lambda P: np.where(np.abs(P[:, 0]) > .40, np.minimum(np.abs(P[:, 2] - AXF), np.abs(P[:, 2] - AXR)) - .36, .3)
    f = lambda P: np.maximum(np.maximum(edge(P), np.abs(P[:, 1] - .140) - .004), -rw(P)); C.add(mesh(lambda P: f(P) - .002, (-.90, .11, -1.80), (.90, .17, 1.86), .010, 2600), "under")
    for z in (AXF, AXR):
        g = lambda u, v: np.c_[.47 + .345 * v, WR + np.cos((u - .5) * 3.9) * (ARCH + .012), z + np.sin((u - .5) * 3.9) * (ARCH + .012)]; m = sheet(g, 28, 2); m = m if (m.N[:, 1] * (m.V[:, 1] - WR)).mean() < 0 else m.flip(); C.add(m, "liner", lr=True)
        w = np.linspace(-1.95, 1.95, 29); rim_ = np.c_[np.full(29, .47), WR + np.cos(w) * (ARCH + .012), z + np.sin(w) * (ARCH + .012)]; V = np.vstack([[[.47, WR - .05, z]], rim_]); F = np.c_[np.zeros(28, int), np.arange(1, 29), np.arange(2, 30)]; C.add(facing(Mesh(V, F, np.tile([1.0, 0, 0], (30, 1)))), "liner", lr=True)
def wheels(C, q):
    R, nuts, valve = rim(tris=int(1700 * q), pair=0, slim=.0074, dish=.026); D, bell, cal, sl = brake(.140, .024, int(3000 * q)); D2, bell2, cal2, sl2 = brake(.138, .011, int(2000 * q), 1)
    for bone, s, z, tr in ((1, 1, AXF, .7475), (2, -1, AXF, .7475), (3, 1, AXR, .7525), (4, -1, AXR, .7525)):
        at = (s * tr, WR, z); t = (lambda m: m) if s > 0 else (lambda m: m.mirror())
        for m, p, sm in ((R, "rim", False), (nuts, "steel", True), (valve, "steel", True)): C.add(t(m).shift(at), p, bone, small=sm)
        for m, p in ((D, "rotor"), (bell, "bell")) if z > 0 else ((D2, "rotor"), (bell2, "bell")): C.add(t(m).shift(at), p, bone, small=p == "bell")
        C.add(t(sl if z > 0 else sl2).shift(at), "dark", bone, small=True); c = cal if z > 0 else cal2; C.add(t(c).shift(at), "calliper", 0)
if __name__ == "__main__":
    q = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0; t = time.time(); C = build(q); print(C.count()); print(C.save(sys.argv[1]), C.save(sys.argv[1].replace(".bin", "_mid.bin"), lod=.13), round(time.time() - t, 1), "s")
