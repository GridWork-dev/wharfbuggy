import { expect, test } from "bun:test";
import {
	decodeSettings,
	defaults,
	limits,
	rampTest,
	simulate,
	type Sample,
} from "./setup";
test("A and B survive round trip independently and reject invalid setup ranges", () => {
	const s = defaults();
	s.slots[0][0] = 0.8;
	s.slots[1][3] = -1.25;
	expect(decodeSettings(JSON.stringify(s))).toEqual(s);
	for (let i = 0; i < 5; i++) {
		const [min, max, step] = limits(i);
		for (const out of [max + 0.01, max + step, min - step]) {
			const bad = defaults();
			bad.slots[1][i] = out;
			expect(() => decodeSettings(JSON.stringify(bad))).toThrow();
		}
	}
	expect(() => decodeSettings('{"active":0,"slots":[[],{}]}')).toThrow();
});
test("A/B input samples remain identical while the two simulated cars move independently", () => {
	const tape = rampTest();
	const emitted: Sample[] = [];
	let n = 0,
		k = 1;
	const rig = {
		tune: (grip: number) => {
			k = grip;
		},
		reset: () => {
			n = 0;
		},
		step: (...i: Sample) => {
			emitted.push(i);
			n++;
		},
		pose: () => {
			const p = new Float32Array(21);
			p[0] = (k * n) / 1000;
			p[19] = n > 80 && n <= 93 ? 0 : 4;
			return p;
		},
		details: () => new Float32Array(9),
	};
	const a = simulate(rig, defaults().slots[0], tape);
	const b = simulate(rig, defaults().slots[1], tape);
	expect(a.airTicks).toBe(13);
	expect(b.run).toBeGreaterThan(a.run);
	expect(emitted).toEqual([...tape, ...tape]);
	expect(a.poses.length).toBe(tape.length + 1);
	expect(a.poses[0][0]).toBe(0);
	expect(b.poses[0][0]).toBe(0);
});
