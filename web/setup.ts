import { HZ } from "./timing";

export type Setup = [
	tires: number,
	springs: number,
	damping: number,
	rideMm: number,
	gearing: number,
];
export type Slot = 0 | 1;
export type Sample = [throttle: number, brake: number, steer: number];
export interface Settings {
	active: Slot;
	slots: [Setup, Setup];
}

export const defaults = (): Settings => ({
	active: 0,
	slots: [
		[1, 1, 1, 0, 1],
		[1.15, 1.2, 1.2, -1, 1.15],
	],
});
export const knobs = [
	["Tires", "Slide", "Grip"],
	["Springs", "Soft", "Firm"],
	["Damping", "Lively", "Settled"],
	["Ride height", "Low", "High"],
	["Gearing", "Long", "Short"],
] as const;
export function limits(i: number) {
	return i === 3 ? [-2, 2, 0.25] : [0.75, 1.25, 0.05];
}
export function setting(i: number, n: number) {
	if (i === 3) return `${(n > 0 ? "+" : "") + Number(n.toFixed(2))} mm`;
	if (i === 4) return `${(8 * n).toFixed(1)} ∶ 1`;
	return `${Math.round(n * 100)}%`;
}
export function decodeSettings(json: string): Settings {
	const x: unknown = JSON.parse(json);
	if (
		!x ||
		typeof x !== "object" ||
		!("active" in x) ||
		!("slots" in x) ||
		(x.active !== 0 && x.active !== 1) ||
		!Array.isArray(x.slots) ||
		x.slots.length !== 2
	)
		throw Error("Invalid settings");
	const slots = defaults().slots;
	for (const index of [0, 1] as const) {
		const slot: unknown = x.slots[index];
		if (!Array.isArray(slot) || slot.length !== 5)
			throw Error("Invalid tuning slot");
		for (const [i, value] of slot.entries()) {
			const [min, max, step] = limits(i);
			if (
				typeof value !== "number" ||
				!Number.isFinite(value) ||
				value < min ||
				value > max ||
				Math.abs(Math.round(value / step) - value / step) > 1e-5
			)
				throw Error("Invalid adjustment");
			slots[index][i] = value;
		}
	}
	return { active: x.active, slots };
}

export const maxTicks = 30 * HZ;
// From a standing start. Never steer with position feedback during an A/B test.
export function rampTest(): Sample[] {
	return Array.from({ length: Math.round(HZ * 1.45) }, (_, i) => {
		const time = i / HZ;
		return [time < 0.43 ? 1 : 0, time >= 0.69 ? 1 : 0, 0];
	});
}
// Equal initial velocity at the same marker. Release the motor and brake after the flight window.
export const rollTest = (): Sample[] =>
	Array.from({ length: Math.round(1.2 * HZ) }, (_, i) => [
		0,
		i >= 0.59 * HZ ? 1 : 0,
		0,
	]);
export interface TestCar {
	rolling_start?(): void;
	slipway_start?(): void;
	roller_start?(): void;
	contacted?(): boolean;
	tune(...args: Setup): void;
	reset(): void;
	step(...input: Sample): void;
	pose(): Float32Array;
	details(): Float32Array;
}
export interface Take {
	solidTick: number;
	poses: Float32Array[];
	details: Float32Array[];
	peakSpeed: number;
	airTicks: number;
	peakTravel: number;
	run: number;
	peakLoad: number;
	peakSlip: number;
	peakRpm: number;
}
export function simulate(
	car: TestCar,
	setup: Setup,
	tape: Sample[],
	rolling: boolean | "loft" | "roller" = false,
): Take {
	car.tune(...setup);
	if (rolling === "roller") {
		if (!car.roller_start) throw Error("Missing roller launch");
		car.roller_start();
	} else if (rolling === "loft") {
		if (!car.slipway_start) throw Error("Missing slipway launch");
		car.slipway_start();
	} else if (rolling) {
		if (!car.rolling_start) throw Error("Missing rolling launch");
		car.rolling_start();
	} else car.reset();
	let solidTick = Infinity;
	const poses = [car.pose()],
		details = [car.details()];
	for (const input of tape) {
		car.step(...input);
		if (!Number.isFinite(solidTick) && car.contacted?.())
			solidTick = poses.length;
		poses.push(car.pose());
		details.push(car.details());
	}
	return {
		poses,
		details,
		solidTick,
		...measure(poses, details, setup, poses.length - 1),
	};
}
function measure(
	poses: Float32Array[],
	details: Float32Array[],
	setup: Setup,
	end: number,
) {
	let peakSpeed = Math.abs(poses[0][16]),
		airTicks = 0,
		peakTravel = 0,
		run = 0,
		peakLoad = 0,
		peakSlip = 0,
		peakRpm = 0;
	for (let t = 1; t <= end; t++) {
		const p = poses[t],
			d = details[t],
			last = poses[t - 1];
		peakSpeed = Math.max(peakSpeed, Math.abs(p[16]));
		run += Math.hypot(p[0] - last[0], p[2] - last[2]);
		if (!p[19]) airTicks++;
		for (let i = 7; i < 11; i++)
			peakTravel = Math.max(peakTravel, (p[i] + 0.013) * 1000 + setup[3]);
		peakLoad = Math.max(peakLoad, p[17]);
		peakSlip = Math.max(peakSlip, p[18]);
		peakRpm = Math.max(peakRpm, Math.abs(d[8]));
	}
	return {
		peakSpeed,
		airTicks,
		peakTravel,
		run,
		peakLoad,
		peakSlip,
		peakRpm,
	};
}

export function comparable(a: Take, b: Take, slots: [Setup, Setup]) {
	let cut = Math.min(a.solidTick, b.solidTick);
	let why = "solid contact";
	for (let i = 1; i < a.poses.length && i < cut; i++) {
		const x = a.poses[i],
			y = b.poses[i];
		if (Math.hypot(x[0] - y[0], x[2] - y[2]) > 0.02) {
			cut = i;
			why = "paths split by 20 mm";
			break;
		}
	}
	if (!Number.isFinite(cut)) return { a, b, message: "" };
	const end = Math.max(0, cut - 1);
	const trim = (t: Take, slot: Slot) => ({
		...t,
		...measure(t.poses, t.details, slots[slot], end),
	});
	return {
		a: trim(a, 0),
		b: trim(b, 1),
		message: `Scored to ${(end / HZ).toFixed(2)} s · ${why}. Replay shows the full run.`,
	};
}
export function describe(take: Take) {
	return [
		["Top speed", `${take.peakSpeed.toFixed(2)} m/s`],
		["Airborne", `${Math.round((take.airTicks * 1000) / HZ)} ms`],
		["Compression", `${take.peakTravel.toFixed(2)} mm`],
		["Peak load", `${take.peakLoad.toFixed(2)} N`],
		["Distance", `${Math.round(take.run * 1000)} mm`],
		["Motor", `${Math.round(take.peakRpm)} rpm`],
	];
}
