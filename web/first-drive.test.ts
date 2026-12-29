import { test, expect } from "bun:test";
import { line } from "../art/outer";
import { harborLine } from "./outer-route";
import { defaults, simulate, comparable } from "./setup";
import { rejoin, section } from "./route";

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

test("Outer Harbor recovery stays on the loop and faces forward along the line", () => {
	const pts = line();
	const course = harborLine(pts);
	for (const [x, z] of [
		[-0.4, -0.15], // basin water
		[-5.2, 0], // sea outside breakwater
		[1.0, -1.55], // net loft hazard
		[2.45, -1.0], // crane plinth
		[-3.44, 1.27], // start line
	]) {
		const [rx, rz, yaw] = course.recover(x, z);
		const i = course.nearest(rx, rz);
		const next = pts[(i + 1) % pts.length];
		const dx = next[0] - pts[i][0];
		const dz = next[1] - pts[i][1];
		const len = Math.hypot(dx, dz);
		// Local forward in sim is (-sin(yaw), -cos(yaw)); dot product with tangent must be positive.
		const align = (-Math.sin(yaw) * dx + -Math.cos(yaw) * dz) / len;
		expect(align).toBeGreaterThan(0.95);
	}
});

test("short-loop HUD sections label each landmark cleanly", () => {
	expect(section(-0.094, 0.28)).toBe("Net loft");
	expect(section(-0.094, 0.05)).toBe("Slipway");
	expect(section(0.31, -0.15)).toBe("Truss bridge");
	expect(section(-0.504, 0.4)).toBe("Tuning mat");
	expect(section(-0.31, -0.7)).toBe("Lighthouse");
	expect(section(-0.31, 0.4)).toBe("Short loop");
});
