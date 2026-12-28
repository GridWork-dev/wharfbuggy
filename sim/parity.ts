// Run with Bun after generating target/web bindings and native run-*.csv.
import { SIM_CRATE } from "../brand";

const target = new URL("./target/", import.meta.url);
const { Drive, initSync } = await import(
	new URL(`web/${SIM_CRATE}.js`, target).href
);
initSync({
	module: await Bun.file(
		new URL(`web/${SIM_CRATE}_bg.wasm`, target),
	).arrayBuffer(),
});

function yaw(p: Float32Array): number {
    const [x, y, z, w] = p.slice(3, 7);
    return Math.atan2(2 * (w * y + z * x), 1 - 2 * (x * x + y * y));
}

for (const time of [1, 1.6]) {
    const csv = await Bun.file(new URL(`run-${time}.csv`, target)).text();
    const rows = csv.trim().split("\n").slice(1);
    if (rows.length !== 1200) throw new Error("Expected a five-second, 240 Hz trace");
    const drive = time === 1 ? Drive.benchmark() : new Drive();
    const reference: Float32Array[] = [];
    let maxMm = 0;
    let maxDegrees = 0;
    for (let pass = 0; pass < 11; pass++) {
        drive.reset();
        for (const [index, row] of rows.entries()) {
            const [tick, throttle, brake, steer, ...fields] = row.split(",").map(v=>v.trim()?Number(v):NaN);
            if (![throttle, brake, steer].every(Number.isFinite)) throw new Error(`Bad control at ${index+1}`);
            if (tick !== index + 1) throw new Error(`Missing input at ${index + 1}`);
            if (pass === 0) drive.autopilot();
            else drive.step(throttle, brake, steer);
            const p = drive.pose();
            const native = Float32Array.from(fields.slice(0, 21));
            const detail = drive.details();
            if (detail.length !== 9 || !detail.every(Number.isFinite)) throw new Error(`Bad detail at ${tick}`);
            let omega = 0;
            for (let i = 0; i < 4; i++) {
                const base = 27 + 4 * i;
                if (detail[i] !== Math.fround(fields[base]) || detail[4 + i] !== Math.fround(fields[base + 1])) {
                    throw new Error(`Wheel ${i} telemetry mismatch at ${tick}`);
                }
                omega += fields[base + 2];
            }
            const rpm = Math.abs(omega / 4) * 8 * 60 / (2 * Math.PI);
            if (!Number.isFinite(rpm) || Math.abs(rpm - detail[8]) > 0.005) throw new Error(`Bad rpm at ${tick}`);
            if (p.length !== 21 || native.length !== 21 || !p.every(Number.isFinite) || !native.every(Number.isFinite)) {
                throw new Error(`Bad pose at ${tick}`);
            }
            if (pass === 1) reference.push(p);
            if (pass > 1 && !p.every((v, i) => Object.is(v, reference[index][i]))) {
                throw new Error(`Wasm replay ${pass} diverged at tick ${tick}`);
            }
            const mm = 1000 * Math.hypot(p[0] - native[0], p[1] - native[1], p[2] - native[2]);
            const diff = yaw(p) - yaw(native);
            const degrees = Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff))) * 180 / Math.PI;
            maxMm = Math.max(maxMm, mm);
            maxDegrees = Math.max(maxDegrees, degrees);
            if (mm > 2 || degrees > 1) throw new Error(`T=${time}, tick ${tick}, ${mm} mm, ${degrees} deg`);
            const differing = p.findIndex((v, i) => !Object.is(v, native[i]));
            if (differing >= 0) throw new Error(`T=${time}, pass ${pass}, tick ${tick}, field ${differing} differs`);
        }
    }
    drive.tune(1.25, 0.75, 1.1, -2, 1.2);
    drive.reset();
    drive.restart(0.31, -0.45, Math.PI / 2);
    const start = drive.pose();
    if (Math.abs(start[1] - 0.021) > 1e-6 || Math.abs(start[4] - Math.SQRT1_2) > 1e-6 ||
        start[20] !== 0 || drive.details()[8] !== 0) throw new Error("Tuned restart failed");
    drive.free();
    process.stdout.write(`T=${time} autopilot + 10 replays, exact pose, load and slip match, max ${maxMm} mm / ${maxDegrees} deg\n`);
}
