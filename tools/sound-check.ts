// Offline audio analysis for web/sound.ts. Renders scripted drives through an
// OfflineAudioContext in headless Chrome with the GPU disabled, then measures
// the output in Bun. Writes WAVs and a summary to captures/sound/.
//   bun tools/sound-check.ts            run every check
//   bun tools/sound-check.ts --list     list scenarios
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const RATE = 48000;
const FPS = 60;
const R = 0.014;
const LOCK = (32 * Math.PI) / 180;
const out = resolve("captures/sound");

// ---------------------------------------------------------------- poses
interface State {
	x: number;
	y: number;
	z: number;
	yaw: number;
	wheelY: number[];
	spin: number[];
	steer: number;
	speed: number;
	load: number;
	slip: number;
	contacts: number;
	t: number;
}
function pose(s: State) {
	const q = [0, Math.sin(s.yaw / 2), 0, Math.cos(s.yaw / 2)];
	return [
		s.x,
		s.y,
		s.z,
		...q,
		...s.wheelY,
		...s.spin.map((a) => Math.atan2(Math.sin(a), Math.cos(a))),
		s.steer,
		s.speed,
		s.load,
		s.slip,
		s.contacts,
		s.t,
	];
}

/** Stadium centreline by arc length from the spawn straight. */
export function centreline(s: number) {
	const straight = 1.1;
	const arc = Math.PI * 0.31;
	const lap = 2 * (straight + arc);
	let u = ((s % lap) + lap) % lap;
	if (u < straight) return { x: -0.31, z: 0.55 - u, dx: 0, dz: -1, k: 0 };
	u -= straight;
	if (u < arc) {
		const p = u / 0.31;
		return {
			x: -0.31 * Math.cos(p),
			z: -0.55 - 0.31 * Math.sin(p),
			dx: Math.sin(p),
			dz: -Math.cos(p),
			k: 1 / 0.31,
		};
	}
	u -= arc;
	if (u < straight) return { x: 0.31, z: -0.55 + u, dx: 0, dz: 1, k: 0 };
	u -= straight;
	const p = u / 0.31;
	return {
		x: 0.31 * Math.cos(p),
		z: 0.55 + 0.31 * Math.sin(p),
		dx: -Math.sin(p),
		dz: Math.cos(p),
		k: 1 / 0.31,
	};
}

interface Mech {
	details?: number[];
	throttle?: number;
	brake?: number;
	rate?: number;
}
interface Frame {
	pose: number[];
	mech?: Mech;
	reset?: boolean;
	pause?: boolean;
}
interface Spec {
	name: string;
	seconds: number;
	timeScale: number;
	ambience: number;
	frames: Frame[];
}

type Script = (t: number) => {
	speed: number;
	slip?: number;
	throttle?: number;
	brake?: number;
	rate?: number;
	details?: boolean;
	pause?: boolean;
	air?: boolean;
	land?: number;
	path?: (s: number) => ReturnType<typeof centreline>;
	start?: number;
};

/** Drive a scripted speed profile along a path at FPS with real tick quantization. */
export function drive(
	name: string,
	seconds: number,
	script: Script,
	ambience = 0,
): Spec {
	const frames: Frame[] = [];
	let s = script(0).start ?? 0.04;
	let tick = 0;
	let debt = 0;
	const spin = [0, 0, 0, 0];
	let wheelY = [-0.01, -0.01, -0.01, -0.01];
	for (let i = 0; i < seconds * FPS; i++) {
		const t = i / FPS;
		const c = script(t);
		const rate = c.rate ?? 1;
		if (!c.pause) {
			debt += (rate * 240) / FPS;
			const n = Math.floor(debt);
			debt -= n;
			for (let k = 0; k < n; k++) {
				tick++;
				s += c.speed / 240;
				for (let w = 0; w < 4; w++)
					spin[w] += (c.speed * (1 + (c.slip ?? 0))) / R / 240;
			}
		}
		const p = (c.path ?? centreline)(s);
		const air = !!c.air;
		const comp = air ? 0 : 0.003 + (c.land ?? 0);
		wheelY = [0, 1, 2, 3].map(() => -0.013 + comp);
		const yaw = Math.atan2(-p.dx, -p.dz);
		const steer = Math.min(LOCK, Math.atan(0.105 * p.k));
		const contacts = air ? 0 : 4;
		const load = air ? 0 : 0.46 * (1 + (c.land ?? 0) * 300);
		const slip = c.slip ?? 0;
		const mech: Mech = {};
		if (c.details) {
			const l = air ? 0 : load / 4;
			mech.details = [
				l,
				l,
				l,
				l,
				slip,
				slip,
				slip,
				slip,
				((c.speed * (1 + slip)) / R) * 8 * (60 / (2 * Math.PI)),
			];
		}
		if (c.throttle !== undefined) mech.throttle = c.throttle;
		if (c.brake !== undefined) mech.brake = c.brake;
		if (c.rate !== undefined) mech.rate = c.rate;
		frames.push({
			pose: pose({
				x: p.x,
				y: air ? 0.04 : 0.024,
				z: p.z,
				yaw,
				wheelY,
				spin: spin.slice(),
				steer,
				speed: c.speed,
				load,
				slip,
				contacts,
				t: tick / 240,
			}),
			mech,
			pause: c.pause,
		});
	}
	return { name, seconds, timeScale: 1.6, ambience, frames };
}

/** The recorded 5 s benchmark lap (sim/measurements/trace-1.6.json), back-compat path. */
export async function lap(ambience: number): Promise<Spec> {
	const rows = (await Bun.file("sim/measurements/trace-1.6.json").json()) as number[][];
	const frames: Frame[] = [];
	let spin = 0;
	let yaw = 0;
	let prevYaw = 0;
	for (let i = 0; i < rows.length; i++) {
		const r = rows[i];
		spin += r[4] / R / 240;
		const n = rows[Math.min(rows.length - 1, i + 2)];
		const b = rows[Math.max(0, i - 2)];
		const dx = n[1] - b[1];
		const dz = n[2] - b[2];
		if (Math.hypot(dx, dz) > 0.05) yaw = Math.atan2(-dx, -dz);
		let dy = yaw - prevYaw;
		dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
		const steer = Math.max(
			-LOCK,
			Math.min(LOCK, Math.atan((-0.105 * dy * 240) / Math.max(r[4], 0.2))),
		);
		prevYaw = yaw;
		if (i % 4 !== 3) continue;
		frames.push({
			pose: pose({
				x: r[1] / 1000,
				y: r[3] / 1000,
				z: r[2] / 1000,
				yaw,
				wheelY: r.slice(7, 11).map((c) => -0.013 + c / 1000),
				spin: [spin, spin, spin, spin],
				steer,
				speed: r[4],
				load: r[6],
				slip: 0,
				contacts: r[5],
				t: r[0] / 240,
			}),
		});
	}
	return {
		name: ambience ? "lap-ambience" : "lap",
		seconds: frames.length / FPS,
		timeScale: 1,
		ambience,
		frames,
	};
}

// ---------------------------------------------------------------- scenarios
const ramp = (t: number, a: number, b: number) =>
	Math.min(1, Math.max(0, (t - a) / (b - a)));
const vmax = 3.2;
const accel = (t: number) => vmax * (1 - Math.exp(-t / 0.9));
// Rolling road with no seams, ribs or cornering: isolates drivetrain and tyre
// timbre, like a car on a dyno roller. Position does not move; speed and spin do.
const dyno = () => ({ x: -0.31, z: 0.4, dx: 0, dz: -1, k: 0 });
// Right straight heading -Z over the bridge, starting past the ribs.
const bridgePath = (s: number) => ({
	x: 0.31,
	z: 0.15 - s,
	dx: 0,
	dz: -1,
	k: 0,
});

export const scenarios = async (): Promise<Spec[]> => [
	await lap(0),
	await lap(1),
	drive("sweep", 5, (t) => ({
		path: dyno,
		speed:
			t < 3
				? accel(t)
				: t < 4
					? accel(3) * Math.exp(-(t - 3) / 2.5)
					: accel(3) * Math.exp(-0.4) * Math.exp(-(t - 4) / 0.2),
		throttle: t < 3 ? 1 : 0,
		brake: t < 4 ? 0 : 1,
		details: true,
	})),
	drive("lift", 3, (t) => ({
		path: dyno,
		speed: 1.6,
		throttle: t < 1.5 ? 0.8 : 0,
		details: true,
	})),
	drive("cruise-light", 3, () => ({
		path: dyno,
		speed: 1.6,
		throttle: 0.35,
		details: true,
	})),
	drive("cruise-full", 3, () => ({
		path: dyno,
		speed: 1.6,
		throttle: 1,
		details: true,
	})),
	drive("grip", 4, () => ({
		path: dyno,
		speed: 1.2,
		details: true,
		slip: 0,
		throttle: 0.4,
	})),
	drive("slip", 4, (t) => ({
		path: dyno,
		speed: 1.2,
		details: true,
		slip: 0.8 * ramp(t, 1, 3),
		throttle: 0.4,
	})),
	drive("normal-speed", 3, () => ({
		path: dyno,
		speed: 2,
		details: true,
		throttle: 0.6,
	})),
	drive("quarter-speed", 3, () => ({
		path: dyno,
		speed: 2,
		details: true,
		throttle: 0.6,
		rate: 0.25,
	})),
	drive("bridge", 0.6, () => ({ speed: 0.95, path: bridgePath, start: 0 })),
	drive("jump", 3, (t) => ({
		speed: 1.3,
		air: t > 1.2 && t < 1.5,
		land: t >= 1.5 && t < 1.56 ? 0.0055 : 0,
		path: bridgePath,
		start: -0.9,
	})),
	drive("pause", 3, (t) => ({
		path: dyno,
		speed: 1.5,
		throttle: 0.6,
		details: true,
		pause: t >= 1.5,
	})),
	drive("still", 2, () => ({ speed: 0 })),
	drive("still-ambience", 4, () => ({ speed: 0 }), 1),
	(() => {
		const a = drive("reset", 3, () => ({
			path: dyno,
			speed: 1.5,
			throttle: 0.6,
			details: true,
		}));
		const b = drive("reset", 1.5, () => ({
			speed: 0,
			throttle: 0,
			details: true,
			start: 0.04,
		}));
		const head = a.frames.slice(0, 90);
		head.push(...b.frames.map((f, i) => (i === 0 ? { ...f, reset: true } : f)));
		return { ...a, seconds: head.length / FPS, frames: head };
	})(),
];

// ---------------------------------------------------------------- render
async function bundle() {
	await mkdir(out, { recursive: true });
	const entry = resolve(out, "entry.ts");
	await Bun.write(
		entry,
		`import { makeSound } from "../../web/sound";\n(globalThis as unknown as { makeSound: typeof makeSound }).makeSound = makeSound;\n`,
	);
	const built = await Bun.build({
		entrypoints: [entry],
		target: "browser",
		format: "esm",
		minify: false,
	});
	if (!built.success) throw new AggregateError(built.logs, "bundle failed");
	return await built.outputs[0].text();
}

interface Rendered {
	left: Float32Array;
	right: Float32Array;
	events: Record<string, number>;
	nonFinite: number;
}

async function renderAll(specs: Spec[]) {
	const code = await bundle();
	const browser = await chromium.launch({
		channel: "chrome",
		headless: true,
		args: ["--disable-gpu", "--disable-software-rasterizer", "--mute-audio"],
	});
	const results = new Map<string, Rendered>();
	try {
		const page = await browser.newPage();
		const errors: string[] = [];
		page.on("pageerror", (e) => errors.push(e.message));
		await page.route(/^https?:/, (route) => route.abort());
		await page.setContent("<!doctype html><title>sound-check</title>");
		await page.addScriptTag({ content: code, type: "module" });
		await page.waitForFunction(() => "makeSound" in globalThis);
		for (const spec of specs) {
			const res = await page.evaluate(
				async ({ spec, RATE, FPS }) => {
					type MS = (o: object) => {
						update: (p: number[], m?: object) => void;
						reset: () => void;
						pause: (on: boolean) => void;
						frame: { events: { kind: string }[] };
					};
					const make = (globalThis as unknown as { makeSound: MS }).makeSound;
					const length = Math.ceil((spec.seconds + 1) * RATE);
					const ctx = new OfflineAudioContext({
						numberOfChannels: 2,
						length,
						sampleRate: RATE,
					});
					const s = make({
						context: ctx,
						timeScale: spec.timeScale,
						ambience: spec.ambience,
						seed: 5,
					});
					const events: Record<string, number> = {};
					const q = 128 / RATE;
					let last = 0;
					spec.frames.forEach((f, i) => {
						const at = Math.max(1, Math.round((i + 1) / FPS / q)) * q;
						ctx.suspend(at).then(() => {
							if (f.reset) s.reset();
							if (f.pause !== undefined) s.pause(f.pause);
							s.update(f.pose, { ...f.mech, dt: at - last });
							last = at;
							for (const e of s.frame.events)
								events[e.kind] = (events[e.kind] ?? 0) + 1;
							ctx.resume();
						});
					});
					const buf = await ctx.startRendering();
					const enc = (a: Float32Array) => {
						const bytes = new Uint8Array(a.buffer);
						let bin = "";
						for (let i = 0; i < bytes.length; i += 0x8000)
							bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
						return btoa(bin);
					};
					let nonFinite = 0;
					for (let c = 0; c < 2; c++)
						for (const v of buf.getChannelData(c))
							if (!Number.isFinite(v)) nonFinite++;
					return {
						l: enc(buf.getChannelData(0)),
						r: enc(buf.getChannelData(1)),
						events,
						nonFinite,
					};
				},
				{ spec, RATE, FPS },
			);
			const dec = (b: string) =>
				new Float32Array(Buffer.from(b, "base64").buffer.slice(0));
			results.set(spec.name, {
				left: dec(res.l),
				right: dec(res.r),
				events: res.events,
				nonFinite: res.nonFinite,
			});
		}
		if (errors.length) throw new Error(`Page errors: ${errors.join("; ")}`);
	} finally {
		await browser.close();
	}
	return results;
}

// ---------------------------------------------------------------- analysis
const mono = (r: Rendered) => r.left.map((v, i) => 0.5 * (v + r.right[i]));
const slice = (a: Float32Array, t0: number, t1: number) =>
	a.subarray(Math.floor(t0 * RATE), Math.floor(t1 * RATE));
const rms = (a: Float32Array) =>
	Math.sqrt(a.reduce((s, v) => s + v * v, 0) / Math.max(1, a.length));
const db = (v: number) => 20 * Math.log10(Math.max(v, 1e-9));
const peak = (a: Float32Array) =>
	a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

function fft(re: Float64Array, im: Float64Array) {
	const n = re.length;
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			[re[i], re[j]] = [re[j], re[i]];
			[im[i], im[j]] = [im[j], im[i]];
		}
	}
	for (let len = 2; len <= n; len <<= 1) {
		const a = (-2 * Math.PI) / len;
		for (let i = 0; i < n; i += len)
			for (let k = 0; k < len / 2; k++) {
				const wr = Math.cos(a * k);
				const wi = Math.sin(a * k);
				const ur = re[i + k];
				const ui = im[i + k];
				const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
				const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
				re[i + k] = ur + vr;
				im[i + k] = ui + vi;
				re[i + k + len / 2] = ur - vr;
				im[i + k + len / 2] = ui - vi;
			}
	}
}
/** Power spectrum of a Hann-windowed n-sample window centred at t. */
function spectrum(a: Float32Array, t: number, n = 16384) {
	const start = Math.max(0, Math.floor(t * RATE) - n / 2);
	const re = new Float64Array(n);
	const im = new Float64Array(n);
	for (let i = 0; i < n; i++)
		re[i] = (a[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
	fft(re, im);
	const p = new Float64Array(n / 2);
	for (let i = 0; i < n / 2; i++) p[i] = re[i] * re[i] + im[i] * im[i];
	return { p, hz: RATE / n };
}
function band(s: ReturnType<typeof spectrum>, lo: number, hi: number) {
	let e = 0;
	for (let i = Math.ceil(lo / s.hz); i <= Math.floor(hi / s.hz); i++)
		e += s.p[i];
	return e;
}
function peakIn(s: ReturnType<typeof spectrum>, lo: number, hi: number) {
	let best = 0;
	let at = lo;
	const vals: number[] = [];
	for (let i = Math.ceil(lo / s.hz); i <= Math.floor(hi / s.hz); i++) {
		vals.push(s.p[i]);
		if (s.p[i] > best) {
			best = s.p[i];
			at = i * s.hz;
		}
	}
	vals.sort((x, y) => x - y);
	const median = vals[vals.length >> 1] || 1e-30;
	return { hz: at, snr: 10 * Math.log10(best / median) };
}
function centroid(s: ReturnType<typeof spectrum>, lo: number, hi: number) {
	let num = 0;
	let den = 0;
	for (let i = Math.ceil(lo / s.hz); i <= Math.floor(hi / s.hz); i++) {
		num += i * s.hz * s.p[i];
		den += s.p[i];
	}
	return num / den;
}
/** High-band envelope at 4 kHz, mean removed. */
function envelope(a: Float32Array) {
	const step = RATE / 4000;
	const env = new Float32Array(Math.floor(a.length / step));
	let prev = 0;
	let lp = 0;
	for (let i = 0; i < env.length * step; i++) {
		const hp = a[i] - prev;
		prev = a[i];
		lp += 0.15 * (Math.abs(hp) - lp);
		if (i % step === 0) env[i / step] = lp;
	}
	const mean = env.reduce((s, v) => s + v, 0) / env.length;
	return env.map((v) => v - mean);
}
function autocorr(e: Float32Array, lagMs: number) {
	const lag = Math.round((lagMs * 4000) / 1000);
	let num = 0;
	let den = 0;
	for (let i = 0; i + lag < e.length; i++) {
		num += e[i] * e[i + lag];
		den += e[i] * e[i];
	}
	return num / den;
}

function wav(r: Rendered) {
	const n = r.left.length;
	const data = new DataView(new ArrayBuffer(44 + n * 4));
	const str = (o: number, s: string) => {
		for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i));
	};
	str(0, "RIFF");
	data.setUint32(4, 36 + n * 4, true);
	str(8, "WAVE");
	str(12, "fmt ");
	data.setUint32(16, 16, true);
	data.setUint16(20, 1, true);
	data.setUint16(22, 2, true);
	data.setUint32(24, RATE, true);
	data.setUint32(28, RATE * 4, true);
	data.setUint16(32, 4, true);
	data.setUint16(34, 16, true);
	str(36, "data");
	data.setUint32(40, n * 4, true);
	for (let i = 0; i < n; i++) {
		data.setInt16(
			44 + i * 4,
			Math.round(Math.max(-1, Math.min(1, r.left[i])) * 32767),
			true,
		);
		data.setInt16(
			46 + i * 4,
			Math.round(Math.max(-1, Math.min(1, r.right[i])) * 32767),
			true,
		);
	}
	return data.buffer;
}

// ---------------------------------------------------------------- checks
export interface Check {
	name: string;
	pass: boolean;
	detail: string;
}
const checks: Check[] = [];
export const check = (name: string, pass: boolean, detail: string) =>
	checks.push({ name, pass, detail });

if (import.meta.main) await main();

async function main() {
	const specs = await scenarios();
	if (Bun.argv.includes("--list")) {
		for (const s of specs)
			console.info(
				`${s.name}\t${s.seconds.toFixed(2)} s\t${s.frames.length} frames`,
			);
		process.exit(0);
	}
	const t0 = performance.now();
	const r = await renderAll(specs);
	const renderMs = performance.now() - t0;
	const get = (n: string) => {
		const v = r.get(n);
		if (!v) throw new Error(`missing ${n}`);
		return v;
	};
	const m = Object.fromEntries([...r.entries()].map(([k, v]) => [k, mono(v)]));

	for (const [name, v] of r) {
		const p = Math.max(peak(v.left), peak(v.right));
		check(
			`${name}: finite and unclipped`,
			v.nonFinite === 0 && p < 0.98,
			`peak ${p.toFixed(3)} (${db(p).toFixed(1)} dBFS), non-finite ${v.nonFinite}`,
		);
	}

	// Motor and gear mesh track the drivetrain: 12T pinion mesh = 12 x shaft Hz.
	{
		const mesh: string[] = [];
		let ok = true;
		// Expected pitch 55 ms earlier: one frame of pose age plus motor inertia
		// (20 ms) and the parameter glide (20 ms) are intended lag.
		for (const t of [0.6, 1.2, 2.0, 2.8]) {
			const v = accel(t - 0.055);
			const shaft = ((v / R) * 8) / (2 * Math.PI);
			const want = shaft * 12;
			const pk = peakIn(spectrum(m.sweep, t, 4096), want * 0.85, want * 1.15);
			const err = Math.abs(pk.hz - want) / want;
			ok &&= err < 0.04 && pk.snr > 12;
			mesh.push(
				`${t}s want ${want.toFixed(0)} got ${pk.hz.toFixed(0)} Hz snr ${pk.snr.toFixed(1)} dB`,
			);
		}
		check("sweep: gear mesh follows motor RPM", ok, mesh.join("; "));
		// A DC motor near no-load speed draws little current: launch is buzzy,
		// top speed is a purer whine. Lifting off at speed drops the load voices.
		// Brush buzz lives above the overrun flank whine (2 x mesh, ~3.5 kHz here).
		const b1 = db(Math.sqrt(band(spectrum(m.lift, 1.25), 4500, 9000)));
		const b2 = db(Math.sqrt(band(spectrum(m.lift, 1.85), 4500, 9000)));
		const drive = rms(slice(m.lift, 1.1, 1.4));
		const coast = rms(slice(m.lift, 1.7, 2.0));
		check(
			"lift: closing the throttle at speed drops buzz and level",
			b2 < b1 - 4 && db(coast) < db(drive) - 3,
			`4.5-9 kHz ${b1.toFixed(1)} -> ${b2.toFixed(1)} dB; ${db(drive).toFixed(1)} -> ${db(coast).toFixed(1)} dBFS`,
		);
		const drive2 = rms(slice(m.sweep, 2.7, 2.95));
		const stop = rms(slice(m.sweep, 4.75, 4.95));
		check(
			"sweep: braking to rest falls quiet",
			db(stop) < db(drive2) - 20,
			`${db(drive2).toFixed(1)} -> ${db(stop).toFixed(1)} dBFS`,
		);
	}
	{
		const held = rms(slice(m["cruise-full"], 3.6, 3.9));
		check(
			"stalled updates: car fades when update() stops",
			db(held) < -60,
			`${db(held).toFixed(1)} dBFS 0.5 s after the last update`,
		);
	}
	// Throttle load changes timbre at identical motion.
	{
		const a = spectrum(m["cruise-light"], 2);
		const b = spectrum(m["cruise-full"], 2);
		const ca = centroid(a, 300, 9000);
		const cb = centroid(b, 300, 9000);
		const la = db(Math.sqrt(band(a, 2500, 7000)));
		const lb = db(Math.sqrt(band(b, 2500, 7000)));
		check(
			"load: full throttle buzzes brighter and louder",
			cb > ca * 1.08 && lb > la + 3,
			`centroid ${ca.toFixed(0)} -> ${cb.toFixed(0)} Hz; 2.5-7 kHz ${la.toFixed(1)} -> ${lb.toFixed(1)} dB`,
		);
	}
	// Slip adds tyre squeal in the upper band, leaves the low band alone.
	{
		const a = spectrum(m.grip, 3.4);
		const b = spectrum(m.slip, 3.4);
		const hi =
			db(Math.sqrt(band(b, 1800, 6000))) - db(Math.sqrt(band(a, 1800, 6000)));
		const lo =
			db(Math.sqrt(band(b, 40, 400))) - db(Math.sqrt(band(a, 40, 400)));
		check(
			"slip: squeal +8 dB in 1.8-6 kHz, low band within 3 dB",
			hi > 8 && Math.abs(lo) < 3,
			`high ${hi.toFixed(1)} dB, low ${lo.toFixed(1)} dB`,
		);
	}
	// Quarter speed drops the drivetrain by two octaves.
	{
		const shaft = ((2 / R) * 8) / (2 * Math.PI);
		const a = peakIn(
			spectrum(m["normal-speed"], 2.2),
			shaft * 12 * 0.85,
			shaft * 12 * 1.15,
		);
		const b = peakIn(
			spectrum(m["quarter-speed"], 2.2),
			shaft * 3 * 0.85,
			shaft * 3 * 1.15,
		);
		// Motor harmonic 3 sits exactly on mesh / 4, so also require the
		// full-speed mesh band to empty out.
		const mesh = (x: Float32Array) =>
			band(spectrum(x, 2.2), shaft * 12 * 0.97, shaft * 12 * 1.03);
		const gone =
			10 * Math.log10(mesh(m["quarter-speed"]) / mesh(m["normal-speed"]));
		check(
			"speed: quarter-speed mesh = 1/4",
			Math.abs(b.hz / a.hz - 0.25) < 0.01 && b.snr > 10 && gone < -15,
			`${a.hz.toFixed(0)} Hz -> ${b.hz.toFixed(0)} Hz (ratio ${(b.hz / a.hz).toFixed(3)}, snr ${b.snr.toFixed(1)} dB); full-speed mesh band ${gone.toFixed(1)} dB`,
		);
	}
	// Bridge boards: one knock per seam per wheel, periodic at pitch / speed.
	{
		const ev = get("bridge").events.board ?? 0;
		const seams = Math.floor((0.6 * 0.95 - 0.0525 - 0.13) / 0.019);
		const e = envelope(slice(m.bridge, 0.15, 0.55));
		const period = (0.019 / 0.95) * 1000;
		const at = autocorr(e, period);
		const off = Math.max(
			autocorr(e, period * 0.75),
			autocorr(e, period * 1.25),
		);
		check(
			"bridge: seam knocks at 19 mm pitch",
			ev >= seams * 3 && at > 0.25 && at > off + 0.15,
			`${ev} board events (>= ${seams * 3}); autocorr at ${period.toFixed(1)} ms ${at.toFixed(2)} vs off-period ${off.toFixed(2)}`,
		);
		const road = rms(slice(m["cruise-light"], 1, 1.4));
		check(
			"bridge: deck audible over cruise",
			db(rms(slice(m.bridge, 0.15, 0.55))) > db(road) - 12,
			`bridge ${db(rms(slice(m.bridge, 0.15, 0.55))).toFixed(1)} dBFS vs light cruise ${db(road).toFixed(1)} dBFS`,
		);
	}
	// Landing transient.
	{
		const steady = rms(slice(m.jump, 0.6, 1.1));
		const hit = peak(slice(m.jump, 1.49, 1.62));
		const ev = get("jump").events;
		check(
			"jump: landing thud stands 12 dB over rolling",
			db(hit) > db(steady) + 12 && (ev.land ?? 0) >= 1,
			`peak ${db(hit).toFixed(1)} dBFS vs rolling rms ${db(steady).toFixed(1)} dBFS; events ${JSON.stringify(ev)}`,
		);
	}
	// Pause fades the car; still car is silent; ambience stays restrained.
	{
		const before = rms(slice(m.pause, 1, 1.45));
		const after = rms(slice(m.pause, 1.9, 2.9));
		check(
			"pause: car fades 50 dB",
			db(after) < db(before) - 50,
			`${db(before).toFixed(1)} -> ${db(after).toFixed(1)} dBFS`,
		);
		const still = rms(slice(m.still, 0.3, 2));
		check(
			"still: stationary car silent without ambience",
			db(still) < -80,
			`${db(still).toFixed(1)} dBFS`,
		);
		const amb = rms(slice(m["still-ambience"], 0.5, 4));
		const ambPeak = peak(slice(m["still-ambience"], 0.5, 4));
		check(
			"ambience: restrained bed -52..-32 dBFS rms, peak < -18 dBFS",
			db(amb) > -52 && db(amb) < -32 && db(ambPeak) < -18,
			`rms ${db(amb).toFixed(1)} dBFS, peak ${db(ambPeak).toFixed(1)} dBFS`,
		);
	}
	// Reset ducks and avoids a false impact.
	{
		const ev = get("reset").events;
		const after = peak(slice(m.reset, 1.62, 1.9));
		const before = peak(slice(m.reset, 1, 1.45));
		check(
			"reset: no impact, no spike",
			!ev.impact && after <= before * 1.05,
			`events ${JSON.stringify(ev)}; peak before ${db(before).toFixed(1)} after ${db(after).toFixed(1)} dBFS`,
		);
	}
	// Recorded lap through the back-compat update(pose) path.
	{
		const ev = get("lap").events;
		const loud = db(rms(slice(m.lap, 0.5, 4.5)));
		check(
			"lap: pose-only path voices boards, ribs and the jump",
			(ev.board ?? 0) > 40 &&
				(ev.rib ?? 0) >= 6 &&
				(ev.land ?? 0) >= 1 &&
				loud > -45,
			`rms ${loud.toFixed(1)} dBFS; events ${JSON.stringify(ev)}`,
		);
	}

	for (const [name, v] of r)
		await Bun.write(resolve(out, `${name}.wav`), wav(v));
	const summary = {
		renderMs: Math.round(renderMs),
		scenarios: specs.map((s) => ({
			name: s.name,
			seconds: Number(s.seconds.toFixed(2)),
			frames: s.frames.length,
		})),
		checks,
	};
	await Bun.write(
		resolve(out, "summary.json"),
		`${JSON.stringify(summary, null, 2)}\n`,
	);
	for (const c of checks)
		console.info(`${c.pass ? "PASS" : "FAIL"}  ${c.name}  —  ${c.detail}`);
	const failed = checks.filter((c) => !c.pass).length;
	console.info(
		`${checks.length - failed}/${checks.length} checks passed; rendered in ${(renderMs / 1000).toFixed(1)} s; WAVs in ${out}`,
	);
	process.exit(failed ? 1 : 0);
}
