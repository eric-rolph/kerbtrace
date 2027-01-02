"""Parts that every car of the classes is made from: wheels, brakes, cage, seat, belts, steering wheel, switches, mirrors."""
from shop import *
from shop import _less

def about(axis_at, n, m):
    """A part repeated n times round an axle through axis_at, along x."""
    out = None
    for k in range(n): a = 2 * np.pi * k / n; q = m.turn(rot(rx=a)); out = q if out is None else out + q
    return out.shift(axis_at)

def spun(prof, n=72, r=.002, closed=True):
    """Exact solid of revolution round x from an outline of [radius, along]; its corners get the radius r."""
    p = rounded(prof, r, 2) if closed else np.array(prof, float); q = np.vstack([p, p[:1]]) if closed else p; area = (q[:-1, 1] * q[1:, 0] - q[1:, 1] * q[:-1, 0]).sum()
    if area < 0: q = q[::-1]
    t = unit(np.diff(q, axis=0)); a = np.r_[t[-1:], t]; b = np.r_[t, t[:1]]; nn = unit(a + b); nr, nx = -nn[:, 1], nn[:, 0]; w = np.linspace(0, 2 * np.pi, n + 1); k = len(q); c, s = np.cos(w)[:, None], np.sin(w)[:, None]; V = np.stack([np.broadcast_to(q[:, 1], (n + 1, k)), q[:, 0] * c, q[:, 0] * s], -1).reshape(-1, 3); N = np.stack([np.broadcast_to(nx, (n + 1, k)), nr * c, nr * s], -1).reshape(-1, 3)
    i = (np.arange(n)[:, None] * k + np.arange(k - 1)).ravel(); M = Mesh(V, np.vstack([np.c_[i, i + 1, i + k + 1], np.c_[i, i + k + 1, i + k]]), N); g = inside(prof); e = .0004; P = np.c_[np.hypot(V[:, 1], V[:, 2]), V[:, 0]]; out = (g(P + np.c_[nr_of(N, V), N[:, 0]] * e) > g(P - np.c_[nr_of(N, V), N[:, 0]] * e)).mean() > .5
    return facing(M if out else Mesh(M.V, M.F, -M.N))
def nr_of(N, V): r = np.maximum(np.hypot(V[:, 1], V[:, 2]), 1e-9); return (N[:, 1] * V[:, 1] + N[:, 2] * V[:, 2]) / r
def crisp(G, ends=True):
    """Bar through sections G[station, corner, 3]: every side is a face of its own, so that its edges stay sharp, and smooth along its length."""
    G = np.asarray(G, float); m, n = G.shape[:2]; c = G.mean(1); out = None; T = np.gradient(c, axis=0)
    for j in range(n):
        a, b = G[:, j], G[:, (j + 1) % n]; nn = unit(np.cross(T, b - a)); sg = np.where((nn * ((a + b) / 2 - c)).sum(1) < 0, -1, 1)[:, None]; nn = nn * sg; i = np.arange(m - 1); q = facing(Mesh(np.vstack([a, b]), np.vstack([np.c_[i, i + 1, i + 1 + m], np.c_[i, i + 1 + m, i + m]]), np.vstack([nn, nn]))); out = q if out is None else out + q
    if ends:
        for e, t in ((0, -T[0]), (-1, T[-1])): q = facing(Mesh(np.vstack([c[e], G[e]]), np.array([[0, k + 1, (k + 1) % n + 1] for k in range(n)]), np.tile(unit(t), (n + 1, 1)))); out = out + q
    return out
def forged(r, face, h, hub, n, pair, slim):
    """Spokes of a racing wheel, milled from the solid: a flat face with bevelled edges, flanks cut away behind it, feet that widen into hub and barrel."""
    w0 = 2 * np.pi / n; line = spline([[.03, face - .006], [.10, face - .010], [.16, face - .004], [r - .008, h - .017]]); rr = np.r_[np.linspace(hub - .016, .11, 6), np.linspace(.125, r - .045, 5), np.linspace(r - .034, r - .010, 5)]; out = None
    st = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
    for k in range(n):
        for sd in ((1, -1) if pair else (0,)):
            rows = []
            for q in rr:
                a = w0 * k + sd * pair * np.clip((q - .030) / (r - .030), .25, 1) ** .6; w = slim + .0045 * st(.115, .055, q) + .0105 * st(r - .050, r - .008, q) ** 1.5; x = line(q); d = .026 + .008 * st(.12, .05, q) + .012 * st(r - .050, r - .008, q)
                sec = [(-w, x - .0022), (-w + .0022, x), (w - .0022, x), (w, x - .0022), (w, x - .0075), (w * .62, x - .0115), (w * .55, x - d * .72), (w * .80, x - d), (-w * .80, x - d), (-w * .55, x - d * .72), (-w * .62, x - .0115), (-w, x - .0075)]
                e, t = np.array([0, np.cos(a), np.sin(a)]), np.array([0, -np.sin(a), np.cos(a)]); rows.append([e * q + t * o + np.array([y, 0, 0]) for o, y in sec])
            m = crisp(rows); out = m if out is None else out + m
    return out
def rim(r=.216, w=.190, spokes=10, pair=.16, dish=.030, hub=.060, nuts=4, pcd=.050, tris=2200, centre=False, seg=64, slim=.0085):
    """Forged wheel round the x axis, its face to +x, the middle of its width at 0. tris: for one pair of spokes."""
    lip = r + .013; h = w / 2; face = h - dish
    barrel = spun([[lip, h], [lip - .007, h + .001], [r - .006, h - .008], [r - .013, h - .030], [r - .026, h - .060], [r - .030, -h + .050], [r - .012, -h + .018], [r - .004, -h + .010], [lip - .005, -h], [lip, -h], [lip, -h + .005], [r + .001, -h + .016], [r - .008, -h + .022], [r - .025, -h + .052], [r - .021, h - .064], [r - .006, h - .034], [r + .002, h - .018], [lip, h - .007]], seg, .0016)
    n = spokes // 2 if pair else spokes; w0 = 2 * np.pi / n; line = spline([[.03, face - .010], [.10, face - .013], [.16, face - .006], [r - .008, h - .020]])
    if centre: m = barrel + spun([[.0, face - .050], [hub, face - .050], [hub, face - .012], [hub - .006, face - .003], [hub - .012, face - .003], [.057, face - .012], [.043, face - .012], [.039, face - .003], [.0, face - .003]], 64, .0015) + forged(r, face, h, hub, n, pair, slim)
    else: # a flat pad for every nut, a cap in the middle
        hb = hub + .008; m = barrel + spun([[.0, face - .050], [hb, face - .050], [hb, face - .018], [hb - .008, face - .010], [.0, face - .010]], 56, .002) + forged(r, face, h, hb, n, pair, slim)
        for a in np.arange(nuts) * 2 * np.pi / nuts + .3: m = m + spun([[.0125, face - .016], [.0175, face - .016], [.0170, face - .0055], [.0158, face - .0045], [.0135, face - .0045], [.0125, face - .0075]], 28, .0008).shift((0, pcd * np.cos(a), pcd * np.sin(a)))
    small = None
    if centre: # one nut with six lugs and a safety clip, six pins that drive the wheel
        small = spun([[.0, face - .012], [.034, face - .012], [.034, face + .006], [.030, face + .010], [.027, face + .022], [.019, face + .024], [.018, face + .010], [.0, face + .010]], 48, .0015)
        for a in np.arange(6) * np.pi / 3: small = small + mesh_box((face + .006, .0345, 0), (.010, .0045, .0055)).turn(rot(rx=a))
        small = small + spun([[.0, face + .010], [.0095, face + .010], [.0095, face + .016], [.0, face + .018]], 24, .001)
    else:
        for a in np.arange(nuts) * 2 * np.pi / nuts + .3: q = mesh(less(join(rod((face - .014, 0, 0), (face + .012, 0, 0), .0085, .002), rod((face - .014, 0, 0), (face - .006, 0, 0), .011, .002)), rod((face + .004, 0, 0), (face + .03, 0, 0), .0045, .001)), (face - .02, -.013, -.013), (face + .015, .013, .013), .0016, 220).shift((0, pcd * np.cos(a), pcd * np.sin(a))); small = q if small is None else small + q
        small = small + mesh(turned([[0, face - .012], [.023, face - .012], [.023, face - .003], [.018, face + .003], [0, face + .004]], "x"), (face - .02, -.03, -.03), (face + .01, .03, .03), .002, 400)
    pins = None
    if centre:
        for a in np.arange(6) * np.pi / 3 + .5: q = spun([[.0, face - .012], [.0062, face - .012], [.0062, face - .004], [.0, face - .003]], 16, .0008).shift((0, .0505 * np.cos(a), .0505 * np.sin(a))); pins = q if pins is None else pins + q
    valve = tube(np.array([[h - .050, r - .014, 0], [h - .022, r - .030, 0]]), .0035, 8)
    return m, small, valve if pins is None else valve + pins
def brake(R=.140, t=.026, tris=2600, pistons=2, back=-.045):
    """Vented disc with slots and its bell, and the calliper, for a wheel on +x; the calliper sits behind the axle."""
    rr = lambda P: np.hypot(P[:, 1], P[:, 2]); ri = R * .60; th = min(.0095, t * .34); d = None; slots = None
    for sg in (1, -1): a, b = sorted((back + sg * t / 2, back + sg * (t / 2 - th))); q = spun([[ri, a], [R, a], [R, b], [ri, b]], 72, .0012); d = q if d is None else d + q
    for k in range(36): d = d + mesh_box((0, 0, 0), (max(t / 2 - th, .001), R * .185, .0016)).turn(rot(rx=.5)).shift((back, R * .795, 0)).turn(rot(rx=2 * np.pi * k / 36))
    for k in range(8):
        for sg in (1, -1):
            pts = np.array([[back + sg * (t / 2 + .0002), rr_ * np.cos(a_), rr_ * np.sin(a_)] for rr_, a_ in ((R * (.66 + .30 * v), .55 * v) for v in np.linspace(0, 1, 7))]) @ rot(rx=2 * np.pi * k / 8).T; q = ribbon(pts, .0030, .0006, across=np.array([0, -np.sin(2 * np.pi * k / 8 + .3), np.cos(2 * np.pi * k / 8 + .3)])); slots = q if slots is None else slots + q
    bell = spun([[.030, back - .010], [ri - .004, back - .010], [ri - .004, back - .002], [R * .52, back + .006], [R * .50, back + .040], [R * .44, back + .046], [.030, back + .046]], 56, .002)
    for a in np.arange(10) * np.pi / 5: bell = bell + spun([[.0, -t / 2 - .002], [.0070, -t / 2 - .002], [.0070, t / 2 + .002], [.0, t / 2 + .002]], 14, .001).shift((back, (ri - .003) * np.cos(a), (ri - .003) * np.sin(a)))
    # calliper: two halves milled from aluminium, tied over the disc by a bridge with a window for the pads; caps of the pistons, pipe, bleed screw
    pt = lambda r_, a: (r_ * np.sin(a), -r_ * np.cos(a)); A0 = .70 if pistons > 2 else .56 if pistons > 1 else .42; r0, r1 = R * .64, R * 1.085; c = None
    half = rounded([pt(r0 * 1.02, -A0 * .80), *[pt(r0, a) for a in np.linspace(-A0 * .5, A0 * .5, 7)], pt(r0 * 1.02, A0 * .80), pt(R * .80, A0), pt(R * 1.01, A0 * .96), *[pt(r1, a) for a in np.linspace(A0 * .78, -A0 * .78, 11)], pt(R * 1.01, -A0 * .96), pt(R * .80, -A0)], .006, 3)
    for sg in (1, -1):
        lo, hi = sorted((back + sg * (t / 2 + .005), back + sg * (t / 2 + .033))); q = board(half, "x", lo, hi, .0035); c = q if c is None else c + q; xo = back + sg * (t / 2 + .033)
        for a in np.linspace(-A0 * .58, A0 * .58, pistons): # caps with a groove and two holes for the key
            y_, z_ = pt(R * .84, a); rc = .0185 if pistons < 3 else .0165; cap = spun([[.0, 0], [rc * .55, 0], [rc * .60, .0015], [rc * .86, .0015], [rc * .90, .0035], [rc, .0035], [rc, -.004], [.0, -.004]], 28, .0006); c = c + (cap if sg > 0 else cap.turn(rot(ry=np.pi))).shift((xo, y_, z_))
        for a in (-A0 * .30, A0 * .30) if pistons > 2 else (0,): y_, z_ = pt(r1 - .010, a); c = c + spun([[.0, 0], [.0052, 0], [.0052, .005], [.0, .005]], 6, .0006).turn(rot(ry=0 if sg > 0 else np.pi)).shift((xo - sg * .001, y_, z_))
    for a0, a1 in ((-A0 * .88, -A0 * .46), (A0 * .46, A0 * .88), (-.045, .045)): c = c + board(rounded([pt(R + .005, a) for a in np.linspace(a0, a1, 5)] + [pt(r1 - .0015, a) for a in np.linspace(a1, a0, 5)], .002, 2), "x", back - t / 2 - .010, back + t / 2 + .010, .0012)
    c = c + tube(np.array([[back + x_, *pt(r1 + .006 - .010 * (abs(x_) > t / 2 + .012), A0 * .93)] for x_ in np.linspace(-t / 2 - .020, t / 2 + .020, 9)]), .0024, 7)
    return d, bell, c, slots

def bar(C, pts, r=.0190, paint="cage", n=16, lr=False, soft=.05, pad=None):
    """One tube of the cage: straight runs with bends of radius soft. pad: (from, to) share of its length that wears foam."""
    p = np.array(pts, float); p = p[np.r_[True, np.linalg.norm(np.diff(p, axis=0), axis=1) > .012]]; out = [p[0]]
    for a, b, c in zip(p[:-2], p[1:-1], p[2:]):
        u, v = unit(a - b), unit(c - b); h = np.arccos(np.clip(u @ v, -1, 1)) / 2; d = min(soft * 2 / np.tan(h), .48 * min(np.linalg.norm(a - b), np.linalg.norm(c - b)))
        if np.pi - 2 * h < .06: out.append(b); continue
        out += [(1 - t) ** 2 * (b + u * d) + 2 * t * (1 - t) * b + t * t * (b + v * d) for t in np.linspace(0, 1, 9)]
    q = np.array(out + [p[-1]]); C.add(tube(q, r, n), paint, lr=lr); C.bars += [(q, r)] + ([(q * [-1, 1, 1], r)] if lr else [])
    if pad: s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; t = np.linspace(pad[0], pad[1], 24) * s[-1]; C.add(tube(np.array([np.interp(t, s, q[:, k]) for k in range(3)]).T, r + .012, n), "foam", lr=lr)
def foot(C, at, normal=(0, 1, 0), size=.055, lr=True):
    n = unit(np.array(normal, float)); R = np.c_[unit(np.cross(n, [0, .1, 1])), n, unit(np.cross(unit(np.cross(n, [0, .1, 1])), n))]; C.add(mesh(box((0, 0, 0), (size, .003, size), .003), (-.08, -.01, -.08), (.08, .01, .08), .006, 60).turn(R, at), "cage", lr=lr, small=True)

def seat(C, x, y, z, back=.32, tris=9000, harness=None):
    """Containment seat: a carbon shell that holds hips, ribs, shoulders and helmet, its pads, six belts. (x, y, z): the lowest point of the cushion."""
    R = rot(rx=-back); up = lambda P: (P - np.array([x, y, z])) # cushion frame: z ahead, y up; the back leans
    axis = way([[.44, .145], [.28, .060], [.08, .0], [-.06, .030], [-.14, .16], [-.200, .36], [-.245, .56], [-.262, .74], [-.255, .87]], 300); ta = Track(axis); L = ta.L; nrm = np.c_[-np.gradient(axis[:, 1]), np.gradient(axis[:, 0])]; nrm = -unit(nrm)
    half = spline([[0, .205], [.18, .215], [.34, .205], [.50, .200], [.64, .228], [.74, .225], [.80, .150], [.88, .135], [1, .125]]); wing = spline([[0, .060], [.10, .095], [.25, .125], [.38, .115], [.52, .105], [.66, .150], [.735, .150], [.79, .055], [.84, .125], [.93, .145], [1, .130]])
    def local(P): q = up(P); _, v, t, s = ta(q[:, [2, 1]]); n = np.c_[t[:, 1], -t[:, 0]]; o = (v * n).sum(1); e = np.abs((v * t).sum(1)); return np.sqrt(q[:, 0] ** 2 + 1e-8), o, s, e # across, towards the driver, along, beyond the ends
    def shell(P): a, o, s, e = local(P); w, g = half(s), wing(s); wall = smax(np.abs(a - w - .10 * np.clip(o, 0, None) * .5) - .0075, np.maximum(o - g, -o - .0075), .006); base = smax(np.abs(o) - .0075, a - w - .0075, .006); d = smin(wall, base, .040); return np.maximum(d, e - .002)
    def pads(P):
        a, o, s, e = local(P); w = half(s) - .016; seg = np.minimum.reduce([np.abs(s - c) * L for c in (.06, .29, .405, .60, .775, .985)]); th = .030 + .006 * np.cos(s * 60) * 0; puff = np.sqrt(np.clip(seg / .03, 0, 1)) * .010 + np.sqrt(np.clip((w - a) / .03, 0, 1)) * .008 - .018
        mid = smax(np.abs(o - .016) - th / 2 - puff, a - w * .80, .016); cheek = smax(np.abs(a - w * .99 - .05 * np.clip(o, 0, None)) - .017 - puff * .5, np.maximum(np.abs(o - wing(s) * .5) - wing(s) * .46, -1), .014); return np.maximum(np.maximum(np.minimum(mid, cheek), .006 - seg), e - .001)
    lo, hi = (x - .36, y - .05, z - .42), (x + .36, y + .98, z + .50); C.add(mesh(shell, lo, hi, .0038, int(tris * 1.5), 2.2), "seat"); C.add(mesh(pads, lo, hi, .0045, int(tris * 1.2), 2.2), "pad")
    at = lambda s, a, o: np.array([x, y, z]) + np.array([a, *(axis[int(s * 299)] + nrm[int(s * 299)] * o)[::-1]]) # a place on the seat
    for sg in (1, -1):
        sh = way([at(.735, sg * .075, -.10), at(.745, sg * .078, .040), at(.66, sg * .080, .060), at(.52, sg * .066, .050), at(.42, sg * .040, .055), at(.36, sg * .020, .075)], 40) if harness is None else way([[x + sg * .078, harness[0] - .019, harness[1] - .012], [x + sg * .078, harness[0] - .002, harness[1] - .025], [x + sg * .078, harness[0] + .024, harness[1] - .006], [x + sg * .078, harness[0] + .040, harness[1] + .045], at(.735, sg * .078, -.018), at(.745, sg * .078, .046), at(.66, sg * .080, .062), at(.52, sg * .066, .052), at(.42, sg * .040, .057), at(.36, sg * .020, .077)], 70); C.add(ribbon(sh, .050, .0022), "belt"); C.add(mesh(box((0, 0, 0), (.032, .004, .022), .002), (-.04, -.01, -.03), (.04, .01, .03), .003, 120).turn(rot(rx=1.1), at(.60, sg * .074, .062)), "steel", small=True)
        lap = way([at(.33, sg * .215, .09), at(.315, sg * .16, .060), at(.33, sg * .09, .055), at(.345, sg * .030, .075)], 30); C.add(ribbon(lap, .048, .0022, across=unit(np.array([0, .9, .5]))), "belt"); C.add(ribbon(way([at(.17, sg * .035, .035), at(.24, sg * .03, .045), at(.33, sg * .012, .075)], 20), .040, .0022), "belt")
    b = at(.355, 0, .082); C.add(mesh(join(rod((0, -.010, 0), (0, .010, 0), .032, .004), box((0, .012, 0), (.030, .004, .007), .003), box((0, .012, 0), (.007, .004, .030), .003)), (-.04, -.02, -.04), (.04, .02, .04), .0028, 700).turn(rot(rx=.75), b), "buckle", small=True)
def ribbon(line, w, t, across=(1, 0, 0)):
    """Flat strap along a line."""
    a0 = np.array(across, float); P = np.asarray(line); T = unit(np.gradient(P, axis=0)); n = unit(np.cross(T, a0)); a = unit(np.cross(n, T)); rows, nor = [], []
    for s, e, k in ((-1, 1, 1), (1, 1, 1), (1, 1, 0), (1, -1, 0), (1, -1, -1), (-1, -1, -1), (-1, -1, 0), (-1, 1, 0)): rows.append(P + a * w / 2 * s + n * t / 2 * e); nor.append(n * k if k else a * s)
    V, N = np.stack(rows, 1).reshape(-1, 3), np.stack(nor, 1).reshape(-1, 3); F = []
    for j in (0, 2, 4, 6): i = np.arange(len(P) - 1) * 8 + j; F += [np.c_[i, i + 1, i + 9], np.c_[i, i + 9, i + 8]]
    return facing(Mesh(V, np.vstack(F), N))
def facing(M):
    w = np.cross(M.V[M.F[:, 1]] - M.V[M.F[:, 0]], M.V[M.F[:, 2]] - M.V[M.F[:, 0]]); bad = (w * M.N[M.F].mean(1)).sum(1) < 0; F = M.F.copy(); F[bad] = F[bad][:, ::-1]; return Mesh(M.V, F, M.N)

def steering(C, at, tilt=.36, R=.155, grip=.0165, column=.42, buttons=6, flatb=.0):
    """Racing wheel in suede on a quick release. at: middle of the wheel; it leans back by tilt."""
    T = rot(rx=tilt); at = np.array(at, float); put = lambda m, p, **k: C.add(m.turn(T, at), p, **k); w = np.linspace(0, 2 * np.pi, 97)[:-1] # its own axes: x left, y up, z ahead
    ring = np.c_[np.sin(w) * R, np.maximum(np.cos(w) * R, -R + flatb), 0 * w]; g = grip * (1 + .10 * (np.exp(-((w - 1.25) / .25) ** 2) + np.exp(-((w - 2 * np.pi + 1.25) / .25) ** 2)))
    put(tube(ring, np.r_[g, g[:1]] * .88, 18, closed=True, r2=np.r_[g, g[:1]] * 1.08), "suede"); a = np.linspace(-.05, .05, 9); put(tube(np.c_[np.sin(a) * R, np.cos(a) * R, 0 * a], grip * .92, 18, r2=grip * 1.125), "mark", small=True)
    arm = lambda a: slab(rounded([[-.022, .02], [.022, .02], [.015, R * .62], [.021, R - .008], [-.021, R - .008], [-.015, R * .62]], .006), "z", .012, .0165, .0018, ((0, 0, 0), rot(rz=-a)))
    hole = lambda a: slab(rounded([[-.006, R * .44], [.006, R * .44], [.005, R * .74], [-.005, R * .74]], .003), "z", -.1, .1, .0, ((0, 0, 0), rot(rz=-a))); S = (np.pi / 2, -np.pi / 2, np.pi)
    put(mesh(less(join(*[arm(a) for a in S], rod((0, 0, .012), (0, 0, .0165), .044, .0015), k=.012), *[hole(a) for a in S], k=.002), (-R, -R, 0), (R, R, .03), .0026, 3000), "carbon")
    put(mesh(join(turned([[0, -.004], [.022, -.004], [.026, 0], [.026, .020], [.034, .024], [.034, .034], [.026, .038], [.026, .060], [.021, .066], [0, .066]], "z"), *[rod((.036 * np.cos(a), .036 * np.sin(a), .008), (.036 * np.cos(a), .036 * np.sin(a), .012), .0045, .0012) for a in np.arange(6) * np.pi / 3]), (-.05, -.05, -.01), (.05, .05, .075), .0026, 1600), "anodised")
    put(mesh(rod((0, 0, .055), (0, 0, column), .019, .002), (-.03, -.03, .05), (.03, .03, column + .01), .005, 300), "steel")
    for k in range(buttons): s = 1 if k % 2 else -1; j = k // 2; p = (s * (.050 + .020 * j), .016 - .0 * j, .006); put(mesh(rod((p[0], p[1], .0), (p[0], p[1], .014), .0062, .0016), (p[0] - .01, p[1] - .01, -.002), (p[0] + .01, p[1] + .01, .016), .0016, 160), ("btnRed", "btnYellow", "btnGreen", "btnBlue", "btnWhite", "btnRed")[k % 6], small=True)
    for s in (1, -1): put(mesh(slab(rounded([[.055 * s, -.030], [.120 * s, -.020], [.122 * s, .042], [.060 * s, .030]], .012), "z", .030, .033, .0012), (min(.05 * s, .125 * s), -.04, .025), (max(.05 * s, .125 * s), .05, .038), .0026, 260), "carbon", small=True) # paddles
AZ = rot(ry=-np.pi / 2) # a turned part whose axis shall point ahead
def dome(r, h, n=28):
    m = sheet(lambda u, v: np.c_[np.cos(u * 2 * np.pi) * r * np.sin(v * np.pi / 2), np.sin(u * 2 * np.pi) * r * np.sin(v * np.pi / 2), h * np.cos(v * np.pi / 2)], n, 7); return m if m.N[len(m.N) // 2, 2] > 0 else m.flip()
def bowl(C, r, R, at, lens="bulb"):
    """Lamp unit: polished bowl with a rim, a clear lens in it; at: middle of its mouth, R: its axes, z out of it."""
    C.add(spun([[r * 1.22, -.042], [r * 1.22, 0], [r * 1.06, .002], [r * .98, -.006], [r * .84, -.024], [r * .50, -.036], [.0015, -.039], [.0015, -.042]], 48, .0012).turn(AZ).turn(R, at), "chrome", see=False); C.add(dome(r * .90, r * .46).shift((0, 0, -.020)).turn(R, at), lens, see=False)
def weld(C, at, d, r, paint="cage"):
    """Bead round the end of a tube that runs along d into another."""
    d = unit(np.array(d, float)); x = unit(np.cross(d, [0, 1, 0.001] if abs(d[1]) < .9 else [1, 0, 0])); y = np.cross(d, x); w = np.linspace(0, 2 * np.pi, 21)[:-1]; C.add(tube(np.array(at) + np.outer(np.cos(w), x) * (r + .001) + np.outer(np.sin(w), y) * (r + .001), .0038, 6, closed=True), paint, small=True)
def grid(C, w, h, R, at, hole=.0075, pitch=.030, t=.003, paint="alu"):
    """Plate with round holes, exact: every hole has its own square of eight-sided ring."""
    nx, ny = max(1, round(2 * w / pitch)), max(1, round(2 * h / pitch)); V, F, N, o = [], [], [], 0; a = np.linspace(0, 2 * np.pi, 17)[:-1]; sx, sy = w / nx, h / ny
    for i in range(nx):
        for j in range(ny):
            c = np.array([-w + (2 * i + 1) * sx, -h + (2 * j + 1) * sy]); d = np.c_[np.cos(a), np.sin(a)]; q = d / np.maximum(np.abs(d[:, :1]), np.abs(d[:, 1:])); O, I = c + q * [sx, sy], c + d * hole; k = np.arange(16); k2 = (k + 1) % 16
            for z, s in ((t / 2, 1), (-t / 2, -1)): V.append(np.c_[np.vstack([O, I]), np.full(32, z)]); N.append(np.tile([0, 0, s], (32, 1))); F += [np.c_[k, k2, k2 + 16] + o, np.c_[k, k2 + 16, k + 16] + o]; o += 32
            V.append(np.vstack([np.c_[I, np.full(16, t / 2)], np.c_[I, np.full(16, -t / 2)]])); N.append(np.tile(np.c_[-d, np.zeros(16)], (2, 1))); F += [np.c_[k, k2, k2 + 16] + o, np.c_[k, k2 + 16, k + 16] + o]; o += 32
    C.add(facing(Mesh(np.vstack(V), np.vstack(F), np.vstack(N).astype(float))).turn(R, at), paint); C.add(tube(np.array([[-w, -h, 0], [w, -h, 0], [w, h, 0], [-w, h, 0]], float) @ R.T + np.array(at), t * .55, 6, closed=True), paint, small=True)
def toggle(C, at, R, guard=False, paint="steel"):
    C.add((mesh(turned([[0, 0], [.0075, 0], [.0075, .003], [.0045, .005], [.0045, .008], [0, .008]], "z"), (-.01, -.01, -.001), (.01, .01, .01), .0016, 130) + tube(np.array([[0, 0, .006], [0, .004, .022]]), np.array([.0018, .0032]), 7)).turn(R, at), paint, small=True)
    if guard: C.add(mesh(less(box((0, .004, .014), (.009, .013, .014), .002), box((0, .004, .010), (.0065, .03, .014), .001)), (-.012, -.012, -.002), (.012, .02, .03), .002, 200).turn(R, at), "btnRed", small=True)
def knob(C, at, R, r=.016, h=.016, paint="plastic"):
    C.add(mesh(less(rod((0, 0, 0), (0, 0, h), r, .002), *[rod((r * 1.12 * np.cos(a), r * 1.12 * np.sin(a), .004), (r * 1.12 * np.cos(a), r * 1.12 * np.sin(a), h + .01), .0035) for a in np.arange(10) * np.pi / 5]), (-r - .002, -r - .002, -.002), (r + .002, r + .002, h + .002), .0022, 420).turn(R, at), paint, small=True); C.add(mesh(box((0, r * .55, h + .0004), (.0012, r * .35, .0008), .0004), (-.004, 0, h - .002), (.004, r, h + .003), .0012, 30).turn(R, at), "btnWhite", small=True)
def sidemirror(C, at, size=(.085, .055, .062), stalk=(.84, .80, .40), paint="mirrorPod"):
    a, b, c = size; x, y, z = at
    def pod(P): q = (P - np.array(at)) / np.array([a, b, c]); e = (np.abs(q[:, 0]) ** 3 + np.abs(q[:, 1]) ** 2.7 + np.abs(np.where(q[:, 2] > 0, q[:, 2], q[:, 2] * .0)) ** 2.2) ** (1 / 2.5) - 1; return smax(e * min(size) * .8, -.030 - (P[:, 2] - z), .008)
    cup = box((x, y, z - .035), (a * .87, b * .83, .010), .012); arm = (lambda f_, m_: lambda P: f_(np.c_[P[:, 0], m_[1] + (P[:, 1] - m_[1]) * 1.0, P[:, 2]]))(capsule((x - a * .45, y - b * .55, z + .006), stalk, .0105, .0150), (0, y))
    C.add(mesh(less(join(pod, arm, k=.022), cup, k=.003), (min(stalk[0], x - a) - .03, min(stalk[1], y - b) - .03, min(z - .05, stalk[2] - .03)), (x + a + .01, y + b + .01, max(z + c, stalk[2]) + .03), .0045, 3200), paint, lr=True); g = sheet(lambda u, v: np.c_[x + (u - .5) * a * 1.76, y + (v - .5) * b * 1.64, z - .0262 - 0 * u], 1, 1); C.add(g if g.N[0, 2] < 0 else g.flip(), "mirror", lr=True, see=False)
def bottle(C, at, r=.062, L=.36, axis=(1, 0, 0)):
    d = unit(np.array(axis, float)); R = np.c_[unit(np.cross([0, 1, 0], d)), [0, 1, 0], d]; C.add(mesh(join(rod((0, 0, -L / 2), (0, 0, L / 2), r, r * .55), rod((0, 0, L / 2 - .01), (0, 0, L / 2 + .035), .018, .003)), (-r - .01, -r - .01, -L / 2 - .01), (r + .01, r + .01, L / 2 + .05), .006, 900).turn(R, at), "bottle")
    for s in (-.3, .3): C.add(tube(np.array([np.array(at) + R @ np.array([np.cos(w) * (r + .002), np.sin(w) * (r + .002), s * L]) for w in np.linspace(0, 2 * np.pi, 25)[:-1]]), .0015, 4, closed=True, r2=.009), "steel", small=True)
def near(C, p, side=0):
    """Nearest place on the tubes of the cage that bar() has laid: point, direction, radius. side: only tubes on this side of the car."""
    best = None
    for q, r in C.bars:
        a, d = q[:-1], np.diff(q, axis=0); t = np.clip(((p - a) * d).sum(1) / (d * d).sum(1), 0, 1); m = a + d * t[:, None]; e = np.linalg.norm(m - p, axis=1); k = int(e.argmin())
        if side and m[k, 0] * side < .05: continue
        if best is None or e[k] < best[0]: best = (e[k], m[k], unit(d[k]), r)
    return best[1:]
def clamp(C, at, d, r, out, w=.024):
    """Split collar round a tube, its two lips pulled together by a screw on the side of out."""
    d = unit(np.array(d, float)); o = unit(out - d * (out @ d)); s = np.cross(d, o); R = np.c_[s, d, o] # x across, y along the tube, z to the lips
    C.add(spun([[r + .0002, -w / 2], [r + .0045, -w / 2], [r + .0045, w / 2], [r + .0002, w / 2]], 28, .0012).turn(np.c_[d, o, np.cross(d, o)], at), "anodBlack")
    for k in (1, -1): C.add(board([[-w / 2, r + .001], [w / 2, r + .001], [w / 2, r + .017], [-w / 2, r + .017]], "x", k * .0035 - .0016, k * .0035 + .0016, .0008).turn(R, at), "anodBlack", small=True)
    C.add(tube(np.array([[-.011, 0, r + .0105], [.011, 0, r + .0105]]), .0042, 6).turn(R, at), "bolt", small=True)
def net(C, top, low, nu, nv, w=.019, paint="net", latch=True, droop=.008):
    """Window net: two rods that end in collars on the tubes of the cage, webbing sewn round them. top, low: (front, back) places near those tubes."""
    sd = np.sign(top[0][0]); ends = []
    for p in (*top, *low):
        q, d, r = near(C, np.array(p, float), sd); ends.append((q, d, r))
    rod_, rr = [], .0065
    for (q0, d0, r0), (q1, d1, r1) in (ends[:2], ends[2:]):
        e = unit(q1 - q0); pts = []
        for q, d, r in ((q0, d0, r0), (q1, d1, r1)): # the rod passes the tube on its inner side, held by the lips of the collar
            o = np.array([-sd, 0, 0.]); o = unit(o - d * (o @ d)); clamp(C, q, d, r, o); pts.append(q + o * (r + .0105))
        e = unit(pts[1] - pts[0]); C.add(tube(np.array([pts[0] - e * .016, pts[1] + e * .016]), rr, 12), "steel"); rod_.append(pts)
        for p, k in ((pts[0], -1), (pts[1], 1)): C.add(tube(np.array([p + e * k * .012, p + e * k * .019]), rr + .0035, 10), "anodBlack", small=True)
    (a, b), (d, c) = rod_; u_ = unit(b - a); m0, m1 = .055 / np.linalg.norm(b - a), .055 / np.linalg.norm(c - d); A, B, D, E = a + (b - a) * m0, b - (b - a) * m0, d + (c - d) * m1, c - (c - d) * m1; inw = np.array([-sd, 0, 0.])
    at = lambda u, v: (A * (1 - u) + B * u) * (1 - v) + (D * (1 - u) + E * u) * v - inw * droop * 4 * v * (1 - v) * (.4 + 2.4 * u * (1 - u))
    for k in range(nu): # down: round the upper rod, down, round the lower rod and back up to the seam
        u = k / (nu - 1); wide = w * (1.25 if k in (0, nu - 1) else 1); P = [at(u, t) for t in np.linspace(0, 1, 9)]; dn = unit(P[1] - P[0]); up = unit(P[-2] - P[-1]); R = rr + .0015
        loop0 = [P[0] + inw * R * np.cos(t) - dn * R * np.sin(t) for t in np.linspace(0, np.pi, 7)]; loop1 = [P[-1] - inw * R * np.cos(t) - up * R * np.sin(t) for t in np.linspace(0, np.pi, 7)]
        line = np.array([P[0] + dn * .050 + inw * .0035] + [loop0[0] + dn * .012] + loop0 + [q - inw * .001 for q in P[1:-1]] + loop1 + [loop1[-1] + up * .012, P[-1] + up * .050 + inw * .0035])
        C.add(ribbon(line, wide, .0018, across=unit(b - a)), paint)
        for q, s in ((P[0] + dn * .036, dn), (P[-1] + up * .036, up)): # the seam: a box of thread
            x = unit(b - a); n_ = .0032; h = .009; C.add(tube(np.array([q + inw * n_ + x * wide * .36 * i + s * h * j for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]), .0006, 4, closed=True), "stitch", small=True)
    for k in range(nv): # across, woven over and under the upright straps
        v = .10 + .80 * k / (nv - 1); t = np.linspace(0, 1, 4 * (nu - 1) + 1); q = np.array([at(x, v) for x in t]); q += inw * (.0021 * np.cos(t * (nu - 1) * np.pi + np.pi * (k % 2)))[:, None]; C.add(ribbon(q, w, .0018, across=(0, 1, 0)), paint)
    if latch: # quick release at the front of the upper rod: a body with a red lever and its strap
        q = a + u_ * .030 + inw * .004; C.add(mesh(box(tuple(q), (.008, .013, .022), .003), tuple(q - .04), tuple(q + .04), .003, 260), "buckle", small=True); C.add(mesh(box(tuple(q + inw * .010 + np.array([0, -.004, 0])), (.0025, .009, .013), .002), tuple(q - .04), tuple(q + .04), .0025, 140), "red", small=True)
        C.add(ribbon(np.array([q + inw * .010 + np.array([0, -.010 - .0125 * k, 0]) + inw * .004 * np.sin(k * .9) for k in range(6)]), .014, .0015, across=unit(b - a)), "red", small=True)
def racenet(C, hoop, front, n=3, paint="net", w=.030):
    """Net beside the driver's head and shoulder: straps that fan from loops on the hoop to one ring with a quick release in front. hoop: places near the hoop, front: place near a tube ahead."""
    sd = np.sign(front[0]); f, fd, fr = near(C, np.array(front, float)); H = [near(C, np.array(p, float)) for p in hoop]; mid = np.mean([h[0] for h in H], 0); e = unit(mid - f); o = e - fd * (e @ fd); o = unit(o)
    clamp(C, f, fd, fr, o); eye = f + o * (fr + .030); ring = eye + e * .100; z = unit(np.cross(e, [0, 1, 0])); y = np.cross(z, e)
    C.add(tube(np.array([eye + e * .014 * np.cos(t) + y * .010 * np.sin(t) for t in np.linspace(0, 2 * np.pi, 17)[:-1]]), .0032, 6, closed=True), "steel", small=True)
    C.add(ribbon(np.array([eye + e * .012, eye + e * .040]), .026, .002, across=y), paint); q = eye + e * .056; C.add(mesh(box((0, 0, 0), (.018, .016, .007), .004), (-.03, -.03, -.02), (.03, .03, .02), .003, 260).turn(np.c_[e, y, np.cross(e, y)], q), "buckle", small=True); C.add(mesh(box((.004, 0, .008), (.009, .010, .003), .002), (-.03, -.03, -.02), (.03, .03, .03), .003, 120).turn(np.c_[e, y, np.cross(e, y)], q), "red", small=True)
    C.add(ribbon(np.array([q + e * .016, ring]), .026, .002, across=y), paint); S0 = []
    for h, hd, hr in H: # each strap goes once round the hoop and back into its own slide
        g = unit(ring - h); a = unit(g - hd * (g @ hd)); s = np.cross(hd, a); R = hr + .0016; lp = [h + a * R * np.cos(t) + s * R * np.sin(t) for t in np.linspace(-2.5, 2.5, 19)]; turn = [h - a * R * np.cos(t) + s * R * np.sin(t) for t in np.linspace(-1.35, 1.35, 17)]; join_ = h + a * (hr + .050)
        C.add(ribbon(np.array([join_ - s * .001] + turn + [join_ + s * .001]), w, .002, across=hd), paint); C.add(mesh(box((0, 0, 0), (.004, .019, .014), .002), (-.02, -.03, -.03), (.02, .03, .03), .003, 140).turn(np.c_[s, hd, a], join_ + a * .008), "steel", small=True); t_ = np.linspace(0, 1, 9)[:, None]; L = join_ * (1 - t_) + ring * t_; hd = hd if hd @ y >= 0 else -hd; C.add(ribbon(L, w, .002, across=unit(hd * (1 - t_) + y * t_)), paint); S0.append(L)
    for k in (2, 4, 6): C.add(ribbon(way([list(L[k]) for L in S0], 12) if len(S0) > 2 else np.array([L[k] for L in S0]), .020, .002, across=e), paint) # the ties between them
def cable(C, pts, r=.004, paint="cable", n=7): C.add(tube(way(pts, max(12, 8 * len(pts))), r, n), paint, small=True, see=False)

# ------------------------------------------------------------ exact plates
def board(poly, axis, lo, hi, r=.002, turn=None, at=(0, 0, 0)):
    """An outline cut from a board: two flat faces and a rounded edge, without a grid. axis: across the board."""
    p = np.array(poly, float); area = (p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]).sum(); p = p if area > 0 else p[::-1]; n = len(p); e = unit(np.roll(p, -1, 0) - p); nn = np.c_[e[:, 1], -e[:, 0]]; m = unit(nn + np.roll(nn, 1, 0)); c = np.clip((m * nn).sum(1), .35, 1)
    F2 = ears(p); k = "xyz".index(axis); u, v = [i for i in range(3) if i != k]; put = lambda q, h: _lay(q, h, k, u, v)
    Vs, Ns, Fs, o = [], [], [], 0; inn = p - m * (r / c)[:, None]
    for h, s in ((hi, 1), (lo, -1)): ax = np.zeros(3); ax[k] = s; Vs.append(put(inn, h)); Ns.append(np.tile(ax, (n, 1))); Fs.append(F2 + o); o += n
    rows, nor = [], []
    for w in np.linspace(0, np.pi / 2, 3): rows.append(put(inn + m * (r / c)[:, None] * np.sin(w), hi - r + r * np.cos(w))); a = put(m * np.sin(w), np.cos(w)); nor.append(a)
    for w in np.linspace(np.pi / 2, 0, 3): rows.append(put(inn + m * (r / c)[:, None] * np.sin(w), lo + r - r * np.cos(w))); a = put(m * np.sin(w), -np.cos(w)); nor.append(a)
    q = len(rows); V = np.stack(rows, 1).reshape(-1, 3); N = np.stack(nor, 1).reshape(-1, 3); i = np.arange(n)[:, None] * q + np.arange(q - 1); j = ((np.arange(n) + 1) % n)[:, None] * q + np.arange(q - 1); i, j = i.ravel(), j.ravel(); Vs.append(V); Ns.append(N); Fs += [np.c_[i, i + 1, j + 1] + o, np.c_[i, j + 1, j] + o]
    M = facing(Mesh(np.vstack(Vs), np.vstack(Fs), unit(np.vstack(Ns)))); return M.turn(turn if turn is not None else np.eye(3), at)
def _lay(q, h, k, u, v): out = np.empty((len(q), 3)); out[:, k] = h; out[:, u] = q[:, 0]; out[:, v] = q[:, 1]; return out
def ears(p):
    """Triangles of a simple outline that runs against the clock."""
    idx = list(range(len(p))); out = []
    cr = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    while len(idx) > 3:
        best = None
        for t in range(len(idx)):
            i, j, k = idx[t - 1], idx[t], idx[(t + 1) % len(idx)]; a, b, c = p[i], p[j], p[k]; A = cr(a, b, c)
            if A <= 1e-14: continue
            o = np.array([m for m in idx if m not in (i, j, k)]); q = p[o]; w = lambda s, e: (e[0] - s[0]) * (q[:, 1] - s[1]) - (e[1] - s[1]) * (q[:, 0] - s[0])
            if ((w(a, b) > 1e-14) & (w(b, c) > 1e-14) & (w(c, a) > 1e-14)).any(): continue
            l = max(np.linalg.norm(a - c), 1e-9); s = A / (l * l + np.linalg.norm(a - b) ** 2 + np.linalg.norm(b - c) ** 2)
            if best is None or s > best[0]: best = (s, t, (i, j, k))
        if best is None: t = 0; best = (0, 0, (idx[-1], idx[0], idx[1]))
        out.append(best[2]); idx.pop(best[1])
    return np.array(out + [tuple(idx)])
def fin(C, line, out_, t=.004, paint="carbon", lr=True, tip=.6):
    """A thin blade that stands off the skin along a line of points; out_: how far and where to, a vector for each point."""
    P = np.asarray(line, float); O = np.broadcast_to(np.asarray(out_, float), P.shape); T = unit(np.gradient(P, axis=0)); n = unit(np.cross(T, O)); k = len(P); cols = [P - O * .15 + n * t / 2, P + O - unit(O) * t / 2 + n * t / 2, P + O, P + O - unit(O) * t / 2 - n * t / 2, P - O * .15 - n * t / 2]; no = [n, n, unit(O), -n, -n]
    V = np.stack(cols, 1).reshape(-1, 3); N = np.stack(no, 1).reshape(-1, 3); i = (np.arange(k - 1)[:, None] * 5 + np.arange(4)).ravel(); C.add(facing(Mesh(V, np.vstack([np.c_[i, i + 1, i + 6], np.c_[i, i + 6, i + 5]]), N)), paint, lr=lr)
def foil(C, span, chord, at, pitch=.14, camber=.07, thick=.115, sweep=0., droop=0., paint="carbon", n=26, gurney=.012):
    """Wing: an inverted profile between -span/2 and span/2; its nose points ahead."""
    t = (1 - np.cos(np.linspace(0, np.pi, n))) / 2; yt = 5 * thick * (.2969 * np.sqrt(t) - .126 * t - .3516 * t ** 2 + .2843 * t ** 3 - .1036 * t ** 4); yc = -camber * 4 * t * (1 - t); up = np.c_[t, yc + yt]; lo = np.c_[t, yc - yt][::-1]; p = np.vstack([up, lo[1:]]); c, s = np.cos(pitch), np.sin(pitch); q = np.c_[-(p[:, 0] - .3) * c, p[:, 1] + (p[:, 0] - .3) * s] * chord
    fn = lambda u, v: np.c_[(v - .5) * span, at[1] + np.interp(u, np.linspace(0, 1, len(q)), q[:, 1]) - droop * (2 * np.abs(v - .5)) ** 2, at[2] + np.interp(u, np.linspace(0, 1, len(q)), q[:, 0]) - sweep * (2 * np.abs(v - .5)) ** 2]
    i = np.arange(len(q)); U, W = np.meshgrid(i / (len(q) - 1), np.linspace(0, 1, 17), indexing="ij"); V = fn(U.ravel(), W.ravel()); tn = unit(np.gradient(q, axis=0)); nr = np.c_[tn[:, 1], -tn[:, 0]]; ctr = q.mean(0); sg = np.sign(((q - ctr) * nr).sum()); N = np.repeat(np.c_[np.zeros(len(q)), nr[:, 1] * sg, nr[:, 0] * sg], 17, 0); j = (np.arange(len(q) - 1)[:, None] * 17 + np.arange(16)).ravel()
    C.add(facing(Mesh(V, np.vstack([np.c_[j, j + 1, j + 18], np.c_[j, j + 18, j + 17]]), N)), paint); e = q[len(t) - 1]
    if gurney: C.add(mesh_box((0, at[1] + e[1] + gurney / 2, at[2] + e[0]), (span / 2, gurney / 2 + .002, .0012)), paint)
    return lambda f: (at[2] + np.interp(f, t, q[:len(t), 0]), at[1] + np.interp(f, t, q[:len(t), 1])) # z, y of the upper side at a share of the chord
def mesh_box(c, h): x, y, z = h; return board([[-x, -y], [x, -y], [x, y], [-x, y]], "z", -z, z, min(x, y, z) * .5, at=c)
