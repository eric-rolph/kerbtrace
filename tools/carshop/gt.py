"""The cars of the GT class: one way of building, seven shapes of our own (docs/CLASSES.md). Sizes within the public rules of the class.
   python gt.py <name> <file.bin> [quality]"""
import sys, time
from shop import *
from parts import *
from gt_kit import kit, wing_kit

WRF, WRR = .340, .355 # 300/680 and 310/710 on 18 inch wheels
class Shape:
    """What tells one car from another. Curves are lists of points; z runs from the nose (+) to the tail (-), y from the road."""
    def __init__(s, **k): s.__dict__.update(k)

BASE = dict(wb=2.70, track=(1.650, 1.645), nose=1.02, tail=-1.02, # overhangs beyond the axles
    sideY=[[.05, -.030], [.14, -.010], [.30, .0], [.50, .002], [.64, -.006], [.76, -.030], [.88, -.075], [1.0, -.15]], hollow=.030, crease=(.66, .010, .045), door=(.45, -.55), crown=.050, hoodK=.030,
    flare=(.030, .035), arch=(.375, .392), shoulder=.16, corner=(.16, .14), joint=.05, cabX=.37, spokes=dict(spokes=10, pair=.16), exhaust="rear", wing=dict(span=1.86, y=1.16, back=.12, chord=.30), duct=True, louvres=4, vents=(), deck=None, scoop=None)

def profile(S):
    """The functions of a shape."""
    A, B = S.wb / 2, -S.wb / 2; S.A, S.B, S.F, S.R = A, B, A + S.nose, B + S.tail; top = spline(S.top); roof = spline(S.roof); W = spline(S.half); sy = spline(S.sideY); fz = spline(S.frontZ); rz = spline(S.rearZ); rid = table(S.ridge); rx = table(S.ridgeX); cw = spline(S.cab); cy, cd, cs = S.crease
    def lower(P):
        x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; rf, rr = np.hypot(z - A, y - WRF), np.hypot(z - B, y - WRR); w = W(z) + sy(y)
        w = w + S.flare[0] * np.exp(-((z - A) / .47) ** 6) * step(.10, .30, y) + S.flare[1] * np.exp(-((z - B) / .50) ** 6) * step(.10, .30, y) + .008 * bump(rf, S.arch[0] + .02, .035) + .008 * bump(rr, S.arch[1] + .02, .035)
        w = w - S.hollow * bump(y, .40, .12) * step(B + .52, B + .85, z) * (1 - step(A - .85, A - .48, z)) + cd * bump(y, cy + .04 * bump(z, B, .6), cs) * step(S.R + .1, S.R + .6, z) * (1 - step(A - .1, A + .5, z))
        u = x / .9; T = top(z) - S.crown * u * u - .020 * u ** 6 + rid(z) * np.exp(-((x - rx(z)) / np.where(x < rx(z), .165, .13)) ** 2) + S.hoodK * .5 * (bump(x, .30, .11) - bump(x, 0, .16)) * step(A - .75, A - .35, z) * (1 - step(A + .30, A + .62, z))
        Fz = S.F + fz(y) - S.sweep[0] * (x / .8) ** S.sweep[1]; Rz = S.R + rz(y) + S.sweepR[0] * (x / .8) ** S.sweepR[1]
        d = smax(x - w, (z - Fz) * .92, S.corner[0]); d = smax(d, (Rz - z) * .95, S.corner[1]); k = S.shoulder - (S.shoulder - S.lip) * step(S.R + .28, S.R + .10, z); d = smax(d, y - T, k); return smax(d, .075 - y, .03)
    def cabin(P):
        x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; h = np.maximum(y - .90, 0); w = cw(z) - S.tumble * h - .10 * np.maximum(y - .98, 0) ** 1.5; t = roof(z) - .045 * (x / .6) ** 2 - 2 * np.maximum(z - S.roof[-1][0], 0) - 2 * np.maximum(S.roof[0][0] - z, 0); return np.maximum(smax((x - w) * .92, (y - t) * S.slope, .15), .55 - y)
    S.lower, S.cabin = lower, cabin
    S.body = lambda P: smin(lower(P), cabin(P), S.joint); return S

def cutouts(S):
    """Openings by name: (view, outline, where it counts)."""
    s = {}
    for k, (view, poly, r, ok) in S.holes.items(): s[k] = (view, rounded(poly, r), ok)
    return s
def look(view, P):
    if view == "front": return P[:, :2]
    if view == "side": return P[:, [2, 1]]
    if view == "top": return np.c_[np.abs(P[:, 0]), P[:, 2]]
    if view == "half": return np.c_[np.abs(P[:, 0]), P[:, 1]]
    a = view; c, q = np.cos(abs(a)), np.sin(abs(a)); return np.c_[np.abs(P[:, 0]) * c - np.sign(a) * P[:, 2] * q, P[:, 1]] # turned to the front (+) or to the tail (-)

def skin(S, q):
    body = S.body; t0 = time.time(); m = mesh(body, (-.01, .03, S.R - .12), (1.06, 1.34, S.F + .08), .0155 if q > .5 else .022); m, _ = cut(m, lambda P: P[:, 0] + 1e-5); m.V[np.abs(m.V[:, 0]) < 3e-5, 0] = 0; m = m + m.mirror(); print("skin", len(m), round(time.time() - t0, 1)); g = {}
    A, B = S.A, S.B; wf = lambda P: np.where(np.abs(P[:, 0]) > .5, np.minimum(np.hypot(P[:, 2] - A, P[:, 1] - WRF) - S.arch[0], np.hypot(P[:, 2] - B, P[:, 1] - WRR) - S.arch[1]), .2); m, _ = cut(m, wf, body); m, _ = cut(m, lambda P: P[:, 1] - .090 - .200 * step(B - .50, B - .74, P[:, 2]), body)
    for k, (view, poly, ok) in cutouts(S).items(): h = inside(poly); m, g[k] = cut(m, lambda P: np.where(ok(P), h(look(view, P)), .2), body)
    ra = lambda uv, view: _march(body, (np.array([uv[0] * np.cos(abs(view)), uv[1], -np.sign(view) * uv[0] * np.sin(abs(view))]) + np.array([np.sin(abs(view)), 0, np.sign(view) * np.cos(abs(view))]) * 3.2)[None], np.array([np.sin(abs(view)), 0, np.sign(view) * np.cos(abs(view))]))[0]
    lv, lp = S.lamp[0], np.array(S.lamp[1]); o_, i_ = lp[lp[:, 0].argmax()], lp[lp[:, 0].argmin()]; g_ = next(iter(S.front.values()))[0]; g_ = np.array(max(g_, key=lambda q: q[1] + .3 * q[0])); tl = np.array(S.tailL[1]); yb = tl[:, 1].min() - .020
    more = [[ra(o_ - [.004, .004], lv), [.90, .612, A + .44], [.985, .565, A + .300]], [[g_[0] - .002, g_[1] - .002, S.F], (np.array([g_[0], g_[1], S.F - .05]) + ra(i_ + [.006, .004], lv)) / 2, ra(i_ + [.006, .002], lv)], [[-.01, yb, S.R], [.35, yb, S.R + .02], [.70, yb - .004, S.R + .10], [.90, yb - .02, S.R + .24], [.985, yb - .05, B - S.arch[1] * .80]]]
    lines = [drawn(body, l) for l in S.seams + more]; m = slit(m, body, lines + [l[::-1] * np.array([-1, 1, 1.0]) for l in lines], .0052); print("cut", len(m), round(time.time() - t0, 1)); return m, g, wf

def back(m, d, v): return m.shift(np.array(v, float) * d)
def build(S, q=1.0):
    profile(S); S.features(S); C = Car(); body = S.body; m, g, wf = skin(S, q); m = thin(m, body, int(72000 * q), 2.0); isarch = lambda P: (np.abs(wf(P)) < .004) & (P[:, 1] > .11); C0 = Car(); C0.add(m, "body")
    C0.add(flange(m, r=.004, deep=.035, want=isarch, along=lambda P: np.c_[-np.sign(P[:, 0]), 0 * P[:, 0], 0 * P[:, 0]]), "body"); C0.add(flange(m, r=.0016, deep=.018, turns=2, want=lambda P: ~isarch(P)), "gapEdge")
    for a, p, *_ in C0.parts: # zones of paint
        rest = a
        for name, fn in S.livery(S): hit, rest = cut(rest, fn); C.add(hit, name)
        C.add(rest, "body")
    lining(C, S, m); openings(C, S, g, q); cowl(C, S); lights(C, S, g, q); aero(C, S, q); wheels(C, S, q); small(C, S, q)
    try: from gt_in import cockpit
    except ImportError: cockpit = None
    if cockpit: cockpit(C, S, g, q)
    return C

def openings(C, S, g, q):
    f = S.body
    for k, (kind, d, v) in S.fill.items():
        if k not in g or not len(g[k]): continue
        whole = thin(g[k], f, int(1400 * q) + 200)
        for p, v in [(whole, v)] if not v[0] else [(cut(whole, lambda P: P[:, 0] * s)[0], (-s, 0, 0)) for s in (1, -1)]:
            if kind == "mesh": hexes(C, S, k, d, v); C.add(back(p, d + .07, v), "dark"); C.add(flange(p, r=.0005, deep=d + .075, along=v).flip(), "trim", see=False)
            elif kind == "duct": C.add(back(p, d, v), "dark"); C.add(flange(p, r=.0005, deep=d, along=v).flip(), "carbon", see=False)
            elif kind == "glass": # a dark border printed on every pane, on the screen also the band against the sun
                view, poly, _ = cutouts(S)[k]; ins = inside(poly); wd = .026 if k in ("screen", "back") else .016; clear = lambda P: np.minimum(-ins(look(view, P)) - wd, (P[:, 2] - S.glassZ[0] - .150 + .05 * (P[:, 0] / .55) ** 2) if k == "screen" else 9.0); a, b = cut(p, clear); C.add(a, "glass", see=False); C.add(b, "band", see=False); C.add(flange(p, r=.0005, deep=.020).flip(), "seal", see=False)
            elif kind == "louvre": C.add(back(p, d, v), "dark"); C.add(flange(p, r=.0005, deep=d, along=v).flip(), "trim", see=False); blades(C, p, v, S, k)
def lining(C, S, m):
    """Roof, pillars and window frames from within: the same panels again, a finger's breadth further in, looking inwards."""
    zb = S.glassZ[1] - .10; a, _ = cut(m, lambda P: P[:, 1] - .84); a, _ = cut(a, lambda P: P[:, 2] - zb); a, _ = cut(a, lambda P: S.cowl[0] + .05 - P[:, 2]); a, _ = cut(a, lambda P: .86 - np.abs(P[:, 0]))
    C.add(Mesh(a.V - a.N * .014, a.F[:, ::-1], -a.N), "lining", see=False)
def cowl(C, S):
    """What lies under the lower edge of the screen: without it one looks out beneath the bonnet."""
    zc, yc = S.cowl; view, poly, _ = cutouts(S)["screen"]; ins = inside(poly); f = lambda P: np.maximum(np.maximum(np.abs(S.body(P) + .020) - .005, -(ins(look(view, P)) - .002)), np.maximum(np.abs(P[:, 2] - zc + .08) - .30, .72 - P[:, 1]))
    C.add(mesh(lambda P: f(P) - .001, (-.86, .70, zc - .40), (.86, 1.12, zc + .24), .0075, 2600), "trim")
def blades(C, p, v, S, k):
    """Slats across an opening, lying back like scales."""
    view, poly, _ = cutouts(S)[k]; ins = inside(poly); lo, hi = p.V.min(0), p.V.max(0); n = max(2, int((hi[2] - lo[2]) / .045))
    for sg in ((1, -1) if lo[0] < -.02 and np.abs(p.V[:, 0]).min() > .03 else (0,)):
        V = p.V if sg == 0 else p.V[p.V[:, 0] * sg > 0]; l, h = V.min(0), V.max(0)
        for k in range(n):
            z = l[2] + (k + .6) * (h[2] - l[2]) / n; row = V[np.abs(V[:, 2] - z) < .022]
            if len(row) < 3: continue
            x = np.linspace(row[:, 0].min() + .003, row[:, 0].max() - .003, 9); t = cKDTree(V[:, [0, 2]]); _, i = t.query(np.c_[x, np.full(9, z)], k=3); y = V[i, 1].mean(1); a = np.c_[x, y - .008, np.full(9, z + .018)]; b = np.c_[x, y - .030, np.full(9, z - .022)]
            for E in (a, b):
                for _ in range(12): out = ins(look(view, E)) > -.005; E[out, 2] += (z - E[out, 2]) * .25; E[out, 0] += (x.mean() - E[out, 0]) * .03; W = np.vstack([a, b]); j = np.arange(8); F = np.vstack([np.c_[j, j + 1, j + 10], np.c_[j, j + 10, j + 9]]); nn = unit(np.cross(a[1] - a[0], b[0] - a[0])); nn = nn if nn[1] > 0 else -nn; M = facing(Mesh(W, F, np.tile(nn, (18, 1)))); C.add(M, "carbon"); C.add(M.flip().shift((0, -.0015, 0)), "carbon", see=False)
def hexes(C, S, k, d, v, a=.0125):
    """Honeycomb that follows the skin d behind it, drawn in the view of the opening."""
    view, poly, _ = cutouts(S)[k]; ins = inside(poly); lo, hi = poly.min(0), poly.max(0); w = np.arange(6) * np.pi / 3 + np.pi / 6; ring = np.c_[np.cos(w), np.sin(w)]; n, mm = int((hi[0] - lo[0]) / (a * 3 ** .5)) + 3, int((hi[1] - lo[1]) / (a * 1.5)) + 3
    c = np.array([(lo[0] + (i + (j % 2) * .5) * a * 3 ** .5, lo[1] + j * a * 1.5) for i in range(-1, n) for j in range(-1, mm)]); c = c[ins(c) < a * .15]; v = np.array(v, float)
    if view == "half" and v[2] > 0 or view == "front" and v[2] > 0 or not isinstance(view, str) and view < 0:
        for x, y, z_, ax, r in S.exhausts:
            if ax == "z": c = c[np.hypot(*(c - look(view, np.array([[x, y, z_]]))[0]).T) > r + a * 1.2]
    def hit(uv, more, s): # where the view's ray meets the skin
        if view in ("front", "half"): P = np.c_[uv[:, 0], uv[:, 1], np.full(len(uv), S.F + .05 if v[2] < 0 else S.R - .05)]; r = np.array([0, 0, 1.0 if v[2] < 0 else -1.0])
        elif view == "top": P = np.c_[uv[:, 0], np.full(len(uv), 1.3), uv[:, 1]]; r = np.array([0, 1.0, 0])
        else: al = abs(view); sg = np.sign(view); r = np.array([np.sin(al), 0, sg * np.cos(al)]); P = np.c_[uv[:, 0] * np.cos(al), uv[:, 1], -sg * uv[:, 0] * np.sin(al)] + r * 3.2
        for _ in range(26): P = P - r * np.clip(S.body(P) * .9, -.05, .25)[:, None]
        P = P + v * np.array([1, 1, 1]) * more; return P
    al = [(1,)] if view == "front" else [(1,), (-1,)]; O, I = (c[:, None] + ring * a).reshape(-1, 2), (c[:, None] + ring * (a - .0016)).reshape(-1, 2); A, B, D = hit(O, d, 1), hit(I, d, 1), hit(I, d + .012, 1); m = len(c); j = np.arange(6); j2 = (j + 1) % 6; base = (np.arange(m) * 6)[:, None]; n0 = 6 * m; nv = -v
    V = np.vstack([A, B, B, D]); cen = np.repeat(B.reshape(m, 6, 3).mean(1), 6, 0); inn = unit(cen - B); N = np.vstack([np.tile(nv, (2 * n0, 1)), inn, inn]); t = lambda a_, b_, c_: np.stack([(base + a_).ravel(), (base + b_).ravel(), (base + c_).ravel()], 1)
    F = np.vstack([t(j, j2, j2 + n0), t(j, j2 + n0, j + n0), t(j + 2 * n0, j2 + 2 * n0, j2 + 3 * n0), t(j + 2 * n0, j2 + 3 * n0, j + 3 * n0)]); M = facing(Mesh(V, F, N)); C.add(M, "grille", see=False)
    if view != "front": C.add(M.mirror(), "grille", see=False)

def lights(C, S, g, q):
    f = S.body
    for name, view, deep, head in (("lamp", S.holes["lamp"][0], getattr(S, "lampDeep", .075), True), ("tail", S.holes["tail"][0], .050, False)):
        L = thin(g[name], f, 900); C.add(L, "lens" if head else "lensRed", see=False); a = abs(view); d0 = np.array([np.sin(a), -.10 if head else 0, np.cos(a) if view > 0 else -np.cos(a)]); d0 /= np.linalg.norm(d0)
        if head and getattr(S, "lampNormal", 0): h_ = L.N[L.V[:, 0] > 0].mean(0); d0 = unit(d0 + S.lampNormal * unit(h_)) # a lamp that lies on the bonnet is sunk straight into it
        for s in (1, -1):
            l, _ = cut(L, lambda P: P[:, 0] * s); d = d0 * [s, 1, 1]; C.add(l.shift(-d * deep), "lampIn" if head else "tailIn", see=False); C.add(flange(l, r=.0005, deep=deep + .003, along=-d).flip(), "lampIn" if head else "tailIn", see=False); x = unit(np.cross([0, 1, 0], d)); R = np.c_[x, unit(np.cross(d, x)), d]
            def at(u, v, back_): c, n_ = np.cos(a), np.sin(a); sg = np.sign(view); o = np.array([u * c * s, v, -sg * u * n_]); r = np.array([s * n_, 0, sg * c]); P = (o + r * 3.2)[None]; \
                P = _march(f, P, r); return P[0] - d * back_
            if head:
                for u, v, r in S.bulbs: bowl(C, r, R, at(u, v, .024))
                # the light of the day runs along the lower edge of the lamp and up its outer end, a finger's breadth inside
                ins_ = inside(cutouts(S)[name][1]); E = way(np.array(cutouts(S)[name][1]), 260, True); W_ = E.copy()
                for _ in range(14): h_ = 1e-4; G_ = np.c_[ins_(W_ + [h_, 0]) - ins_(W_ - [h_, 0]), ins_(W_ + [0, h_]) - ins_(W_ - [0, h_])] / (2 * h_); W_ = W_ - unit(G_) * (ins_(W_) + .0125)[:, None]
                T_ = np.roll(W_, -2, 0) - np.roll(W_, 2, 0); up_ = (E - W_)[:, 1]; keep = (up_ < -.0040) | ((E - W_)[:, 0] > .0070); keep &= np.linalg.norm(T_, axis=1) > 1e-5; n_ = len(keep); run = max(((k, next((m for m in range(n_) if not keep[(k + m) % n_]), n_)) for k in range(n_) if keep[k] and not keep[k - 1]), key=lambda r: r[1]); L_ = W_[(run[0] + np.arange(run[1])) % n_]; L_ = L_[np.r_[True, np.linalg.norm(np.diff(L_, axis=0), axis=1) > .0015]]; L_ = way(L_[::3], 44)
                C.add(tube(np.array([at(u, v, .018) for u, v in L_]), .0036, 8), "drl", see=False)
            else:
                for l_ in S.bars: C.add(tube(np.array([at(u, v, .014) for u, v in way(l_, 30)]), .0052, 8), "tailBar", see=False)
def _march(f, P, r):
    for _ in range(60): P = P - r * np.clip(f(P), -.1, .1)[:, None] * .9
    return P

def nose_line(S, y, x): fz = spline(S.frontZ); return S.F + fz(y) - S.sweep[0] * (np.abs(x) / .8) ** S.sweep[1]
def aero(C, S, q):
    A, B, F, R, f = S.A, S.B, S.F, S.R, S.body
    # splitter with its fences, dive planes, flat floor, skirts, diffuser
    k = np.linspace(-1, 1, 45); xs = .960 * np.sign(k) * np.abs(k) ** .9; zs = nose_line(S, .14, xs) + .085 - .03 * np.abs(k) ** 3; edge = np.r_[np.c_[xs, zs], [[.985, zs[-1] - .10], [.975, A + .40], [-.975, A + .40], [-.985, zs[-1] - .10]]]; C.add(board(edge, "y", .060, .074, .005), "carbon")
    for s in (1, -1): C.add(board(rounded([[zs[-1] + .05, .072], [zs[-1] - .22, .072], [zs[-1] - .22, .150], [zs[-1] - .06, .150]], .012, 5)[:, ::-1], "x", s * .975 - .0025, s * .975 + .0025, .001), "carbon")
    k_ = np.linspace(-.86, .86, 41); z_ = nose_line(S, .14, k_) - .030; top_ = np.array([k_, np.full(41, .175), z_ - .004]).T; low_ = np.array([k_, np.full(41, .070), z_]).T; i_ = np.arange(40); C.add(facing(Mesh(np.vstack([top_, low_]), np.vstack([np.c_[i_, i_ + 1, i_ + 42], np.c_[i_, i_ + 42, i_ + 41]]), np.tile([0, 0, 1.0], (82, 1)))), "under")
    for s in (1, -1):
        for x_ in (.30, .62):
            zs_ = float(nose_line(S, .14, np.array([x_]))[0]); b_ = np.array([s * x_, .076, zs_ + .050]); P = np.array([[s * x_, .235, zs_ + .30]])
            for _ in range(70): P[:, 2] -= np.clip(f(P), -.05, .05) * .8
            C.add(tube(np.array([b_, P[0] - [0, 0, .006]]), .0042, 10), "steel", small=True); C.add(mesh_box(tuple(b_ + [0, .002, 0]), (.010, .006, .013)), "anodBlack", small=True); C.add(tube(np.array([P[0] - [0, 0, .004], P[0] + [0, 0, .006]]), .0095, 12), "anodBlack", small=True)
    for (y0, y1, l, w) in S.planes:
        z = np.linspace(0, 1, 15); y = y0 + (y1 - y0) * z ** 1.3; zz = F - .17 - l * z; P = np.c_[np.full(15, 1.3), y, zz]
        for _ in range(70): P[:, 0] -= np.clip(f(P), -.05, .05) * .8
        fin(C, P, np.c_[np.full(15, 1.0), np.full(15, .10), np.zeros(15)] * (.014 + w * step(0, .80, z))[:, None], t=.005)
        O_ = np.c_[np.full(15, 1.0), np.full(15, .10), np.zeros(15)] * (.014 + w * step(0, .80, z))[:, None]; fin(C, P + O_ * .985, np.tile([0, .019, 0], (15, 1)), t=.004)
    edge_ = lambda P: f(np.c_[P[:, 0], np.full(len(P), .13), P[:, 2]]) + .018; rw = lambda P: np.where(np.abs(P[:, 0]) > .50, np.minimum(np.abs(P[:, 2] - A) - .395, np.abs(P[:, 2] - B) - .41), .3)
    C.add(mesh(lambda P: np.maximum(np.maximum(edge_(P), np.abs(P[:, 1] - .064) - .004), np.maximum(-rw(P), B - .30 - P[:, 2])), (-1.05, .05, B - .34), (1.05, .11, F), .012, 2600), "under")
    W = spline(S.half)
    for s in (1,): # the skirt below the door: a blade with an upturned edge
        z0, z1 = A - .44, B + .46; z = np.linspace(z0, z1, 25); w0 = W(z) + .0; out = w0 + .016 + .036 * np.sin(np.linspace(0, np.pi, 25)) ** .5 * step(-.1, .35, (z - z1) / (z0 - z1)); sec = [(-.14, .066), (-.004, .064), (.010, .070), (.012, .084), (.006, .100), (-.014, .112), (-.018, .150), (-.024, .190), (-.036, .208), (-.056, .214), (-.12, .216)]; G = np.array([[[o + a, y, zz] for a, y in sec] for o, zz in zip(out, z)]); V = G.reshape(-1, 3); n = len(sec); i = (np.arange(24)[:, None] * n + np.arange(n - 1)).ravel(); du = np.gradient(G, axis=0); dv = np.gradient(G, axis=1); N = unit(np.cross(du, dv).reshape(-1, 3)); c = G.mean(1, keepdims=True); N = np.where(((V - np.broadcast_to(c, G.shape).reshape(-1, 3)) * N).sum(1).mean() > 0, N, -N); C.add(facing(Mesh(V, np.vstack([np.c_[i, i + 1, i + n + 1], np.c_[i, i + n + 1, i + n]]), N)), "carbon", lr=True)
        for e in (0, -1): c_ = G[e]; C.add(facing(Mesh(c_, np.array([[0, j, j + 1] for j in range(1, n - 1)]), np.tile([0, 0, 1.0 if e == 0 else -1.0], (n, 1)))), "carbon", lr=True)
    zD = B - .26; L = zD - R + .035; fn = lambda u, v: np.c_[(u - .5) * 1.60 * (1 - .05 * v), .078 + .215 * v ** 1.35, zD - v * (L - .10 * (np.abs(u - .5) * 2) ** 3)]; D = sheet(fn, 30, 12); C.add(D, "carbon"); C.add(D.flip().shift((0, -.006, 0)), "carbon"); C.add(tube(fn(np.linspace(0, 1, 51), np.ones(51)) - [0, .003, 0], .0045, 8), "carbon")
    for x in (-.78, -.52, -.27, .27, .52, .78):
        v = np.linspace(.04, 1, 9); T_ = fn(np.full(9, x / 1.60 / (1 - .05 * v) + .5), v); up_ = T_[:, 1:] - [.007, 0]; lo_ = np.array([[.062, zD - L * .30], [.072, zD - L * .62], [float(up_[-1, 0]) - .105, float(up_[-1, 1]) + .016]])[::-1]; C.add(board(np.vstack([up_, lo_]), "x", x - .003, x + .003, .0012), "carbon")
    k = np.linspace(-.80, .80, 41); a_ = np.c_[k, np.full(41, .318), R + .030 + spline(S.rearZ)(.31) + S.sweepR[0] * (np.abs(k) / .8) ** S.sweepR[1]]; b_ = fn(k / 1.60 / .96 + .5, np.full(41, .80)) + [0, .001, 0]; V = np.vstack([a_, b_]); q_ = np.arange(40); nn = unit(np.cross(a_[1] - a_[0], b_[0] - a_[0])); nn = nn if nn[1] > 0 else -nn; C.add(facing(Mesh(V, np.vstack([np.c_[q_, q_ + 1, q_ + 42], np.c_[q_, q_ + 42, q_ + 41]]), np.tile(nn, (82, 1)))), "carbon")
    k = np.linspace(-.76, .76, 33); P = np.c_[k, np.full(33, 1.15), np.full(33, R + .075) + S.sweepR[0] * (np.abs(k) / .8) ** S.sweepR[1]]
    for _ in range(70): P[:, 1] -= np.clip(f(P), -.05, .05) * .8
    h_ = .034 * (1 - (np.abs(k) / .78) ** 6); fin(C, P, np.c_[0 * k, h_ + .002, -.42 * h_ - .001], t=.005, lr=False)
    w = S.wing; zW = R + w["back"] + .02; fz = foil(C, w["span"], w["chord"], (0, w["y"], zW), pitch=w.get("pitch", .12), droop=w.get("droop", 0), sweep=w.get("sweep", 0))
    wing_kit(C, S, zW, w["y"], w["span"])
    for s in (1, -1): # end plates and the necks that hold the wing from above
        C.add(board(rounded([[zW + .14, w["y"] + .030], [zW + .13, w["y"] - .070], [zW - .05, w["y"] - .135], [zW - .25, w["y"] - .100], [zW - .26, w["y"] + .065], [zW - .05, w["y"] + .060]], .022, 5)[:, ::-1], "x", s * w["span"] / 2 - .003, s * w["span"] / 2 + .003, .0015), "carbon")
        x = s * w.get("neck", .40); z1, y1 = fz(.18); z2, y2 = fz(.62); zb = S.neck[0]; P = np.array([[x, 1.3, zb], [x, 1.3, zb - .12]])
        for _ in range(60): P[:, 1] -= np.clip(f(P), -.05, .05) * .8
        yb = P[:, 1].min() - .02; arc = lambda a, b, c_, n_=9: np.array([(1 - t) ** 2 * np.array(a) + 2 * t * (1 - t) * np.array(b) + t * t * np.array(c_) for t in np.linspace(0, 1, n_)])
        o = np.vstack([arc([zb, yb], [zb - .02, y1 + .062], [z1 - .01, y1 + .044]), arc([z1 - .03, y1 + .043], [z2 + .01, y2 + .036], [z2, y2 - .004], 5), [[z1 - .01, y1 - .004]], arc([z1 + .01, y1 + .012], [zb - .085, y1 + .018], [zb - .115, yb])]); C.add(board(o[:, ::-1], "x", x - .0055, x + .0055, .002), "carbon"); C.add(mesh_box((x, yb + .024, zb - .058), (.022, .004, .070)), "carbon")
        for dx in (-.014, .014):
            for dz in (-.022, -.094): C.add(spun([[.0, 0], [.0055, 0], [.0055, .004], [.0, .005]], 12, .001).turn(rot(rz=np.pi / 2)).shift((x + dx, yb + .027, zb + dz)), "steel", small=True)
def wheels(C, S, q):
    R1, n1, v1 = rim(.2286, .315, tris=int(3800 * q), centre=True, dish=.045, hub=.075, **S.spokes); R2, n2, v2 = rim(.2286, .330, tris=int(3800 * q), centre=True, dish=.070, hub=.075, **S.spokes); D, be, ca, sl = brake(.195, .036, int(3600 * q), 3); D2, be2, ca2, sl2 = brake(.190, .032, int(3000 * q), 2)
    for bone, s, z, tr, wr, M in ((1, 1, S.A, S.track[0] / 2, WRF, (R1, n1, v1, D, be, ca)), (2, -1, S.A, S.track[0] / 2, WRF, (R1, n1, v1, D, be, ca)), (3, 1, S.B, S.track[1] / 2, WRR, (R2, n2, v2, D2, be2, ca2)), (4, -1, S.B, S.track[1] / 2, WRR, (R2, n2, v2, D2, be2, ca2))):
        at = (s * tr, wr, z); t = (lambda m: m) if s > 0 else (lambda m: m.mirror())
        for m, p, sm in ((M[0], "rim", 0), (M[1], "nut", 1), (M[2], "steel", 1), (M[3], "rotor", 0), (M[4], "bell", 1)): C.add(t(m).shift(at), p, bone, small=bool(sm))
        C.add(t(M[5]).shift(at), "calliper", 0); C.add(t(sl if z > 0 else sl2).shift(at), "dark", bone, small=True)
    for z, r, a in ((S.A, WRF, S.arch[0]), (S.B, WRR, S.arch[1])):
        m = sheet(lambda u, v: np.c_[.50 + .46 * v, r + np.cos((u - .5) * 3.9) * (a + .012), z + np.sin((u - .5) * 3.9) * (a + .012)], 28, 2); m = m if (m.N[:, 1] * (m.V[:, 1] - r)).mean() < 0 else m.flip(); m, _ = cut(m, lambda P: -S.body(P) - .004)
        if z > 0: vw_ = S.holes["lamp"][0]; il_ = inside(cutouts(S)["lamp"][1]); m, _ = cut(m, lambda P: il_(look(vw_, P)) - .014) # no housing behind the glass of the lamp
        C.add(m, "liner", lr=True); w = np.linspace(-1.95, 1.95, 29); e = np.c_[np.full(29, .50), r + np.cos(w) * (a + .012), z + np.sin(w) * (a + .012)]; wall = facing(Mesh(np.vstack([[[.50, r - .05, z]], e]), np.c_[np.zeros(28, int), np.arange(1, 29), np.arange(2, 30)], np.tile([1.0, 0, 0], (30, 1))))
        if z > 0: wall, _ = cut(wall, lambda P: np.maximum(il_(look(vw_, P)) - .014, z + .10 - P[:, 2]))
        C.add(wall, "liner", lr=True)
def small(C, S, q):
    kit(C, S); f = S.body; on = lambda p: settle(f, np.array([p], float), 10)[0]
    def fr(p, ahead=(0, 0, 1)): n = unit(grad(f, p[None]))[0]; x = unit(np.cross(ahead, n)); return np.c_[x, n, np.cross(x, n)]
    st = on(S.stalk) - [.012, .006, 0]; sidemirror(C, S.mirror, size=(.090, .050, .058), stalk=tuple(st), paint="mirrorPod")
    fp = on(S.stalk); fr_ = fr(fp); C.add(spun([[.0, -.004], [.027, -.004], [.027, .003], [.022, .006], [.017, .012], [.0, .012]], 32, .0015).turn(np.c_[fr_[:, 1], fr_[:, 0], -fr_[:, 2]] if np.linalg.det(np.c_[fr_[:, 1], fr_[:, 0], -fr_[:, 2]]) > 0 else np.c_[fr_[:, 1], fr_[:, 0], fr_[:, 2]], fp), "mirrorPod", lr=True); [C.add(spun([[.0, .003], [.0035, .003], [.0035, .0055], [.0, .006]], 12, .0005).turn(np.c_[fr_[:, 1], fr_[:, 0], np.cross(fr_[:, 1], fr_[:, 0])], fp + fr_[:, 0] * .0235 * np.cos(w) + fr_[:, 2] * .0235 * np.sin(w)), "steel", lr=True, small=True) for w in (.8, 2.4, 3.9, 5.5)]
    for p in S.pins: # quick fasteners of the lids, and arrows beside them
        for s in (1, -1): p_ = on([p[0] * s, p[1], p[2]]); C.add(mesh(join(turned([[0, -.002], [.021, -.002], [.021, .002], [.016, .003], [0, .003]], "y"), box((0, .004, 0), (.003, .002, .014), .0015)), (-.025, -.004, -.025), (.025, .01, .025), .0024, 420).turn(fr(p_), p_), "steel", small=True)
    for s in (1,): # hooks, rain light, aerials, connector of the air jacks, filler
        C.add(ribbon(way([[S.tow[0], S.tow[1], S.F - .10], [S.tow[0], S.tow[1] - .004, S.F + .02], [S.tow[0], S.tow[1] - .03, S.F + .04], [S.tow[0], S.tow[1] - .055, S.F + .015], [S.tow[0], S.tow[1] - .06, S.F - .10]], 26), .032, .0035), "strap", small=True); C.add(ribbon(way([[-.45, .34, S.R + .08], [-.45, .335, S.R - .035], [-.45, .31, S.R - .055], [-.45, .285, S.R - .03], [-.45, .28, S.R + .08]], 26), .032, .0035), "strap", small=True)
    z = S.R + float(spline(S.rearZ)(S.rain)); C.add(board(rounded([[-.066, S.rain - .034], [.066, S.rain - .034], [.066, S.rain + .034], [-.066, S.rain + .034]], .010, 4), "z", z - .016, z + .05, .003), "trim")
    for i in range(5):
        for j in range(3): C.add(spun([[.0, .0], [.0085, .0], [.0085, .004], [.0, .006]], 14, .001).turn(AZ).turn(rot(ry=np.pi)).shift((-.046 + i * .023, S.rain - .020 + j * .020, z - .0155)), "rain")
    for dx, h in ((.35, .20), (.41, .09)): p = on([dx, 1.25, S.glassZ[0] - .12 - (dx - .35) * 1.6]); C.add(tube(np.array([p - [0, .01, 0], p + [0, h, -h * .25]]), np.array([.0035, .0015]), 6), "cable", small=True); C.add(mesh(turned([[0, -.003], [.020, -.003], [.016, .010], [0, .014]], "y"), (-.03, -.005, -.03), (.03, .02, .03), .003, 200).turn(fr(p), p), "plastic", small=True)
    p = on(S.jack); C.add(mesh(less(rod((0, -.012, 0), (0, .004, 0), .024, .002), rod((0, -.002, 0), (0, .02, 0), .012, .001)), (-.03, -.015, -.03), (.03, .01, .03), .003, 500).turn(fr(p), p), "anodBlue", small=True)
    for x, y, z_, ax, r in S.exhausts:
        pipe_ = spun([[r - .004, 0], [r, 0], [r, .17], [r - .004, .17]], 48, .0014); cap = spun([[.0, .07], [r - .004, .07], [r - .004, .074], [.0, .074]], 24, .0006)
        if ax == "z": R_, at = AZ, np.array([x, y, z_])
        else: sg = np.sign(x); xb = np.array([[sg * 1.2, y, z_]]); [xb.__setitem__((0, 0), xb[0, 0] - sg * np.clip(f(xb)[0], -.05, .05) * .8) for _ in range(60)]; R_, at = rot(ry=np.pi if sg > 0 else 0), np.array([xb[0, 0] - sg * .004, y, z_])
        C.add(pipe_.turn(R_, at), "exhaust"); C.add(cap.turn(R_, at), "dark", see=False); C.add(spun([[r + .0015, .006], [r + .020, .006], [r + .022, .010], [r + .020, .014], [r + .0015, .014]], 48, .0012).turn(R_, at), "trim"); C.add(spun([[r - .006, .030], [r - .004, .030], [r - .004, .168], [r - .006, .168]], 40, .0004).turn(R_, at), "dark", see=False)
    # wiper, parked along the lower edge; five holes and a hatch in the door window; bolts round the screen
    def onto(x, z, up=.012): P = np.array([[x, 1.45, z]], float); [P.__setitem__((0, 1), P[0, 1] - np.clip(f(P)[0], -.05, .05) * .8) for _ in range(80)]; return P[0] + [0, up, 0]
    zc = S.cowl[0]; pv = onto(.03, zc - .035, .004); arm = np.array([pv, onto(-.05, zc - .055, .030), onto(-.27, zc - .105, .022)]); C.add(tube(way(arm, 20), np.linspace(.009, .005, 20), 10), "trim"); C.add(tube(np.array([onto(x, zc - .060 - .16 * max(0, -x) - .05 * x * x, .008) for x in np.linspace(.02, -.52, 16)]), .0045, 8), "trim"); C.add(spun([[.0, 0], [.016, 0], [.016, .020], [.0, .024]], 24, .003).turn(rot(rz=np.pi / 2)).shift(pv), "trim", small=True)
    d1 = S.doorZ[1]; pane_ = np.array(S.side["door"]); zr, yr_ = pane_[:, 0].min() + .055, pane_[:, 1].min() + .050
    for s in (1, -1):
        def side_(z, y): P = np.array([[s * 1.2, y, z]]); [P.__setitem__((0, 0), P[0, 0] - s * np.clip(f(P)[0], -.05, .05) * .8) for _ in range(70)]; n = unit(grad(f, P))[0]; return P[0], n
        for i in range(5): p_, n = side_(zr + .012 + i * .046, yr_); x_ = unit(np.cross([0, 1, 0], n)); R_ = np.c_[n, np.cross(n, x_), x_]; C.add(spun([[.0, .0012], [.0135, .0012], [.0135, .0020], [.0, .0020]], 20, .0003).turn(R_, p_), "dark", see=False); C.add(spun([[.0135, .0005], [.0165, .0005], [.0165, .0025], [.0135, .0025]], 24, .0006).turn(R_, p_), "seal", small=True)
        hz = S.doorZ[1] + .142; p_, n = side_(hz, S.belt - .098); C.add(tube(np.array([p_ + [0, 0, .052] - n * .006, p_ - [0, 0, .052] - n * .006]), .0065, 10), "mirrorPod", small=True)

if __name__ == "__main__":
    import gt_shapes; q = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0; t = time.time(); C = build(Shape(**{**BASE, **gt_shapes.CARS[sys.argv[1]]}), q); print(C.count()); print(C.save(sys.argv[2]), C.save(sys.argv[2].replace(".bin", "_mid.bin"), lod=.12), round(time.time() - t, 1), "s")
