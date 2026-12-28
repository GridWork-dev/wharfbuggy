import { test, expect } from "bun:test";
import { defaults, simulate, comparable } from "./setup";
import { rejoin } from "./route";

test("recovery stays on a flat part of the loop and points along the track", () => {
	for (const [x, z] of [
		[-0.3, -0.42],
		[0.2, 0.46],
		[0.081, -0.98],
		[-0.21, 0.97],
		[-0.3, 0.14],
	]) {
		const [rx, rz, yaw] = rejoin(x, z);
		const dz = rz - Math.min(0.55, Math.max(-0.55, rz));
		expect(Math.hypot(rx, dz)).toBeCloseTo(0.31);
		expect(-Math.cos(yaw)).toBeCloseTo(rx / 0.31);
		expect(-Math.sin(yaw)).toBeCloseTo(-dz / 0.31);
		expect(rx < 0 && rz >= -0.085 && rz <= 0.27).toBe(false);
	}
});
test("truncate the reported window at divergence or collision and keep every recorded frame", () => {
	let n = 0;
	const dummy = {
		tune() {},
		reset() {
			n = 0;
		},
		step() {
			n++;
		},
		pose() {
			const p = new Float32Array(21);
			p[0] = n * 0.001;
			return p;
		},
		details: () => new Float32Array(9),
	};
	const setup = defaults().slots;
	const make = (i: 0 | 1) =>
		simulate(
			dummy,
			setup[i],
			Array.from({ length: 15 }, () => [0, 0, 0]),
		);
	const a = make(0),
		b = make(1);
	expect(comparable(a, b, setup).message).toEqual("");
	b.poses[11][2] = 0.025;
	const diff = comparable(a, b, setup);
	expect(diff.message).toContain("20 mm");
	expect(diff.a.run).toBeCloseTo(0.01, 5);
	expect(diff.b.poses.length).toEqual(16);
	a.solidTick = 6;
	const hit = comparable(a, b, setup);
	expect(hit.a.run).toBeCloseTo(0.005, 5);
	expect(hit.message).toContain("solid contact");
});
