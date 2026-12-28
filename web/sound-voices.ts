// Procedural sample synthesis on plain Float32Arrays: noise colours, grain
// clouds and modal impulses. No recordings; every sample comes from these formulas.
import { rng } from "./sound-model";

export type Noise = "white" | "pink" | "brown";

export function noise(kind: Noise, length: number, seed: number) {
	const out = new Float32Array(length);
	const r = rng(seed);
	let b0 = 0,
		b1 = 0,
		b2 = 0,
		b3 = 0,
		b4 = 0,
		b5 = 0,
		b6 = 0,
		last = 0;
	for (let i = 0; i < length; i++) {
		const w = r() * 2 - 1;
		if (kind === "white") out[i] = w;
		else if (kind === "pink") {
			// Paul Kellet's refined pink filter. This and the brown filter below match
			// noise.js by Zach Denton (MIT), see third_party/licenses/.
			b0 = 0.99886 * b0 + w * 0.0555179;
			b1 = 0.99332 * b1 + w * 0.0750759;
			b2 = 0.969 * b2 + w * 0.153852;
			b3 = 0.8665 * b3 + w * 0.3104856;
			b4 = 0.55 * b4 + w * 0.5329522;
			b5 = -0.7616 * b5 - w * 0.016898;
			out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
			b6 = w * 0.115926;
		} else {
			last = (last + 0.02 * w) / 1.02;
			out[i] = last * 3.5;
		}
	}
	loopSeam(out, Math.min(512, length >> 3));
	return normalize(out, 0.9);
}

/** Sparse grit: Poisson clicks of random size for gravel, felt and spray. */
export function grains(
	length: number,
	rate: number,
	perSecond: number,
	seed: number,
) {
	const out = new Float32Array(length);
	const r = rng(seed);
	const mean = rate / perSecond;
	let i = Math.floor(r() * mean);
	while (i < length) {
		const size = r() ** 2.2;
		const span = 6 + Math.floor(r() * 26);
		const sign = r() < 0.5 ? -1 : 1;
		for (let k = 0; k < span && i + k < length; k++) {
			const env = Math.exp((-5 * k) / span);
			out[i + k] += sign * size * env * (r() * 2 - 1 + (k === 0 ? 1.5 : 0));
		}
		i += 1 + Math.floor(-Math.log(1 - r()) * mean);
	}
	loopSeam(out, 64);
	return normalize(out, 0.9);
}

export interface Mode {
	/** Hz */
	f: number;
	/** Seconds to fall by 60 dB. */
	t60: number;
	/** Linear amplitude. */
	a: number;
}

/**
 * Modal impulse: a sum of exponentially decaying sinusoids struck by a short
 * filtered noise excitation, with an optional pitch drop for soft thumps.
 */
export function strike(
	rate: number,
	modes: Mode[],
	options: {
		click?: number;
		clickMs?: number;
		drop?: number;
		seed?: number;
		length?: number;
		attackMs?: number;
	} = {},
) {
	const longest = Math.max(...modes.map((m) => m.t60), 0.01);
	const length = Math.ceil(rate * (options.length ?? Math.min(longest, 1.2)));
	const out = new Float32Array(length);
	const r = rng(options.seed ?? 3);
	const drop = options.drop ?? 0;
	const attack = Math.max(1, ((options.attackMs ?? 0.4) * rate) / 1000);
	for (const m of modes) {
		const k = Math.log(1000) / m.t60;
		let phase = r() * 0.2;
		for (let i = 0; i < length; i++) {
			const t = i / rate;
			const f = m.f * (1 + drop * Math.exp(-t * 30));
			phase += (2 * Math.PI * f) / rate;
			const env = Math.exp(-k * t) * Math.min(1, i / attack);
			out[i] += m.a * env * Math.sin(phase);
		}
	}
	const clickLen = Math.ceil(((options.clickMs ?? 2) * rate) / 1000);
	const click = options.click ?? 0.4;
	let lp = 0;
	for (let i = 0; i < clickLen && i < length; i++) {
		lp += 0.55 * (r() * 2 - 1 - lp);
		out[i] += click * lp * (1 - i / clickLen) ** 2;
	}
	fadeTail(out, Math.min(length >> 2, Math.ceil(rate * 0.006)));
	return normalize(out, 0.95);
}

/** A slow soft water lap against a hull or pile: low noise swell then wash. */
export function lap(rate: number, seed: number) {
	const length = Math.ceil(rate * 0.9);
	const out = new Float32Array(length);
	const r = rng(seed);
	let lp1 = 0,
		lp2 = 0,
		dc = 0;
	for (let i = 0; i < length; i++) {
		const t = i / length;
		const env = Math.sin(Math.PI * Math.min(1, t * 2.6)) ** 2 * (1 - t) ** 1.5;
		const w = r() * 2 - 1;
		const cut = 0.02 + 0.05 * (1 - t);
		lp1 += cut * (w - lp1);
		lp2 += cut * (lp1 - lp2);
		dc += 0.002 * (lp2 - dc);
		out[i] = (lp2 - dc) * env;
	}
	fadeTail(out, 256);
	return normalize(out, 0.9);
}

export function normalize(a: Float32Array, peak: number) {
	let m = 0;
	for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]));
	if (m > 0) for (let i = 0; i < a.length; i++) a[i] *= peak / m;
	return a;
}

function fadeTail(a: Float32Array, n: number) {
	for (let i = 0; i < n; i++) a[a.length - 1 - i] *= i / n;
}

/** Crossfade the end into the start so a looping buffer has no click. */
function loopSeam(a: Float32Array, n: number) {
	for (let i = 0; i < n; i++) {
		const t = i / n;
		const j = a.length - n + i;
		a[j] = a[j] * (1 - t) + a[i] * t;
	}
}

/** Impulse recipes. Frequencies follow the physical parts at pocket scale. */
export function recipes(rate: number) {
	// Free-free beam overtones 1 : 2.76 : 5.40 : 8.93 for 18 mm deck boards.
	const board = (f0: number, damp: number, seed: number) =>
		strike(
			rate,
			[
				{ f: f0, t60: 0.07 * damp, a: 1 },
				{ f: f0 * 2.76, t60: 0.04 * damp, a: 0.55 },
				{ f: f0 * 5.4, t60: 0.018 * damp, a: 0.3 },
				{ f: f0 * 8.93, t60: 0.009 * damp, a: 0.16 },
				{ f: 170, t60: 0.05, a: 0.45 },
			],
			{ click: 0.55, clickMs: 1.4, seed },
		);
	return {
		// oak, maple, oak (second cut), cherry: art/world.ts board order.
		board: [
			board(640, 1, 11),
			board(720, 0.85, 12),
			board(610, 1.05, 13),
			board(560, 1.2, 14),
		],
		rib: [
			strike(
				rate,
				[
					{ f: 145, t60: 0.06, a: 1 },
					{ f: 520, t60: 0.035, a: 0.4 },
					{ f: 1400, t60: 0.015, a: 0.25 },
				],
				{ click: 0.35, clickMs: 2.5, drop: 0.25, seed: 21 },
			),
		],
		land: [
			// Whole car: soft tyre thump, chassis tub and a hint of rattle.
			strike(
				rate,
				[
					{ f: 82, t60: 0.16, a: 1 },
					{ f: 190, t60: 0.09, a: 0.55 },
					{ f: 860, t60: 0.05, a: 0.22 },
					{ f: 1930, t60: 0.035, a: 0.14 },
					{ f: 3420, t60: 0.02, a: 0.08 },
				],
				{ click: 0.5, clickMs: 6, drop: 0.45, seed: 31, attackMs: 1.2 },
			),
			// One wheel tapping down.
			strike(
				rate,
				[
					{ f: 120, t60: 0.06, a: 1 },
					{ f: 410, t60: 0.04, a: 0.35 },
					{ f: 1250, t60: 0.02, a: 0.18 },
				],
				{ click: 0.3, clickMs: 3, drop: 0.3, seed: 32, attackMs: 0.8 },
			),
		],
		bottom: [
			strike(
				rate,
				[
					{ f: 1180, t60: 0.05, a: 1 },
					{ f: 2870, t60: 0.03, a: 0.7 },
					{ f: 4620, t60: 0.018, a: 0.45 },
					{ f: 310, t60: 0.05, a: 0.5 },
				],
				{ click: 0.8, clickMs: 1, seed: 41 },
			),
		],
		topout: [
			strike(
				rate,
				[
					{ f: 3300, t60: 0.012, a: 1 },
					{ f: 5150, t60: 0.008, a: 0.6 },
				],
				{ click: 0.4, clickMs: 0.6, seed: 51 },
			),
		],
		impact: [
			strike(
				rate,
				[
					{ f: 95, t60: 0.14, a: 0.9 },
					{ f: 610, t60: 0.12, a: 0.6 },
					{ f: 1390, t60: 0.09, a: 0.55 },
					{ f: 2310, t60: 0.07, a: 0.4 },
					{ f: 3640, t60: 0.05, a: 0.3 },
					{ f: 5200, t60: 0.03, a: 0.2 },
				],
				{ click: 1, clickMs: 8, drop: 0.2, seed: 61 },
			),
		],
		lash: [
			strike(
				rate,
				[
					{ f: 2450, t60: 0.014, a: 1 },
					{ f: 5100, t60: 0.009, a: 0.6 },
					{ f: 7600, t60: 0.005, a: 0.3 },
				],
				{ click: 0.5, clickMs: 0.5, seed: 71 },
			),
		],
		servo: [
			strike(
				rate,
				[
					{ f: 1900, t60: 0.01, a: 1 },
					{ f: 4300, t60: 0.006, a: 0.5 },
				],
				{ click: 0.3, clickMs: 0.4, seed: 81 },
			),
		],
	};
}

/** Harmonic recipe for a PeriodicWave, as amplitudes indexed by harmonic. */
export function harmonics(kind: "motor" | "loaded" | "gear" | "servo") {
	const n = 40;
	const imag = new Float32Array(n);
	for (let h = 1; h < n; h++) {
		let a: number;
		if (kind === "motor") {
			// Smooth shaft tone, commutation every sixth of a turn (3 slots, 2 brushes).
			// A 20 mm can radiates its low harmonics poorly; h2..h6 carry the tone.
			a =
				(h === 1 ? 0.45 : 1 / (h - 1) ** 1.25) +
				(h % 6 === 0 ? 0.35 / (h / 6) : 0);
		} else if (kind === "loaded") {
			// Under load the commutation ripple and its sidebands dominate.
			a = 0.4 / h ** 0.9 + (h % 6 === 0 ? 0.9 / Math.sqrt(h / 6) : 0);
			if (h % 6 === 1 || h % 6 === 5) a += 0.18 / Math.sqrt(h);
		} else if (kind === "gear") {
			a = h === 1 ? 1 : h === 2 ? 0.32 : h === 3 ? 0.12 : h === 4 ? 0.05 : 0;
		} else {
			a = (h % 2 ? 1 : 0.6) / h ** 1.1;
		}
		imag[h] = a;
	}
	return { real: new Float32Array(n), imag };
}
