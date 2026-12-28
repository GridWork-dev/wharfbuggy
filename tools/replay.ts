import { mkdir } from "node:fs/promises";
import init, { Drive } from "../dist/drive.js";
import { HZ, summary } from "../web/timing";

const count = Number(Bun.argv[2] ?? 5) * HZ;
if (!Number.isInteger(count) || count < 1 || count > HZ * 120)
	throw new Error("Duration must be 1 tick to 120 seconds");
await mkdir("captures", { recursive: true });
await init({
	module_or_path: await Bun.file("dist/drive_bg.wasm").arrayBuffer(),
});
const drive = Drive.benchmark();
const poses: string[] = [];
let airborne = 0;
const times: number[] = [];
let worst = 0;
for (let run = 0; run < 10; run++) {
	drive.reset();
	for (let tick = 0; tick <= count; tick++) {
		if (tick > 0) {
			const before = performance.now();
			drive.autopilot();
			times.push(performance.now() - before);
		}
		const p = drive.pose();
		if (p.length < 21 || p.some((v) => !Number.isFinite(v)))
			throw new Error(`Nonfinite sample at ${tick}`);
		const row = [tick, ...p].join(",");
		if (run === 0) {
			if (!p[19]) airborne++;
			const offset = Math.abs(
				Math.hypot(p[0], Math.max(0, Math.abs(p[2]) - 0.55)) - 0.31,
			);
			worst = Math.max(worst, offset);
			poses.push(row);
		} else if (poses[tick] !== row) throw new Error(`Divergence at ${tick}`);
	}
}
drive.free();
if (worst > 0.105) throw new Error(`Pilot departed the course by ${worst} m`);
const file = "captures/wasm.csv";
await Bun.write(file, `${poses.join("\n")}\n`);
const stats = {
	runtime: "Bun Wasm",
	runs: 10,
	ticks: count,
	maxOffsetMm: worst * 1000,
	airborneTicks: airborne,
	stepMs: summary(times),
	hash: new Bun.CryptoHasher("sha256").update(poses.join("\n")).digest("hex"),
};
await Bun.write("captures/wasm.json", JSON.stringify(stats, null, 2));
process.stdout.write(`${JSON.stringify(stats)}\n`);
