import { TUNING_STORAGE_SLOT } from "../brand";
import { probe, approach, rollerRun } from "./landing";
import {
	defaults,
	knobs,
	setting,
	limits,
	decodeSettings,
	simulate,
	describe,
	rampTest,
	rollTest,
	comparable,
	maxTicks,
	type Slot,
	type Sample,
	type Take,
	type Settings,
	type Setup,
	type TestCar,
} from "./setup";
import { HZ } from "./timing";

const storageSlot = TUNING_STORAGE_SLOT;
const el = (id: string) => document.getElementById(id) as HTMLElement;
const field = (id: string) => el(id) as HTMLInputElement;
const choose = (id: string, selected: boolean) =>
	el(id).setAttribute("aria-pressed", String(selected));
const test = rampTest(),
	rolling = rollTest();
export function pit(
	dummy: TestCar,
	callbacks: {
		enter: () => void;
		drive: (setup: Setup, record: boolean) => void;
		preview: (setup: Setup) => void;
		resize: () => void;
		restartView: () => void;
		notify: (text: string) => void;
		roadCar: TestCar;
	},
) {
	const outer = callbacks.roadCar !== dummy;
	const check = probe(dummy, outer ? callbacks.roadCar : undefined);
	let settings: Settings = defaults();
	const storageError = () => {
		el("save-text").textContent =
			"Setups last until this tab closes. This browser has disabled saving.";
	};
	let stored: string | null = null;
	try {
		stored = localStorage.getItem(storageSlot);
	} catch {
		storageError();
	}
	if (stored) {
		try {
			settings = decodeSettings(stored);
		} catch {
			// Ignore malformed saved settings and keep stock defaults.
		}
	}
	const config = () => settings.slots[settings.active];
	let mode: "drive" | "mat" | "record" | "replay" = "drive";
	let a: Take, b: Take;
	const tape = el("tape") as HTMLSelectElement;
	if (outer) {
		tape.add(new Option("Outer roller", "roller"), 0);
		tape.value = "roller";
	}
	const recorded = tape.querySelector<HTMLOptionElement>(
		'option[value="mine"]',
	);
	if (!recorded) throw Error("Missing recording option");
	const myRun = recorded;
	let inputs = test,
		recording: Sample[] = [],
		mine: Sample[] = [];
	let delay = 0;
	let tick = 0,
		paused = false,
		shown: Slot = 0,
		request = 0;
	const selection = () => (shown === 0 ? a : b);
	function updateReplay() {
		field("seek").value = String(tick);
		const p = selection().poses[tick];
		el("time").textContent = `${(tick / HZ).toFixed(2)} s`;
		el("replay-label").textContent = p[19] ? `${p[19]} loaded` : "Airborne";
		el("pause").textContent = paused
			? tick === inputs.length
				? "Repeat"
				: "Play"
			: "Pause";
		choose("watch-a", shown === 0);
		choose("watch-b", shown === 1);
	}
	function screen(next: typeof mode) {
		mode = next;
		const park = mode === "mat";
		document.body.classList.toggle("parked", park);
		document.body.classList.toggle("review", mode === "replay");
		document.body.classList.toggle("recording", mode === "record");
		el("ui").hidden = park;
		el("mat").hidden = el("mat-caption").hidden = !park;
		el("replay").hidden = mode !== "replay";
		el("rec").hidden = mode !== "record";
		callbacks.resize();
		callbacks.restartView();
	}
	function testSetups() {
		window.clearTimeout(delay);
		delay = 0;
		cancelAnimationFrame(request);
		request = 0;
		const custom = tape.value === "mine" && mine.length > 0;
		const roll = tape.value === "rolling";
		const loft = tape.value === "loft",
			main = tape.value === "main";
		const roller = tape.value === "roller";
		const start = roller ? "roller" : loft ? "loft" : main || roll;
		inputs = roller
			? rollerRun
			: custom
				? mine
				: roll
					? rolling
					: loft || main
						? approach(loft)
						: test;
		const vehicle = custom || roller ? callbacks.roadCar : dummy;
		a = simulate(vehicle, settings.slots[0], inputs, start);
		b = simulate(vehicle, settings.slots[1], inputs, start);
		const scores = custom
			? comparable(a, b, settings.slots)
			: {
					a,
					b,
					message: roller
						? "Outer roller · 1.52 m/s start, 12% throttle"
						: loft || main
							? "Mat check · straight, 9% throttle · " +
								(loft ? "1.075 m/s" : "1.225 m/s") +
								" start"
							: roll
								? "Full run · 1.225 m/s start, coast then brake"
								: "Full run · standing start, fixed throttle and brake",
				};
		el("window").textContent =
			scores.message || "Full run · paths stayed within 20 mm";
		if (!custom) {
			const struck = [a, b]
				.map((run, i) =>
					Number.isFinite(run.solidTick)
						? `${i === 0 ? "A" : "B"} at ${(run.solidTick / HZ).toFixed(2)} s`
						: "",
				)
				.filter(Boolean);
			if (struck.length)
				el("window").textContent +=
					" · Includes solid contact for " + struck.join(" and ");
		}
		const lines = describe(scores.b);
		const row = (k: string, x: string, y: string) =>
			'<div class="measure"><span>' +
			k +
			'</span><b class="' +
			(settings.active === 0 ? "active" : "") +
			'">' +
			x +
			'</b><b class="' +
			(settings.active === 1 ? "active" : "") +
			'">' +
			y +
			"</b></div>";
		el("numbers").innerHTML =
			row("Measured", "A", "B") +
			describe(scores.a)
				.map(([k, v], i) => row(k, v, lines[i][1]))
				.join("");
	}
	function save() {
		try {
			localStorage.setItem(storageSlot, JSON.stringify(settings));
		} catch {
			storageError();
		}
	}
	function adjust(drag = false) {
		const s = config();
		for (let i = 0; i < 5; i++) {
			field(`part${i}`).value = String(s[i]);
			const label = setting(i, s[i]);
			el(`value${i}`).textContent = label;
			field(`part${i}`).setAttribute("aria-valuetext", label);
		}
		choose("set-a", settings.active === 0);
		choose("set-b", settings.active === 1);
		el("copy").textContent = settings.active === 0 ? "A → B" : "B → A";
		el("copy").title =
			settings.active === 0 ? "Copy setup A into B" : "Copy setup B into A";
		callbacks.preview(s);
		const risk = check(s);
		el("landing").classList.toggle("caution", risk.warn);
		el("landing-summary").textContent = risk.title;
		el("landing-detail").textContent = risk.detail;
		cancelAnimationFrame(request);
		window.clearTimeout(delay);
		delay = 0;
		request = 0;
		if (drag && tape.value === "mine" && mine.length > 480) {
			el("window").textContent = "Adjusting setup…";
			delay = window.setTimeout(testSetups, 220);
		} else request = requestAnimationFrame(testSetups);
	}
	function open() {
		if (mode === "record" && recording.length) {
			mine = recording;
			myRun.disabled = false;
			myRun.textContent = `My run · ${(mine.length / HZ).toFixed(2)} s`;
			tape.value = "mine";
		}
		callbacks.enter();
		screen("mat");
		adjust();
		el("mat").scrollTop = 0;
		el("back").focus({ preventScroll: true });
	}
	function leave(record = false) {
		cancelAnimationFrame(request);
		window.clearTimeout(delay);
		delay = 0;
		if (record) {
			recording = [];
			el("counter").textContent = "Drive to start";
		}
		screen(record ? "record" : "drive");
		callbacks.drive(config(), record);
		document.querySelector("canvas")?.focus();
	}
	function select(idx: Slot) {
		if (mode === "replay") {
			shown = idx;
			updateReplay();
			callbacks.restartView();
			return;
		}
		settings.active = idx;
		adjust();
		save();
	}
	function watch() {
		if (request || delay) testSetups();
		screen("replay");
		tick = 0;
		paused = false;
		shown = settings.active;
		field("seek").max = String(inputs.length);
		updateReplay();
	}
	function pause() {
		if (tick === inputs.length) {
			tick = 0;
			callbacks.restartView();
			paused = false;
		} else paused = !paused;
		updateReplay();
	}
	el("knobs").innerHTML = knobs
		.map(([name, low, high], i) => {
			const [min, max, step] = limits(i);
			return (
				'<label><span class="adjust">' +
				name +
				'<output id="value' +
				i +
				'"></output></span><input type="range" aria-label="' +
				name +
				'" min="' +
				min +
				'" max="' +
				max +
				'" step="' +
				step +
				'" id="part' +
				i +
				'"><span class="scale"><span>' +
				low +
				"</span><span>" +
				high +
				"</span></span></label>"
			);
		})
		.join("");
	for (let i = 0; i < 5; i++)
		field(`part${i}`).oninput = () => {
			config()[i] = field(`part${i}`).valueAsNumber;
			adjust(true);
			save();
		};
	el("set-a").onclick = el("watch-a").onclick = () => select(0);
	el("set-b").onclick = el("watch-b").onclick = () => select(1);
	el("stock").onclick = () => {
		settings.slots[settings.active] = defaults().slots[0];
		adjust();
		save();
	};
	el("copy").onclick = () => {
		const other: Slot = settings.active === 0 ? 1 : 0;
		settings.slots[other] = [...config()];
		select(other);
		callbacks.notify(`Copied to setup ${other === 0 ? "A" : "B"}`);
	};
	el("garage").onclick = open;
	el("back").onclick = () => leave();
	el("watch").onclick = watch;
	el("record").onclick = () => leave(true);
	el("finish").onclick = el("after").onclick = open;
	el("pause").onclick = pause;
	field("seek").oninput = () => {
		tick = field("seek").valueAsNumber;
		paused = true;
		updateReplay();
		callbacks.restartView();
	};
	tape.onchange = testSetups;
	return {
		open,
		leave,
		config,
		get park() {
			return mode === "mat";
		},
		get shortReplay() {
			return (
				mode === "replay" && tape.value !== "mine" && tape.value !== "roller"
			);
		},
		get replay() {
			return mode === "replay";
		},
		get recording() {
			return mode === "record";
		},
		restartRecording() {
			recording = [];
			el("counter").textContent = "Drive to start";
		},
		get waiting() {
			return mode === "record" && !recording.length;
		},
		get slot() {
			return (mode === "replay" ? shown : settings.active) === 0 ? "A" : "B";
		},
		get displayed() {
			return mode === "replay" ? settings.slots[shown] : config();
		},
		get frozen() {
			return mode === "mat" || (mode === "replay" && paused);
		},
		get audibleInput(): Sample {
			return inputs[Math.max(0, tick - 1)];
		},
		replayFrame(steps: number) {
			if (!paused) {
				tick = Math.min(inputs.length, tick + steps);
				if (tick === inputs.length) paused = true;
				updateReplay();
			}
			return {
				pose: selection().poses[tick],
				detail: selection().details[tick],
			};
		},
		sample(input: Sample) {
			if (mode !== "record") return;
			if (!recording.length && input.every((x) => x === 0)) return;
			recording.push(input);
			if (recording.length % 12 === 0)
				el("counter").textContent =
					`REC  ${(recording.length / HZ).toFixed(1)} / 30 s`;
			if (recording.length === maxTicks) open();
		},
		key(code: string) {
			if (code === "KeyG" || (code === "Escape" && mode !== "drive")) {
				if (mode === "mat") leave();
				else open();
				return true;
			}
			if (mode === "mat") return true;
			if (mode === "replay") {
				if (code === "Space") {
					pause();
					return true;
				}
				if (code === "Digit1" || code === "Digit2") {
					select(code === "Digit1" ? 0 : 1);
					return true;
				}
			}
			return false;
		},
	};
}
