import { describe, expect, test } from "bun:test";
import { drive, lap, scenarios } from "../tools/sound-check";
import { makeSound, soundButton } from "./sound";
import {
	BRIDGE,
	LOCK,
	SoundModel,
	type SoundEvent,
	boardAt,
	surfaceAt,
} from "./sound-model";
import {
	grains,
	harmonics,
	lap as lapBuffer,
	noise,
	recipes,
} from "./sound-voices";

const R = 0.014;
const spec = async (name: string) => {
	const s = (await scenarios()).find((x) => x.name === name);
	if (!s) throw new Error(name);
	return s;
};
function run(
	frames: { pose: number[]; mech?: object; reset?: boolean }[],
	time = 1.6,
	dt = 1 / 60,
) {
	const m = new SoundModel(time, 5);
	const events: SoundEvent[] = [];
	const out = frames.map((f) => {
		if (f.reset) m.reset();
		const fr = m.step(f.pose, { ...f.mech }, dt);
		events.push(...fr.events.map((e) => ({ ...e })));
		return { ...fr, events: [] };
	});
	return { out, events, model: m };
}

describe("track mapping", () => {
	test("surfaces follow the contract geometry", () => {
		expect(surfaceAt(-0.31, 0.4)).toBe("road");
		expect(surfaceAt(0.31, -0.2)).toBe("wood");
		expect(surfaceAt(-0.31, 0.12)).toBe("wood"); // cedar ramp
		expect(surfaceAt(0, 0)).toBe("off"); // central island
		expect(surfaceAt(0.5, 0.9)).toBe("off");
	});
	test("bridge boards are 19 mm from z = -0.36", () => {
		expect(boardAt(0.31, BRIDGE.z0 + 0.001)).toBe(0);
		expect(boardAt(0.31, BRIDGE.z0 + 0.019 * 19 + 0.001)).toBe(19);
		expect(Number.isNaN(boardAt(-0.31, 0))).toBe(true);
	});
});

describe("model", () => {
	test("motor pitch tracks wheel spin without aliasing at top speed", () => {
		// 3.4 m/s at 60 fps turns each wheel 4.05 rad per frame, past pi.
		const s = drive("fast", 1.5, (t) => ({
			speed: Math.min(3.4, t * 6),
			path: () => ({ x: -0.31, z: 0.4, dx: 0, dz: -1, k: 0 }),
		}));
		const { out } = run(s.frames);
		const shaft = ((3.4 / R) * 8) / (2 * Math.PI);
		expect(out.at(-1)?.motorHz).toBeCloseTo(shaft, -1);
		expect(Math.abs((out.at(-1)?.motorHz ?? 0) / shaft - 1)).toBeLessThan(0.02);
	});

	test("details[8] motor RPM overrides the spin estimate", () => {
		const s = drive("rpm", 0.5, () => ({ speed: 1, details: true }));
		for (const f of s.frames) if (f.mech?.details) f.mech.details[8] = 12000;
		const { out } = run(s.frames);
		expect(out.at(-1)?.motorHz).toBeCloseTo(200, 0);
	});

	test("one board knock per seam per wheel, spaced on the sim clock", async () => {
		const s = await spec("bridge");
		const { events } = run(s.frames);
		const boards = events.filter((e) => e.kind === "board");
		// Front wheels cross ~25, rear ~19 seams in 0.6 s at 0.95 m/s from z=0.15.
		expect(boards.length).toBeGreaterThanOrEqual(70);
		expect(boards.length).toBeLessThanOrEqual(80);
		for (const e of boards) {
			expect(e.at).toBeGreaterThanOrEqual(0);
			expect(e.at).toBeLessThanOrEqual(0.1);
			expect(e.variant).toBeGreaterThanOrEqual(0);
			expect(e.variant).toBeLessThan(4);
		}
		expect(new Set(boards.map((e) => e.pan)).size).toBe(2);
	});

	test("ribs knock three times per wheel", () => {
		const s = drive("ribs", 0.5, () => ({
			speed: 1,
			path: (u: number) => ({ x: 0.31, z: 0.4 - u, dx: 0, dz: -1, k: 0 }),
			start: 0,
		}));
		const { events } = run(s.frames);
		expect(events.filter((e) => e.kind === "rib").length).toBe(12);
	});

	test("landing: whole-car thud plus four wheel taps, longer air is louder", () => {
		const jump = (air: number) =>
			drive("j", 2, (t) => ({
				speed: 1,
				air: t > 0.5 && t < 0.5 + air,
				path: () => ({ x: -0.31, z: 0.4, dx: 0, dz: -1, k: 0 }),
			}));
		const short = run(jump(0.1).frames).events.filter((e) => e.kind === "land");
		const long = run(jump(0.4).frames).events.filter((e) => e.kind === "land");
		expect(long.length).toBe(5);
		expect(long[0].gain).toBeGreaterThan(short[0].gain);
	});

	test("quarter speed is inferred from sim seconds per wall second", async () => {
		const s = await spec("quarter-speed");
		for (const f of s.frames) delete f.mech?.rate;
		const { out } = run(s.frames);
		expect(out.at(-1)?.rate).toBeCloseTo(0.25, 2);
		const normal = run((await spec("normal-speed")).frames).out.at(-1);
		expect((out.at(-1)?.motorHz ?? 0) / (normal?.motorHz ?? 1)).toBeCloseTo(
			0.25,
			2,
		);
		// Impulse events (like landing thuds) also scale pitch by the slow-motion rate.
		const j = await spec("jump");
		const fullPitch = run(j.frames).events.find((e) => e.kind === "land")?.pitch;
		const slowPitch = run(
			j.frames.map((f) => ({ ...f, mech: { ...f.mech, rate: 0.25 } })),
		).events.find((e) => e.kind === "land")?.pitch;
		expect(fullPitch).toBeDefined();
		expect(slowPitch).toBeDefined();
		expect((slowPitch ?? 0) / (fullPitch ?? 1)).toBeCloseTo(0.25, 2);
	});

	test("reset: time running backwards forgets history without impacts", async () => {
		const s = await spec("reset");
		const { out, events } = run(s.frames);
		expect(events.some((e) => e.kind === "impact" || e.kind === "land")).toBe(
			false,
		);
		const i = s.frames.findIndex((f) => f.reset);
		expect(out[i].live).toBe(false);
		// Same stream without calling reset(): automatic detection gives the same result.
		const auto = run(s.frames.map((f) => ({ ...f, reset: false })));
		expect(auto.events.some((e) => e.kind === "impact")).toBe(false);
	});

	test("slip squeals on the road and scrubs off it", () => {
		const road = drive("s", 1, () => ({
			speed: 1.2,
			slip: 0.7,
			details: true,
			path: () => ({ x: -0.31, z: 0.4, dx: 0, dz: -1, k: 0 }),
		}));
		const dirt = drive("s", 1, () => ({
			speed: 1.2,
			slip: 0.7,
			details: true,
			path: () => ({ x: 0, z: 0, dx: 0, dz: -1, k: 0 }),
		}));
		const grip = drive("s", 1, () => ({
			speed: 1.2,
			slip: 0,
			details: true,
			path: () => ({ x: -0.31, z: 0.4, dx: 0, dz: -1, k: 0 }),
		}));
		const a = run(road.frames).out.at(-1);
		const b = run(dirt.frames).out.at(-1);
		const c = run(grip.frames).out.at(-1);
		expect(a?.squealL).toBeGreaterThan(0.5);
		expect(a?.scrub).toBe(0);
		expect(b?.scrub).toBeGreaterThan(0.3);
		expect(b?.squealL).toBe(0);
		expect(c?.squealL).toBe(0);
	});

	test("servo whirs while steering moves and ticks at the end stop", () => {
		const frames = Array.from({ length: 60 }, (_, i) => {
			const p = new Array(21).fill(0);
			p[6] = 1;
			p[2] = 0.4;
			p[0] = -0.31;
			p[15] = Math.min(LOCK, i * 0.05);
			p[19] = 4;
			p[20] = (i + 1) / 60;
			return { pose: p };
		});
		const { out, events } = run(frames);
		expect(out[5].servo).toBeGreaterThan(0.3);
		expect(out.at(-1)?.servo).toBe(0);
		expect(events.filter((e) => e.kind === "servo").length).toBe(1);
	});

	test("wall force in details[9] and sudden stops make impacts", () => {
		const s = drive("w", 0.5, () => ({
			speed: 1,
			details: true,
			path: () => ({ x: -0.31, z: 0.4, dx: 0, dz: -1, k: 0 }),
		}));
		s.frames[20].mech?.details?.push(3);
		expect(run(s.frames).events.filter((e) => e.kind === "impact").length).toBe(
			1,
		);
		const crash = drive("c", 1, (t) => ({
			speed: t < 0.5 ? 1.5 : 0,
			path: () => ({ x: -0.31, z: 0.4, dx: 0, dz: -1, k: 0 }),
		}));
		expect(
			run(crash.frames).events.filter((e) => e.kind === "impact").length,
		).toBe(1);
	});

	test("throttle reversal clacks the gear lash", () => {
		const s = drive("l", 1, (t) => ({
			speed: 1,
			throttle: t < 0.5 ? 0.8 : -0.6,
			details: true,
			path: () => ({ x: -0.31, z: 0.4, dx: 0, dz: -1, k: 0 }),
		}));
		expect(run(s.frames).events.filter((e) => e.kind === "lash").length).toBe(
			1,
		);
	});

	test("paused frames are silent and emit nothing", async () => {
		const s = await spec("bridge");
		const { out, events } = run(
			s.frames.map((f) => ({ ...f, mech: { ...f.mech, paused: true } })),
		);
		expect(events.length).toBe(0);
		expect(out.at(-1)?.wood).toBe(0);
		expect(out.at(-1)?.effort).toBe(0);
	});

	test("hostile input never yields non-finite intent", () => {
		const m = new SoundModel();
		const poses = [
			[],
			[Number.NaN],
			new Array(21).fill(Number.POSITIVE_INFINITY),
			new Array(30).fill(1e30),
		];
		for (let i = 0; i < 200; i++) {
			const p = poses[i % poses.length].slice();
			const f = m.step(
				p,
				{ details: [Number.NaN, 1, 2], throttle: Number.NaN, dt: -1 },
				i % 3 ? 1 / 60 : Number.NaN,
			);
			for (const [k, v] of Object.entries(f))
				if (typeof v === "number")
					expect([k, Number.isFinite(v)]).toEqual([k, true]);
			for (const e of f.events)
				expect(Number.isFinite(e.at + e.gain + e.pan + e.pitch)).toBe(true);
		}
	});
});

describe("procedural buffers", () => {
	test("impulses are finite, normalized and decay", () => {
		for (const [kind, list] of Object.entries(recipes(16000))) {
			for (const b of list) {
				let peak = 0;
				for (const v of b) {
					expect(Number.isFinite(v)).toBe(true);
					peak = Math.max(peak, Math.abs(v));
				}
				expect([kind, peak > 0.5 && peak <= 0.951]).toEqual([kind, true]);
				const n = b.length;
				const energy = (a: number, z: number) =>
					b.subarray(a, z).reduce((s, v) => s + v * v, 0);
				expect(energy(Math.floor(n * 0.9), n)).toBeLessThan(
					energy(0, Math.floor(n * 0.1)) * 0.01,
				);
			}
		}
	});
	test("noise loops wrap without a click", () => {
		for (const kind of ["white", "pink", "brown"] as const) {
			const a = noise(kind, 32000, 3);
			expect(Math.abs(a[a.length - 1] - a[0])).toBeLessThan(0.35);
		}
		const g = grains(32000, 16000, 900, 4);
		expect(g.some((v) => v !== 0)).toBe(true);
		expect(lapBuffer(16000, 2).length).toBe(Math.ceil(16000 * 0.9));
	});
	test("motor waves carry commutation at every sixth harmonic", () => {
		const loaded = harmonics("loaded").imag;
		expect(loaded[6]).toBeGreaterThan(loaded[5]);
		expect(loaded[12]).toBeGreaterThan(loaded[11]);
	});
});

// ------------------------------------------------------------------ graph
interface Call {
	method: string;
	value: number;
	at: number;
}
class Param {
	value: number;
	calls: Call[] = [];
	constructor(v = 0) {
		this.value = v;
	}
	private rec(method: string, value: number, at: number) {
		if (!Number.isFinite(value) || !Number.isFinite(at))
			throw new Error(`${method}(${value}, ${at}) non-finite`);
		this.calls.push({ method, value, at });
		return this;
	}
	setTargetAtTime(v: number, at: number, tau: number) {
		if (!(tau > 0)) throw new Error("tau");
		return this.rec("target", v, at);
	}
	setValueAtTime(v: number, at: number) {
		return this.rec("value", v, at);
	}
	linearRampToValueAtTime(v: number, at: number) {
		return this.rec("linear", v, at);
	}
	exponentialRampToValueAtTime(v: number, at: number) {
		if (v <= 0) throw new Error("exp ramp to <= 0");
		return this.rec("exp", v, at);
	}
	cancelScheduledValues(at: number) {
		return this.rec("cancel", 0, at);
	}
}
class Node {
	outputs: unknown[] = [];
	connect<T>(d: T): T {
		this.outputs.push(d);
		return d;
	}
	disconnect() {
		this.outputs = [];
	}
}
class Source extends Node {
	static live = 0;
	static peak = 0;
	started = false;
	stopped = false;
	onended: (() => void) | null = null;
	start(at = 0, offset = 0) {
		if (!Number.isFinite(at) || !Number.isFinite(offset))
			throw new Error("start non-finite");
		this.started = true;
		Source.live++;
		Source.peak = Math.max(Source.peak, Source.live);
	}
	stop() {
		if (this.stopped) throw new Error("stopped twice");
		this.stopped = true;
		Source.live--;
	}
	end() {
		if (!this.stopped) Source.live--;
		this.stopped = true;
		this.onended?.();
	}
}
class Mock {
	currentTime = 0;
	sampleRate = 16000;
	destination = new Node();
	made: Source[] = [];
	params: Param[] = [];
	private p(v = 0) {
		const x = new Param(v);
		this.params.push(x);
		return x;
	}
	createGain() {
		return Object.assign(new Node(), { gain: this.p(1) });
	}
	createBiquadFilter() {
		return Object.assign(new Node(), {
			type: "lowpass",
			frequency: this.p(350),
			Q: this.p(1),
			gain: this.p(0),
		});
	}
	createStereoPanner() {
		return Object.assign(new Node(), { pan: this.p(0) });
	}
	createDynamicsCompressor() {
		return Object.assign(new Node(), {
			threshold: this.p(),
			knee: this.p(),
			ratio: this.p(),
			attack: this.p(),
			release: this.p(),
		});
	}
	createOscillator() {
		const s = Object.assign(new Source(), {
			type: "sine",
			frequency: this.p(440),
			setPeriodicWave() {},
		});
		this.made.push(s);
		return s;
	}
	createBufferSource() {
		const s = Object.assign(new Source(), {
			buffer: null,
			loop: false,
			playbackRate: this.p(1),
		});
		this.made.push(s);
		return s;
	}
	createBuffer(_c: number, length: number, rate: number) {
		const data = new Float32Array(length);
		return { length, duration: length / rate, getChannelData: () => data };
	}
	createPeriodicWave() {
		return {};
	}
}
function mock() {
	const ac = new Mock();
	const sound = makeSound({
		context: ac as unknown as BaseAudioContext,
		timeScale: 1,
	});
	return { ac, sound };
}
function lastTarget(p: Param) {
	return p.calls.filter((c) => c.method === "target").at(-1)?.value;
}

describe("makeSound graph", () => {
	test("update(pose) alone drives a recorded lap: finite automation, bounded voices", async () => {
		const { ac, sound } = mock();
		const s = await lap(1);
		const born: [number, Source][] = [];
		s.frames.forEach((f, i) => {
			ac.currentTime += 1 / 60;
			const known = ac.made.length;
			sound.update(new Float32Array(f.pose));
			for (const v of ac.made.slice(known)) if (v.onended) born.push([i, v]);
			// Retire one-shots after 0.2 s, as the browser would when they end.
			while (born.length && born[0][0] <= i - 12) born.shift()?.[1].end();
		});
		const oneShots = ac.made.filter((v) => v.onended);
		expect(oneShots.length).toBeGreaterThan(80);
		expect(Source.peak).toBeLessThan(140);
		expect(sound.frame.live).toBe(true);
		expect(ac.params.some((p) => p.calls.length > 50)).toBe(true);
	});

	test("mechanics, pause, reset, rate and volume controls", async () => {
		const { ac, sound } = mock();
		const s = await spec("cruise-full");
		const step = (f: (typeof s.frames)[number]) => {
			ac.currentTime += 1 / 60;
			sound.update(f.pose, { ...f.mech, dt: 1 / 60 });
		};
		s.frames.slice(0, 60).forEach(step);
		expect(sound.frame.effort).toBeGreaterThan(0.3);
		const before = ac.made.length;
		sound.pause(true);
		s.frames.slice(60, 120).forEach(step);
		expect(sound.frame.effort).toBe(0);
		expect(ac.made.length).toBe(before); // no one-shots while paused
		sound.pause(false);
		sound.setRate(0.25);
		s.frames.slice(120, 150).forEach(step);
		expect(sound.frame.rate).toBe(0.25);
		sound.setRate(undefined);
		sound.reset();
		sound.setVolume(0.3);
		sound.setAmbience(0);
		await sound.start(); // no-op for non-realtime contexts
		await sound.dispose();
		expect(ac.made.filter((v) => !v.onended).every((v) => v.stopped)).toBe(
			true,
		);
	});

	test("pause targets the car bus to silence and back", () => {
		const { ac, sound } = mock();
		const cars = () =>
			ac.params.filter((p) => p.calls.some((c) => c.method === "cancel"));
		sound.pause(true);
		expect(cars().some((p) => lastTarget(p) === 0)).toBe(true);
		sound.pause(false);
		expect(cars().some((p) => lastTarget(p) === 1)).toBe(true);
	});

	test("hostile poses never reach an AudioParam as NaN", () => {
		const { ac, sound } = mock();
		for (let i = 0; i < 120; i++) {
			ac.currentTime += 1 / 60;
			const p = new Float32Array(21).map(() =>
				i % 7 ? Math.random() * 10 - 5 : Number.NaN,
			);
			p[20] = i % 11 ? i / 60 : Number.NaN;
			sound.update(p, {
				details: new Float32Array(9).fill(i % 5 ? 1 : Number.NaN),
			});
		}
		// Param.rec throws on any non-finite value, so reaching here is the assertion.
		expect(ac.params.length).toBeGreaterThan(60);
	});

	test("sound button recovers when the tab hides during a hanging resume", async () => {
		let running = false;
		let starts = 0;
		let suspends = 0;
		const notices: string[] = [];
		const button = soundButton({
			running: () => running,
			start: () => {
				starts++;
				if (starts === 1) return new Promise<boolean>(() => {});
				running = true;
				return Promise.resolve(true);
			},
			suspend: () => {
				suspends++;
				running = false;
				return Promise.resolve();
			},
			notify: (text) => notices.push(text),
			sync: () => {},
		});

		void button.click();
		button.hide();
		await button.click();

		expect(starts).toBe(2);
		expect(suspends).toBe(1);
		expect(running).toBe(true);
		expect(notices).toEqual([]);
	});
});
