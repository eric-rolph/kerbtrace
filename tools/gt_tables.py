"""Writes the tables of the GT cars for the kernel (physics/src/car_gt.inc) from what sets each of them apart.

   python tools/gt_tables.py

Every car: its layout decides where the weight sits, the weight and the downforce decide the springs, the engine its torque curve.
The numbers stand in docs/CLASSES.md. Masses with driver (80 kg) and 50 kg of fuel. Change a car here, never in the .inc.
"""
import math, os
G = 9.81
# power at the crank (kW) over engine speed: how it gets there is the character of the engine. All of them breathe through a limit.
CARS = [
 # id       wb    front mass kW   limit  curve: (rpm, share of full power)...                                                                  lift drag frontshare  sf sr springs  arb f r   mu f r    brake f   engine z, mass   diff(pre, power, coast)
 dict(id="FALKEN", wb=2.51, f=.400, m=1387, kw=400, lim=9200, pts=[(2500, .27), (4500, .53), (6000, .76), (7300, .94), (8300, 1.0), (9100, .97)], cl=2.68, cd=1.06, af=.390, sf=118, sr=152, af_=52, ar_=34, mu=(1.000, 1.030), bf=.56, ez=-1.42, em=205, lsd=(110, .42, .34), eb=-62, inertia=.11, com=.455),
 dict(id="LUPO",   wb=2.66, f=.430, m=1415, kw=399, lim=7500, pts=[(2000, .28), (3500, .58), (4800, .84), (5800, .98), (6600, 1.0), (7400, .96)], cl=2.79, cd=1.10, af=.415, sf=130, sr=148, af_=46, ar_=40, mu=(1.015, 1.010), bf=.58, ez=-.72, em=190, lsd=(95, .36, .30), eb=-46, inertia=.12, com=.445),
 dict(id="TORO",   wb=2.65, f=.420, m=1405, kw=400, lim=8500, pts=[(2500, .28), (4500, .56), (6000, .80), (7200, .96), (7900, 1.0), (8400, .98)], cl=2.94, cd=1.13, af=.425, sf=138, sr=156, af_=50, ar_=40, mu=(1.010, 1.012), bf=.58, ez=-.70, em=235, lsd=(100, .38, .32), eb=-58, inertia=.13, com=.440),
 dict(id="BISON",  wb=2.72, f=.490, m=1402, kw=418, lim=7600, pts=[(2000, .30), (3500, .57), (5000, .82), (6200, .97), (6900, 1.0), (7500, .97)], cl=2.67, cd=1.02, af=.455, sf=128, sr=136, af_=42, ar_=39, mu=(1.000, 1.016), bf=.61, ez=.92, em=230, lsd=(120, .40, .30), eb=-64, inertia=.18, com=.470),
 dict(id="LANCE",  wb=2.72, f=.420, m=1411, kw=405, lim=8200, pts=[(2500, .32), (4200, .59), (5600, .82), (6900, .97), (7600, 1.0), (8100, .98)], cl=2.78, cd=1.08, af=.405, sf=122, sr=142, af_=44, ar_=36, mu=(1.005, 1.020), bf=.58, ez=-.78, em=215, lsd=(105, .40, .34), eb=-60, inertia=.14, com=.445),
 dict(id="SABRE",  wb=2.70, f=.490, m=1402, kw=409, lim=7200, pts=[(2000, .33), (3200, .60), (4500, .88), (5500, 1.0), (6300, 1.0), (7100, .95)], cl=2.73, cd=1.07, af=.455, sf=130, sr=140, af_=41, ar_=40, mu=(1.000, 1.010), bf=.61, ez=.86, em=215, lsd=(115, .40, .32), eb=-48, inertia=.16, com=.455),
 dict(id="ISEN",   wb=2.86, f=.490, m=1409, kw=412, lim=7200, pts=[(2000, .31), (3300, .60), (4600, .87), (5600, .99), (6300, 1.0), (7100, .96)], cl=2.75, cd=1.09, af=.452, sf=121, sr=134, af_=39, ar_=40, mu=(1.000, 1.010), bf=.60, ez=.98, em=200, lsd=(110, .38, .32), eb=-50, inertia=.14, com=.460),
]
R, KT, WU = .3475, 290000.0, 44.0
def table(c):
    out = []; p = lambda k, v: out.append(f"\t.{k} = {v},"); num = lambda v: (lambda s: s + ("" if "." in s or "e" in s else ".0") + "f")(f"{v:.6g}")
    f = lambda k, v: p(k, num(v)); arr = lambda k, v: p(k, "{ " + ", ".join(num(x) for x in v) + " }")
    ms = c["m"] - 4 * WU; zs = (c["f"] - .5) * 1.13 * c["wb"] * c["m"] / ms # unsprung mass lies evenly on both axles
    lf = (.5 + zs / c["wb"]) * ms * G / 2; lr = ms * G / 2 - lf; kf, kr = c["sf"] * 1e3, c["sr"] * 1e3; rest = .285; sf, sr = lf / kf, lr / kr; ride = lambda s, l: rest - s + R - (l + WU * G) / KT; rf, rr = ride(sf, lf), ride(sr, lr); org = (rf + rr) / 2 + .25 # the body's origin over the road
    eng = (c["em"], -.34, c["ez"]); drv = (80, -.33, -.12 if c["ez"] > 0 else .10); fuel = (50, -.36, -.95 if c["ez"] > 0 else -.10 if c["ez"] > -1 else 1.0); gz = (-1.25 if c["ez"] > 0 else c["ez"] - .55); rest_m = 150; bm = ms - sum(x[0] for x in (eng, drv, fuel)) - rest_m; gz = (zs * ms - sum(x[0] * x[2] for x in (eng, drv, fuel))) / rest_m; gz_ = max(-1.9, min(1.9, gz)); rest_ = (rest_m, -.45, gz)
    parts = [eng, drv, fuel, rest_]; by = ((c["com"] - org) * ms - sum(x[0] * x[1] for x in parts)) / bm
    peak = [c["kw"] * 1e3 * s / (rpm * 2 * math.pi / 60) for rpm, s in c["pts"]]; rp = [x for x, _ in c["pts"]] + [c["lim"] + 60]; tq = peak + [peak[5] * .30]; lim = c["lim"] * 2 * math.pi / 60; v = [108, 139, 171, 209, 248, 291]; gears = [lim / (x / 3.6 / R) for x in v]; roh = .5 * 1.20
    p("half_extent_x", "1.0f"); p("half_extent_y", "0.50f"); f("half_extent_z", c["wb"] / 2 + .98); f("mass", c["m"]); f("drag_coef", roh * c["cd"]); f("aero_cl_front", roh * 1.20 * c["cl"] * c["af"]); f("aero_cl_rear", roh * 1.20 * c["cl"] * (1 - c["af"]))
    f("hardpoint_y", -.25); f("track_half", .824); f("wheelbase_half", c["wb"] / 2); f("rest_length", rest); f("max_travel", .115); f("wheel_radius", R); f("spring_k_front", kf); f("spring_k_rear", kr)
    cf, cr = 2 * math.sqrt(kf * lf / G), 2 * math.sqrt(kr * lr / G); f("damper_bump_front", cf * .52); f("damper_rebound_front", cf * .86); f("damper_bump_rear", cr * .50); f("damper_rebound_rear", cr * .84)
    f("heave_k_front", 130000); f("heave_k_rear", 110000); f("heave_gap", .030); f("heave_c_front", 0); f("heave_c_rear", 0); f("rc_height_front", .045); f("rc_height_rear", .085); f("anti_dive_frac", .25); f("anti_squat_frac", .22); f("unsprung_mass", WU); f("tire_k", KT); f("tire_c", 420)
    f("camber_static_front", math.radians(-3.5)); f("camber_static_rear", math.radians(-2.6)); f("camber_bump_gain", -.50); f("caster_angle", math.radians(8.5)); f("kpi_angle", math.radians(8)); f("toe_in_front", math.radians(-.06)); f("toe_in_rear", math.radians(.14)); f("toe_bump_gain_rear", .03); f("settle_comp_front", sf); f("settle_comp_rear", sr); f("ride_front", rf); f("ride_rear", rr); f("com_height", c["com"]); f("camber_thrust", .10)
    f("brush_x_gain", 1.18); f("brush_y_flex", .66); f("brush_cp", 9.4e6); f("brush_a0", .088); f("brush_fz0", 3600); f("brush_mu_s", 1.665); f("mu_long", -.065); f("mu_front", c["mu"][0]); f("mu_rear", c["mu"][1]); f("stiff_front", 1.0); f("stiff_rear", 1.06); f("brush_mu_k_ratio", .76); f("brush_stribeck", 1.60); f("brush_stribeck_vel", .55); f("brush_slide_wet", .16); f("max_load", 26000); f("slip_v_min", .8); f("wheel_inertia", 1.75)
    for k, w in dict(t_start=70, brake_start=250, slip_share=.58, t_amb=25, t_opt=88, c_surf=3100, c_core=17000, h_conv=.0095, g_tire=150, g_brake=34, c_brake=11500, h_core_amb=.012, t_track=30, h_track=.030, t_shed=106, h_shed=.009).items(): f("thermal_" + k, w)
    arr("gear_ratios", [-gears[0] * .95] + gears + [gears[-1]] * 2); arr("gear_torque", [max(tq) * 1.05] * 9); f("gear_torque_wet", 0); f("driveline_eff", .90); arr("engine_rpm_pts", rp); arr("engine_trq_pts", tq); f("engine_inertia", c["inertia"]); f("idle_omega", 157); f("clutch_omega", 190); f("clutch_hold_omega", 5200 * 2 * math.pi / 60); f("clutch_min", .9); f("creep_throttle", 0); f("limiter_omega", lim); f("rev_soft", c["lim"] - 150); f("rev_hard", c["lim"] + 50); f("overrev_omega", lim * 1.04)
    f("eb_torque_idle", -18); f("eb_torque_red", c["eb"]); f("eb_fade_throttle", .10); f("eb_slip_lo", .03); f("eb_slip_hi", .09); f("lsd_preload", c["lsd"][0]); f("lsd_power_lock", c["lsd"][1]); f("lsd_coast_lock", c["lsd"][2]); f("lsd_viscous_omega", 2.4); f("shock_k", .7); f("shock_max", 420); f("shift_push", 14); f("arb_front", c["af_"] * 1e3); f("arb_rear", c["ar_"] * 1e3); f("k_load", .088); f("load_clamp_lo", .70); f("load_clamp_hi", 1.12); f("relax_len", .34); f("relax_tau_max", .05)
    T = 4650; f("brake_torque_front", T * c["bf"]); f("brake_torque_rear", T * (1 - c["bf"])); f("brake_rear_hold", T * (1 - c["bf"])); f("brake_rear_aero", 0); f("brake_rear_wet", 0); f("handbrake_torque", 3000)
    for k, w in dict(ers_capacity=1, ers_power=1, ers_torque_max=0, ers_speed=1000, drs_drag=1, drs_front_aero=1, drs_rear_aero=1, drs_travel=.12, wear_energy=4.6e7, flat_metres=70, max_steer=.49, ffb_caster_trail=.028, ffb_scrub_radius=.012, ffb_steering_ratio=12.5).items(): f(k, w)
    f("box_mass", bm); f("box_y", by); p("parts", "{ " + ", ".join("{ %s, { 0.0f, %s, %s } }" % (num(a), num(b), num(z)) for a, b, z in parts) + " }"); p("gears", 6); f("abs_slip", .105); f("tc_slip", .095)
    return f"\t[SIM_CAR_{c['id']}] = {{ // {c['m']} kg, {c['f'] * 100:.0f} % in front, {c['kw']} kW, limit {c['lim']} rpm\n" + "\n".join(out) + "\n\t},\n", gz
here = os.path.dirname(os.path.abspath(__file__)); txt = "\t// The GT cars (docs/CLASSES.md). Written by tools/gt_tables.py: change a car there.\n"
for c in CARS:
    t, gz = table(c); txt += t; print(c["id"], "counterweight at z = %.2f m" % gz)
open(os.path.join(here, "../physics/src/car_gt.inc"), "w", encoding="utf8", newline="\n").write(txt)
