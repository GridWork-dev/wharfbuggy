// Exercise the shipping Wasm and HTML. Disposable, silent Chromium only.
import { BUNDLE_HTML } from "../brand";
import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { line } from "../art/outer";
import { grip, height, LENGTH } from "../art/outer-course";
import { Drive, initSync } from "../dist/drive.js";
import { rollerRun, rollerResult } from "../web/landing";
import { defaults, simulate } from "../web/setup";
import { harborLine } from "../web/outer-route";
import { validateBuild, checksum } from "./digest";
const out = "captures/outer";
await mkdir(out, { recursive: true });
const build = await validateBuild(),
	scene = await checksum("assets/scene.json");
initSync({ module: await Bun.file("dist/drive_bg.wasm").bytes() });
const path = line(),
	route = harborLine(path),
	car = Drive.explore();
let worst = 0,
	air = 0,
	unloaded = 0,
	hits = 0,
	laps = 0,
	last = 0,
	samples = 0,
	heightError = 0;
for (let i = 0; i < path.length; i++) {
	const [x, z] = path[i],
		[u, v] = path[(i + 1) % path.length];
	const len = Math.hypot(u - x, v - z);
	for (const r of [
		-0.63, -0.38, -0.28, -0.18, -0.07, 0, 0.07, 0.18, 0.28, 0.38, 0.63,
	]) {
		const a = x + ((z - v) * r) / len,
			b = z + ((u - x) * r) / len;
		heightError = Math.max(
			heightError,
			Math.abs(Drive.surface_height(a, b) - height(a, b)),
		);
		assert(
			Math.abs(Drive.surface_grip(a, b) - grip(a, b)) < 1e-5,
			"wrong grip at " + [i, r],
		);
		samples++;
	}
}
assert(heightError < 1e-6, "terrain mismatch " + heightError);
const ticks = 240 * 46;
for (let j = 0; j < ticks; j++) {
	const p = car.pose(),
		n = route.nearest(p[0], p[2]),
		r = path[n];
	if (n < 3 && last > path.length - 4) laps++;
	last = n;
	worst = Math.max(worst, Math.hypot(p[0] - r[0], p[2] - r[1]));
	if (p[19] === 0) air++;
	if (p[19] < 4) unloaded++;
	car.step(...route.pilot(p));
	if (car.contacted()) hits++;
}
const roller = defaults().slots.map((setup) => {
	const take = simulate(car, setup, rollerRun, "roller");
	const status = rollerResult(take);
	assert(!status.warn && take.airTicks >= 4 && take.poses[0][16] > 1.5);
	return {
		setup,
		airMs: (take.airTicks * 1000) / 240,
		compressionMm: take.peakTravel,
		status: status.label,
	};
});
assert(roller[0].compressionMm - roller[1].compressionMm > 1);
car.free();
const tour = {
	ticks,
	metres: LENGTH,
	laps,
	hits,
	air,
	unloaded,
	worstWaypointM: worst,
	samples,
	heightErrorM: heightError,
};
process.stdout.write(JSON.stringify(tour) + "\n");
assert(laps >= 2 && hits === 0 && air > 0 && worst < 0.06);
const images: Record<string, string> = {};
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
	args: ["--mute-audio", "--force-device-scale-factor=1", ...linuxGpuArgs],
});
try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	page.setDefaultTimeout(16000);
	const faults: string[] = [];
	page.on("pageerror", (e) => faults.push(e.message.slice(0, 180)));
	page.on("console", (m) => {
		if (m.type() === "error") faults.push(m.text().slice(0, 180));
	});
	await page.route(/^https?:/, (r) => {
		faults.push("Network request");
		return r.abort();
	});
	const ready = async () => {
		await page.waitForFunction(() => window.driver || window.fault);
		assert.equal(await page.evaluate(() => window.fault), undefined);
		assert.equal(
			await page.getAttribute('meta[name="build"]', "content"),
			build,
		);
		assert.equal(
			await page.getAttribute('meta[name="scene"]', "content"),
			scene,
		);
	};
	const open = async (params: string) => {
		await page.goto(pathToFileURL(BUNDLE_HTML).href + params);
		await ready();
	};
	const read = () =>
		page.evaluate(() => {
			if (!window.driver) throw Error("Missing car");
			return window.driver.read();
		});
	const snap = async (name: string) => {
		const path = out + "/" + name + ".jpg";
		await page.screenshot({ path, quality: 95 });
		images[name] = await checksum(path);
	};
	await open("?backend=gpu");
	assert.equal((await read()).mode, "manual");
	assert.equal((await read()).area, "Outer Harbor");
	await page.waitForSelector("#map:visible");
	await page.waitForTimeout(240);
	await snap("outer");
	await page.keyboard.press("g");
	assert.equal(await page.inputValue("#tape"), "roller");
	await page.click("#watch");
	await page.waitForFunction(() => window.driver?.read().pose[19] === 0);
	assert.equal((await read()).area, "Outer Harbor");
	await page.locator("#seek").evaluate((el) => {
		(el as HTMLInputElement).value = "113";
		el.dispatchEvent(new Event("input"));
	});
	await page.waitForTimeout(185);
	await snap("roller");
	assert.equal((await read()).pose[19], 0);
	await page.click("#after");
	await page.click("#record");
	await page.keyboard.down("w");
	await page.waitForFunction(
		() => (window.driver?.read().pose[16] ?? 0) > 1.13,
	);
	await page.keyboard.down("d");
	await page.waitForFunction(
		() => (window.driver?.read().pose[15] ?? 0) > 0.065,
	);
	await page.keyboard.up("d");
	await page.waitForTimeout(125);
	await page.keyboard.up("w");
	await page.keyboard.down("Space");
	await page.waitForTimeout(90);
	await page.keyboard.up("Space");
	const live = (await read()).pose,
		tick = Math.round(live[20] * 240);
	assert(live[2] < 1.0 && live[0] > -3.44);
	await page.click("#finish");
	assert.equal(await page.inputValue("#tape"), "mine");
	await page.click("#watch");
	await page.locator("#seek").evaluate((el, n) => {
		(el as HTMLInputElement).value = String(n);
		el.dispatchEvent(new Event("input"));
	}, tick);
	await page.waitForFunction(
		(n) => Math.round((window.driver?.read().pose[20] ?? 0) * 240) === n,
		tick,
	);
	assert.deepEqual((await read()).pose, live);
	await page.click("#watch-b");
	await page.waitForTimeout(95);
	assert.notDeepEqual((await read()).pose, live);
	await page.click("#after");
	await page.click("#set-a");
	for (const part of [3, 1]) await page.locator("#part" + part).press("Home");
	await page.selectOption("#tape", "loft");
	await page.waitForFunction(() =>
		document.getElementById("landing")?.textContent?.includes("Low chassis"),
	);
	await page.waitForTimeout(135);
	await snap("risk");
	await page.click("#back");
	await page.keyboard.press("r");
	await page.waitForFunction(() => (window.driver?.read().pose[2] ?? 0) > 1.26);
	await page.keyboard.press("c");
	await page.keyboard.press("c");
	await page.waitForTimeout(320);
	await snap("bench");
	await page.click("#licences-link");
	await page.waitForSelector("#licences-dialog[open]");
	const noticesText = await page.locator("#licences-text").innerText();
	assert(noticesText.includes("Babylon.js") && noticesText.includes("rapier3d"));
	await page.click("#licences-close");
	await page.click("#course");
	await page.waitForURL(/course=harbor/);
	await ready();
	assert.notEqual((await read()).area, "Outer Harbor");
	await page.setViewportSize({ width: 390, height: 844 });
	await open("?backend=gl&tour=outer");
	assert.equal(await page.evaluate(() => window.driver?.backend), "WebGL 2");
	await page.waitForFunction(() => (window.driver?.read().pose[16] ?? 0) > 1);
	assert.equal((await read()).mode, "auto");
	await page.screenshot({ path: "captures/outer-mobile.jpg" });
	assert.deepEqual(faults, []);
	await Bun.write(
		out + "/outer.json",
		JSON.stringify(
			{ build, scene, tour, roller, replayTick: tick, images },
			null,
			2,
		) + "\n",
	);
	process.stdout.write(
		"Verified silent drive, A/B replay, warnings, licences modal, course switch and mobile tour\n",
	);
} finally {
	await browser.close();
}
