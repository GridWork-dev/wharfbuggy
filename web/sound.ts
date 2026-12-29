// Procedural RC audio for Wharfbuggy. Native Web Audio nodes only: the page CSP
// blocks AudioWorklet modules, and nothing here loads a recording or a remote asset.
import {
	type EventKind,
	type SoundEvent,
	type SoundFrame,
	type SoundMechanics,
	SoundModel,
	rng,
} from "./sound-model";
import { grains, harmonics, lap, noise, recipes } from "./sound-voices";

export type { SoundFrame, SoundMechanics } from "./sound-model";

export interface SoundOptions<C extends BaseAudioContext = AudioContext> {
	/** Use an existing context, e.g. an OfflineAudioContext for analysis. */
	context?: C;
	/** Output node. Defaults to the context destination. */
	destination?: AudioNode;
	/** Driving clock T of the simulation: 1.6 for new Drive(), 1 for benchmark. */
	timeScale?: number;
	/** Master level 0..1. Default 0.8. */
	volume?: number;
	/** Workshop and harbor bed level 0..1. Default 1. */
	ambience?: number;
	/** Seed for noise and variation. */
	seed?: number;
}

export interface Sound<C extends BaseAudioContext = AudioContext> {
	readonly ac: C;
	/** Feed the newest simulation pose once per rendered frame. */
	update(pose: ArrayLike<number>, mechanics?: SoundMechanics): void;
	/** Resume a realtime context. Call from a user gesture. */
	start(): Promise<void>;
	/** Car jumped back to the start: forget motion history and duck briefly. */
	reset(): void;
	/** Garage or menu pause: car voices fade, ambience dips. */
	pause(paused: boolean): void;
	/** Sticky playback rate (0.25 for quarter speed). undefined infers it. */
	setRate(rate: number | undefined): void;
	setVolume(volume: number): void;
	setAmbience(level: number): void;
	/** Latest analysis, for telemetry and tests. */
	readonly frame: Readonly<SoundFrame>;
	/** Stop every source; closes the context when makeSound created it. */
	dispose(): Promise<void>;
}

const LOOKAHEAD = 0.012;
const MAX_VOICES = 56;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** Per-kind event loudness, before the event's own gain. */
const EVENT_LEVEL: Record<EventKind, number> = {
	board: 0.6,
	rib: 0.5,
	land: 0.9,
	bottom: 0.38,
	topout: 0.12,
	impact: 0.95,
	lash: 0.14,
	servo: 0.07,
};

// The no-argument overload stays last so ReturnType<typeof makeSound> is
// Sound<AudioContext>, which web/main.ts relies on.
export function makeSound<C extends BaseAudioContext>(
	options: SoundOptions<C>,
): Sound<C>;
export function makeSound(): Sound<AudioContext>;
export function makeSound<C extends BaseAudioContext>(
	options: SoundOptions<C> = {},
): Sound<C> {
	const owned = !options.context;
	const ac = (options.context ?? new AudioContext()) as C;
	const rate = ac.sampleRate;
	const seed = options.seed ?? 91;
	const random = rng(seed * 7 + 1);
	const model = new SoundModel(options.timeScale ?? 1.6, seed);
	const sources: AudioScheduledSourceNode[] = [];
	const t0 = ac.currentTime;
	const offline =
		typeof OfflineAudioContext !== "undefined" &&
		ac instanceof OfflineAudioContext;

	// ---- helpers ----
	const gain = (value: number) => {
		const g = ac.createGain();
		g.gain.value = value;
		return g;
	};
	const filter = (
		type: BiquadFilterType,
		f: number,
		q = Math.SQRT1_2,
		db = 0,
	) => {
		const b = ac.createBiquadFilter();
		b.type = type;
		b.frequency.value = f;
		b.Q.value = q;
		b.gain.value = db;
		return b;
	};
	const wave = (kind: Parameters<typeof harmonics>[0]) => {
		const h = harmonics(kind);
		return ac.createPeriodicWave(h.real, h.imag, {
			disableNormalization: false,
		});
	};
	const osc = (type: OscillatorType | PeriodicWave, f: number) => {
		const o = ac.createOscillator();
		if (typeof type === "string") o.type = type as OscillatorType;
		else o.setPeriodicWave(type);
		o.frequency.value = f;
		o.start(t0);
		sources.push(o);
		return o;
	};
	const buffer = (data: Float32Array) => {
		const b = ac.createBuffer(1, data.length, rate);
		b.getChannelData(0).set(data);
		return b;
	};
	const loop = (b: AudioBuffer, playback = 1) => {
		const s = ac.createBufferSource();
		s.buffer = b;
		s.loop = true;
		s.playbackRate.value = playback;
		s.start(t0, random() * b.duration);
		sources.push(s);
		return s;
	};
	const panner = (pan: number): AudioNode => {
		if (typeof ac.createStereoPanner !== "function") return gain(1);
		const p = ac.createStereoPanner();
		p.pan.value = pan;
		return p;
	};

	// ---- buses ----
	const master = gain(clamp(options.volume ?? 0.8));
	const limiter = ac.createDynamicsCompressor();
	limiter.threshold.value = -12;
	limiter.knee.value = 8;
	limiter.ratio.value = 6;
	limiter.attack.value = 0.002;
	limiter.release.value = 0.14;
	const mix = gain(1);
	mix
		.connect(limiter)
		.connect(master)
		.connect(options.destination ?? ac.destination);
	const car = gain(1); // pause and reset fades
	const motion = gain(0); // fades in on the first live pose
	car.connect(mix);
	motion.connect(car);
	// Chassis tub colour: a few shell resonances shared by every mechanical voice.
	const body = gain(1);
	body
		.connect(filter("highpass", 85, 0.7))
		.connect(filter("peaking", 860, 3, 3.5))
		.connect(filter("peaking", 1930, 4, 2.5))
		.connect(filter("peaking", 3400, 4, 1.5))
		.connect(filter("highshelf", 7000, 0.7, -7))
		.connect(motion);
	const events = gain(1);
	events.connect(filter("highshelf", 9000, 0.7, -4)).connect(car);
	const ambienceLevel = { value: clamp(options.ambience ?? 1) };
	const amb = gain(ambienceLevel.value * 0.5);
	amb.connect(mix);

	// ---- shared sources ----
	const white = buffer(noise("white", rate * 2, seed + 1));
	const pink = buffer(noise("pink", rate * 3, seed + 2));
	const brown = buffer(noise("brown", rate * 4, seed + 3));
	const grit = buffer(grains(rate * 2, rate, 900, seed + 4));

	// ---- motor ----
	const motorTone = filter("lowpass", 6500, 0.5);
	motorTone.connect(body);
	const motorA = osc(wave("motor"), 40);
	const motorB = osc(wave("loaded"), 40);
	const motorAGain = gain(0);
	const motorBGain = gain(0);
	motorA.connect(motorAGain).connect(motorTone);
	motorB.connect(motorBGain).connect(motorTone);
	// Brushes: band noise amplitude-modulated at the commutation rate.
	const commutator = osc("sine", 240);
	const brushAM = gain(0.55);
	const brushDepth = gain(0.45);
	commutator.connect(brushDepth).connect(brushAM.gain);
	const brushBand = filter("bandpass", 3600, 0.8);
	const brushGain = gain(0);
	loop(white)
		.connect(brushBand)
		.connect(brushAM)
		.connect(brushGain)
		.connect(body);
	// Speed wobble from brush bounce and bearing play.
	const jitter = osc("sine", 6.7);
	const jitterA = gain(0);
	const jitterB = gain(0);
	jitter.connect(jitterA).connect(motorA.frequency);
	jitter.connect(jitterB).connect(motorB.frequency);

	// ---- drivetrain: 12T pinion on 48T spur, then 9:18 bevel diff = 8:1 ----
	const gearWave = wave("gear");
	const mesh1 = osc(gearWave, 480);
	const mesh2 = osc(gearWave, 90);
	const flank = osc("sine", 960);
	const mesh1Gain = gain(0);
	const mesh2Gain = gain(0);
	const flankGain = gain(0);
	mesh1.connect(mesh1Gain).connect(body);
	mesh2.connect(mesh2Gain).connect(body);
	flank.connect(flankGain).connect(body);
	// Wheel eccentricity sidebands on the mesh tones.
	const wheelLfo = osc("sine", 5);
	const mesh1Wobble = gain(0);
	const mesh2Wobble = gain(0);
	wheelLfo.connect(mesh1Wobble).connect(mesh1.frequency);
	wheelLfo.connect(mesh2Wobble).connect(mesh2.frequency);
	// ESC PWM whine at partial throttle and drag brake.
	const pwm = osc("square", 1650);
	const pwmGain = gain(0);
	pwm
		.connect(filter("lowpass", 3800, 0.7))
		.connect(pwmGain)
		.connect(body);

	// ---- tyres and surfaces ----
	const roadBand = filter("bandpass", 600, 0.6);
	const roadGain = gain(0);
	loop(pink).connect(roadBand).connect(roadGain).connect(body);
	const carcass = filter("lowpass", 220, 0.8);
	const carcassGain = gain(0);
	loop(brown).connect(carcass).connect(carcassGain).connect(body);
	const offGrit = loop(grit, 0.5);
	const offBand = filter("bandpass", 2200, 0.5);
	const offGain = gain(0);
	offGrit.connect(offBand).connect(offGain).connect(body);
	const offLow = filter("lowpass", 520, 0.7);
	const offLowGain = gain(0);
	loop(brown).connect(offLow).connect(offLowGain).connect(body);
	const woodIn = loop(pink);
	const woodGain = gain(0);
	const woodModes = [
		filter("bandpass", 240, 5),
		filter("bandpass", 530, 6),
		filter("bandpass", 1180, 4),
	];
	for (const [i, m] of woodModes.entries())
		woodIn
			.connect(m)
			.connect(gain([1, 0.7, 0.4][i]))
			.connect(woodGain);
	woodGain.connect(body);

	// Squeal: narrow resonances on noise read as a rubber tone with natural warble.
	const squeal = [-0.45, 0.45].map((pan, side) => {
		const src = loop(white);
		const a = filter("bandpass", 2400, 16);
		const b = filter("bandpass", 4850, 20);
		const level = gain(0);
		const out = panner(pan);
		src.connect(a).connect(level);
		src.connect(b).connect(gain(0.35)).connect(level);
		level.connect(out).connect(body);
		const lfo = osc("sine", side ? 4.3 : 5.1);
		const depthA = gain(70);
		const depthB = gain(140);
		lfo.connect(depthA).connect(a.frequency);
		lfo.connect(depthB).connect(b.frequency);
		return { a, b, level, depthA, depthB };
	});
	const scrubGrit = loop(grit, 1.3);
	const scrubBand = filter("bandpass", 1500, 0.7);
	const scrubGain = gain(0);
	scrubGrit.connect(scrubBand).connect(scrubGain).connect(body);

	// ---- servo, suspension, body ----
	const servo = osc(wave("servo"), 800);
	const servoAM = gain(0.6);
	const servoLfo = osc("square", 47);
	servoLfo.connect(gain(0.35)).connect(servoAM.gain);
	const servoGain = gain(0);
	servo
		.connect(filter("bandpass", 1700, 1.5))
		.connect(servoAM)
		.connect(servoGain)
		.connect(body);
	const suspBand = filter("bandpass", 130, 1.4);
	const suspGain = gain(0);
	loop(pink).connect(suspBand).connect(suspGain).connect(body);
	const rattleGrit = loop(grit, 0.35);
	const rattleGain = gain(0);
	rattleGrit
		.connect(filter("bandpass", 950, 1.2))
		.connect(rattleGain)
		.connect(body);
	const scrapeGain = gain(0);
	loop(white)
		.connect(filter("bandpass", 1300, 0.6))
		.connect(scrapeGain)
		.connect(body);

	// ---- ambience: workshop room, mains hum, harbor wash and laps ----
	loop(pink)
		.connect(filter("lowpass", 320, 0.6))
		.connect(gain(0.06))
		.connect(amb);
	osc("sine", 120).connect(gain(0.0022)).connect(amb);
	osc("sine", 180).connect(gain(0.0009)).connect(amb);
	const wash = gain(0.05);
	loop(brown)
		.connect(filter("bandpass", 480, 0.4))
		.connect(wash)
		.connect(amb);
	const swellA = osc("sine", 0.083);
	const swellB = osc("sine", 0.131);
	swellA.connect(gain(0.026)).connect(wash.gain);
	swellB.connect(gain(0.018)).connect(wash.gain);
	const laps = [
		lap(rate, seed + 9),
		lap(rate, seed + 10),
		lap(rate, seed + 11),
	].map(buffer);
	let nextLap = 1.5 + random() * 3;

	// ---- impulse banks ----
	const bank = Object.fromEntries(
		Object.entries(recipes(rate)).map(([k, list]) => [k, list.map(buffer)]),
	) as Record<EventKind, AudioBuffer[]>;
	let voices = 0;
	function play(e: SoundEvent, at: number) {
		if (voices >= MAX_VOICES) return;
		const list = bank[e.kind];
		const s = ac.createBufferSource();
		s.buffer = list[e.variant % list.length];
		s.playbackRate.value = clamp(e.pitch, 0.05, 4);
		const g = gain(clamp(e.gain) * EVENT_LEVEL[e.kind]);
		const out = e.pan ? panner(clamp(e.pan, -1, 1)) : null;
		s.connect(g);
		if (out) g.connect(out).connect(events);
		else g.connect(events);
		voices++;
		s.onended = () => {
			voices--;
			s.disconnect();
			g.disconnect();
			out?.disconnect();
		};
		s.start(Math.max(ac.currentTime, at));
	}
	function playLap(at: number) {
		const s = ac.createBufferSource();
		s.buffer = laps[Math.floor(random() * laps.length)];
		s.playbackRate.value = 0.8 + random() * 0.35;
		const g = gain(0.1 + random() * 0.08);
		const out = panner(random() * 1.4 - 0.7);
		s.connect(g).connect(out).connect(amb);
		s.onended = () => {
			s.disconnect();
			g.disconnect();
			out.disconnect();
		};
		s.start(at);
	}

	// ---- control ----
	const glide = (p: AudioParam, v: number, at: number, tau: number) => {
		p.setTargetAtTime(Number.isFinite(v) ? v : 0, at, tau);
	};
	let paused = false;
	let sticky: number | undefined;
	let lastWall = -1;
	let lastAudio = ac.currentTime;
	let started = false;
	let latest: SoundFrame = model.step([], { paused: true }, 0);
	model.reset();

	function wallDelta(m: SoundMechanics) {
		if (m.dt !== undefined && Number.isFinite(m.dt)) return m.dt;
		if (offline) {
			const d = ac.currentTime - lastAudio;
			return d > 0 ? d : 1 / 60;
		}
		const now =
			typeof performance !== "undefined" ? performance.now() : Date.now();
		const d = lastWall < 0 ? 1 / 60 : (now - lastWall) / 1000;
		lastWall = now;
		return d;
	}

	function update(pose: ArrayLike<number>, mechanics: SoundMechanics = {}) {
		const m =
			sticky !== undefined && mechanics.rate === undefined
				? { ...mechanics, rate: sticky }
				: mechanics;
		const dt = wallDelta(m);
		const now = ac.currentTime;
		lastAudio = now;
		const f = model.step(pose, paused ? { ...m, paused: true } : m, dt);
		latest = f;
		if (!started && f.live) started = true;
		// Dead-man fade: if updates stop for 0.3 s (render loop paused, tab hidden), the car
		// falls silent instead of holding its last tone. Each update re-arms it.
		if (started) {
			motion.gain.cancelScheduledValues(now);
			motion.gain.setTargetAtTime(1, now, 0.06);
			motion.gain.setTargetAtTime(0, now + 0.3, 0.05);
		}
		const hz = Math.max(f.motorHz, 0.5);
		const r = f.rate;
		const sp = f.motorSpeed;
		const spin = sp ** 0.6;

		// Motor body: mellow shaft tone crossfades to commutation buzz under load.
		const motorLevel =
			0.11 * spin * (0.2 + 0.8 * f.effort) + 0.03 * f.overrun * spin;
		glide(motorA.frequency, hz, now, 0.02);
		glide(motorB.frequency, hz, now, 0.02);
		glide(jitterA.gain, hz * 0.0035, now, 0.1);
		glide(jitterB.gain, hz * 0.0035, now, 0.1);
		glide(motorAGain.gain, motorLevel * (1 - 0.8 * f.effort), now, 0.03);
		glide(motorBGain.gain, motorLevel * 0.9 * f.effort, now, 0.03);
		glide(
			motorTone.frequency,
			(2600 + 5200 * f.effort) * Math.min(1, r * 1.5),
			now,
			0.05,
		);
		glide(commutator.frequency, hz * 6, now, 0.02);
		glide(brushBand.frequency, (3000 + 2600 * f.effort) * r, now, 0.05);
		const current = f.effort * (0.35 + 0.65 * (1 - Math.min(1, sp)));
		glide(brushGain.gain, 0.12 * current * (0.2 + spin), now, 0.03);

		// Gear mesh and overrun flank.
		const m1 = hz * 12;
		const m2 = (hz * 9) / 4;
		const load = Math.max(f.effort, f.overrun);
		glide(mesh1.frequency, m1, now, 0.02);
		glide(mesh2.frequency, m2, now, 0.02);
		glide(flank.frequency, m1 * 2, now, 0.02);
		glide(wheelLfo.frequency, Math.max(0.5, f.wheelHz), now, 0.05);
		glide(mesh1Wobble.gain, m1 * 0.004, now, 0.1);
		glide(mesh2Wobble.gain, m2 * 0.006, now, 0.1);
		glide(mesh1Gain.gain, 0.05 * sp ** 0.8 * (0.25 + 0.75 * load), now, 0.03);
		glide(
			mesh2Gain.gain,
			0.035 * spin * (0.2 + 0.8 * f.effort + 0.3 * f.overrun),
			now,
			0.03,
		);
		glide(flankGain.gain, 0.012 * sp * f.overrun, now, 0.04);
		glide(pwm.frequency, 1650 * Math.min(1, r * 1.2 + 0.2), now, 0.05);
		glide(
			pwmGain.gain,
			0.004 * Math.max(f.pwm * (1 - sp), f.braking * 0.7),
			now,
			0.03,
		);

		// Rolling: road hiss, carcass thump, loose grit and hollow deck boards.
		const vn = clamp(f.speed / 3);
		const rolling = f.road + f.off + f.wood;
		glide(roadBand.frequency, (380 + 2600 * vn) * r, now, 0.06);
		glide(roadGain.gain, 0.05 * f.road * (0.4 + vn), now, 0.04);
		glide(carcass.frequency, (120 + 260 * vn) * r, now, 0.06);
		glide(carcassGain.gain, 0.04 * rolling * (0.5 + vn), now, 0.05);
		glide(offGrit.playbackRate, (0.3 + 1.9 * vn) * r, now, 0.05);
		glide(offGain.gain, 0.2 * f.off, now, 0.04);
		glide(offLowGain.gain, 0.2 * f.off, now, 0.05);
		glide(woodGain.gain, 0.4 * f.wood * (0.5 + vn), now, 0.04);
		for (const [i, w] of woodModes.entries())
			glide(
				w.frequency,
				[240, 530, 1180][i] * (0.9 + 0.2 * vn) * Math.min(1, r * 2),
				now,
				0.1,
			);

		// Squeal and scrub.
		const squealHz = (2100 + 500 * vn) * f.squealPitch * r;
		for (const [i, s] of squeal.entries()) {
			const level = i ? f.squealR : f.squealL;
			glide(s.a.frequency, squealHz, now, 0.04);
			glide(s.b.frequency, squealHz * 2.02, now, 0.04);
			glide(s.depthA.gain, squealHz * 0.03, now, 0.1);
			glide(s.depthB.gain, squealHz * 0.06, now, 0.1);
			glide(s.level.gain, 1.1 * level ** 1.3, now, 0.025);
		}
		glide(scrubGrit.playbackRate, (0.8 + 1.4 * vn) * r, now, 0.05);
		glide(scrubGain.gain, 0.3 * f.scrub, now, 0.03);

		// Servo, suspension, body scrape.
		glide(servo.frequency, (650 + 950 * f.servo) * r, now, 0.03);
		glide(servoLfo.frequency, 47 * r, now, 0.1);
		glide(servoGain.gain, 0.035 * f.servo, now, 0.02);
		glide(suspGain.gain, 0.3 * f.suspension, now, 0.04);
		glide(rattleGrit.playbackRate, (0.25 + 0.6 * f.suspension) * r, now, 0.05);
		glide(rattleGain.gain, 0.08 * f.suspension ** 1.5, now, 0.05);
		glide(scrapeGain.gain, 0.25 * f.scrape, now, 0.04);

		if (!paused) for (const e of f.events) play(e, now + LOOKAHEAD + e.at);

		// Harbor laps on a loose random clock, independent of the car.
		nextLap -= dt;
		if (nextLap <= 0) {
			nextLap = 2.5 + random() * 5;
			if (ambienceLevel.value > 0) playLap(now + LOOKAHEAD);
		}
	}

	function setAmbience(level: number) {
		ambienceLevel.value = clamp(level);
		glide(
			amb.gain,
			ambienceLevel.value * (paused ? 0.3 : 0.5),
			ac.currentTime,
			0.2,
		);
	}

	return {
		ac,
		update,
		get frame() {
			return latest;
		},
		async start() {
			const realtime =
				typeof AudioContext !== "undefined" && ac instanceof AudioContext;
			if (!realtime) return;
			const a = ac as unknown as AudioContext;
			// A one-sample silent buffer unlocks output on iOS inside the gesture.
			const s = a.createBufferSource();
			s.buffer = a.createBuffer(1, 1, a.sampleRate);
			s.connect(a.destination);
			s.start();
			if (a.state !== "running") await a.resume();
		},
		reset() {
			model.reset();
			const now = ac.currentTime;
			car.gain.cancelScheduledValues(now);
			car.gain.setTargetAtTime(0, now, 0.012);
			if (!paused) car.gain.setTargetAtTime(1, now + 0.09, 0.08);
		},
		pause(on: boolean) {
			if (on === paused) return;
			paused = on;
			const now = ac.currentTime;
			car.gain.cancelScheduledValues(now);
			car.gain.setTargetAtTime(on ? 0 : 1, now, on ? 0.05 : 0.1);
			setAmbience(ambienceLevel.value);
		},
		setRate(value: number | undefined) {
			sticky =
				value === undefined || !Number.isFinite(value) ? undefined : value;
		},
		setVolume(volume: number) {
			glide(master.gain, clamp(volume), ac.currentTime, 0.05);
		},
		setAmbience,
		async dispose() {
			for (const s of sources) {
				try {
					s.stop();
				} catch {
					// already stopped
				}
			}
			master.disconnect();
			if (owned && "close" in ac) await (ac as unknown as AudioContext).close();
		},
	};
}

export function soundButton(ops: {
	running: () => boolean;
	start: () => Promise<boolean>;
	suspend: () => Promise<void> | undefined;
	notify: (text: string) => void;
	sync: () => void;
}) {
	let pressing = false;
	let seq = 0;
	return {
		async click() {
			if (pressing) return;
			const id = ++seq;
			pressing = true;
			try {
				if (ops.running()) await ops.suspend();
				else if (!(await ops.start()))
					ops.notify("Audio unavailable · Try Sound again");
			} catch {
				ops.notify("Audio unavailable · Try Sound again");
			} finally {
				if (seq === id) pressing = false;
				ops.sync();
			}
		},
		hide() {
			++seq;
			pressing = false;
			void ops.suspend()?.then(ops.sync, ops.sync);
		},
	};
}
