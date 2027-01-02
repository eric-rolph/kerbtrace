"""The small equipment of a GT car: what the marshals, the mechanics and the scrutineers look for on its skin.

   kit(C, S)      after the body, called by gt.py. Everything is laid onto S.body, so that it fits all seven shapes.
"""
import numpy as np
from shop import *
from parts import *

def kit(C, S):
    f = S.body; A, B, F, R = S.A, S.B, S.F, S.R
    def lay(p, along=(0, 0, 1)): # nearest place on the skin, and a frame there: x out of it, y up along it, z to the side
        q = settle(f, np.array([p], float), 20)[0]; n = unit(grad(f, q[None]))[0]; z = unit(np.cross(n, [0, 1, 0]) if abs(n[1]) < .9 else np.cross(n, along)); y = np.cross(z, n); return q, np.c_[n, y, z]
    def flank(z, y, s):
        P = np.array([[s * 1.2, y, z]], float)
        for _ in range(70): P[0, 0] -= s * np.clip(f(P)[0], -.05, .05) * .8
        return lay(P[0])
    def roof(x, z):
        P = np.array([[x, 1.45, z]], float)
        for _ in range(80): P[0, 1] -= np.clip(f(P)[0], -.05, .05) * .8
        return lay(P[0])
    put = lambda m, at, p, **k: C.add(m.turn(at[1], at[0]), p, **k)
    # two valves for fuel and air side by side behind the door on the right: collar, poppet, spring clip
    zf = S.doorZ[1] - .17
    for dz in (.062, -.062):
        at = flank(zf + dz, S.belt - .050, -1)
        put(spun([[.030, -.020], [.046, -.020], [.046, .004], [.041, .007], [.033, .007], [.030, .003]], 44, .002), at, "anodised"); put(spun([[.0, -.012], [.030, -.012], [.030, -.008], [.012, -.005], [.010, .001], [.0, .002]], 32, .0015), at, "steel")
        for w in np.arange(3) * 2 * np.pi / 3: put(mesh_box((0, 0, 0), (.004, .0045, .0075)).shift((.004, .0375 * np.cos(w), .0375 * np.sin(w))), at, "red", small=True)
    # pull for the extinguisher and switch for the battery before the screen, each a handle on a plate
    for x, p in ((.52, "red"), (.43, "anodBlue")):
        at = roof(x, S.cowl[0] + .11); put(board(rounded([[-.026, -.020], [.026, -.020], [.026, .020], [-.026, .020]], .006, 4), "x", -.002, .0025, .0008), at, "plastic", small=True); put(tube(np.array([[.002, 0, 0], [.016, 0, 0]]), .0045, 10), at, "steel", small=True); ring = np.array([[.016, .0135 * np.cos(w), .0135 * np.sin(w)] for w in np.linspace(0, 2 * np.pi, 25)[:-1]]); put(tube(ring, .0032, 8, closed=True), at, p, small=True)
    # lit number and three lamps of the place in the class, in a housing on the flank
    for s in (1, -1):
        at = flank(S.doorZ[1] - .050, S.belt - .015 - .30 * 0, s); put(board(rounded([[-.014, -.046], [.014, -.046], [.014, .046], [-.014, .046]], .006, 4), "x", -.006, .0065, .002), at, "trim")
        for k in (-1, 0, 1): put(spun([[.0, .0045], [.0095, .0045], [.0095, .0075], [.0, .0095]], 20, .001).shift((0, 0, k * .028)), at, "drl", small=True)
    # camera in its pod, puck of the positioning and a short aerial of the telemetry on the roof
    at = roof(0, S.glassZ[0] - .030); pod = lambda P: ((np.abs(P[:, 1] / .034) ** 2.4 + np.abs(P[:, 0] / .030) ** 2.4 + np.abs(P[:, 2] / .020) ** 2.4) ** (1 / 2.4) - 1) * .018
    q, n = at[0], at[1][:, 0]; Q = np.c_[n, np.cross([1.0, 0, 0], n), [1.0, 0, 0]]; Q = Q if np.linalg.det(Q) > 0 else Q * [1, -1, 1]; C.add(mesh(lambda P: np.maximum(pod(P * [1, .50, 1]), -P[:, 0] - .004), (-.01, -.08, -.03), (.04, .08, .03), .0032, 900).turn(Q, q), "mirrorPod"); ahead = Q[:, 1] if Q[2, 1] > 0 else -Q[:, 1]; C.add(spun([[.0, -.004], [.012, -.004], [.012, .004], [.0095, .005], [.0, .004]], 24, .0008).turn(np.c_[ahead, n, np.cross(ahead, n)], q + n * .014 + ahead * .0655), "lens", small=True)
    at = roof(-.36, S.glassZ[0] - .10); put(spun([[.0, -.002], [.034, -.002], [.034, .006], [.028, .012], [.0, .014]], 40, .003), at, "plastic", small=True); put(spun([[.0345, -.002], [.039, -.002], [.039, .0015], [.0345, .0015]], 40, .0005), at, "seal", small=True)
    # the floor: skid blocks of laminate with their bolts, sockets for the jack
    for z0, z1, w in ((A + .10, A - .38, .11), (.18, -.30, .11), (B + .34, B - .10, .11)):
        for x in ((-.34, .34) if z0 > .5 else (0,)): C.add(board(rounded([[x - w, z1], [x + w, z1], [x + w, z0], [x - w, z0]], .030, 5), "y", .0505, .0600, .002), "skid"); [C.add(spun([[.0, 0], [.009, 0], [.009, .002], [.0, .003]], 6, .0005).turn(np.array([[0, 0, 1.0], [-1, 0, 0], [0, -1, 0]])).shift((x + e * w * .6, .0508, z_)), "steel", small=True) for e in (-1, 1) for z_ in (z0 - .05, z1 + .05)]
    # hoses of cool air to the front brakes, seen through the spokes: a bell at the upright and a corrugated pipe to the nose
    for s in (1, -1):
        x = S.track[0] / 2 - .155; c = np.array([s * x, .3475, A]); C.add(spun([[.055, -.004], [.135, -.030], [.140, -.030], [.140, -.024], [.060, .004], [.055, .004]], 48, .0015).turn(np.eye(3) if s > 0 else rot(ry=np.pi)).shift(c - [s * .012, 0, 0]), "carbon", small=True)
        pipe = way(np.array([c + [-s * .03, .02, .09], c + [-s * .09, .02, .17], c + [-s * .17, -.02, .30], c + [-s * .24, -.05, .46]]), 120); C.add(tube(pipe, .036 + .0024 * np.cos(np.arange(120) * np.pi / 2), 16), "hose", small=True)

def wing_kit(C, S, zW, y, span):
    """Bolts and the row of holes that set the angle of the wing, a strip of metal along its rear edge."""
    for s in (1, -1):
        for z, yy in ((zW + .085, y - .012), (zW - .020, y + .020), (zW - .165, y + .028), (zW - .105, y - .070)):
            C.add(spun([[.0, .0028], [.0068, .0028], [.0068, .0062], [.0052, .0078], [.0, .0078]], 6, .0007).turn(rot(ry=0 if s > 0 else np.pi)).shift((s * span / 2, yy, z)), "steel", small=True)
        for k in range(7): C.add(spun([[.0, .0029], [.0032, .0029], [.0032, .0034], [.0, .0034]], 12, .0001).turn(rot(ry=0 if s > 0 else np.pi)).shift((s * span / 2, y - .052 + k * .0105, zW - .075 - k * .004)), "dark", small=True)
