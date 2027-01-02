"""The cockpit of a GT car: cage, seat, dashboard of carbon, console of switches, wheel with a display, door panels, net, air, fire bottle."""
from shop import *
from parts import *

def cockpit(C, S, g, q):
    f = S.body; X = S.cabX; zc, yc = S.cowl; flr = .115; zd = zc - .30 # the dashboard's edge before the driver
    zb = S.glassZ[1] - .02 # bulkhead behind the seats
    W = spline(S.half); wall = lambda P: -(f(P) + .045)
    # the tub: floor, tunnel, sills, firewall, bulkhead; painted light as in the references
    tun = lambda P: smax(np.abs(P[:, 0]) - .135, P[:, 1] - .36, .05); sill = lambda P: smax(.70 - np.abs(P[:, 0]), P[:, 1] - .36, .03); room = box((0, .66, (zc + zb) / 2 + .03), (.86, .66 - flr + .02, (zc - zb) / 2 + .02), .05); r_ = less(room, tun, sill, k=.02)
    m = mesh(r_, (-.90, flr - .10, zb - .10), (.90, 1.40, zc + .12), .013, int(9000 * q)).flip(); m, _ = cut(m, lambda P: -f(P) - .030); m, _ = cut(m, lambda P: np.where(P[:, 2] > zb + .05, .895 - P[:, 1], .2)); C.add(m, "tubLight")
    dash(C, S, X, zd, yc, q); console(C, S, X, zd); seat(C, X, flr + .060, zd - .600, back=.36, tris=int(9000 * q)); C.on = 9; wheel_(C, (X, .735, zd - .195)); C.on = 0; cage(C, S, zd, zb, flr)
    for s in (-.13, .13): C.add(mesh(box((X + s, flr + .025, zd - .47), (.012, .024, .22), .004), (X + s - .02, flr - .005, zd - .72), (X + s + .02, flr + .06, zd - .22), .007, 160), "steel")
    for dx, w, h in ((.085, .030, .040), (-.045, .036, .070)): # two pedals: the clutch is a paddle
        C.add(mesh(less(box((0, 0, 0), (w, h, .004), .003), *[rod((a, b, -.02), (a, b, .02), .0055) for a in (-w * .5, w * .5) for b in np.arange(-h + .014, h - .005, .020)]), (-.045, -.08, -.01), (.045, .08, .01), .0026, 900).turn(rot(rx=.45), (X + dx, flr + .155, zd + .28)), "alu"); C.add(tube(np.array([[X + dx, flr + .04, zd + .33], [X + dx, flr + .15, zd + .30]]), .010, 8), "steel")
    C.add(mesh(less(box((0, 0, 0), (.20, .15, .002), .002), *[rod((a, b, -.02), (a, b, .02), .010) for a in np.arange(-.16, .17, .04) for b in np.arange(-.12, .13, .04)]), (-.21, -.16, -.01), (.21, .16, .01), .005, 1600).turn(rot(rx=1.20), (X, flr + .030, zd + .17)), "alu")
    bottle(C, (-X, flr + .090, zd - .10), .070, .40); C.add(mesh(box((-X, flr + .075, zd - .50), (.17, .070, .16), .008), (-X - .2, flr - .01, zd - .70), (-X + .2, flr + .16, zd - .30), .008, 300), "alu"); cable(C, [[-X + .22, flr + .09, zd - .10], [-.10, .38, zd + .02], [-.12, .55, zd + .10]], .005, "alu")
    # hose of fresh air to the helmet, drinks bottle, radio
    C.add(tube(way([[-.10, .62, zd + .05], [-.16, .44, zd - .12], [-.12, .42, zd - .45], [.02, .60, zd - .78], [.10, .86, zd - .84]], 60), np.array([.024 + .0022 * (k % 2) for k in range(60)]), 12), "hose", see=False); C.add(mesh(rod((-.02, .44, zd - .52), (-.02, .62, zd - .55), .036, .010), (-.07, .40, zd - .61), (.03, .66, zd - .46), .005, 400), "cooler")
    for s in (1, -1): # door panels of carbon with a pull strap, net on the driver's side
        fn = lambda u, v: np.c_[np.full(len(u), 0.), .38 + .53 * v, (S.doorZ[1] + .04) + (S.doorZ[0] - S.doorZ[1] - .06) * u]
        m = sheet(fn, 26, 12); P = m.V; P[:, 0] = 1.2
        for _ in range(70): P[:, 0] -= np.clip(f(P), -.05, .05) * .8
        P[:, 0] -= .070 + .035 * np.sin(np.clip((P[:, 1] - .38) / .53, 0, 1) * np.pi) ** .5; w = np.cross(P[m.F[:, 1]] - P[m.F[:, 0]], P[m.F[:, 2]] - P[m.F[:, 0]]); N = np.zeros_like(P); [np.add.at(N, m.F[:, k], w) for k in range(3)]; N = unit(N); N = N if N[:, 0].mean() < 0 else -N; m = facing(Mesh(P, m.F, N)); C.add(m if s > 0 else m.mirror(), "carbon")
        xi = P[:, 0].min() - .012; C.add(ribbon(way([[s * xi, .70, S.doorZ[0] - .38], [s * (xi - .025), .70, S.doorZ[0] - .47], [s * xi, .70, S.doorZ[0] - .56]], 16), .028, .002, across=(0, 1, 0)), "strap", small=True)
    zz = zd - .30; net(C, [(.655, 1.085, zz), (.600, 1.120, zz - .42), (.72, .86, zz - .46), (.755, .86, zz + .12)], 5, 5)

def dash(C, S, X, zd, yc, q):
    top = yc - .015; prof = rounded([[S.cowl[0] - .04, top - .01], [zd + .05, top - .012], [zd, top - .035], [zd - .005, top - .085], [zd + .060, top - .17], [zd + .075, top - .25], [zd + .16, top - .30], [S.cowl[0] - .02, top - .26]], [.02, .04, .025, .025, .03, .03, .03, .02]); g = inside(prof)
    def pad(P): k = np.abs(P[:, 0]); z = P[:, 2] + .060 * (k / .7) ** 2.4; w = np.maximum(k - .735, 0); d = g(np.c_[z, P[:, 1] + .020 * (k / .7) ** 2]); return np.hypot(np.maximum(d + .015, 0), w) - .015 + np.minimum(d + .015, 0)
    hood = lambda P: smax((((P[:, 0] - X) / .175) ** 2 + ((P[:, 1] - top + .010) / .060) ** 2 + ((P[:, 2] - zd - .040) / .130) ** 2 - 1) * .042, top - .06 - P[:, 1], .02); nook = box((X, top - .050, zd - .040), (.112, .058, .060), .014)
    vents = [rod((x, top - .070, zd - .05), (x, top - .070, zd + .05), .036, .003) for x in (-.62, -.10)]; F = less(join(pad, hood, k=.04), nook, *vents, k=.005); m = mesh(F, (-.80, top - .36, zd - .09), (.80, top + .075, S.cowl[0] + .02), .0078, int(15000 * q)); m, _ = cut(m, lambda P: -S.body(P) - .010); up_, lo_ = cut(m, lambda P: m_split(P, top)); C.add(up_, "flock"); C.add(lo_, "carbon")
    for x in (-.62, -.10): y = top - .070; z = zd - .015 + (.030 if x < -.4 else 0); C.add(mesh(join(less(rod((x, y, z), (x, y, z + .03), .0375, .003), rod((x, y, z - .05), (x, y, z + .06), .031, .001)), *[box((x, y + e, z + .014), (.032, .0014, .010), .0008) for e in (-.018, -.006, .006, .018)]), (x - .045, y - .045, z - .01), (x + .045, y + .045, z + .04), .0026, 1300), "nozzle")
    T = rot(rx=.20); at = np.array([X, top - .050, zd + .004]); C.add(mesh(less(box((0, 0, .012), (.100, .056, .016), .008), box((0, 0, -.010), (.088, .046, .012), .004), k=.002), (-.11, -.065, -.02), (.11, .065, .04), .0035, 1200).turn(T, at), "plastic"); d = sheet(lambda u, v: np.c_[(u - .5) * .176, (v - .5) * .092, 0 * u + .0005], 1, 1); C.add((d if d.N[0, 2] < 0 else d.flip()).turn(T, at), "display", see=False)
def m_split(P, top): return P[:, 1] - top + .045
def console(C, S, X, zd):
    """A box of carbon that rises from the tunnel to the dashboard, its upper face full of labelled switches."""
    top = S.cowl[1] - .015; side = rounded([[zd + .09, top - .15], [zd - .060, top - .17], [zd - .33, .475], [zd - .62, .440], [zd - .66, .36], [zd + .10, .36]], [.01, .04, .06, .03, .02, .01], 5); C.add(board(side[:, ::-1], "x", -.145, .135, .012), "carbon")
    a = np.array([zd - .075, top - .185]); b = np.array([zd - .325, .485]); d = (b - a) / np.linalg.norm(b - a); n = np.array([d[1], -d[0]]); n = n if n[1] > 0 else -n; R = np.c_[[-1.0, 0, 0], [0, -d[1], -d[0]], [0, n[1], n[0]]]; L = np.linalg.norm(b - a); O = lambda u, v, h=.0: np.array([-.005 - u, *(a + d * (L / 2 - v) + n * (.004 + h))[::-1]])
    if np.linalg.det(R) < 0: R[:, 0] = -R[:, 0]
    C.add(mesh(box((0, 0, 0), (.122, L / 2 - .006, .003), .002), (-.13, -L / 2, -.008), (.13, L / 2, .008), .004, 300).turn(R, O(0, 0)), "panelBlack")
    for u in (-.112, .112):
        for v in (-L / 2 + .02, 0, L / 2 - .02): C.add(mesh(rod((0, 0, 0), (0, 0, .004), .0045, .001), (-.006, -.006, -.001), (.006, .006, .006), .0016, 70).turn(R, O(u, v, .002)), "steel", small=True)
    for k in range(5): toggle(C, O(-.085 + k * .0425, L / 2 - .045, .002), R, guard=k == 0)
    for k, p in enumerate(("btnGreen", "btnWhite", "btnBlue", "btnYellow", "btnWhite")): C.add(mesh(box((0, 0, .005), (.013, .013, .006), .003), (-.016, -.016, -.002), (.016, .016, .014), .0024, 200).turn(R, O(-.085 + k * .0425, L / 2 - .095, .002)), p, small=True)
    for k in range(4): knob(C, O(-.080 + k * .053, -.005, .002), R, .015, .017, ("anodBlue", "btnRed", "anodised", "btnYellow")[k])
    for k in range(2): toggle(C, O(-.085 + k * .0425, -L / 2 + .060, .002), R)
    C.add(mesh(join(rod((0, 0, 0), (0, 0, .020), .018, .002), box((0, 0, .026), (.006, .022, .010), .003)), (-.024, -.024, -.001), (.024, .024, .04), .003, 420).turn(R, O(.030, -L / 2 + .050, .002)), "btnRed"); C.add(mesh(rod((0, 0, 0), (0, 0, .016), .014, .003), (-.017, -.017, -.001), (.017, .017, .02), .003, 200).turn(R, O(.085, -L / 2 + .050, .002)), "btnRed", small=True)
def wheel_(C, at, tilt=.30):
    """A flat-sided wheel: two grips, a housing with a display between them, twelve buttons, three dials, paddles."""
    T = rot(rx=tilt); at = np.array(at, float); put = lambda m, p, **k: C.add(m.turn(T, at), p, **k); grips = way([[.085, .088, 0], [.128, .082, 0], [.146, .040, 0], [.142, -.030, 0], [.126, -.078, 0], [.075, -.092, 0]], 60); gr = .0155 + .0030 * np.exp(-((np.linspace(0, 1, 60) - .42) / .12) ** 2)
    for s in (1, -1): put(tube(grips * [s, 1, 1], gr, 18, r2=gr * 1.12), "suede")
    out_ = rounded([[-.100, -.076], [-.070, -.100], [.070, -.100], [.100, -.076], [.112, .020], [.096, .090], [.045, .102], [-.045, .102], [-.096, .090], [-.112, .020]], .016, 5); put(mesh(less(slab(out_, "z", -.010, .026, .005), box((0, .046, -.014), (.056, .034, .010), .004), k=.002), (-.125, -.11, -.02), (.125, .115, .035), .0034, 3200), "carbon")
    d = sheet(lambda u, v: np.c_[(u - .5) * .106, .046 + (v - .5) * .062, 0 * u - .0052], 1, 1); put(d if d.N[0, 2] < 0 else d.flip(), "display", see=False)
    for k in range(10): put(mesh(rod((0, 0, 0), (0, 0, .004), .0030, .001), (-.005, -.005, -.002), (.005, .005, .006), .0014, 50).shift(((4.5 - k) * .0105, .0885, -.0135)), ("btnGreen",) * 4 + ("btnYellow",) * 3 + ("btnRed",) * 3 and (["btnGreen"] * 4 + ["btnYellow"] * 3 + ["btnRed"] * 3)[k], small=True)
    for k, (x, y) in enumerate([(s * .083, y) for s in (1, -1) for y in (.066, .038, .010, -.018)] + [(s * .060, -.078) for s in (1, -1)] + [(s * .020, -.083) for s in (1, -1)]): put(mesh(rod((0, 0, -.007), (0, 0, .008), .0078, .0022), (-.011, -.011, -.009), (.011, .011, .010), .0018, 200).shift((x, y, -.012)), ("btnRed", "btnBlue", "btnGreen", "btnYellow", "btnWhite", "btnBlue", "btnRed", "btnGreen", "btnYellow", "btnWhite", "btnBlue", "btnRed")[k], small=True)
    for x, p in ((.040, "btnRed"), (0, "btnYellow"), (-.040, "btnBlue")): C.add(mesh(less(rod((0, 0, 0), (0, 0, .013), .0125, .002), *[rod((.0140 * np.cos(a), .0140 * np.sin(a), .002), (.0140 * np.cos(a), .0140 * np.sin(a), .02), .0028) for a in np.arange(10) * np.pi / 5]), (-.014, -.014, -.002), (.014, .014, .015), .0018, 420).turn(T @ rot(ry=np.pi), at + T @ np.array([x, -.032, -.010])), p, small=True)
    put(mesh(join(rod((0, 0, .02), (0, 0, .075), .030, .004), rod((0, 0, .06), (0, 0, .46), .021, .002)), (-.035, -.035, .01), (.035, .035, .47), .005, 900), "anodised")
    for s in (1, -1): put(mesh(slab(rounded([[.052 * s, -.020], [.112 * s, -.030], [.120 * s, .034], [.060 * s, .030]], .012), "z", .034, .037, .0012), (min(.045 * s, .125 * s), -.04, .028), (max(.045 * s, .125 * s), .045, .042), .0026, 260), "carbon", small=True)
def cage(C, S, zd, zb, flr):
    """Tubes inside the cabin skin: hoop, front legs along the screen, roof cross, door bars, stays to the rear."""
    f = S.body
    def inn(x, y, z, gap=.050): # the widest place inside the skin at this height
        P = np.array([[x, y, z]], float)
        for _ in range(40): d = f(P)[0] + gap; P[0, 0] = max(.35, P[0, 0] - min(max(d, 0), .05))
        return float(P[0, 0])
    def under(x, z, gap=.046):
        P = np.array([[x, 1.35, z]], float)
        for _ in range(60): P[0, 1] -= np.clip(f(P)[0] + gap, -.05, .05)
        return float(P[0, 1])
    zh = zb + .10; r0 = under(.45, zh); hp = [[.70, flr, zh], [inn(.9, .55, zh, .09), .55, zh], [inn(.9, .92, zh), .92, zh], [inn(.9, r0 - .10, zh), r0 - .10, zh], [.43, under(.43, zh), zh], [0, under(0, zh), zh]]; hp[1][0] = min(hp[1][0], .78); bar(C, hp + [[-a, b, c] for a, b, c in hp[-2::-1]], .0222, soft=.06, paint="cage")
    zt = S.glassZ[0]; zl = zd + .10; f1 = inn(.9, .90, zl, .07); leg = [[.74, flr, zl], [min(f1, .78), .84, zl], [inn(.9, 1.0, zl - .20, .05), 1.0, zl - .20], [.515, under(.515, zt - .03), zt - .03], [.50, under(.50, zt - .35), zt - .35], [.455, under(.455, zh), zh]]; bar(C, leg, .0222, lr=True, soft=.04); y = under(.50, zt - .05); bar(C, [[.50, y, zt - .05], [0, under(0, zt - .05), zt - .05], [-.50, y, zt - .05]], .0190, soft=.08)
    bar(C, [[.47, under(.47, zt - .10), zt - .10], [-.43, under(.43, zh) - .01, zh + .02]], .0175); bar(C, [[-.47, under(.47, zt - .10) - .001, zt - .10], [.43, under(.43, zh) - .011, zh + .02]], .0175)
    bar(C, [[.68, .84, zh], [-.68, .84, zh]], .0190, pad=(.10, .42)); bar(C, [[.42, under(.42, zh) - .03, zh], [-.70, flr + .05, zh]], .0190); bar(C, [[min(f1, .78), .80, zl], [-min(f1, .78), .80, zl]], .0190)
    for a, b in ((.62, .30), (.30, .62)): bar(C, [[.745, a, zl - .01], [.80, (a + b) / 2, (zl + zh) / 2], [.745, b, zh + .01]], .0190, lr=True, soft=.05)
    bar(C, [[.755, .46, zl], [.765, .44, zh]], .0190, lr=True)
    z2 = S.B - .05; yb = max(under(.46, z2) - .05, .55); bar(C, [[.44, under(.44, zh) - .015, zh - .01], [.46, yb, z2]], .0190, lr=True); bar(C, [[.44, under(.44, zh) - .03, zh - .02], [-.46, yb, z2]], .0175); bar(C, [[-.44, under(.44, zh) - .032, zh - .02], [.46, yb - .001, z2]], .0175)
    for p in ((.70, flr, zh), (.74, flr, zl)): foot(C, p)
    C.add(mesh(box((0, 0, 0), (.150, .032, .010), .009), (-.16, -.04, -.02), (.16, .04, .02), .005, 400).turn(rot(rx=-.15), (.06, under(0, zt - .06) - .07, zt - .03)), "plastic"); g = sheet(lambda u, v: np.c_[(u - .5) * .285, (v - .5) * .054, 0 * u - .0104], 1, 1); C.add((g if g.N[0, 2] < 0 else g.flip()).turn(rot(rx=-.15), (.06, under(0, zt - .06) - .07, zt - .03)), "mirror", see=False)
