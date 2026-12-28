// Real offline drive, live browser events, default storage in a disposable profile.
import { BUNDLE_HTML } from "../brand";
import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { validateBuild, checksum } from "./digest";
import { Drive, initSync } from "../dist/drive.js";
import { defaults, simulate, rampTest, type Sample } from "../web/setup";

declare global {
	interface Window {
		stopCanvasCapture?: () => Promise<string>;
	}
}
const build = await validateBuild(),
	scene = await checksum("assets/scene.json");
initSync({ module: await Bun.file("dist/drive_bg.wasm").bytes() });
const car = new Drive();
const backend = Bun.argv[2] ?? "gpu";
assert(["gpu", "gl"].includes(backend));
const gpu = backend === "gpu";
const out = `captures/drive/${backend}`;
await mkdir(out, { recursive: true });
const linuxGpuArgs =
	process.platform === "linux"
		? [
				"--enable-unsafe-webgpu",
				"--use-gl=angle",
				"--use-angle=vulkan",
				"--enable-features=Vulkan",
			]
		: [];
const browser = await chromium.launch({
	channel: "chrome",
	headless: true,
	args: [
		"--mute-audio",
		"--window-size=1490,1010",
		"--force-device-scale-factor=1",
		...linuxGpuArgs,
	],
});
try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 880 },
		deviceScaleFactor: 1,
		hasTouch: !gpu,
	});
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message.slice(0, 240)));
	page.on("console", (m) => {
		if (m.type() === "error") errors.push(m.text().slice(0, 240));
	});
	await page.route(/^https?:/, (route) => {
		errors.push("External request");
		return route.abort();
	});
	const first = pathToFileURL(BUNDLE_HTML);
	first.searchParams.set("backend", backend);
	first.searchParams.set("garage", "1");
	first.searchParams.set("tour", "loft");
	page.setDefaultTimeout(12000);
	const ready = async () => {
		await page.waitForFunction(() => window.driver || window.fault);
		assert.equal(await page.evaluate(() => window.fault), undefined);
		assert.equal(
			await page.evaluate(() => window.driver?.backend),
			gpu ? "WebGPU" : "WebGL 2",
		);
		assert.equal(
			await page.getAttribute('meta[name="build"]', "content"),
			build,
		);
		assert.equal(
			await page.getAttribute('meta[name="scene"]', "content"),
			scene,
		);
	};
	const read = () =>
		page.evaluate(() => {
			if (!window.driver) throw Error("No simulation");
			return window.driver.read();
		});
	const click = (id: string) => page.locator(`#${id}`).click();
	const frame = async () =>
		page.evaluate(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		);
	const images: Record<string, string> = {};
	const snap = async (name: string) => {
		await frame();
		const path = `${out}/${name}.jpg`;
		await page.screenshot({ path, quality: 94 });
		images[name] = await checksum(path);
	};
	await page.goto(first.href);
	await ready();
	assert.equal((await read()).mode, "garage");
	await page.waitForSelector(".measure");
	await snap("mat");
	await click("shell");
	await snap("chassis");
	await click("drop");
	await page.waitForFunction(() => window.driver?.read().pose[19] === 0);
	await page.waitForFunction(() =>
		document.querySelector("#stroke")?.textContent?.startsWith("Peak"),
	);
	assert.equal((await read()).pose[19], 4);
	const stroke = await page.innerText("#stroke");
	assert(parseFloat(stroke.slice(5)) > 8);
	await click("shell");
	await click("copy");
	const changed: string[] = [];
	for (let i = 0; i < 5; i++) {
		await click("stock");
		await frame();
		const before = await page.innerText("#numbers");
		await page.focus(`#part${i}`);
		await page.keyboard.press("Home");
		await frame();
		const after = await page.innerText("#numbers");
		assert.notEqual(
			before,
			after,
			`Setting ${i} failed to change the comparison`,
		);
		changed.push(await page.innerText(`#value${i}`));
	}
	await page.reload();
	await ready();
	assert.equal(await page.innerText("#value4"), changed[4]);
	assert.equal(await page.getAttribute("#set-b", "aria-pressed"), "true");
	await click("set-a");
	await page.selectOption("#tape", "rolling");
	await click("watch");
	await page.locator("#seek").evaluate((el) => {
		(el as HTMLInputElement).value = "0";
		el.dispatchEvent(new Event("input", { bubbles: true }));
	});
	await frame();
	assert(Math.abs((await read()).pose[16] - 1.225) < 0.00001);
	await click("after");
	await page.selectOption("#tape", "jump");
	await click("watch");
	const seek = async (n: number) => {
		await page.locator("#seek").evaluate((el, index) => {
			(el as HTMLInputElement).value = String(index);
			el.dispatchEvent(new Event("input", { bubbles: true }));
		}, n);
		await frame();
	};
	const a = simulate(car, defaults().slots[0], rampTest());
	const jump = a.poses.findIndex((p) => p[19] === 0);
	assert(jump > 0);
	const tick = jump + 7;
	await seek(tick);
	const replayA = (await read()).pose;
	assert.deepEqual(replayA, Array.from(a.poses[tick]));
	await snap("jump");
	await click("watch-b");
	await frame();
	assert.equal(await page.inputValue("#seek"), String(tick));
	assert.notDeepEqual((await read()).pose, replayA);
	await click("watch-a");
	await frame();
	assert.deepEqual((await read()).pose, replayA);
	await click("after");
	await click("record");
	await frame();
	assert.equal((await read()).pose[20], 0);
	await page.keyboard.down("w");
	await page.waitForFunction(
		() => (window.driver?.read().pose[20] ?? 0) > 0.62,
	);
	await page.keyboard.up("w");
	await page.keyboard.down("d");
	await page.waitForFunction(
		() => (window.driver?.read().pose[15] ?? 0) > 0.12,
	);
	await page.keyboard.up("d");
	await page.keyboard.down("Space");
	await frame();
	await page.keyboard.up("Space");
	const live = await read();
	assert.equal(live.mode, "manual");
	assert(live.pose[2] < 0.1);
	await click("finish");
	assert.equal(await page.inputValue("#tape"), "mine");
	await click("watch");
	await seek(Math.round(live.pose[20] * 240));
	assert.deepEqual(
		(await read()).pose,
		live.pose,
		"My run diverged at original clock tick",
	);
	await click("after");
	await click("back");
	await frame();
	await snap("start");
	await click("camera");
	await snap("inspect");
	await click("camera");
	await page.keyboard.press("h");
	await snap("harbor");
	await page.keyboard.press("h");
	await click("camera");
	await click("sound");
	assert.equal(await page.getAttribute("#sound", "aria-pressed"), "true");
	await click("stats");
	await page.waitForSelector("#telemetry:visible");
	await click("slow");
	await page.keyboard.down("w");
	await page.waitForFunction(
		() => (window.driver?.read().pose[16] ?? 0) > 0.45,
	);
	await page.keyboard.up("w");
	await snap("telemetry");
	await click("slow");
	await click("stats");
	await page.keyboard.press("f");
	await frame();
	const recovered = await read();
	assert(Math.abs(recovered.pose[16]) < 0.001);
	assert(recovered.pose[2] < 0.5);
	await page.keyboard.press("r");
	await frame();
	assert(Math.abs((await read()).pose[16]) < 0.001);
	await page.keyboard.down("s");
	await page.waitForFunction(
		() => (window.driver?.read().pose[16] ?? 0) < -0.15,
	);
	await page.keyboard.up("s");
	if (gpu)
		await page.evaluate(() => {
			const canvas = document.querySelector("canvas");
			if (!canvas) throw Error("No video source");
			// Keep this entirely local. Only the game canvas goes to the recorder.
			const stream = canvas.captureStream(30);
			const recorder = new MediaRecorder(stream, {
				mimeType: "video/webm;codecs=vp8",
				videoBitsPerSecond: 5200000,
			});
			const chunks: Blob[] = [];
			recorder.ondataavailable = (e) => chunks.push(e.data);
			const stop = () =>
				new Promise<string>((resolve) => {
					recorder.onstop = () => {
						for (const track of stream.getTracks()) track.stop();
						const reader = new FileReader();
						reader.onload = () => resolve(String(reader.result).split(",")[1]);
						reader.readAsDataURL(new Blob(chunks));
					};
					recorder.stop();
				});
			Object.assign(window, { stopCanvasCapture: stop });
			recorder.start();
		});
	await page.keyboard.press("p");
	await page.waitForFunction(
		() => window.driver?.read().area === "Truss bridge",
	);
	await snap("bridge");
	await page.waitForFunction(() => window.driver?.read().area === "Net loft");
	await snap("loft");
	await page.waitForFunction(() => window.driver?.read().area === "Lighthouse");
	if (gpu) {
		const encoded = await page.evaluate(() => {
			if (!window.stopCanvasCapture)
				throw Error("Canvas capture has not started");
			return window.stopCanvasCapture();
		});
		const bytes = Buffer.from(encoded, "base64");
		assert(bytes.length > 10000);
		await Bun.write(`${out}/lap.webm`, bytes);
	}
	await click("sound");
	await page.setViewportSize({ width: 390, height: 844 });
	await page.keyboard.press("w");
	await page.keyboard.press("r");
	await frame();
	await snap("narrow");
	if (!gpu) {
		const button = await page.locator("#gas").boundingBox();
		assert(button);
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("Input.dispatchTouchEvent", {
			type: "touchStart",
			touchPoints: [{ x: button.x + 12, y: button.y + 12 }],
		});
		await page.waitForFunction(
			() => (window.driver?.read().pose[16] ?? 0) > 0.25,
		);
		await cdp.send("Input.dispatchTouchEvent", {
			type: "touchEnd",
			touchPoints: [],
		});
		await frame();
		assert.equal((await read()).inputs[0], 0);
	}
	await click("garage");
	await snap("narrow-mat");
	assert(
		await page.evaluate(
			() =>
				document.documentElement.scrollWidth <= innerWidth &&
				(document.querySelector("#mat")?.scrollWidth ?? Infinity) <= innerWidth,
		),
	);
	await click("back");
	const pad: Sample = [0.55, 0, -0.65];
	await page.evaluate(([rt, b, s]) => {
		const buttons = Array.from({ length: 17 }, (_, i) => ({
			pressed: false,
			value: i === 7 ? rt : i === 0 ? b : 0,
		}));
		Object.defineProperty(navigator, "getGamepads", {
			value: () => [{ mapping: "standard", buttons, axes: [s] }],
		});
	}, pad);
	await page.waitForFunction(() => {
		const i = window.driver?.read().inputs;
		return i && i[0] > 0.3 && i[2] < -0.3;
	});
	assert(!(await page.evaluate(() => window.fault)));
	assert.deepEqual(errors, []);
	assert.equal(await validateBuild(), build);
	const log = {
		headless: true,
		muted: true,
		build,
		scene,
		backend,
		images,
		stroke,
		changed,
		replayTick: tick,
		myRunTick: Math.round(live.pose[20] * 240),
		pad: "simulated",
		touch: !gpu,
	};
	await Bun.write(`${out}/run.json`, JSON.stringify(log, null, 2));
	process.stdout.write(
		`${JSON.stringify({ ...log, images: Object.keys(images) })}\n`,
	);
} finally {
	await browser.close();
}
