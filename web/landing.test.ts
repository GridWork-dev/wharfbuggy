import { expect, test } from "bun:test";
import { approach, probe, readRisk, result, rollerResult } from "./landing";
import { defaults, simulate, type TestCar } from "./setup";
function fixture() {
	let i = 0,
		loft = false;
	return {
		rolling_start() {
			i = 0;
			loft = false;
		},
		slipway_start() {
			i = 0;
			loft = true;
		},
		reset() {
			throw Error("Unexpected standing start");
		},
		tune() {},
		step() {
			i++;
		},
		details() {
			return new Float32Array(9);
		},
		pose() {
			const p = new Float32Array(21);
			const air = i >= 65 && i < 85;
			p[1] = air ? 0.05 : 0.024;
			p[2] = 0.35 - i * 0.004;
			p[19] = air ? 0 : 4;
			return p;
		},
		contacted() {
			return loft && i === 102;
		},
	} satisfies TestCar;
}
test("a settled car can have hit the slipway and changed no settings", () => {
	const car = fixture(),
		setup = defaults().slots[0],
		saved = setup.slice() as typeof setup;
	expect([approach(false).length, approach(true).length]).toEqual([165, 138]);
	const risk = probe(car)(setup);
	expect(risk.title).toBe("Main settled · Slipway hit, settled");
	expect(risk.warn).toBe(true);
	expect(setup).toEqual(saved);
});
test("show low margin even after a good run, and count only consecutive loaded ticks", () => {
	const car = fixture(),
		s = defaults().slots[0];
	const run = simulate(car, s, approach(false), true);
	expect(readRisk(run, run).warn).toBe(false);
	run.poses[0][1] = 0.021;
	expect(readRisk(run, run).warn).toBe(true);
	run.poses[run.poses.length - 10][19] = 3;
	expect(result(run, false).settled).toBe(false);
	expect(readRisk(run, run).detail).toContain("Late landing");
});

test("roller reports a hit even if the wheels settle, and checks all ten samples", () => {
	const take = simulate(fixture(), defaults().slots[0], approach(false), true);
	expect(rollerResult(take)).toEqual({ warn: false, label: "settled" });
	const hitSettled = simulate(
		fixture(),
		defaults().slots[0],
		approach(false),
		true,
	);
	hitSettled.solidTick = 40;
	expect(rollerResult(hitSettled)).toEqual({ warn: true, label: "contact" });
	take.poses[take.poses.length - 10][19] = 2;
	expect(rollerResult(take)).toEqual({ warn: true, label: "unsettled" });
	take.solidTick = 40;
	expect(rollerResult(take)).toEqual({ warn: true, label: "contact" });
});
