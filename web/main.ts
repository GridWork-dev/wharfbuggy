import { APP_NAME } from "../brand";
import { outer, line } from "../art/outer";
import { harborLine, routeMap } from "./outer-route";
import type { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { inputs, shortcut } from "./input";
import { liveView } from "./view";
import { pit } from "./pit";
import type { Sample } from "./setup";
import { section, tour, rejoin } from "./route";
import init, { Drive } from "../dist/drive.js";
import type { Mesh } from "../art/types";
import { renderer, prepare } from "./render";
import { HZ, mixPose, summary, ticks } from "./timing";
import { makeSound } from "./sound";

function el(id: string) {
	const e = document.getElementById(id);
	if (!e) throw new Error(id);
	return e;
}
const params = new URLSearchParams(location.search);
const poseOnly = params.has("poses");
const measureInput = params.has("input");
const byMode =
	params.has("test") ||
	Boolean(document.querySelector('meta[name="test-mode"]'));
const wide =
	!byMode && params.get("course") !== "harbor" && params.get("tour") !== "loft";
const requested = params.get("backend") ?? "auto";
const cameras = ["Chase", "Inspect", "Bench"];
const ui = el("ui");

async function unpack(id: string) {
	const node = el(id);
	const buffer = Uint8Array.from(atob(node.textContent ?? ""), (c) =>
		c.charCodeAt(0),
	);
	node.remove();
	const bytes = new Blob([buffer])
		.stream()
		.pipeThrough(new DecompressionStream("gzip"));
	return new Response(bytes).arrayBuffer();
}

interface Trial {
	read: () => {
		pose: number[];
		detail: number[];
		inputs: Sample;
		area: string;
		mode: string;
	};
	backend: string;
	info: { vendor: string; renderer: string; version: string };
	width: number;
	height: number;
	startMs: number;
	tick: (n: number, camera: number) => number[];
	measure: (
		seconds: number,
		warm: number,
	) => Promise<{
		intervals: ReturnType<typeof summary>;
		submit: ReturnType<typeof summary>;
		simulation: ReturnType<typeof summary>;
		dropped: number;
		pose: number[];
		frames: number[];
	}>;
}
declare global {
	interface Window {
		driver?: Trial;
		fault?: string;
		inputTimings?: number[];
	}
}

async function start() {
	const canvas = document.querySelector("canvas");
	if (!canvas) throw new Error("Canvas missing");
	const [engine, , raw] = await Promise.all([
		renderer(canvas, requested),
		unpack("physics").then((module_or_path) => init({ module_or_path })),
		unpack("art"),
	]);
	const backend = engine.isWebGPU ? "WebGPU" : "WebGL 2";
	const canvasNode = engine.getRenderingCanvas();
	if (!(canvasNode instanceof HTMLCanvasElement))
		throw Error("No active game canvas");
	const dims = () =>
		engine.setSize(
			byMode
				? params.has("low")
					? 1280
					: 1920
				: Math.max(1, canvasNode.clientWidth),
			byMode
				? params.has("low")
					? 720
					: 1080
				: Math.max(1, canvasNode.clientHeight),
		);
	dims();
	window.addEventListener("resize", dims);
	const meshData = JSON.parse(new TextDecoder().decode(raw)) as Mesh[];
	const pier = wide ? outer() : [];
	const path = wide ? line() : [];
	const map = wide ? routeMap(path) : undefined;
	const course = wide ? harborLine(path) : undefined;
	const { scene, position, controls, shell } = prepare(
		engine,
		meshData,
		pier,
		Drive.surface_height,
	);
	const licencesDialog = el("licences-dialog") as HTMLDialogElement;
	const licencesText = el("licences-text");
	const openLicences = (ev: Event) => {
		ev.preventDefault();
		input.clear();
		if (!licencesText.textContent) {
			licencesText.textContent = el("notices").textContent?.trim() ?? "";
		}
		if (!licencesDialog.open) licencesDialog.showModal();
	};
	el("licences-link").onclick = openLicences;
	el("licences-mat-link").onclick = openLicences;
	el("licences-close").onclick = () => licencesDialog.close();
	licencesDialog.onclick = (ev) => {
		if (ev.target === licencesDialog) licencesDialog.close();
	};
	const drive = byMode
		? Drive.benchmark()
		: wide
			? Drive.explore()
			: new Drive();
	const crossing = el("course");
	crossing.textContent = wide ? "Short loop" : "Outer Harbor";
	crossing.onclick = () => {
		const link = new URL(location.href);
		link.searchParams.delete("garage");
		link.searchParams.delete("tour");
		link.searchParams.set("course", wide ? "harbor" : "outer");
		location.assign(link.href);
	};
	el("location").textContent = course
		? "Outer Harbor · " + course.distance.toFixed(1) + " m"
		: "Short loop";

	const dummy = new Drive();
	const rig = new Drive();
	let bodyOff = false,
		dropTicks = 0,
		peakStroke = 0;
	const track: Float32Array[] = [];
	let cursor = 0;
	if (byMode && poseOnly) {
		for (let i = 0; i < 5 * HZ; i++) {
			track.push(drive.pose());
			drive.autopilot();
		}
		drive.reset();
	}
	let current = drive.pose(),
		last = current,
		interpolated = current.slice(),
		detail = drive.details(),
		debt = 0;
	let auto = !wide || params.get("tour") === "outer",
		view = 0,
		slow = false,
		sound: ReturnType<typeof makeSound> | undefined;
	let previous = 0,
		speedDisplay = 0,
		paused = byMode;
	let intervals: number[] = [],
		cpu: number[] = [],
		simulation: number[] = [],
		dropped = 0;
	let recordFrom = Infinity;
	const input = inputs();
	const guide = tour();
	const loftTour = params.get("tour") === "loft";
	let intent: Sample = [0, 0, 0],
		noticeTimer = 0,
		pressing = false,
		flipped = 0,
		found = false;
	const wheels = Array.from({ length: 4 }, () => {
		const item = document.createElement("span");
		el("wheel-data").append(item);
		return item;
	});
	const controller = liveView(
		scene.activeCamera as FreeCamera,
		meshData,
		canvasNode,
		() => view === 1 || garage.park,
		pier,
	);
	function notify(text: string) {
		clearTimeout(noticeTimer);
		el("notice").textContent = text;
		noticeTimer = window.setTimeout(() => {
			el("notice").textContent = "";
		}, 2200);
	}
	function restartView() {
		clearTimeout(noticeTimer);
		el("notice").textContent = "";
		el("mechanics").hidden = !garage.park;
		shell(!garage.park || !bodyOff);
		debt = 0;
		previous = 0;
		controller.reset();
		sound?.reset();
		input.clear();
		speedDisplay = 0;
	}
	function refresh() {
		speedDisplay = 0;
		clearTimeout(noticeTimer);
		el("notice").textContent = "";
		current = last = drive.pose();
		detail = drive.details();
		interpolated.set(current);
		intent = [0, 0, 0];
		debt = 0;
		previous = 0;
		controller.reset();
		sound?.reset();
		flipped = 0;
		guide.reset();
	}
	function reset() {
		if (garage.recording) garage.restartRecording();
		if (garage.replay) {
			garage.open();
			return;
		}
		drive.reset();
		cursor = 0;
		refresh();
	}
	const garage: ReturnType<typeof pit> = pit(dummy, {
		roadCar: wide ? Drive.explore() : dummy,
		enter: () => {
			input.clear();
			sound?.pause(true);
		},
		drive: (setup, record) => {
			drive.tune(...setup);
			drive.reset();
			refresh();
			auto = false;
			view = 0;
			sound?.pause(false);
			sync();
			if (record) notify("Drive to record · G to finish");
		},
		preview: (setup) => {
			dropTicks = peakStroke = debt = 0;
			rig.tune(...setup);
			rig.restart(-0.504, 0.4, 0);
			for (let i = 0; i < 100; i++) rig.step(0, 0, 0);
			current = last = rig.pose();
			detail = rig.details();
			interpolated.set(current);
			showStroke();
		},
		resize: dims,
		restartView,
		notify,
	});
	function showStroke() {
		const mark = Math.max(...current.subarray(7, 11));
		const mm = Math.max(0, (mark + 0.013) * 1000 + garage.config()[3]);
		peakStroke = Math.max(peakStroke, mm);
		el("stroke").textContent = dropTicks
			? `¼× · ${mm.toFixed(1)} mm`
			: `${peakStroke > mm + 0.1 ? "Peak" : "Sag"} ${peakStroke.toFixed(1)} mm`;
	}
	el("shell").onclick = () => {
		bodyOff = !bodyOff;
		shell(!bodyOff);
		el("shell").setAttribute("aria-pressed", String(bodyOff));
	};
	el("drop").onclick = () => {
		rig.drop_on_mat();
		current = last = rig.pose();
		detail = rig.details();
		interpolated.set(current);
		dropTicks = HZ;
		debt = peakStroke = 0;
		showStroke();
	};
	if (!byMode) {
		drive.tune(...garage.config());
		drive.reset();
		refresh();
	}
	if (measureInput) window.inputTimings = [];
	let pressed = -1,
		stepped = false;
	function sync() {
		el("camera").textContent = `Camera · ${cameras[view]}`;
		el("mode").textContent = `${auto ? "Auto lap" : "Manual"} / ${garage.slot}`;
		el("drive").textContent = auto ? "Drive" : "Auto lap";
		el("slow").setAttribute("aria-pressed", String(slow));
		el("sound").setAttribute(
			"aria-pressed",
			String(sound?.ac.state === "running"),
		);
		el("stats").setAttribute("aria-pressed", String(!el("telemetry").hidden));
	}
	function takeControl() {
		if (auto) {
			auto = false;
			sync();
		}
	}
	function changeCamera() {
		clearTimeout(noticeTimer);
		el("notice").textContent = "";
		view = (view + 1) % 3;
		controller.reset();
		sync();
		if (view === 1) notify("Drag to inspect · Scroll to zoom");
	}
	el("camera").onclick = changeCamera;
	el("drive").onclick = () => {
		if (garage.recording || garage.replay) return;
		auto = !auto;
		if (auto) reset();
		sync();
	};
	el("reset").onclick = reset;
	el("recover").onclick = () => {
		if (garage.replay || garage.recording || garage.park) return;
		takeControl();
		const origin = course
			? course.recover(current[0], current[2])
			: rejoin(current[0], current[2]);
		drive.restart(...origin);
		input.clear();
		refresh();
		notify("Rejoined the harbor loop");
	};
	el("slow").onclick = () => {
		slow = !slow;
		sync();
	};
	el("stats").onclick = () => {
		el("telemetry").hidden = !el("telemetry").hidden;
		sync();
	};
	el("sound").onclick = async () => {
		if (pressing) return;
		pressing = true;
		try {
			if (!sound) {
				sound = makeSound();
				await sound.start();
				if (sound.ac.state !== "running")
					notify("Audio unavailable · Try Sound again");
			} else if (sound.ac.state === "running") await sound.ac.suspend();
			else {
				await sound.start();
				if (sound.ac.state !== "running")
					notify("Audio unavailable · Try Sound again");
			}
		} catch {
			notify("Audio unavailable · Try Sound again");
		} finally {
			pressing = false;
			sync();
		}
	};
	const keys = [
		"ArrowLeft",
		"ArrowRight",
		"ArrowUp",
		"ArrowDown",
		"KeyA",
		"KeyD",
		"KeyW",
		"KeyS",
		"Space",
	];
	window.addEventListener("keydown", (ev) => {
		if (licencesDialog.open) return;
		if (ev.metaKey || ev.altKey || ev.ctrlKey || byMode) return;
		if (ev.code === "ShiftLeft" || ev.code === "ShiftRight") {
			input.keys.add(ev.code);
			return;
		}
		const action = shortcut(ev.code, ev.key);
		if (!garage.park && keys.includes(ev.code)) {
			if (garage.replay) {
				if (!ev.repeat && ev.code === "Space" && garage.key("Space"))
					ev.preventDefault();
				return;
			}
			if (
				ev.code === "Space" &&
				ev.target instanceof HTMLButtonElement &&
				ev.target.matches(":focus-visible")
			)
				return;
			ev.preventDefault();
			input.keys.add(ev.code);
			if (measureInput && !ev.repeat) {
				pressed = performance.now();
				stepped = false;
			}
			takeControl();
			return;
		}
		if (!ev.repeat && garage.key(action)) {
			if (!garage.park || ["Escape", "KeyG"].includes(action))
				ev.preventDefault();
			return;
		}
		if (garage.park) return;
		if (ev.repeat) return;
		if (action === "KeyC") changeCamera();
		if (action === "KeyP") el("drive").click();
		if (action === "KeyR") reset();
		if (action === "KeyF") el("recover").click();
		if (action === "KeyQ") el("slow").click();
		if (action === "KeyT") el("stats").click();
		if (action === "KeyM") el("sound").click();
		if (action === "KeyH" && !garage.replay && !garage.recording)
			ui.hidden = !ui.hidden;
	});
	window.addEventListener("keyup", (ev) => input.keys.delete(ev.code));
	window.addEventListener("blur", input.clear);
	document.addEventListener("visibilitychange", () => {
		previous = 0;
		input.clear();
		if (document.hidden && sound) void sound.ac.suspend().then(sync, sync);
	});
	engine.onContextLostObservable.add(() => {
		paused = true;
		input.clear();
		if (sound) void sound.ac.suspend().then(sync, sync);
		fail(
			"Graphics device lost. Reload to retry or add ?backend=gl for WebGL 2.",
		);
	});
	let startHeld = false,
		cameraHeld = false,
		matHeld = false;
	function advance(seconds: number) {
		const pad = byMode
			? null
			: navigator.getGamepads?.().find((p) => p?.mapping === "standard");
		if (pad) {
			const mat = !!pad.buttons[8]?.pressed;
			if (mat && !matHeld) {
				if (garage.park) garage.leave();
				else garage.open();
			}
			matHeld = mat;
			const padReset = !!pad.buttons[9]?.pressed,
				padCamera = !!pad.buttons[3]?.pressed;
			if (!garage.park && padReset && !startHeld) reset();
			if (!garage.park && padCamera && !cameraHeld) changeCamera();
			startHeld = padReset;
			cameraHeld = padCamera;
		}
		if (garage.park) {
			if (!dropTicks) return;
			const slice = ticks(debt, seconds * 0.25);
			debt = slice.debt;
			for (let i = 0; i < slice.count && dropTicks; i++) {
				rig.step(0, 0, 0);
				dropTicks--;
				current = rig.pose();
				showStroke();
			}
			detail = rig.details();
			interpolated.set(current);
			return;
		}
		const slice = ticks(debt, seconds * (slow ? 0.25 : 1));
		debt = slice.debt;
		if (performance.now() >= recordFrom) dropped += slice.lost;
		if (garage.replay) {
			const frame = garage.replayFrame(slice.count);
			current = frame.pose;
			detail = frame.detail;
			intent = garage.audibleInput;
			interpolated.set(current);
			return;
		}
		if (track.length) {
			cursor = (cursor + slice.count) % track.length;
			current = track[cursor];
			last = track[(cursor + track.length - 1) % track.length];
			mixPose(last, current, debt, interpolated);
			return;
		}

		const visiting = loftTour && auto && !byMode;
		for (let i = 0; i < slice.count; i++) {
			if (!byMode) {
				intent = input.read(pad, i === 0 ? current[16] : drive.pose()[16]);
				if (garage.waiting && intent.every((x) => x === 0)) return;
				if (intent.some((x) => x !== 0)) takeControl();
			}
			if (auto) {
				const turn = course
					? course.pilot(drive.pose())
					: visiting
						? guide.read(drive.pose())
						: null;
				if (turn) {
					drive.step(...turn);
					intent = turn;
				} else drive.autopilot();
			} else {
				drive.step(...intent);
				if (garage.recording) {
					garage.sample([...intent]);
					if (garage.park) return;
				}
				if (pressed >= 0) stepped = true;
			}
			if (i === slice.count - 2) last = drive.pose();
		}
		if (slice.count === 1) last = current;
		if (slice.count > 0) {
			current = drive.pose();
			if (!byMode) detail = drive.details();
		}
		if (auto && !byMode) {
			const command = drive.command();
			intent = [command[0], command[1], command[2]];
		}
		mixPose(last, current, debt, interpolated);
		if (!byMode) {
			const tipped = 1 - 2 * (current[3] ** 2 + current[5] ** 2) < 0.35;
			flipped = tipped ? flipped + slice.count / HZ : 0;
			if (flipped > 1.3) {
				notify("Overturned · F to rejoin · R to reset");
				flipped = -2;
			}
			if (!wide && section(current[0], current[2]) === "Net loft" && !found) {
				found = true;
				notify("Net loft · Hidden slipway");
			}
		}
	}
	function hud(now: number) {
		if (garage.park || now - speedDisplay < 80) return;
		speedDisplay = now;
		el("speed").textContent = Math.abs(current[16]).toFixed(2);
		const area =
			wide && !garage.shortReplay
				? "Outer Harbor"
				: section(current[0], current[2]);
		el("mode").textContent =
			area +
			" / " +
			(garage.replay ? "Replay" : auto ? "Auto" : "Manual") +
			" " +
			garage.slot;
		el("hint").textContent =
			view === 1
				? "Drag to inspect · Scroll to zoom · C camera"
				: area === "Tuning mat"
					? `G to tune ${APP_NAME}`
					: area === "Truss bridge" && !found
						? "Watch for planks after the yellow ribs"
						: auto
							? "WASD / arrows to drive · Space brakes · C camera · R reset · H hide"
							: "WASD / arrows to drive · Shift full power · Space brakes · C camera · P auto · R reset · H hide";
		if (!el("telemetry").hidden) {
			el("signals").textContent = [
				`${backend}   240 Hz · ${Math.round(detail[8])} rpm`,
				current[19] +
					" contacts · " +
					current[17].toFixed(2) +
					" N · slip " +
					current[18].toFixed(2),
			].join("\n");
			wheels.forEach((wheel, i) => {
				const travel = Math.max(
					0,
					(current[i + 7] + 0.013) * 1000 + garage.displayed[3],
				);
				wheel.style.setProperty(
					"--travel",
					`${Math.min(100, (100 * travel) / 12)}%`,
				);
				wheel.textContent =
					["FL", "FR", "RL", "RR"][i] +
					" " +
					travel.toFixed(1) +
					" mm  " +
					detail[i].toFixed(2) +
					" N";
			});
		}
	}
	function frame() {
		if (paused) return;
		const now = performance.now(),
			dt = previous ? now - previous : 0;
		previous = now;
		advance(dt / 1000);
		const afterSim = performance.now();
		const camera = garage.park ? 1 : view;
		if (!byMode) controls(garage.park ? 0 : intent[1], ...garage.displayed);
		const broad = wide && !garage.park && !garage.shortReplay;
		position(interpolated, camera, broad);
		if (!byMode) controller.apply(interpolated, camera, dt / 1000, broad);
		map?.(
			interpolated,
			broad && !garage.replay && view === 0 && Boolean(el("telemetry").hidden),
		);
		scene.render();
		if (now >= recordFrom && dt > 0) {
			intervals.push(dt);
			simulation.push(afterSim - now);
			cpu.push(performance.now() - now);
		}
		if (!byMode) {
			if (sound?.ac.state === "running") {
				sound.pause(garage.frozen);
				if (!garage.frozen)
					sound.update(current, {
						details: detail,
						ground: broad ? Drive.surface_grip : undefined,
						throttle: intent[0],
						brake: intent[1],
						steer: intent[2],
						dt: dt / 1000,
						rate: slow ? 0.25 : 1,
					});
			}
			hud(now);
		}
	}
	// Offline captures don't use runRenderLoop. Submit the WebGPU command
	// buffer explicitly at these boundaries, including the warm-up frames.
	function drawStill() {
		engine.beginFrame();
		scene.render();
		engine.endFrame();
	}
	position(current, view, wide);
	drawStill();
	await scene.whenReadyAsync();
	drawStill();
	await new Promise(requestAnimationFrame);
	el("startup").hidden = true;
	ui.hidden = byMode;
	sync();
	if (measureInput) {
		engine.onEndFrameObservable.add(() => {
			if (pressed < 0 || !stepped || !window.inputTimings) return;
			window.inputTimings.push(performance.now() - pressed);
			pressed = -1;
		});
	}
	if (!byMode) {
		if (params.get("garage") === "1") garage.open();
		engine.runRenderLoop(frame);
	}
	window.driver = {
		read: () => ({
			pose: Array.from(current),
			detail: Array.from(detail),
			inputs: [...intent],
			area:
				wide && !garage.park && !garage.shortReplay
					? "Outer Harbor"
					: section(current[0], current[2]),
			mode: garage.park
				? "garage"
				: garage.replay
					? "replay"
					: auto
						? "auto"
						: "manual",
		}),
		backend,
		info: engine.getInfo(),
		width: engine.getRenderWidth(),
		height: engine.getRenderHeight(),
		startMs: performance.now(),
		tick(n, camera) {
			if (
				!byMode ||
				!Number.isInteger(n) ||
				n < 0 ||
				n > 100000 ||
				![0, 1, 2, 3, 4].includes(camera)
			)
				throw new Error("Invalid capture");
			paused = true;
			reset();
			for (let i = 0; i < n; i++) drive.autopilot();
			current = drive.pose();
			position(current, camera);
			drawStill();
			return Array.from(current);
		},
		async measure(seconds, warm) {
			if (
				!byMode ||
				!Number.isFinite(seconds) ||
				!Number.isFinite(warm) ||
				seconds < 1 ||
				seconds > 900 ||
				warm < 0 ||
				warm > 120
			)
				throw new Error("Invalid trial");
			reset();
			view = 0;
			paused = false;
			dropped = 0;
			intervals = [];
			cpu = [];
			simulation = [];
			recordFrom = performance.now() + warm * 1000;
			engine.runRenderLoop(frame);
			await new Promise((resolve) =>
				setTimeout(resolve, (warm + seconds) * 1000),
			);
			paused = true;
			engine.stopRenderLoop(frame);
			return {
				intervals: summary(intervals),
				submit: summary(cpu),
				simulation: summary(simulation),
				dropped,
				pose: Array.from(current),
				frames: intervals,
			};
		},
	};
}
function fail(error: unknown) {
	window.fault = String(error);
	el("startup").hidden = false;
	el("status").textContent = String(error);
}
window.addEventListener("error", (event) => fail(event.message));
window.addEventListener("unhandledrejection", (event) => fail(event.reason));
start().catch(fail);
