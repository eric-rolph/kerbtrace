"""The roadster's cockpit: tub, dashboard, cage, seat, nets and all that a driver of the cup has round them."""
from shop import *
from parts import *

X = .355 # the driver sits on the left
def inside_(C, q, body, pane, COCKPIT):
    flr, top = .185, .84
    # the bare tub, a room seen from within: floor, walls, tunnel, firewall, bulkhead
    tunnel = lambda P: smax(np.abs(P[:, 0]) - .125 + .10 * (P[:, 1] - flr), P[:, 1] - .385 - .05 * step(.1, .6, P[:, 2]), .06); sill = lambda P: smax(.630 - np.abs(P[:, 0]), P[:, 1] - .300, .03)
    well = lambda P: smax(P[:, 2] + .62 - 9 * 0, np.full(len(P), -1.0), .01); room = box((0, .62, .12), (.705, .435, .84), .05); shelf = lambda P: smax(P[:, 2] + .60, P[:, 1] - .62, .03) # behind the seats a shelf over the tank
    f = lambda P: -less(room, tunnel, sill, shelf, k=.02)(P); m = mesh(lambda P: -f(P), (-.75, .15, -.76), (.75, 1.10, 1.0), .012, int(9000 * q)).flip(); m, _ = cut(m, lambda P: top - .012 * 0 - P[:, 1]); C.add(m, "tub")
    for z in (-.35, -.12, .12, .36): C.add(mesh(lambda P, z=z: np.maximum(np.abs(P[:, 2] - z) - .012, room(P) + .004) * 1.0 if False else box((.38, flr + .004, z), (.235, .006, .010), .004)(P), (.12, flr - .01, z - .02), (.64, flr + .02, z + .02), .005, 160), "tub", lr=True, small=True) # beads pressed into the floor
    dashboard(C, q); cage(C, body); seat(C, X, flr + .075, -.235, tris=int(9000 * q), harness=(.800, -.560)); C.on = 9; steering(C, (X, .790, .085), .34, .158); C.on = 0
    for s in (-.13, .13): C.add(mesh(box((X + s, flr + .030, -.10), (.012, .028, .22), .004), (X + s - .02, flr - .005, -.35), (X + s + .02, flr + .07, .15), .007, 160), "steel")
    # pedals, foot plate, lever of the gearbox, its cable, the crash recorder flat on the tunnel
    for dx, w, h in ((.105, .026, .034), (.0, .030, .034), (-.100, .022, .060)):
        grid(C, w, h, rot(rx=.50), (X + dx, flr + .150, .630), .0052, .020, .005); C.add(tube(np.array([[X + dx, flr + .15, .638], [X + dx, flr + .30, .700], [X + dx, flr + .42, .735]]), .009, 8), "steel")
    grid(C, .17, .12, rot(rx=1.15), (X, flr + .045, .56))
    C.on = 10; C.add(tube(way([[.035, .40, .10], [.04, .52, .115], [.055, .63, .085]], 14), .0085, 10), "steel"); C.add(mesh(capsule((.056, .630, .085), (.062, .690, .070), .021, .018), (.02, .59, .03), (.10, .73, .12), .004, 500), "suede"); C.on = 0; C.add(mesh(smoothcone((.035, .385, .10)), (-.06, .37, 0), (.13, .48, .2), .005, 700), "rubber")
    C.add(mesh(box((0, 0, 0), (.040, .020, .060), .006), (-.05, -.03, -.07), (.05, .03, .07), .005, 200).shift((-.01, .415, -.16)), "anodBlue"); cable(C, [[-.01, .42, -.22], [-.03, .41, -.32], [-.02, .42, -.48], [-.10, .36, -.58]], .0045)
    # where the passenger sat: box of ballast with the cooling suit's on it, the extinguisher before it
    C.add(mesh(join(box((-.37, flr + .050, -.26), (.19, .045, .17), .006), box((-.37, flr + .098, -.26), (.20, .005, .18), .004)), (-.60, flr - .01, -.46), (-.14, flr + .12, -.06), .008, 500), "alu"); C.add(mesh(join(box((-.37, flr + .205, -.26), (.165, .095, .130), .022), box((-.37, flr + .290, -.26), (.172, .018, .137), .014)), (-.56, flr + .09, -.42), (-.18, flr + .33, -.10), .007, 900), "cooler")
    for z in (-.33, -.19): C.add(ribbon(way([[-.575, flr + .06, z], [-.548, flr + .20, z], [-.50, flr + .312, z], [-.37, flr + .316, z], [-.24, flr + .312, z], [-.192, flr + .20, z], [-.165, flr + .06, z]], 60), .026, .002, across=(0, 0, 1)), "belt", small=True)
    for d in (0, .022): cable(C, [[-.20, flr + .25, -.20 + d], [-.10, flr + .30, -.15 + d], [.05, .47, -.10 + d], [.14, .46, -.18 + d]], .007, "hoseBlue")
    bottle(C, (-.37, flr + .080, .16)); cable(C, [[-.17, flr + .08, .16], [-.13, .34, .24], [-.15, .50, .42], [-.40, .60, .55]], .005, "alu")
    net(C, [(.556, 1.105, -.085), (.532, 1.150, -.515), (.628, .872, -.525), (.655, .838, .120)], 6, 5)
    for p, e in (((.150, .88, -.50), (.055, .655, .250)), ((.150, 1.02, -.52), (.060, .665, .250)), ((.150, .72, -.48), (.050, .640, .250))): C.add(ribbon(np.linspace(p, e, 9), .038, .002, across=(0, 1, 0)), "net")
    C.add(tube(np.array([[.055, .655, .25], [.05, .652, .285]]), .005, 7), "steel", small=True); C.add(tube(np.array([[.052, .645, .262], [.060, .600, .240], [.048, .560, .245], [.040, .600, .262]]), .004, 6, r2=.010), "strap", small=True)
def smoothcone(c): return turned([[0, 0], [.055, 0], [.052, .010], [.040, .022], [.042, .030], [.028, .044], [.030, .052], [.014, .070], [.0, .070]], "y", c)

def dashboard(C, q):
    prof = rounded([[.600, .872], [.300, .868], [.245, .838], [.240, .775], [.285, .700], [.262, .640], [.275, .560], [.330, .520], [.60, .56]], [.02, .05, .03, .03, .03, .03, .03, .03, .02])
    base = slab(prof[:, ::1], "x", -.655, .655, .022); g = inside(prof)
    def pad(P): k = np.abs(P[:, 0]); z = P[:, 2] - .050 * (k / .65) ** 2.5 * 1.0; w = np.maximum(k - .640, 0); return np.hypot(np.maximum(g(np.c_[z, P[:, 1] - .012 * (1 - (k / .65) ** 2)]) + .018, 0), w) - .018 + np.minimum(g(np.c_[z, P[:, 1]]) + .018, 0)
    hood = lambda P: smax((((P[:, 0] - X) / .190) ** 2 + ((P[:, 1] - .855) / .072) ** 2 + ((P[:, 2] - .345) / .150) ** 2 - 1) * .045, .80 - P[:, 1], .02)
    nook = box((X, .815, .215), (.118, .066, .072), .020); vents = [rod((x, y, .15), (x, y, .285), .038, .003) for x, y in ((-.57, .765), (.035, .775), (-.105, .775))]; radio = box((-.035, .600, .245), (.100, .030, .030), .006); plate = box((-.33, .765, .232), (.150, .052, .014), .010)
    f = less(join(pad, hood, k=.045), nook, *vents, radio, plate, k=.006); C.add(mesh(f, (-.70, .49, .19), (.70, .95, .68), .0075, int(15000 * q)), "dash"); del base
    for x, y in ((-.57, .765), (.035, .775), (-.105, .775)): # round nozzles with a cross of vanes
        C.add(mesh(join(less(rod((x, y, .236), (x, y, .262), .0385, .003), rod((x, y, .20), (x, y, .30), .032, .001)), box((x, y, .254), (.033, .0022, .010), .001), box((x, y, .254), (.0022, .033, .010), .001), *[box((x, y + e, .258), (.030, .0012, .008), .0008) for e in (-.014, .014)]), (x - .045, y - .045, .225), (x + .045, y + .045, .275), .0026, 1500), "nozzle")
    # the display in its own housing, lamps for shifting above it
    T = rot(rx=.16); at = np.array([X, .836, .258]); C.add(mesh(less(box((0, 0, .012), (.096, .060, .018), .010), box((0, -.002, -.010), (.080, .046, .012), .004), k=.002), (-.11, -.07, -.02), (.11, .07, .04), .0035, 1300).turn(T, at), "plastic"); g_ = sheet(lambda u, v: np.c_[(u - .5) * .160, (v - .5) * .092 - .002, 0 * u + .0005], 1, 1); C.add((g_ if g_.N[0, 2] < 0 else g_.flip()).turn(T, at), "display", see=False)
    for k in range(10): C.add(mesh(rod((0, 0, 0), (0, 0, .006), .0038, .0015), (-.006, -.006, -.002), (.006, .006, .008), .0016, 60).turn(T, at + T @ np.array([(k - 4.5) * .0150, .0525, -.0095])), ("btnGreen", "btnGreen", "btnGreen", "btnYellow", "btnYellow", "btnYellow", "btnRed", "btnRed", "btnBlue", "btnBlue")[k], small=True)
    # carbon plate before the passenger's place: main switch, ignition, starter, pumps, lamps, wipers, extinguisher
    P0 = np.array([-.33, .765, .2335]); B = rot(ry=np.pi); C.add(board(rounded([[-.148, -.050], [.148, -.050], [.148, .050], [-.148, .050]], .006, 4), "z", -.002, .002, .0012, at=P0), "carbon")
    for a in (-.138, .138):
        for b in (-.042, .042): C.add(mesh(rod((0, 0, 0), (0, 0, .004), .0045, .001), (-.006, -.006, -.001), (.006, .006, .006), .0016, 70).turn(B, P0 + [a, b, -.002]), "steel", small=True)
    for k in range(5): toggle(C, P0 + [.100 - k * .034, .018, -.002], B, guard=k == 0)
    for k, p in enumerate(("btnGreen", "btnWhite", "btnBlue")): C.add(mesh(rod((0, 0, 0), (0, 0, .009), .009, .002), (-.012, -.012, -.001), (.012, .012, .012), .0022, 200).turn(B, P0 + [.090 - k * .036, -.022, -.002]), p, small=True)
    C.add(mesh(join(rod((0, 0, 0), (0, 0, .020), .017, .002), box((0, 0, .026), (.006, .020, .010), .003)), (-.022, -.022, -.001), (.022, .022, .04), .003, 420).turn(B, P0 + [-.080, -.004, -.002]), "btnRed"); C.add(mesh(rod((0, 0, 0), (0, 0, .016), .013, .003), (-.016, -.016, -.001), (.016, .016, .02), .003, 200).turn(B, P0 + [-.122, -.004, -.002]), "btnRed", small=True)
    C.add(board(rounded([[-.135, .562], [.065, .562], [.065, .640], [-.135, .640]], .012, 4), "z", .249, .262, .003), "plastic")
    for x in (-.085, -.035, .015): knob(C, np.array([x, .600, .249]), B)
    for x in (-.50, -.46): knob(C, np.array([x, .600, .268]), B, .011, .012, "anodised")
    C.add(mesh(box((0, 0, 0), (.055, .004, .030), .003), (-.06, -.01, -.04), (.06, .01, .04), .004, 120).shift((-.05, .893, .40)), "plastic", small=True); cable(C, [[-.05, .895, .43], [-.09, .893, .50], [-.16, .885, .56]], .003) # aerial of the timing box

def cage(C, body):
    z = -.560; hoop = [[.635, .19, z], [.635, .86, z], [.600, .985, z], [.480, 1.222, z], [0, 1.246, z]]; full = hoop + [[-a, b, c] for a, b, c in hoop[-2::-1]]; bar(C, full, .0222, soft=.065)
    front = [[.650, .19, .50], [.655, .80, .480], [.612, .872, .378], [.512, 1.165, .003], [.480, 1.206, -.082], [.470, 1.212, z]]; bar(C, front, .0222, lr=True, soft=.040, pad=None)
    bar(C, [[.512, 1.165, .003], [0, 1.184, -.002], [-.512, 1.165, .003]], .0190, soft=.10); bar(C, [[.655, .755, .485], [-.655, .755, .485]], .0190); bar(C, [[.632, .800, z], [-.632, .800, z]], .0190) # above the screen, under the dashboard, the bar of the belts
    bar(C, [[.455, 1.205, z], [.445, .965, -.93], [.440, .60, -1.06]], .0190, lr=True, soft=.05); bar(C, [[.440, 1.205, z], [-.625, .235, z]], .0190); bar(C, [[-.452, 1.105, -.735], [.444, .960, -.935]], .0160)
    bar(C, [[.490, 1.222, -.325], [.600, .985, z + .012]], .0160, lr=True, soft=.02) # the short brace over the window
    for y, o in ((.630, .028), (.480, .040), (.330, .030)): bar(C, [[.635, y, z + .01], [.690 + o * .4, y - .008, -.34], [.690 + o * .4, y - .022, .24], [.654, y - .030, .480]], .0175, lr=True, soft=.09)
    for s in (1, -1): # beads where tubes meet
        for at, d, r in (([s * .470, 1.212, z + .020], (0, 0, 1), .0222), ([s * .455, 1.200, z - .018], (0, -.5, -.8), .0190), ([s * .632 - s * .018, .800, z], (1, 0, 0), .0190), ([s * .512 - s * .016, 1.165, .003], (1, 0, 0), .0190), ([s * .635, .630, z + .024], (0, 0, 1), .0175), ([s * .635, .480, z + .024], (0, 0, 1), .0175), ([s * .635, .330, z + .024], (0, 0, 1), .0175)): weld(C, at, d, r)
    C.add(tube(np.array([[.4755, 1.209, -.16], [.471, 1.2115, -.48]]), .034, 16), "foam"); C.add(tube(np.array([[-.4755, 1.209, -.16], [-.471, 1.2115, -.48]]), .0228, 16), "cage", small=True)
    for zz in (-.22, .12): bar(C, [[.702, .622, zz], [.706, .315, zz]], .0140, lr=True)
    bar(C, [[.650, .30, .50], [.60, .34, .78], [.55, .36, .93]], .0190, lr=True, soft=.03)
    for p in ((.635, .190, z), (.650, .190, .50)): foot(C, p)
    for s in (1, -1): # where the stays go through the deck
        p = settle(body, np.array([[s * .4455, .94, -.945]]), 8)[0]; n = unit(grad(body, p[None]))[0]; R = np.c_[unit(np.cross(n, [0, 0, 1.0])), n, unit(np.cross(unit(np.cross(n, [0, 0, 1.0])), n))]; C.add(mesh(turned([[.019, .0], [.040, .0], [.040, .003], [.030, .010], [.019, .012]], "y"), (-.05, -.004, -.05), (.05, .02, .05), .003, 500).turn(R, p), "rubber")
    # wide mirror, camera on the right, lamp of the radio, clamps and wires
    C.add(mesh(box((0, 0, 0), (.190, .030, .010), .009), (-.20, -.04, -.02), (.20, .04, .02), .005, 500).turn(rot(rx=-.20), (.06, 1.092, -.030)), "plastic"); g = sheet(lambda u, v: np.c_[(u - .5) * .365, (v - .5) * .050, 0 * u - .0104 - .010 * (1 - (2 * u - 1) ** 2) * 0], 6, 1); g = g if g.N[0, 2] < 0 else g.flip(); C.add(g.turn(rot(rx=-.20), (.06, 1.092, -.030)), "mirror", see=False)
    for x in (-.06, .18): C.add(spun([[.0192, -.009], [.0250, -.009], [.0250, .009], [.0192, .009]], 32, .0015).shift((x, 1.1835 - .022 * (x / .512) ** 2, -.0015)), "plastic"); C.add(tube(np.array([[x, 1.163, -.004], [x, 1.112, -.026]]), .006, 10), "plastic")
    C.add(mesh(join(box((-.20, 1.160, -.52), (.020, .026, .030), .006), rod((-.20, 1.166, -.495), (-.20, 1.166, -.480), .013, .002), capsule((-.20, 1.185, -.53), (-.20, 1.235, -.555), .007)), (-.24, 1.12, -.58), (-.16, 1.27, -.46), .0035, 700), "plastic", small=True); cable(C, [[-.20, 1.15, -.55], [-.30, 1.19, -.585], [-.46, 1.195, -.585], [-.585, 1.0, -.585], [-.615, .80, -.585], [-.60, .40, -.585]], .0035)
    for p in ([-.33, 1.214, z], [-.56, 1.06, z], [-.613, .93, z], [-.637, .70, z], [-.637, .48, z]): C.add(mesh(rod((-.004, 0, 0), (.004, 0, 0), .0245, .001), (-.01, -.03, -.03), (.01, .03, .03), .003, 160).turn(rot(rz=0 if p[1] > 1.2 else 1.0 if p[1] > .95 else 1.57), p), "belt", small=True)
