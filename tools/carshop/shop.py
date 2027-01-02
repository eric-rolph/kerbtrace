"""Workshop for the cars of the classes: bodies and parts as smooth functions, cut into panels, saved as a compact mesh.

A shape is a function f(P) of an (n, 3) array: negative inside, zero on the skin. mesh() walks its zero surface, puts every
corner exactly on it and takes the normal from the function, so a coarse triangle still shades like the true surface.
cut() divides a mesh along the zero line of another function; flange() folds the edge of a panel inwards with a small radius.
Axes as in the game: +z ahead, +x to the car's left, y up from the road, z = 0 half way between the axles. Metres.
"""
import gzip, json, struct
import numpy as np, numba as nb
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes
import pymeshlab

# ------------------------------------------------------------ curves and blends
def spline(pts):
    """Smooth curve through [x, y] pairs, level beyond its ends."""
    a = np.array(sorted(pts), float); c = CubicSpline(a[:, 0], a[:, 1], bc_type="natural"); lo, hi = a[0, 0], a[-1, 0]
    return lambda x: c(np.clip(x, lo, hi))
def table(pts):
    """Curve without overshoot."""
    a = np.array(sorted(pts), float); c = PchipInterpolator(a[:, 0], a[:, 1]); lo, hi = a[0, 0], a[-1, 0]
    return lambda x: c(np.clip(x, lo, hi))
def smax(a, b, k): h = np.maximum(k - np.abs(a - b), 0.0) / k; return np.maximum(a, b) + h * h * h * k / 6.0
def smin(a, b, k): return -smax(-a, -b, k)
def bump(x, c, w): return np.exp(-((x - c) / w) ** 2)
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
def way(pts, n=400, closed=False, even=True):
    """Dense points on a smooth line through the given ones (2 or 3 numbers each)."""
    p = np.array(pts, float); p = np.vstack([p, p[:1]]) if closed else p
    t = np.r_[0, np.cumsum(np.sqrt(np.linalg.norm(np.diff(p, axis=0), axis=1)))]; c = CubicSpline(t, p, bc_type="periodic" if closed else "natural")
    q = c(np.linspace(0, t[-1], n * 4))
    if even: s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; q = np.array([np.interp(np.linspace(0, s[-1], n), s, q[:, k]) for k in range(q.shape[1])]).T
    return q[:-1] if closed else q
def rounded(pts, r, n=8):
    """Closed outline with straight sides and round corners; r one number or one for each corner."""
    p = np.array(pts, float); m = len(p); r = np.full(m, r, float) if np.isscalar(r) else np.array(r, float); out = []
    for i in range(m):
        a, b, c = p[i - 1], p[i], p[(i + 1) % m]; u, v = unit(a - b), unit(c - b); h = np.arccos(np.clip(u @ v, -1, 1)) / 2; d = min(r[i] / np.tan(h), 0.49 * min(np.linalg.norm(a - b), np.linalg.norm(c - b)))
        s, e = b + u * d, b + v * d
        for t in np.linspace(0, 1, n): out.append((1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e)
    return np.array(out)
def dense(poly, closed=True, d=0.001):
    p = np.vstack([poly, poly[:1]]) if closed else np.array(poly); out = []
    for a, b in zip(p[:-1], p[1:]): n = max(1, int(np.ceil(np.linalg.norm(b - a) / d))); out.append(a + (b - a) * (np.arange(n) / n)[:, None])
    return np.vstack(out + [p[-1:]])
@nb.njit(cache=True, parallel=True)
def _poly(Q, V, closed):
    n, m = len(Q), len(V); out = np.empty(n)
    for i in nb.prange(n):
        x, y = Q[i, 0], Q[i, 1]; best = 1e18; ins = False
        for j in range(m if closed else m - 1):
            ax, ay = V[j, 0], V[j, 1]; k = (j + 1) % m; bx, by = V[k, 0], V[k, 1]; ex, ey = bx - ax, by - ay; wx, wy = x - ax, y - ay; l = ex * ex + ey * ey
            t = 0.0 if l == 0 else min(1.0, max(0.0, (wx * ex + wy * ey) / l)); dx, dy = wx - ex * t, wy - ey * t; best = min(best, dx * dx + dy * dy)
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax: ins = not ins
        out[i] = -np.sqrt(best) if (ins and closed) else np.sqrt(best)
    return out
def inside(poly):
    """Signed distance to a closed outline in the plane, negative inside."""
    V = np.ascontiguousarray(np.array(poly, float)); return lambda q: _poly(np.ascontiguousarray(q), V, True)
def near(poly):
    V = np.ascontiguousarray(np.array(poly, float)); return lambda q: _poly(np.ascontiguousarray(q), V, False)

# ------------------------------------------------------------ solids as functions
def sphere(c, r): c = np.array(c, float); return lambda P: np.linalg.norm(P - c, axis=1) - r
def box(c, half, r=0.003, R=None):
    c, h = np.array(c, float), np.array(half, float) - r
    def f(P): q = P - c; q = q @ R if R is not None else q; q = np.abs(q) - h; return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - r
    return f
def rot(rx=0, ry=0, rz=0):
    """Turn of a part: its columns are where its own axes point."""
    c, s = np.cos, np.sin; X = np.array([[1, 0, 0], [0, c(rx), -s(rx)], [0, s(rx), c(rx)]]); Y = np.array([[c(ry), 0, s(ry)], [0, 1, 0], [-s(ry), 0, c(ry)]]); Z = np.array([[c(rz), -s(rz), 0], [s(rz), c(rz), 0], [0, 0, 1]]); return Y @ X @ Z
def capsule(a, b, r, r2=None):
    a, b = np.array(a, float), np.array(b, float); d = b - a; l = d @ d; r2 = r if r2 is None else r2
    def f(P): t = np.clip(((P - a) @ d) / l, 0, 1); return np.linalg.norm(P - a - d * t[:, None], axis=1) - (r + (r2 - r) * t)
    return f
def rod(a, b, r, e=0.002):
    """Cylinder from a to b with a small radius on its edges."""
    a, b = np.array(a, float), np.array(b, float); d = b - a; L = np.linalg.norm(d); d /= L
    def f(P): q = P - a; z = q @ d; w = np.linalg.norm(q - z[:, None] * d, axis=1) - r + e; h = np.abs(z - L / 2) - L / 2 + e; return np.minimum(np.maximum(w, h), 0) + np.hypot(np.maximum(w, 0), np.maximum(h, 0)) - e
    return f
class Track:
    """Nearest place on a line of points, between the points too: distance, way from there to P, direction, share of the length."""
    def __init__(s, pts, d=.002): s.Q = dense(np.array(pts, float), False, d); s.T = unit(np.gradient(s.Q, axis=0)); s.k = cKDTree(s.Q); s.s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(s.Q, axis=0), axis=1))]; s.L = s.s[-1]
    def __call__(s, P): _, i = s.k.query(P, workers=2); v = P - s.Q[i]; t = np.clip((v * s.T[i]).sum(1), -.002, .002); v = v - s.T[i] * t[:, None]; return np.linalg.norm(v, axis=1), v, s.T[i], np.clip((s.s[i] + t) / s.L, 0, 1)
def pipe(pts, r):
    """Round bar through many points."""
    t = Track(pts); return lambda P: t(P)[0] - r
def turned(prof, axis="x", c=(0, 0, 0)):
    """Solid of revolution: outline of [radius, along] points."""
    g = inside(prof); c = np.array(c, float); k = "xyz".index(axis); u, v = [i for i in range(3) if i != k]
    return lambda P: g(np.c_[np.hypot(P[:, u] - c[u], P[:, v] - c[v]), P[:, k] - c[k]])
def slab(poly, axis, lo, hi, r=0.002, place=None):
    """An outline in the plane across an axis, as thick as from lo to hi, edges rounded. place: (origin, turn)."""
    g = inside(poly); k = "xyz".index(axis); u, v = [i for i in range(3) if i != k]; m, h = (lo + hi) / 2, (hi - lo) / 2 - r
    def f(P):
        if place: P = (P - np.array(place[0], float)) @ place[1]
        a = g(np.c_[P[:, u], P[:, v]]) + r; b = np.abs(P[:, k] - m) - h; return np.minimum(np.maximum(a, b), 0) + np.hypot(np.maximum(a, 0), np.maximum(b, 0)) - r
    return f
def moved(f, o, R=None): o = np.array(o, float); return lambda P: f((P - o) @ R if R is not None else P - o)
def mirrored(f): return lambda P: f(np.c_[np.abs(P[:, 0]), P[:, 1:]])
def join(*fs, k=0.0):
    def f(P):
        d = fs[0](P)
        for g in fs[1:]: d = smin(d, g(P), k) if k else np.minimum(d, g(P))
        return d
    return f
def less(a, *bs, k=0.0):
    def f(P):
        d = a(P)
        for b in bs: d = smax(d, -b(P), k) if k else np.maximum(d, -b(P))
        return d
    return f
def both(a, b, k=0.0): return lambda P: smax(a(P), b(P), k) if k else np.maximum(a(P), b(P))

# ------------------------------------------------------------ meshes
class Mesh:
    def __init__(s, V, F, N): s.V, s.F, s.N = np.asarray(V, float), np.asarray(F, int), np.asarray(N, float)
    def __len__(s): return len(s.F)
    def mirror(s): m = np.array([-1, 1, 1.0]); return Mesh(s.V * m, s.F[:, ::-1], s.N * m)
    def shift(s, o): return Mesh(s.V + np.array(o, float), s.F, s.N)
    def turn(s, R, o=(0, 0, 0)): return Mesh(s.V @ R.T + np.array(o, float), s.F, s.N @ R.T)
    def flip(s): return Mesh(s.V, s.F[:, ::-1], -s.N)
    def __add__(s, o): return Mesh(np.vstack([s.V, o.V]), np.vstack([s.F, o.F + len(s.V)]), np.vstack([s.N, o.N]))
    def weld(s): u, i, j = np.unique(np.c_[np.round(s.V * 2e4), np.round(s.N * 50)], axis=0, return_index=True, return_inverse=True); return Mesh(s.V[i], j.reshape(-1)[s.F], s.N[i])
    def tidy(s): u, i = np.unique(s.F, return_inverse=True); return Mesh(s.V[u], i.reshape(-1, 3), s.N[u])
PART = 100_000 # so many places at once: a body of a million corners would otherwise fill 7 GB
def grad(f, P, e=4e-4):
    if len(P) > PART: return np.vstack([grad(f, P[i:i + PART], e) for i in range(0, len(P), PART)])
    return np.stack([f(P + d) - f(P - d) for d in np.eye(3) * e], 1) / (2 * e)
def settle(f, V, turns=4, most=0.02):
    if len(V) > PART: return np.vstack([settle(f, V[i:i + PART], turns, most) for i in range(0, len(V), PART)])
    for _ in range(turns): g = grad(f, V); d = f(V) / np.maximum((g * g).sum(1), 1e-4); V = V - g * np.clip(d, -most, most)[:, None]
    return V
def _less(V, F, n, boundary=True, edge=1.0):
    if n >= len(F): return V, F
    ms = pymeshlab.MeshSet(verbose=False); ms.add_mesh(pymeshlab.Mesh(V, F))
    ms.meshing_decimation_quadric_edge_collapse(targetfacenum=int(n), preserveboundary=boundary, boundaryweight=edge, preservenormal=True, optimalplacement=False, planarquadric=True, planarweight=2e-4, qualitythr=0.3)
    m = ms.current_mesh(); return m.vertex_matrix(), m.face_matrix()
def mesh(f, lo, hi, h, n=None, lip=1.6):
    """Skin of f between two corners of a box, walked in steps of h, thinned to n triangles. lip: how steep f may be."""
    lo, hi = np.array(lo, float), np.array(hi, float); B = 8; d = np.ceil((hi - lo) / (h * B)).astype(int); A = np.empty(d * B + 1, np.float32)
    c = np.stack(np.meshgrid(*[np.arange(k) for k in d], indexing="ij"), -1).reshape(-1, 3); v = f(lo + (c + 0.5) * h * B)
    sign = np.where(v > 0, h * B, -h * B).reshape(d)
    big = np.repeat(np.repeat(np.repeat(sign, B, 0), B, 1), B, 2); A[:-1, :-1, :-1] = big; A[-1], A[:, -1], A[:, :, -1] = A[-2], A[:, -2], A[:, :, -2]
    hot = c[np.abs(v) < h * B * 0.87 * lip + h]; o = np.stack(np.meshgrid(*[np.arange(B + 1)] * 3, indexing="ij"), -1).reshape(-1, 3)
    for s in range(0, len(hot), 200): i = (hot[s:s + 200, None] * B + o).reshape(-1, 3); A[i[:, 0], i[:, 1], i[:, 2]] = f(lo + i * h)
    V, F, _, _ = marching_cubes(A, 0.0); V = V * h + lo; F = F[:, ::-1]
    V = settle(f, V, 3, h)
    if n: V, F = _less(V, F, n); V = settle(f, V, 3, h)
    N = unit(grad(f, V)); w = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    if ((w * N[F].mean(1)).sum(1) < 0).mean() > 0.5: F = F[:, ::-1]
    return Mesh(V, F, N)
def thin(m, f, n, edge=.6):
    V, F = _less(m.V, m.F, n, edge=edge); return Mesh(V, F, unit(grad(f, V)))
def cut(m, g, f=None):
    """Divides a mesh along g = 0. Returns what lies where g > 0 and what lies where g < 0."""
    d = g(m.V); d = np.where(np.abs(d) < 2e-6, 2e-6, d); F, out = m.F, []; s = d[F] > 0; k = s.sum(1); mix = F[(k > 0) & (k < 3)]
    E = np.vstack([mix[:, [0, 1]], mix[:, [1, 2]], mix[:, [2, 0]]]); E = E[(d[E[:, 0]] > 0) != (d[E[:, 1]] > 0)]; E = np.unique(np.sort(E, 1), axis=0); a, b = E.T; t = d[a] / (d[a] - d[b]); X = m.V[a] + (m.V[b] - m.V[a]) * t[:, None]
    if f is not None:
        for _ in range(5): # both on the skin and on the line
            n, q = grad(f, X), grad(g, X); u = unit(n); qt = q - (q * u).sum(1)[:, None] * u; X = X - qt * np.clip(g(X) / np.maximum((qt * qt).sum(1), 0.05), -0.01, 0.01)[:, None]; n = grad(f, X); X = X - n * np.clip(f(X) / np.maximum((n * n).sum(1), 1e-4), -0.01, 0.01)[:, None]
    NX = unit(m.N[a] * (1 - t)[:, None] + m.N[b] * t[:, None]) if f is None else unit(grad(f, X)); at = {(i, j): len(m.V) + k for k, (i, j) in enumerate(map(tuple, E))}; V, N = np.vstack([m.V, X]), np.vstack([m.N, NX]); mid = lambda i, j: at[(i, j) if i < j else (j, i)]
    parts = {True: [F[k == 3]], False: [F[k == 0]]}; more = {True: [], False: []}
    for p, q, r in mix:
        sp, sq, sr = d[p] > 0, d[q] > 0, d[r] > 0
        if sq != sp and sq != sr: p, q, r, sp, sq, sr = q, r, p, sq, sr, sp
        elif sr != sp and sr != sq: p, q, r, sp, sq, sr = r, p, q, sr, sp, sq
        x, y = mid(p, q), mid(r, p); more[bool(sp)].append((p, x, y)); more[bool(sq)] += [(x, q, r), (x, r, y)]
    return [Mesh(V, np.vstack([parts[z][0].reshape(-1, 3), np.array(more[z], int).reshape(-1, 3)]), N).tidy() for z in (True, False)]
def rims(m, want=None):
    """Edges with nothing beyond them, as closed or open chains of corner numbers, the mesh on their left."""
    V = np.round(m.V * 1e6).astype(np.int64); _, first, same = np.unique(V, axis=0, return_index=True, return_inverse=True); same = same.reshape(-1); F = same[m.F]; E = np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); E = E[E[:, 0] != E[:, 1]]
    K = E[:, 0] * (len(V) + 1) + E[:, 1]; R = E[:, 1] * (len(V) + 1) + E[:, 0]; E = E[~np.isin(K, R)]
    if want is not None: w = want(m.V[first]); E = E[w[E[:, 0]] & w[E[:, 1]]]
    nxt = {}; [nxt.setdefault(a, []).append(b) for a, b in E]; into = set(E[:, 1].tolist()); chains = []
    while nxt:
        s = next((a for a in nxt if a not in into), None); s = next(iter(nxt)) if s is None else s; c = [s]
        while c[-1] in nxt:
            l = nxt[c[-1]]; b = l.pop()
            if not l: del nxt[c[-1]]
            c.append(b)
            if b == s: break
        if len(c) > 2: chains.append(first[np.array(c)])
        into = {b for l in nxt.values() for b in l}
    return chains
def flange(m, g=None, r=0.0016, deep=0.014, want=None, along=None, turns=3, most=None):
    """Folds the rims of a panel inwards: a small radius, then a strip as deep as asked. along: its direction instead of straight in."""
    Vs, Fs, Ns, o = [], [], [], 0
    for c in rims(m, want):
        P, N = m.V[c], m.N[c]; n = len(c); closed = c[0] == c[-1]; a = np.roll(P[:-1], 1, 0) if closed else None
        T = np.vstack([P[1:2] - (P[-2:-1] if closed else P[:1]), P[2:] - P[:-2], (P[1:2] - P[-2:-1]) if closed else (P[-1:] - P[-2:-1])]); T = unit(T); O = unit(np.cross(T, N)) # away from the panel, in its plane
        D = -N if along is None else np.broadcast_to(unit(np.array(along, float)), N.shape) if not callable(along) else unit(along(P))
        rows, nor = [], []
        for k in range(turns + 1): w = np.pi / 2 * k / turns; rows.append(P + O * r * np.sin(w) - N * r * (1 - np.cos(w))); nor.append(unit(N * np.cos(w) + O * np.sin(w)))
        rows.append(rows[-1] + D * deep); nor.append(nor[-1]); V = np.stack(rows, 1).reshape(-1, 3); Q = len(rows); i = np.arange(n - 1)[:, None] * Q + np.arange(Q - 1); i = i.reshape(-1)
        Fs += [np.c_[i, i + 1, i + Q + 1] + o, np.c_[i, i + Q + 1, i + Q] + o]; Vs.append(V); Ns.append(np.stack(nor, 1).reshape(-1, 3)); o += len(V)
    if not Vs: return Mesh(np.zeros((0, 3)), np.zeros((0, 3), int), np.zeros((0, 3)))
    M = Mesh(np.vstack(Vs), np.vstack(Fs), np.vstack(Ns)); w = np.cross(M.V[M.F[:, 1]] - M.V[M.F[:, 0]], M.V[M.F[:, 2]] - M.V[M.F[:, 0]]); bad = (w * M.N[M.F].mean(1)).sum(1) < 0; M.F[bad] = M.F[bad][:, ::-1]; return M
def sheet(fn, nu, nv, closed=False, flip=False):
    """Skin over a grid: fn(u, v) with u, v from 0 to 1 gives points."""
    u, v = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1), indexing="ij"); U, W = u.ravel(), v.ravel(); V = fn(U, W); e = 1e-4; du = fn(np.clip(U + e, 0, 1), W) - fn(np.clip(U - e, 0, 1), W); dv = fn(U, np.clip(W + e, 0, 1)) - fn(U, np.clip(W - e, 0, 1)); N = unit(np.cross(du, dv))
    i = (np.arange(nu)[:, None] * (nv + 1) + np.arange(nv)).ravel(); F = np.vstack([np.c_[i, i + nv + 1, i + nv + 2], np.c_[i, i + nv + 2, i + 1]]); M = Mesh(V, F, N); return M.flip() if flip else M
def tube(pts, r, n=16, closed=False, smooth=None, r2=None, caps=True):
    """Round bar along a line; r2: other half axis, upwards. Bends are followed as finely as they need."""
    P = way(pts, smooth, closed) if smooth else np.array(pts, float); P = np.vstack([P, P[:1]]) if closed else P; T = unit(np.gradient(P, axis=0)); 
    if closed: T[0] = T[-1] = unit(P[1] - P[-2])
    s = np.array([1, 0, 0.0]) if abs(T[0][1]) > 0.9 else unit(np.cross([0, 1, 0], T[0])); rows, nor = [], []; w = np.linspace(0, 2 * np.pi, n + 1); R = np.broadcast_to(r, len(P)); R2 = R if r2 is None else np.broadcast_to(r2, len(P))
    for k, (p, t) in enumerate(zip(P, T)): s = unit(s - t * (s @ t)); u = np.cross(t, s); rows.append(p + np.outer(np.cos(w) * R[k], s) + np.outer(np.sin(w) * R2[k], u)); nor.append(unit(np.outer(np.cos(w) * R2[k], s) + np.outer(np.sin(w) * R[k], u)))
    V, N = np.vstack(rows), np.vstack(nor); i = (np.arange(len(P) - 1)[:, None] * (n + 1) + np.arange(n)).ravel(); F = np.vstack([np.c_[i, i + 1, i + n + 2], np.c_[i, i + n + 2, i + n + 1]]); M = Mesh(V, F, N)
    if caps and not closed:
        for k, sg in ((0, -1), (len(P) - 1, 1)): q = rows[k]; f = np.c_[np.zeros(n, int), np.arange(1, n + 1), np.arange(2, n + 2)]; f[f == n + 1] = n + 1; c = Mesh(np.vstack([P[k], q]), f if sg > 0 else f[:, ::-1], np.repeat((T[k] * sg)[None], n + 2, 0)); M = M + c
    return M
def thread(pts, d=0.004, tol=0.0004):
    """As few points of a dense line as keep it within tol."""
    P = np.array(pts, float); keep = [0]; i = 0
    while i < len(P) - 1:
        j = i + 1
        while j + 1 < len(P):
            a, b = P[i], P[j + 1]; t = np.clip(((P[i:j + 2] - a) @ (b - a)) / max((b - a) @ (b - a), 1e-12), 0, 1)
            if np.linalg.norm(P[i:j + 2] - a - t[:, None] * (b - a), axis=1).max() > tol: break
            j += 1
        keep.append(j); i = j
    return P[keep]

# ------------------------------------------------------------ light that reaches a corner, and the file
@nb.njit(cache=True, parallel=True)
def _sky(V, N, G, lo, h, D, far):
    out = np.empty(len(V), np.float32); nx, ny, nz = G.shape
    for i in nb.prange(len(V)):
        got = 0.0; all_ = 0.0
        for d in range(len(D)):
            c = D[d, 0] * N[i, 0] + D[d, 1] * N[i, 1] + D[d, 2] * N[i, 2]
            if c <= 0.05: continue
            all_ += c; t = h * 1.6; free = 1.0
            while t < far:
                x = int((V[i, 0] + N[i, 0] * h * 1.3 + D[d, 0] * t - lo[0]) / h); y = int((V[i, 1] + N[i, 1] * h * 1.3 + D[d, 1] * t - lo[1]) / h); z = int((V[i, 2] + N[i, 2] * h * 1.3 + D[d, 2] * t - lo[2]) / h)
                if x < 0 or y < 0 or z < 0 or x >= nx or y >= ny or z >= nz: break
                if G[x, y, z]: free = (t / far) ** 0.8 * 0.6; break
                t += h * 0.8
            got += c * free
        out[i] = got / max(all_, 1e-6)
    return out
class Car:
    """Collects parts: a mesh, its paint by name, the bone it hangs on. small: left out from some way off. see: whether it keeps light from others."""
    def __init__(s): s.parts = []; s.bars = []; s.on = 0 # s.on: the bone of everything that names none (9 steering wheel, 10 lever of the gearbox)
    def add(s, m, paint, bone=0, small=False, see=True, lr=False):
        if len(m) and not np.isfinite(m.V).all(): raise ValueError('a part without a place: ' + paint)
        for q in ([m, m.mirror()] if lr else [m]):
            if len(q): s.parts.append((q.tidy(), paint, bone or s.on, small, see))
        return s
    def count(s):
        c = {}
        for m, p, *_ in s.parts: c[p] = c.get(p, 0) + len(m)
        return sum(c.values()), c
    def shade(s, h=0.018, far=0.55):
        P = np.vstack([_spread(m, h * 0.7) for m, _, _, _, see in s.parts if see]); lo = P.min(0) - h * 3; d = np.ceil((P.max(0) + h * 3 - lo) / h).astype(int); G = np.zeros(d, np.bool_); i = ((P - lo) / h).astype(int); G[i[:, 0], i[:, 1], i[:, 2]] = True
        k = np.arange(96) + 0.5; y = 1 - 2 * k / 96; a = np.pi * (1 + 5 ** 0.5) * k; q = np.sqrt(1 - y * y); D = np.c_[np.cos(a) * q, y, np.sin(a) * q]
        return [_sky(m.V, m.N, G, lo, h, D, far) for m, *_ in s.parts]
    def lighter(s, share):
        """The same car for the middle distance: no small things, every part with fewer triangles."""
        C = Car(); by = {}
        for m, p, b, sm, see in s.parts:
            if not sm: by.setdefault((p, b, see), []).append(m)
        for (p, b, see), ms in by.items():
            V = np.vstack([m.V for m in ms]); N = np.vstack([m.N for m in ms]); o = np.cumsum([0] + [len(m.V) for m in ms]); F = np.vstack([m.F + k for m, k in zip(ms, o)]); u, i, j = np.unique(np.round(V * 2e4), axis=0, return_index=True, return_inverse=True); F2 = j.reshape(-1)[F]; F2 = F2[(F2[:, 0] != F2[:, 1]) & (F2[:, 1] != F2[:, 2]) & (F2[:, 0] != F2[:, 2])]; n = max(int(len(F) * share * (2.4 if p.startswith("body") or p in ("pin", "helm", "lens", "glass") else .55 if p in ("grille", "cage", "rim", "bell", "steel") else 1)), min(len(F2), 12)); v, f = _less(V[i], F2, n, edge=1.0)
            if not len(f): continue
            g = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]); q = np.repeat(unit(g)[:, None], 3, 1).reshape(-1, 3); P = v[f].reshape(-1, 3); d, k = cKDTree(V).query(P, k=min(6, len(V)), workers=2); k = k.reshape(len(P), -1); w = (N[k] * q[:, None]).sum(2); best = k[np.arange(len(P)), w.argmax(1)]; C.add(Mesh(P, np.arange(len(P)).reshape(-1, 3), np.where((w.max(1) > .3)[:, None], N[best], q)).weld(), p, b, see=see) # each corner keeps the normal of the true surface
        return C
    def save(s, path, shade=True, lod=None):
        if lod: return s.lighter(lod).save(path)
        light = s.shade() if shade else [np.ones(len(m.V)) for m, *_ in s.parts]; names = sorted({p for _, p, *_ in s.parts}); V = np.vstack([m.V for m, *_ in s.parts]); lo, hi = V.min(0), V.max(0); size = hi - lo
        N = np.nan_to_num(np.vstack([m.N for m, *_ in s.parts]), nan=.577); N[np.abs(N).sum(1) < .1] = .577; l = np.abs(N).sum(1, keepdims=True); o = N[:, :2] / l; neg = N[:, 2] < 0; w = (1 - np.abs(o[:, ::-1])) * np.where(o >= 0, 1, -1); o[neg] = w[neg]
        runs, F, at, tri = [], [], 0, 0
        for m, p, b, sm, _ in s.parts: runs.append([names.index(p), b, int(sm), len(m.V), len(m.F)]); F.append(m.F + at); at += len(m.V); tri += len(m.F)
        F = np.vstack(F).astype(np.int64).ravel(); d = np.diff(np.r_[0, F]); z = ((d << 1) ^ (d >> 63)).astype(np.uint32) # steps between corner numbers pack better than the numbers
        body = np.round((V - lo) / size * 65535).astype("<u2").T.tobytes() + np.round(o * 32767).astype("<i2").T.tobytes() + np.round(np.concatenate(light) * 255).astype(np.uint8).tobytes() + b"".join(((z >> (8 * k)) & 255).astype(np.uint8).tobytes() for k in range(3))
        head = json.dumps({"v": 1, "lo": [round(float(x), 5) for x in lo], "size": [round(float(x), 5) for x in size], "paints": names, "runs": runs, "corners": len(V), "tris": tri}, separators=(",", ":")).encode(); head += b" " * (-len(head) % 4)
        open(path, "wb").write(gzip.compress(struct.pack("<II", 0x4b434152, len(head)) + head + body, 9, mtime=0)); return tri, len(V)
def _spread(m, d):
    """Points all over a mesh, no further apart than d."""
    a, b, c = m.V[m.F[:, 0]], m.V[m.F[:, 1]], m.V[m.F[:, 2]]; e = np.maximum(np.maximum(np.linalg.norm(b - a, axis=1), np.linalg.norm(c - b, axis=1)), np.linalg.norm(a - c, axis=1)); n = np.clip(np.ceil(e / d).astype(int), 1, 200); out = []
    for k in np.unique(n):
        i = n == k; u, v = np.meshgrid(np.arange(k + 1), np.arange(k + 1)); w = u + v <= k; u, v = u[w] / k, v[w] / k; out.append((a[i][:, None] * (1 - u - v)[None, :, None] + b[i][:, None] * u[None, :, None] + c[i][:, None] * v[None, :, None]).reshape(-1, 3))
    return np.vstack(out)

# ------------------------------------------------------------ gaps between panels
def drawn(f, l, n=500, soft=9):
    """A line laid on the skin f. Where the skin has an edge, places next to each other land apart, so the line is evened out and laid down again."""
    L = settle(f, way(l, n), 8); k = np.exp(-.5 * (np.arange(-3 * soft, 3 * soft + 1) / soft) ** 2); k /= k.sum()
    for _ in range(3): P = np.pad(L, ((3 * soft, 3 * soft), (0, 0)), mode="reflect", reflect_type="odd"); L = settle(f, np.array([np.convolve(P[:, j], k, "valid") for j in range(3)]).T, 2)
    return L
def slit(m, f, lines, w):
    """Opens a gap of width w along lines that lie on the skin f: the triangles under a line are divided, then both edges draw back."""
    for L in lines:
        L = np.asarray(L); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))]; L = np.array([np.interp(np.arange(0, s[-1], .0005), s, L[:, k]) for k in range(3)]).T; T = unit(np.gradient(L, axis=0)); O = unit(np.cross(T, unit(grad(f, L)))); tree = cKDTree(L); end = len(L) - 1
        def side(P): d, i = tree.query(P, distance_upper_bound=.05, workers=2); ok = np.isfinite(d); i = np.where(ok, i, 0); v = P - L[i]; g = (v * O[i]).sum(1); return np.where(ok, np.where(np.abs(g) < 2e-6, 2e-6, g), 9.0), i, ok
        d, i, ok = side(m.V); F = m.F; near_ = (np.abs(d[F]) < .035).all(1) & ok[F].all(1); k = (d[F] > 0).sum(1); inner = ((i[F] > 1) & (i[F] < end - 1)).any(1); hit = near_ & (k > 0) & (k < 3) & inner; mix = F[hit]
        if not len(mix): continue
        E = np.vstack([mix[:, [0, 1]], mix[:, [1, 2]], mix[:, [2, 0]]]); E = E[(d[E[:, 0]] > 0) != (d[E[:, 1]] > 0)]; E = np.unique(np.sort(E, 1), axis=0); a, b = E.T; t = d[a] / (d[a] - d[b]); X = m.V[a] + (m.V[b] - m.V[a]) * t[:, None]; _, i, _ = side(X); X = X - O[i] * ((X - L[i]) * O[i]).sum(1)[:, None]; X = settle(f, X, 2); _, i = tree.query(X, workers=2)
        n0, ne = len(m.V), len(E); A, B = settle(f, X + O[i] * w / 2, 2), settle(f, X - O[i] * w / 2, 2); at = {(p, q): n0 + k for k, (p, q) in enumerate(map(tuple, E.tolist()))}; mid = lambda p, q, up: at[(p, q) if p < q else (q, p)] + (0 if up else ne); new = []
        for p, q, r in mix.tolist():
            sp, sq, sr = d[p] > 0, d[q] > 0, d[r] > 0
            if sq != sp and sq != sr: p, q, r, sp, sq = q, r, p, sq, sr
            elif sr != sp and sr != sq: p, q, r, sp, sq = r, p, q, sr, sp
            new.append((p, mid(p, q, sp), mid(r, p, sp))); x, y = mid(p, q, sq), mid(r, p, sq); new += [(x, q, r), (x, r, y)]
        V = np.vstack([m.V, A, B]); close = np.zeros(n0, bool); close[np.unique(mix)] = True; j = np.where(close & (np.abs(d[:n0]) < w * .9))[0]; V[j] = V[j] + O[side(m.V[j])[1]] * (np.sign(d[j]) * (w * .9 - np.abs(d[j])))[:, None]; V[j] = settle(f, V[j], 2)
        m = Mesh(V, np.vstack([F[~hit], np.array(new)]), np.vstack([m.N, unit(grad(f, A)), unit(grad(f, B))])).tidy()
    return m
