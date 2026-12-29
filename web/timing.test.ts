import { expect, test } from "bun:test";
import { axis, mixPose, summary, ticks } from "./timing";

test("240 Hz across 20 to 240 fps with no time skipped and negative dt ignored", () => {
	for (const fps of [20, 60, 120, 240]) {
		let n = 0,
			debt = 0;
		for (let i = 0; i < fps; i++) {
			const s = ticks(debt, 1 / fps);
			n += s.count;
			debt = s.debt;
			expect(s.lost).toBe(0);
		}
		expect(n).toBe(240);
	}
	expect(ticks(0, 1)).toEqual({ count: 24, lost: 216, debt: 0 });
	expect(ticks(0.4, -0.05)).toEqual({ count: 0, lost: 0, debt: 0.4 });
});
test("interpolation takes the short path at wheel and quaternion wraps", () => {
	const a = new Float32Array(21),
		b = a.slice();
	a[6] = 1;
	b[6] = -1;
	a[11] = 6.2;
	b[11] = 0.1;
	b[19] = 4;
	b[0] = 1;
	const mixed = mixPose(a, b, 0.5, a.slice());
	expect(mixed[0]).toBe(0.5);
	expect(mixed[6]).toBe(1);
	expect(mixed[11]).toBeCloseTo(6.29159, 4);
	expect(mixed[19]).toBe(4);
});
test("report tails, stalls and empty traces", () => {
	expect(() => summary([])).toThrow();
	const result = summary([...Array(98).fill(16), 45, 75]);
	expect(result.p95).toBe(16);
	expect(result.p99).toBe(45);
	expect(result.over25).toBe(2);
	expect(result.max).toBe(75);
});
test("controller dead zone and full lock", () => {
	expect(axis(0.08)).toBe(0);
	expect(axis(-1)).toBe(-1);
	expect(axis(1)).toBe(1);
});
