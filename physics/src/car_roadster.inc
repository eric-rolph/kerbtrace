	// The roadster cup (docs/CLASSES.md): 1140 kg with its
	// driver and fuel (1123 kg at the least, all included [S]), 135 kW, six
	// gears, slicks 215/610 R17, hardly any downforce, no aids. S: from a public
	// homologation sheet or specification, E: our estimate.
	[SIM_CAR_ROADSTER] = {
	.half_extent_x = 0.8675f,
	.half_extent_y = 0.50f,
	.half_extent_z = 1.9575f,
	.mass = 1140.0f,

	// Force over speed squared (N s²/m²): a drag area of 0.66 m², a lift area of 0.10 m² [E].
	.drag_coef = 0.400f,
	.aero_cl_front = 0.018f,
	.aero_cl_rear = 0.043f,

	.hardpoint_y = -0.25f,
	.track_half = 0.750f, // 1495 mm in front, 1505 mm behind [S]
	.wheelbase_half = 1.155f,
	.rest_length = 0.31f,
	.max_travel = 0.145f,
	.wheel_radius = 0.305f, // 215/610 R17 [S]
	// Springs of 88 and 53 N/mm [S] over the levers of a double wishbone and a multi-link axle [E].
	.spring_k_front = 46000.0f,
	.spring_k_rear = 33000.0f,
	.damper_bump_front = 3300.0f,
	.damper_rebound_front = 5000.0f,
	.damper_bump_rear = 2700.0f,
	.damper_rebound_rear = 4200.0f,
	.heave_k_front = 60000.0f, // the bump stops
	.heave_k_rear = 50000.0f,
	.heave_gap = 0.040f,
	.heave_c_front = 0.0f,
	.heave_c_rear = 0.0f,
	.rc_height_front = 0.050f,
	.rc_height_rear = 0.100f,
	.anti_dive_frac = 0.20f,
	.anti_squat_frac = 0.16f,

	.unsprung_mass = 30.0f,
	.tire_k = 205000.0f,
	.tire_c = 300.0f,

	.camber_static_front = -0.05235988f, // -3.0 deg
	.camber_static_rear = -0.03839724f,	 // -2.2 deg
	.camber_bump_gain = -0.45f,
	.caster_angle = 0.11344640f, // 6.5 deg
	.kpi_angle = 0.15707963f,
	.toe_in_front = -8.7266462e-4f,
	.toe_in_rear = 2.2689280e-3f,
	.toe_bump_gain_rear = 0.045f,
	// 1020 kg of sprung mass, 52 % on the front: 2602 N a wheel in front, 2400 N behind.
	.settle_comp_front = 0.056565f,
	.settle_comp_rear = 0.072730f,
	.ride_front = 0.544430f,
	.ride_rear = 0.529230f,
	.com_height = 0.470f,
	.camber_thrust = 0.10f,

	// A narrow slick on a light car: most grip at 7 deg and 9 % of slip, and it
	// lets go gently.
	.brush_x_gain = 1.15f,
	.brush_y_flex = 0.68f,
	.brush_cp = 6.1e6f,
	.brush_a0 = 0.074f,
	.brush_fz0 = 2800.0f,
	.brush_mu_s = 1.575f,
	.mu_long = 0.055f,
	.mu_front = 1.025f,
	.mu_rear = 1.000f,
	.stiff_front = 1.00f,
	.stiff_rear = 1.02f,
	.brush_mu_k_ratio = 0.78f,
	.brush_stribeck = 1.60f,
	.brush_stribeck_vel = 0.55f,
	.brush_slide_wet = 0.16f,
	.max_load = 20000.0f,
	.slip_v_min = 0.8f,
	.wheel_inertia = 0.95f,

	.thermal_t_start = 55.0f, // no blankets
	.thermal_brake_start = 120.0f,
	.thermal_slip_share = 0.58f,
	.thermal_t_amb = 25.0f,
	.thermal_t_opt = 75.0f,
	.thermal_c_surf = 1900.0f,
	.thermal_c_core = 9500.0f,
	.thermal_h_conv = 0.0075f,
	.thermal_g_tire = 110.0f,
	.thermal_g_brake = 30.0f,
	.thermal_c_brake = 5200.0f, // iron discs
	.thermal_h_core_amb = 0.010f,
	.thermal_t_track = 30.0f,
	.thermal_h_track = 0.022f,
	.thermal_t_shed = 92.0f,
	.thermal_h_shed = 0.007f,

	// Six gears [S]: 77, 108, 139, 169, 198 and 225 km/h at the limiter [E].
	.gear_ratios = { -11.0f, 11.2f, 8.0f, 6.2f, 5.1f, 4.35f, 3.83f, 3.83f, 3.83f },
	.gear_torque = { 220.0f, 220.0f, 220.0f, 220.0f, 220.0f, 220.0f, 220.0f, 220.0f, 220.0f },
	.gear_torque_wet = 0.0f,
	.driveline_eff = 0.91f,
	// 205 Nm at 4200, 135 kW at 7000 rpm [S: power and limiter].
	.engine_rpm_pts = { 1000.0f, 2500.0f, 4200.0f, 5600.0f, 6600.0f, 7350.0f, 7550.0f },
	.engine_trq_pts = { 135.0f, 184.0f, 205.0f, 200.0f, 191.0f, 176.0f, 40.0f },
	.engine_inertia = 0.13f,
	.idle_omega = 94.24778f,
	.clutch_omega = 115.19173f,
	.clutch_hold_omega = 502.65482f, // 4800 rpm
	.clutch_min = 0.9f,
	.creep_throttle = 0.0f,
	.limiter_omega = 785.39816f, // 7500 rpm
	.overrev_omega = 816.81409f,
	.eb_torque_idle = -12.0f,
	.eb_torque_red = -48.0f,
	.eb_fade_throttle = 0.10f,
	.eb_slip_lo = 0.03f,
	.eb_slip_hi = 0.09f,
	.lsd_preload = 70.0f,
	.lsd_power_lock = 0.36f,
	.lsd_coast_lock = 0.28f,
	.lsd_viscous_omega = 2.4f,
	.shock_k = 0.7f,
	.shock_max = 260.0f,
	.shift_push = 14.0f,

	.arb_front = 19000.0f,
	.arb_rear = 12500.0f,

	.k_load = 0.120f,
	.load_clamp_lo = 0.70f,
	.load_clamp_hi = 1.12f,

	.relax_len = 0.30f,
	.relax_tau_max = 0.05f,

	// 67 % in front; the full pedal locks the front wheels first, at any speed.
	.brake_torque_front = 1850.0f,
	.brake_torque_rear = 800.0f,
	.brake_rear_hold = 800.0f,
	.brake_rear_aero = 0.0f,
	.brake_rear_wet = 0.0f,
	.handbrake_torque = 2200.0f,

	// no battery, no movable wing
	.ers_capacity = 1.0f,
	.ers_power = 1.0f,
	.ers_torque_max = 0.0f,
	.ers_speed = 1000.0f,
	.drs_drag = 1.0f,
	.drs_front_aero = 1.0f,
	.drs_rear_aero = 1.0f,
	.drs_travel = 0.12f,

	.wear_energy = 2.6e7f,
	.flat_metres = 70.0f,

	.max_steer = 0.5235988f,

	.ffb_caster_trail = 0.024f,
	.ffb_scrub_radius = 0.010f,
	.ffb_steering_ratio = 13.5f,

	.box_mass = 640.0f,
	.box_y = -0.314f,
	.parts = {
		{ 170.0f, { 0.0f, -0.32f, 0.70f } },  // engine behind the front axle
		{ 85.0f, { 0.0f, -0.25f, -0.25f } },  // driver
		{ 35.0f, { 0.0f, -0.35f, -0.75f } },  // fuel
		{ 90.0f, { 0.0f, -0.42f, -0.20f } },  // gearbox and differential
	},
	.gears = 6,
	.abs_slip = 0.0f,
	.tc_slip = 0.0f,
	},
