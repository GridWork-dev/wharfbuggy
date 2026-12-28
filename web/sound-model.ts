// Pure mapping from simulation state to audio intent. No Web Audio here, so the
// whole physical model is unit-testable in Bun and reusable by offline checks.

/** Optional per-frame mechanics. Every field is optional. */
export interface SoundMechanics {
	ground?: (x: number, z: number) => number;
	/**
	 * Drivetrain detail from the simulation. [0..4] per-wheel normal load in N
	 * (FL, FR, RL, RR), [4..8] per-wheel signed slip ratio, [8] motor RPM.
	 * An optional [9] is a wall or body contact force in N.
	 */
	details?: ArrayLike<number>;
	/** Signed throttle input [-1, 1]. */
	throttle?: number;
	/** Brake input [0, 1]. */
	brake?: number;
	/** Steering input [-1, 1]. Only used when the pose lacks a steering angle. */
	steer?: number;
	/** Wall-clock seconds since the previous update. */
	dt?: number;
	/** Playback rate, e.g. 0.25 for the quarter-speed button. Inferred when absent. */
	rate?: number;
	/** True while the garage or menu holds the simulation. */
	paused?: boolean;
}

export type EventKind =
	"board" | "rib" | "land" | "bottom" | "topout" | "impact" | "lash" | "servo";

export interface SoundEvent {
	kind: EventKind;
	/** Seconds after the current audio time. */
	at: number;
	/** Linear 0..1. */
	gain: number;
	/** Stereo position -1..1. */
	pan: number;
	/** Playback-rate multiplier, already including the slow-motion rate. */
	pitch: number;
	/** Variant index for buffers with several takes (board species). */
	variant: number;
}

export interface SoundFrame {
	/** False when the simulation produced no new tick for this update. */
	live: boolean;
	/** Smoothed playback rate. */
	rate: number;
	/** Motor shaft rotation, Hz, perceived (includes rate). */
	motorHz: number;
	/** Wheel rotation, Hz, perceived. */
	wheelHz: number;
	/** 0..1 normalized motor shaft speed. */
	motorSpeed: number;
	/** 0..1 motor current proxy (torque demand). */
	effort: number;
	/** 0..1 drivetrain being driven by the wheels (coast, brake). */
	overrun: number;
	/** 0..1 partial-throttle PWM audibility. Zero without throttle input. */
	pwm: number;
	/** 0..1 ESC drag-brake intensity. */
	braking: number;
	/** Forward speed, m/s on the driving clock, absolute. */
	speed: number;
	/** 0..1 rolling intensity per surface. */
	road: number;
	off: number;
	wood: number;
	/** 0..1 tonal tire squeal left and right. */
	squealL: number;
	squealR: number;
	/** 0..1 loose-surface scrub. */
	scrub: number;
	/** Squeal centre multiplier 1..1.6. */
	squealPitch: number;
	/** 0..1 steering servo motion. */
	servo: number;
	/** 0..1 suspension activity (bumps, chassis flex). */
	suspension: number;
	/** 0..1 body sliding on the ground. */
	scrape: number;
	events: SoundEvent[];
}

// Contract constants (docs/interface.md, sim/src).
export const DROOP = -0.013;
export const LOCK = (32 * Math.PI) / 180;
export const RADIUS = 0.014;
export const REDUCTION = 8;
export const MOTOR_FREE = 2000; // rad/s no-load motor speed
const HALF_TRACK = 0.035;
const HALF_BASE = 0.0525;
const BEND = 0.31;
const END = 0.55;
const ROAD = 0.105;
export const BRIDGE = {
	x0: 0.205,
	x1: 0.415,
	z0: -0.36,
	z1: 0.02,
	pitch: 0.019,
};
export const RIBS = [0.21, 0.25, 0.29];
const BOTTOM = 0.0082; // compression where the bump stop engages
const TAU = Math.PI * 2;

export type Surface = "road" | "off" | "wood";

export function surfaceAt(x: number, z: number): Surface {
	const dz = Math.max(Math.abs(z) - END, 0);
	const offset = Math.hypot(x, dz) - BEND;
	if (Math.abs(offset) > ROAD) return "off";
	if (x >= BRIDGE.x0 && x <= BRIDGE.x1 && z >= BRIDGE.z0 && z <= BRIDGE.z1)
		return "wood";
	// The ramp is cedar planks laid along the direction of travel.
	if (x >= -0.405 && x <= -0.215 && z >= 0.06 && z <= 0.18) return "wood";
	return "road";
}

/** Seam index under a contact point, or NaN off the bridge deck. */
export function boardAt(x: number, z: number) {
	if (x < BRIDGE.x0 || x > BRIDGE.x1 || z < BRIDGE.z0 || z > BRIDGE.z1)
		return Number.NaN;
	return Math.floor((z - BRIDGE.z0) / BRIDGE.pitch);
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
	const t = clamp((v - a) / (b - a));
	return t * t * (3 - 2 * t);
};
const finite = (v: number | undefined, fallback = 0) =>
	v !== undefined && Number.isFinite(v) ? v : fallback;
const wrap = (d: number) => d - Math.round(d / TAU) * TAU;

function rotate(
	q: [number, number, number, number],
	v: [number, number, number],
): [number, number, number] {
	const [x, y, z, w] = q;
	const tx = 2 * (y * v[2] - z * v[1]);
	const ty = 2 * (z * v[0] - x * v[2]);
	const tz = 2 * (x * v[1] - y * v[0]);
	return [
		v[0] + w * tx + (y * tz - z * ty),
		v[1] + w * ty + (z * tx - x * tz),
		v[2] + w * tz + (x * ty - y * tx),
	];
}

/** A small deterministic PRNG so offline renders are repeatable. */
export function rng(seed: number) {
	let s = seed >>> 0 || 1;
	return () => {
		s = (Math.imul(1664525, s) + 1013904223) >>> 0;
		return s / 4294967296;
	};
}

interface Previous {
	sim: number;
	x: number;
	z: number;
	speed: number;
	heading: number;
	steer: number;
	contacts: number;
	spin: number[];
	y: number[];
	wx: number[];
	wz: number[];
	board: number[];
	touching: boolean[];
	throttle: number;
}

export class SoundModel {
	/** Driving clock T used to normalize accelerations (1.6 live, 1 bench). */
	readonly time: number;
	private prev: Previous | undefined;
	private random: () => number;
	private rate = 1;
	private omega = [0, 0, 0, 0];
	private motor = 0;
	private accel = 0;
	private air = 0;
	private airWheel = [0, 0, 0, 0];
	private droop = DROOP;
	private restLoad = 0;
	private stale = 0;
	private frameDt = 1 / 60;
	private lastBoard = [-1, -1, -1, -1];
	private servoEnd = false;
	private servoRate = 0;
	private impactHold = 0;
	private frame: SoundFrame;

	constructor(time = 1.6, seed = 7) {
		this.time = time;
		this.random = rng(seed);
		this.frame = blank();
	}

	reset() {
		this.prev = undefined;
		this.omega = [0, 0, 0, 0];
		this.motor = 0;
		this.accel = 0;
		this.air = 0;
		this.airWheel = [0, 0, 0, 0];
		this.stale = 0;
		this.lastBoard = [-1, -1, -1, -1];
		this.servoEnd = false;
		this.servoRate = 0;
		this.impactHold = 0;
	}

	/** Advance with the newest pose. wallDt is real seconds since the previous call. */
	step(p: ArrayLike<number>, m: SoundMechanics, wallDt: number): SoundFrame {
		const f = this.frame;
		f.events.length = 0;
		const dt = clamp(finite(wallDt, 1 / 60), 0, 0.1);
		const sim = finite(p[20], Number.NaN);
		const prev = this.prev;
		const quat: [number, number, number, number] = [
			finite(p[3]),
			finite(p[4]),
			finite(p[5]),
			finite(p[6], 1),
		];
		const pos = [finite(p[0]), finite(p[1]), finite(p[2])];
		const spin = [0, 1, 2, 3].map((i) => finite(p[11 + i]));
		const wy = [0, 1, 2, 3].map((i) => finite(p[7 + i], DROOP));
		const fwd = rotate(quat, [0, 0, -1]);
		const up = rotate(quat, [0, 1, 0]);
		const heading = Math.atan2(fwd[0], -fwd[2]);
		const steer =
			p.length > 15 && Number.isFinite(p[15])
				? p[15]
				: clamp(finite(m.steer), -1, 1) * LOCK;
		const contacts = finite(p[19]);
		const wx: number[] = [];
		const wz: number[] = [];
		for (let i = 0; i < 4; i++) {
			const c = rotate(quat, [
				i % 2 ? HALF_TRACK : -HALF_TRACK,
				wy[i],
				i < 2 ? -HALF_BASE : HALF_BASE,
			]);
			wx.push(pos[0] + c[0]);
			wz.push(pos[2] + c[2]);
		}
		for (const y of wy) this.droop = Math.min(this.droop, y);

		const d = m.details;
		const hasDetails = !!d && d.length >= 9;
		const throttle =
			m.throttle === undefined ? undefined : clamp(finite(m.throttle), -1, 1);
		const brake = clamp(finite(m.brake));

		// Reset: time ran backwards or the car teleported.
		const jumped =
			prev &&
			(sim < prev.sim - 1e-6 ||
				Math.hypot(pos[0] - prev.x, pos[2] - prev.z) > 0.12);
		const fresh = !prev || jumped || !Number.isFinite(sim);
		const simDt = fresh || !prev ? 0 : sim - prev.sim;
		const live = simDt > 1e-7;

		// Playback rate: explicit, otherwise inferred from sim seconds per wall second.
		if (m.rate !== undefined && Number.isFinite(m.rate)) {
			this.rate = clamp(m.rate, 0.05, 4);
		} else if (live && dt > 0) {
			let r = simDt / dt;
			if (Math.abs(r - 1) < 0.22) r = 1;
			else if (Math.abs(r - 0.25) < 0.08) r = 0.25;
			this.rate += (clamp(r, 0.05, 2) - this.rate) * (1 - Math.exp(-dt / 0.35));
		}
		const rate = this.rate;
		if (dt > 0) this.frameDt += (dt - this.frameDt) * (1 - Math.exp(-dt / 0.4));
		// Events inside this frame land one smoothed frame late, spaced on the
		// simulation clock so seam knocks stay periodic despite frame jitter.
		const when = (t: number) =>
			clamp(this.frameDt + ((t - 1) * simDt) / Math.max(rate, 0.05), 0, 0.1);
		const paused = !!m.paused;
		this.stale = live ? 0 : this.stale + dt;
		const frozen = paused || this.stale > 0.25;

		if (fresh) {
			const roll = finite(p[16]) / RADIUS;
			this.omega = [roll, roll, roll, roll];
			this.motor = Math.abs(roll) * REDUCTION;
			this.accel = 0;
			this.air = 0;
			this.airWheel = [0, 0, 0, 0];
			this.lastBoard = [-1, -1, -1, -1];
			if (!this.restLoad && contacts >= 4) this.restLoad = finite(p[17]);
		}

		// Wheel speeds: unwrap spin around the previous estimate so 4+ rad
		// per frame at top speed does not alias.
		const loads = [0, 0, 0, 0];
		const slips = [0, 0, 0, 0];
		const touching = [false, false, false, false];
		const comp = wy.map((y) => y - this.droop);
		if (hasDetails && d) {
			for (let i = 0; i < 4; i++) {
				loads[i] = Math.max(0, finite(d[i]));
				slips[i] = finite(d[4 + i]);
				touching[i] = loads[i] > 1e-5;
			}
		} else {
			let sum = 0;
			for (let i = 0; i < 4; i++) {
				touching[i] = contacts > 0 && comp[i] > 0.00015;
				sum += touching[i] ? comp[i] : 0;
			}
			for (let i = 0; i < 4; i++)
				loads[i] = touching[i] && sum > 0 ? (finite(p[17]) * comp[i]) / sum : 0;
			const peak = finite(p[18]);
			for (let i = 0; i < 4; i++) slips[i] = touching[i] ? peak : 0;
		}
		const total = loads.reduce((a, b) => a + b, 0);
		if (contacts >= 4 && live && Math.abs(finite(p[16])) < 0.4)
			this.restLoad += (total - this.restLoad) * (1 - Math.exp(-simDt / 2));
		const rest = this.restLoad > 1e-4 ? this.restLoad : Math.max(total, 0.4);

		if (live && prev) {
			for (let i = 0; i < 4; i++) {
				const expect = this.omega[i] * simDt;
				const raw = spin[i] - prev.spin[i];
				const delta = raw + Math.round((expect - raw) / TAU) * TAU;
				const w = delta / simDt;
				this.omega[i] += (w - this.omega[i]) * clamp(simDt / 0.012);
			}
			let target = this.omega.reduce((a, b) => a + b, 0) / 4;
			target = Math.abs(target) * REDUCTION;
			if (hasDetails && d && Number.isFinite(d[8]))
				target = (Math.abs(d[8]) * TAU) / 60;
			const before = this.motor;
			this.motor += (target - this.motor) * clamp(simDt / 0.02);
			const a = (this.motor - before) / simDt;
			this.accel += (a - this.accel) * clamp(simDt / 0.08);
		}
		const motorSpeed = clamp(this.motor / MOTOR_FREE, 0, 1.2);
		const wheelRad = Math.abs(this.omega.reduce((a, b) => a + b, 0)) / 4 || 0;

		// Motor current. Exact from the sim's taper law when throttle is known.
		let effort: number;
		let overrun: number;
		let pwm = 0;
		if (throttle !== undefined) {
			const sign = Math.sign(throttle);
			const forward = finite(p[16]) >= 0 ? 1 : -1;
			const taper = clamp(1 - sign * forward * (this.motor / MOTOR_FREE));
			effort = Math.abs(throttle) * taper;
			overrun = clamp(
				(1 - Math.abs(throttle) * 2) * smooth(30, 400, this.motor) * 0.25 +
					brake * smooth(10, 200, this.motor),
			);
			const a = Math.abs(throttle);
			pwm = a > 0.02 && a < 0.98 ? 4 * a * (1 - a) : 0;
		} else {
			const aRef = 2600;
			const moving = smooth(15, 120, this.motor);
			effort =
				moving *
				clamp(0.12 + 0.22 * motorSpeed + Math.max(0, this.accel) / aRef);
			overrun = moving * clamp(Math.max(0, -this.accel) / aRef + brake);
		}
		const braking = clamp(brake * smooth(5, 120, this.motor));

		// Drivetrain lash: torque reversal through the gear backlash.
		if (live && prev && throttle !== undefined && !frozen) {
			const swing = throttle - prev.throttle;
			if (
				(prev.throttle > 0.15 && throttle < -0.05) ||
				(prev.throttle < -0.15 && throttle > 0.05) ||
				(Math.abs(swing) > 0.6 && this.motor > 120)
			)
				this.emit("lash", 0, clamp(Math.abs(swing) * 0.6), 0, 1, 0);
		}

		// Ground speed per wheel and surfaces.
		const speed = Math.abs(finite(p[16]));
		const groundAt = (x: number, z: number): Surface => {
			if (!m.ground) return surfaceAt(x, z);
			const grip = m.ground(x, z);
			return grip < 0.9
				? "off"
				: Math.abs(grip - 1.02) < 0.001
					? "wood"
					: "road";
		};
		const surf = { road: 0, off: 0, wood: 0 };
		let ground = 0;
		for (let i = 0; i < 4; i++) {
			if (!touching[i]) continue;
			const w = 0.25 + 0.75 * clamp(loads[i] / (rest / 4), 0, 2.5) * 0.5;
			surf[groundAt(wx[i], wz[i])] += w;
			ground += w;
		}
		const roll = smooth(0.0, 1.6, speed) ** 0.8;
		const norm = ground > 0 ? 1 / Math.max(ground, 1) : 0;
		f.road = clamp(surf.road * norm * roll);
		f.off = clamp(surf.off * norm * roll);
		f.wood = clamp(surf.wood * norm * roll);

		// Tire squeal: longitudinal slip per wheel plus lateral demand.
		const yawRate = live && prev ? wrap(heading - prev.heading) / simDt : 0;
		const lateral = (Math.abs(speed * yawRate) * this.time ** 2) / 9.81;
		let squealL = 0;
		let squealR = 0;
		let scrub = 0;
		let pitch = 1;
		for (let i = 0; i < 4; i++) {
			if (!touching[i]) continue;
			const s = groundAt(wx[i], wz[i]);
			const grip = s === "off" ? 0.46 : s === "wood" ? 0.87 : 1.18;
			const latDemand = smooth(0.7 * grip, 1.05 * grip, lateral);
			const lon = smooth(0.07, 0.5, Math.abs(slips[i]));
			const weight = clamp(loads[i] / (rest / 4), 0, 2) * 0.5;
			const amount = clamp(Math.max(lon, latDemand * 0.8)) * weight;
			if (s === "off") scrub += amount * 0.7;
			else if (i % 2) squealR += amount * (s === "wood" ? 0.55 : 0.8);
			else squealL += amount * (s === "wood" ? 0.55 : 0.8);
			pitch = Math.max(pitch, 1 + 0.45 * smooth(0.1, 1.2, Math.abs(slips[i])));
		}
		const movingTire = smooth(0.04, 0.3, Math.max(speed, wheelRad * RADIUS));
		f.squealL = clamp(squealL * movingTire);
		f.squealR = clamp(squealR * movingTire);
		f.scrub = clamp(scrub * movingTire);
		f.squealPitch = pitch;

		// Servo motion from the steering angle rate on the sim clock.
		let servo = 0;
		if (live && prev) {
			const rateRad = Math.abs(steer - prev.steer) / simDt;
			servo = smooth(0.15, LOCK / 0.09, rateRad);
			const atEnd = Math.abs(steer) > LOCK * 0.985;
			// The arm decelerates into the stop, so judge the approach speed.
			if (
				atEnd &&
				!this.servoEnd &&
				Math.max(rateRad, this.servoRate) > 1 &&
				!frozen
			)
				this.emit("servo", dt * 0.5, 0.35, Math.sign(steer) * 0.15, 1, 0);
			this.servoEnd = atEnd;
			this.servoRate = rateRad;
		}

		// Suspension, landings, bump stop and top-out.
		let activity = 0;
		if (live && prev) {
			if (contacts === 0) this.air += simDt;
			let first = true;
			for (let i = 0; i < 4; i++) {
				const v = (wy[i] - prev.y[i]) / simDt;
				activity += Math.abs(v);
				const pan = i % 2 ? 0.3 : -0.3;
				const loadFactor = clamp(loads[i] / (rest / 4), 0, 3);
				if (!touching[i]) this.airWheel[i] += simDt;
				else {
					if (this.airWheel[i] > 0.03 && !frozen) {
						const g = clamp(
							0.25 +
								this.airWheel[i] * 2.4 +
								Math.max(0, v) * 3 +
								loadFactor * 0.1,
						);
						if (first && this.air > 0.05) {
							this.emit("land", dt * 0.3, clamp(0.4 + this.air * 2.2), 0, 1, 0);
							first = false;
						}
						this.emit("land", dt * (0.2 + 0.1 * i), g * 0.45, pan, 1.15, 1);
					}
					this.airWheel[i] = 0;
				}
				const c = wy[i] - this.droop;
				const cPrev = prev.y[i] - this.droop;
				if (c >= BOTTOM && cPrev < BOTTOM && v > 0.05 && !frozen)
					this.emit("bottom", dt * 0.4, clamp(0.35 + v * 2), pan, 1, i);
				if (
					prev.touching[i] &&
					!touching[i] &&
					v < -0.12 &&
					speed > 0.2 &&
					!frozen
				)
					this.emit("topout", dt * 0.5, clamp(-v * 1.5) * 0.5, pan, 1, i);
			}
			if (contacts > 0) this.air = 0;
		}
		f.suspension =
			clamp((activity * this.time) / 0.6) * smooth(0.02, 0.4, speed + activity);

		// Bridge seams and rumble ribs, timed inside the frame.
		if (!m.ground && live && prev && !frozen) {
			for (let i = 0; i < 4; i++) {
				if (!touching[i]) continue;
				const pan = i % 2 ? 0.32 : -0.32;
				const loadFactor = clamp(loads[i] / (rest / 4), 0.2, 2.5);
				const a = boardAt(prev.wx[i], prev.wz[i]);
				const b = boardAt(wx[i], wz[i]);
				if (Number.isFinite(a) && Number.isFinite(b) && a !== b) {
					const steps = Math.min(Math.abs(b - a), 4);
					const dir = Math.sign(b - a);
					for (let k = 1; k <= steps; k++) {
						const seam = a + dir * k + (dir > 0 ? 0 : 1);
						const zs = BRIDGE.z0 + seam * BRIDGE.pitch;
						const t = clamp((zs - prev.wz[i]) / (wz[i] - prev.wz[i] || 1));
						if (seam === this.lastBoard[i]) continue;
						this.lastBoard[i] = seam;
						const g =
							(0.35 + 0.65 * smooth(0.05, 1.6, speed)) *
							loadFactor ** 0.7 *
							0.55;
						const board = clamp(a + dir * k, 0, 19);
						this.emit(
							"board",
							when(t),
							clamp(g),
							pan,
							0.97 + 0.06 * this.random(),
							board % 4,
						);
					}
				}
				if (Math.abs(wx[i] - BEND) < ROAD) {
					for (const zr of RIBS) {
						const za = prev.wz[i] - zr;
						const zb = wz[i] - zr;
						if (za === 0 || Math.sign(za) === Math.sign(zb)) continue;
						const t = clamp(za / (za - zb));
						this.emit(
							"rib",
							when(t),
							clamp(
								(0.3 + 0.7 * smooth(0.05, 1.6, speed)) *
									loadFactor ** 0.5 *
									0.6,
							),
							pan,
							0.96 + 0.08 * this.random(),
							0,
						);
					}
				}
			}
		}

		// Impacts: wall force when supplied, otherwise implausible deceleration.
		this.impactHold = Math.max(0, this.impactHold - dt);
		if (live && prev && !frozen) {
			const wall = hasDetails && d && d.length > 9 ? finite(d[9]) : 0;
			const decel = ((prev.speed - finite(p[16])) / simDt) * this.time ** 2;
			const sudden =
				Math.abs(decel) > 30 && brake < 0.5 && Math.abs(prev.speed) > 0.35;
			if ((wall > 0.5 || sudden) && this.impactHold === 0) {
				const g =
					wall > 0.5
						? clamp(wall / 6)
						: clamp((Math.abs(decel) - 30) / 60 + 0.3);
				this.emit("impact", dt * 0.3, g, 0, 1, 0);
				this.impactHold = 0.12;
			}
		}

		// Body sliding when the wheels cannot touch (on its roof or side).
		f.scrape =
			up[1] < 0.45 && pos[1] < 0.05 && contacts === 0
				? clamp(speed / 1.2) * 0.8
				: 0;

		f.live = live;
		f.rate = rate;
		f.motorHz = (this.motor / TAU) * rate;
		f.wheelHz = (wheelRad / TAU) * rate;
		f.motorSpeed = motorSpeed;
		f.effort = effort;
		f.overrun = overrun;
		f.pwm = pwm * smooth(0.0, 0.05, effort);
		f.braking = braking;
		f.speed = speed;
		f.servo = servo;
		if (frozen) {
			f.effort = 0;
			f.overrun = 0;
			f.pwm = 0;
			f.braking = 0;
			f.road = f.off = f.wood = 0;
			f.squealL = f.squealR = f.scrub = 0;
			f.servo = 0;
			f.suspension = 0;
			f.scrape = 0;
			f.motorSpeed = 0;
		}
		for (const e of f.events) e.pitch *= rate;

		if (live || fresh) {
			this.prev = {
				sim,
				x: pos[0],
				z: pos[2],
				speed: finite(p[16]),
				heading,
				steer,
				contacts,
				spin,
				y: wy,
				wx,
				wz,
				board: wx.map((x, i) => boardAt(x, wz[i])),
				touching,
				throttle: throttle ?? 0,
			};
		}
		return f;
	}

	private emit(
		kind: EventKind,
		at: number,
		gain: number,
		pan: number,
		pitch: number,
		variant: number,
	) {
		if (gain <= 0.01 || this.frame.events.length >= 32) return;
		this.frame.events.push({ kind, at, gain, pan, pitch, variant });
	}
}

function blank(): SoundFrame {
	return {
		live: false,
		rate: 1,
		motorHz: 0,
		wheelHz: 0,
		motorSpeed: 0,
		effort: 0,
		overrun: 0,
		pwm: 0,
		braking: 0,
		speed: 0,
		road: 0,
		off: 0,
		wood: 0,
		squealL: 0,
		squealR: 0,
		scrub: 0,
		squealPitch: 1,
		servo: 0,
		suspension: 0,
		scrape: 0,
		events: [],
	};
}
