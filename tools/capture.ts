import { BUNDLE_HTML } from "../brand";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { summary as summarize } from "../web/timing";

// Uses a separate Chrome profile. A test URL reads only the offline build.
const [
	backend = "gpu",
	action = "capture",
	duration = "15",
	warmup = "5",
	repeat = "1",
] = Bun.argv.slice(2);
if (
	!["gpu", "gl"].includes(backend) ||
	!["capture", "measure", "smoke", "clip", "poses", "input"].includes(action)
)
	throw new Error("Expected gpu|gl and capture|measure|smoke|clip|poses|input");
const seconds = Number(duration),
	warm = Number(warmup),
	runs = Number(repeat);
if (
	!Number.isInteger(seconds) ||
	seconds < 1 ||
	seconds > 900 ||
	!Number.isInteger(warm) ||
	warm < 0 ||
	warm > 120 ||
	!Number.isInteger(runs) ||
	runs < 1 ||
	runs > 10
)
	throw new Error("Invalid timing inputs");
const folder = `captures/${backend}`;
await mkdir(folder, { recursive: true });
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
		"--window-size=1940,1170",
		"--force-device-scale-factor=1",
		"--disable-background-timer-throttling",
		"--disable-renderer-backgrounding",
		...linuxGpuArgs,
	],
});
try {
	const page = await browser.newPage({
		viewport: { width: 1920, height: 1080 },
		deviceScaleFactor: 1,
	});
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (m) => {
		if (m.type() === "error") errors.push(m.text().slice(0, 600));
	});
	await page.route(/^https?:/, (route) => {
		errors.push("Unexpected remote request");
		return route.abort();
	});
	const url = pathToFileURL(resolve(BUNDLE_HTML));
	if (action !== "smoke" && action !== "input")
		url.searchParams.set("test", "1");
	if (action === "input") url.searchParams.set("input", "1");
	url.searchParams.set("backend", backend);
	if (action === "poses") url.searchParams.set("poses", "1");
	if (backend === "gl" && action === "measure")
		url.searchParams.set("low", "1");
	await page.goto(url.href);
	await page
		.waitForFunction(() => window.driver || window.fault, undefined, {
			timeout: 45000,
		})
		.catch((e) => {
			throw new Error(`${String(e)} ${errors.slice(0, 6).join("\n")}`);
		});
	const details = await page.evaluate(() => {
		const d = window.driver;
		if (!d || window.fault) throw new Error(window.fault ?? "No driver");
		return {
			backend: d.backend,
			info: d.info,
			width: d.width,
			height: d.height,
			startMs: d.startMs,
		};
	});
	const scene = await page
		.locator('meta[name="scene"]')
		.getAttribute("content");
	const build = await page
		.locator('meta[name="build"]')
		.getAttribute("content");
	const metadata = {
		headless: true,
		muted: true,
		...details,
		chrome: browser.version(),
		action,
		scene,
		build,
	};
	process.stdout.write(`${JSON.stringify(metadata)}\n`);
	if (details.backend !== (backend === "gpu" ? "WebGPU" : "WebGL 2"))
		throw new Error("Backend mismatch");
	if (action === "measure" || action === "poses") {
		for (let i = 0; i < runs; i++) {
			const result = await page.evaluate(
				async ([s, w]) => window.driver?.measure(s, w),
				[seconds, warm],
			);
			if (!result?.frames.length) throw new Error("Empty trial");
			const { frames, ...summary } = result;
			const file = `${folder}/run-${Date.now()}.json`;
			await Bun.write(
				file,
				JSON.stringify({ metadata, seconds, warm, summary, frames }),
			);
			process.stdout.write(`${JSON.stringify({ file, summary })}\n`);
		}
	} else if (action === "input") {
		await page.waitForTimeout(warm * 1000);
		if ((await page.locator("#drive").textContent())?.trim() === "Drive") {
			await page.getByRole("button", { name: "Drive", exact: true }).click();
		}
		for (let i = 0; i < 30; i++) {
			await page.keyboard.press("r");
			await page.waitForTimeout(35 + ((i * 13) % 41));
			await page.keyboard.down("ArrowUp");
			await page.waitForFunction(
				(n) => window.inputTimings?.length === n,
				i + 1,
				{ timeout: 3000 },
			);
			await page.keyboard.up("ArrowUp");
		}
		const ms = await page.evaluate(() => window.inputTimings);
		if (ms?.length !== 30) throw new Error("Missing input samples");
		const result = {
			metadata,
			kind: "Chrome keyboard event handler to end of first frame with a physics step",
			summary: summarize(ms),
			ms,
		};
		await Bun.write(`${folder}/input.json`, JSON.stringify(result));
		process.stdout.write(`${JSON.stringify(result.summary)}\n`);
	} else if (action === "smoke") {
		if ((await page.locator("#drive").textContent())?.trim() === "Drive") {
			await page.getByRole("button", { name: "Drive", exact: true }).click();
		}
		await page.getByRole("button", { name: "Data", exact: true }).click();
		await page.keyboard.press("r");
		await page.keyboard.down("ArrowUp");
		await page.waitForFunction(
			() => Number(document.getElementById("speed")?.textContent) > 0.2,
			undefined,
			{ timeout: 5000 },
		);
		await page.keyboard.up("ArrowUp");
		await page.keyboard.press("c");
		await page.getByRole("button", { name: "Camera · Inspect" }).waitFor();
		await page.getByRole("button", { name: "¼ speed" }).click();
		await page.getByRole("button", { name: "Sound" }).click();
		await page.waitForSelector("#sound[aria-pressed=true]");
		await page.screenshot({ path: `${folder}/controls.png` });
		process.stdout.write("Manual input, sound, telemetry and camera OK\n");
	} else {
		const samples =
			action === "clip"
				? Array.from({ length: seconds * 30 }, (_, frame) => [frame * 8, 0])
				: [0, 103, 111, 195, 321, 417, 480, 720].flatMap((n) =>
						[0, 1, 2].map((camera) => [n, camera]),
					);
		const poses = [];
		for (const [n, c] of samples) {
			const pose = await page.evaluate(
				async ([tick, camera]) => {
					const p = window.driver?.tick(tick, camera);
					await new Promise(requestAnimationFrame);
					await new Promise(requestAnimationFrame);
					return p;
				},
				[n, c],
			);
			if (!pose || pose.length < 21 || pose.some((v) => !Number.isFinite(v)))
				throw new Error("Invalid pose");
			const file =
				action === "clip"
					? `replay-${String(n / 8).padStart(4, "0")}`
					: `tick-${n}-${c}`;
			await page.screenshot({ path: `${folder}/${file}.png` });
			poses.push({ file, tick: n, view: c, pose });
		}
		await Bun.write(
			`${folder}/${action}.json`,
			JSON.stringify({ metadata, poses }, null, 2),
		);
	}
	if (errors.length) throw new Error(errors.slice(0, 6).join("\n"));
} finally {
	await browser.close();
}
