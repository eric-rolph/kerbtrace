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
def rim(r=.216, w=.190, spokes=10, pair=.16, dish=.030, hub=.060, nuts=4, pcd=.050, tris=2200, centre=False, seg=64, slim=.0085):
    """Forged wheel round the x axis, its face to +x, the middle of its width at 0. tris: for one pair of spokes."""
    lip = r + .013; h = w / 2; face = h - dish
    barrel = spun([[lip, h], [lip - .007, h + .001], [r - .006, h - .008], [r - .013, h - .030], [r - .026, h - .060], [r - .030, -h + .050], [r - .012, -h + .018], [r - .004, -h + .010], [lip - .005, -h], [lip, -h], [lip, -h + .005], [r + .001, -h + .016], [r - .008, -h + .022], [r - .025, -h + .052], [r - .021, h - .064], [r - .006, h - .034], [r + .002, h - .018], [lip, h - .007]], seg, .0016)
    n = spokes // 2 if pair else spokes; w0 = 2 * np.pi / n; line = spline([[.03, face - .010], [.10, face - .013], [.16, face - .006], [r - .008, h - .020]])
    bore = turned([[.0, face - .050], [hub, face - .050], [hub, face - .010], [hub - .008, face - .002], [.0, face - .001]], "x")
    def arm(P):
        rr = np.hypot(P[:, 1], P[:, 2]); a = np.arctan2(P[:, 2], P[:, 1]); a = a - w0 * np.round(a / w0); cen = pair * np.clip((rr - .030) / (r - .030), .25, 1) ** .6 if pair else 0; o = (np.abs(a) - cen if pair else a) * rr
        wd = slim + .0035 * step(.11, .05, rr) + .0070 * step(r - .050, r - .010, rr); mid = line(rr) - .015; dp = .015 + .004 * step(.12, .05, rr); u, v = np.abs(o) - wd * (1 - .22 * np.clip((P[:, 0] - mid) / dp, -1, 1)) + .0028, np.abs(P[:, 0] - mid) - dp + .0028
        return np.hypot(np.maximum(u, 0), np.maximum(v, 0)) + np.minimum(np.maximum(u, v), 0) - .0028
    holes = [] if centre else [rod((face - .010, pcd * np.cos(a), pcd * np.sin(a)), (face + .03, pcd * np.cos(a), pcd * np.sin(a)), .0125) for a in np.arange(nuts) * 2 * np.pi / nuts + .3]
    rr_ = lambda P: np.hypot(P[:, 1], P[:, 2]); wheel_ = lambda P: np.maximum(smin(arm(P), bore(P), .010), rr_(P) - r + .004); f = wheel_ if centre else less(wheel_, *holes, k=.002)
    out = lambda P: np.maximum(arm(P), np.maximum(rr_(P) - r + .010, .0)) # beyond the hub every pair is alike
    A = mesh(lambda P: np.maximum(f(P), np.maximum(rr_(P) - r + .003, .066 - rr_(P))), (face - .07, .06, -r * .75), (h + .012, r, r * .75), .0016, None, 1.4); A, _ = cut(A, lambda P: w0 / 2 - np.abs(np.arctan2(P[:, 2], P[:, 1]))); A, _ = cut(A, lambda P: rr_(P) - .0685); A, _ = cut(A, lambda P: r - .0055 - rr_(P)); V, F = _less(A.V, A.F, tris, edge=3.0); A = Mesh(V, F, unit(grad(f, V)))
    B = mesh(f, (face - .07, -.075, -.075), (h, .075, .075), .0021, None, 1.4); B, _ = cut(B, lambda P: .0686 - rr_(P)); V, F = _less(B.V, B.F, 3600); B = Mesh(V, F, unit(grad(f, V)))
    m = barrel + B
    for k in range(n): m = m + A.turn(rot(rx=w0 * k))
    small = None
    if centre: small = mesh(join(turned([[0, face - .03], [.034, face - .03], [.034, face + .010], [.026, face + .024], [.014, face + .024], [.012, face + .012], [0, face + .012]], "x"), *[box((face + .004, .036 * np.cos(a), .036 * np.sin(a)), (.012, .005, .005), .002, rot(rx=a)) for a in np.arange(6) * np.pi / 3], k=.002), (face - .04, -.05, -.05), (face + .03, .05, .05), .0022, 1500)
    else:
        for a in np.arange(nuts) * 2 * np.pi / nuts + .3: q = mesh(less(join(rod((face - .014, 0, 0), (face + .012, 0, 0), .0085, .002), rod((face - .014, 0, 0), (face - .006, 0, 0), .011, .002)), rod((face + .004, 0, 0), (face + .03, 0, 0), .0045, .001)), (face - .02, -.013, -.013), (face + .015, .013, .013), .0016, 220).shift((0, pcd * np.cos(a), pcd * np.sin(a))); small = q if small is None else small + q
        small = small + mesh(turned([[0, face - .012], [.023, face - .012], [.023, face - .003], [.018, face + .003], [0, face + .004]], "x"), (face - .02, -.03, -.03), (face + .01, .03, .03), .002, 400)
    valve = tube(np.array([[h - .050, r - .014, 0], [h - .022, r - .030, 0]]), .0035, 8)
    return m, small, valve
def brake(R=.140, t=.026, tris=2600, pistons=2, back=-.045):
    """Vented disc with slots and its bell, and the calliper, for a wheel on +x; the calliper sits behind the axle."""
    vane = lambda P: np.abs(np.sin(np.arctan2(P[:, 2], P[:, 1]) * 20 + 9 * np.hypot(P[:, 1], P[:, 2]))) * .010 - .0035; rr = lambda P: np.hypot(P[:, 1], P[:, 2])
    disc = turned([[R * .60, back - t / 2], [R, back - t / 2], [R, back + t / 2], [R * .60, back + t / 2]], "x"); inner = lambda P: np.maximum(np.abs(P[:, 0] - back) - .005, -vane(P)); slots = lambda P: np.maximum(np.abs(np.sin(np.arctan2(P[:, 2], P[:, 1]) * 4 + 14 * rr(P))) * rr(P) / 4 - .0016, np.maximum(np.abs(np.abs(P[:, 0] - back) - t / 2) - .0012, np.abs(rr(P) - R * .80) - R * .155))
    d = mesh(less(disc, inner, slots), (back - t, -R - .01, -R - .01), (back + t, R + .01, R + .01), .0028, tris)
    bell = mesh(turned([[.030, back - .010], [R * .62, back - .010], [R * .62, back - .002], [R * .52, back + .006], [R * .50, back + .040], [R * .44, back + .046], [.030, back + .046]], "x"), (back - .02, -R * .7, -R * .7), (back + .06, R * .7, R * .7), .003, 1000)
    def body(P): r = rr(P); a = np.arctan2(P[:, 1], -P[:, 2]); q = np.maximum(np.maximum(np.abs(r - R * .86) - R * .235, np.abs(a) * r - R * .62), np.abs(P[:, 0] - back) - t / 2 - .030); return q + .004
    gap = lambda P: np.maximum(np.maximum(np.abs(P[:, 0] - back) - t / 2 - .010, rr(P) - R - .006), -1); win = box((back, 0, -R * .90), (t / 2 + .012, R * .22, .06), .004)
    cups = [rod((back + s * (t / 2 + .004), R * .84 * np.sin(a), -R * .84 * np.cos(a)), (back + s * (t / 2 + .036), R * .84 * np.sin(a), -R * .84 * np.cos(a)), .020, .004) for s in (1, -1) for a in ((-.30, .30) if pistons > 1 else (0,))]
    c = mesh(less(join(lambda P: body(P) - .004, *cups, k=.006), gap, win, k=.003), (back - .07, -R, -R * 1.2), (back + .07, R, -R * .45), .003, 2200)
    return d, bell, c

def bar(C, pts, r=.0190, paint="cage", n=16, lr=False, soft=.05, pad=None):
    """One tube of the cage: straight runs with bends of radius soft. pad: (from, to) share of its length that wears foam."""
    p = np.array(pts, float); p = p[np.r_[True, np.linalg.norm(np.diff(p, axis=0), axis=1) > .012]]; out = [p[0]]
    for a, b, c in zip(p[:-2], p[1:-1], p[2:]):
        u, v = unit(a - b), unit(c - b); h = np.arccos(np.clip(u @ v, -1, 1)) / 2; d = min(soft * 2 / np.tan(h), .48 * min(np.linalg.norm(a - b), np.linalg.norm(c - b)))
        if np.pi - 2 * h < .06: out.append(b); continue
        out += [(1 - t) ** 2 * (b + u * d) + 2 * t * (1 - t) * b + t * t * (b + v * d) for t in np.linspace(0, 1, 9)]
    q = np.array(out + [p[-1]]); C.add(tube(q, r, n), paint, lr=lr)
    if pad: s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; t = np.linspace(pad[0], pad[1], 24) * s[-1]; C.add(tube(np.array([np.interp(t, s, q[:, k]) for k in range(3)]).T, r + .012, n), "foam", lr=lr)
def foot(C, at, normal=(0, 1, 0), size=.055, lr=True):
    n = unit(np.array(normal, float)); R = np.c_[unit(np.cross(n, [0, .1, 1])), n, unit(np.cross(unit(np.cross(n, [0, .1, 1])), n))]; C.add(mesh(box((0, 0, 0), (size, .003, size), .003), (-.08, -.01, -.08), (.08, .01, .08), .006, 60).turn(R, at), "cage", lr=lr, small=True)

def seat(C, x, y, z, back=.32, tris=9000, harness=None):
    """Containment seat: a carbon shell that holds hips, ribs, shoulders and helmet, its pads, six belts. (x, y, z): the lowest point of the cushion."""
    R = rot(rx=-back); up = lambda P: (P - np.array([x, y, z])) # cushion frame: z ahead, y up; the back leans
    axis = way([[.44, .145], [.28, .060], [.08, .0], [-.06, .030], [-.14, .16], [-.200, .36], [-.245, .56], [-.262, .74], [-.255, .87]], 300); ta = Track(axis); L = ta.L; nrm = np.c_[-np.gradient(axis[:, 1]), np.gradient(axis[:, 0])]; nrm = -unit(nrm)
    half = spline([[0, .205], [.18, .215], [.34, .205], [.50, .200], [.64, .228], [.74, .225], [.80, .150], [.88, .135], [1, .125]]); wing = spline([[0, .060], [.10, .095], [.25, .125], [.38, .115], [.52, .105], [.66, .150], [.735, .150], [.79, .060], [.84, .165], [.93, .185], [1, .165]])
    def local(P): q = up(P); _, v, t, s = ta(q[:, [2, 1]]); n = np.c_[t[:, 1], -t[:, 0]]; o = (v * n).sum(1); e = np.abs((v * t).sum(1)); return np.sqrt(q[:, 0] ** 2 + 1e-8), o, s, e # across, towards the driver, along, beyond the ends
    def shell(P): a, o, s, e = local(P); w, g = half(s), wing(s); wall = smax(np.abs(a - w - .10 * np.clip(o, 0, None) * .5) - .0075, np.maximum(o - g, -o - .0075), .006); base = smax(np.abs(o) - .0075, a - w - .0075, .006); d = smin(wall, base, .040); return np.maximum(d, e - .002)
    def pads(P):
        a, o, s, e = local(P); w = half(s) - .016; seg = np.minimum.reduce([np.abs(s - c) * L for c in (.06, .29, .405, .60, .775, .985)]); th = .030 + .006 * np.cos(s * 60) * 0; puff = np.sqrt(np.clip(seg / .03, 0, 1)) * .010 + np.sqrt(np.clip((w - a) / .03, 0, 1)) * .008 - .018
        mid = smax(np.abs(o - .016) - th / 2 - puff, a - w * .80, .016); cheek = smax(np.abs(a - w * .99 - .05 * np.clip(o, 0, None)) - .017 - puff * .5, np.maximum(np.abs(o - wing(s) * .5) - wing(s) * .46, -1), .014); return np.maximum(np.maximum(np.minimum(mid, cheek), .006 - seg), e - .001)
    lo, hi = (x - .36, y - .05, z - .42), (x + .36, y + .98, z + .50); C.add(mesh(shell, lo, hi, .0050, tris, 2.2), "seat"); C.add(mesh(pads, lo, hi, .0050, tris, 2.2), "pad")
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
    cup = box((x, y, z - .035), (a * .87, b * .83, .010), .012); arm = capsule((x - a * .45, y - b * .55, z + .006), stalk, .015, .020)
    C.add(mesh(less(join(pod, arm, k=.022), cup, k=.003), (min(stalk[0], x - a) - .03, min(stalk[1], y - b) - .03, z - .05), (x + a + .01, y + b + .01, max(z + c, stalk[2]) + .03), .005, 2600), paint, lr=True); g = sheet(lambda u, v: np.c_[x + (u - .5) * a * 1.76, y + (v - .5) * b * 1.64, z - .0262 - 0 * u], 1, 1); C.add(g if g.N[0, 2] < 0 else g.flip(), "mirror", lr=True, see=False)
def bottle(C, at, r=.062, L=.36, axis=(1, 0, 0)):
    d = unit(np.array(axis, float)); R = np.c_[unit(np.cross([0, 1, 0], d)), [0, 1, 0], d]; C.add(mesh(join(rod((0, 0, -L / 2), (0, 0, L / 2), r, r * .55), rod((0, 0, L / 2 - .01), (0, 0, L / 2 + .035), .018, .003)), (-r - .01, -r - .01, -L / 2 - .01), (r + .01, r + .01, L / 2 + .05), .006, 900).turn(R, at), "bottle")
    for s in (-.3, .3): C.add(tube(np.array([np.array(at) + R @ np.array([np.cos(w) * (r + .002), np.sin(w) * (r + .002), s * L]) for w in np.linspace(0, 2 * np.pi, 25)[:-1]]), .0015, 4, closed=True, r2=.009), "steel", small=True)
def net(C, corners, nu, nv, w=.019, paint="net", sag=.0):
    """Webbing between four corners: a, b along the top from the front to the back, c, d below b and a."""
    a, b, c, d = [np.array(q, float) for q in corners]; at = lambda u, v: (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
    for p, e in ((a, b), (d, c)): o = (e - p) / np.linalg.norm(e - p) * .035; C.add(tube(np.array([p - o, e + o]), .0055, 10), "steel")
    C.add(mesh(box(tuple(a + [0, -.02, 0]), (.008, .020, .024), .004), tuple(a - .05), tuple(a + .05), .004, 160), "buckle", small=True)
    for k in range(nu): u = k / (nu - 1); C.add(ribbon(np.array([at(u, t) for t in np.linspace(0, 1, 7)]), w, .002, across=unit(b - a)), paint)
    for k in range(nv): v = k / (nv - 1); C.add(ribbon(np.array([at(t, v) + np.array([np.sign(a[0]) * .002, 0, 0]) for t in np.linspace(0, 1, 7)]), w * (1.3 if k in (0, nv - 1) else 1), .002, across=(0, 1, 0)), paint)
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
