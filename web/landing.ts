import {
	simulate,
	type TestCar,
	type Setup,
	type Sample,
	type Take,
} from "./setup";
import { HZ } from "./timing";

// One straight approach per ramp, at the setup's own sag. Same seconds
// and throttle as the full harbor grid. This is a preview, not a promise.
export const approach = (loft: boolean): Sample[] =>
	Array.from({ length: Math.floor((loft ? 0.36 : 0.43) * HZ * 1.6) }, () => [
		0.09, 0, 0,
	]);

export const rollerRun: Sample[] = Array.from({ length: HZ }, () => [
	0.12, 0, 0,
]);

export function rollerResult(take: Take) {
	const hit = Number.isFinite(take.solidTick);
	const down =
		take.poses.length >= 11 && take.poses.slice(-10).every((p) => p[19] === 4);
	return {
		warn: hit || !down,
		label: hit
			? "contact"
			: !down
				? "unsettled"
				: take.airTicks >= 4
					? "settled"
					: "grounded",
	};
}

export function result(take: Take, loft: boolean) {
	const hit = Number.isFinite(take.solidTick);
	let flight = 0,
		airborne = false,
		down = 0;
	for (let i = 1; i < take.poses.length; ++i) {
		const p = take.poses[i];
		flight = p[1] > 0.037 && p[19] === 0 ? flight + 1 : 0;
		if (flight >= 4) airborne = true;
		down = airborne && p[2] < -0.1 && p[19] === 4 ? down + 1 : 0;
	}
	const settled =
		down >= 10 && take.poses[take.poses.length - 1][2] < (loft ? -0.15 : -0.25);
	return {
		hit,
		settled,
		label: hit
			? settled
				? "hit, settled"
				: "hit, unsettled"
			: settled
				? "settled"
				: "unsettled",
	};
}

export function readRisk(main: Take, loft: Take) {
	const a = result(main, false),
		b = result(loft, true);
	const height = 1000 * main.poses[0][1];
	const low = height < 22.51;
	const hint =
		a.hit || b.hit
			? "Body contact. Try more height or firmer springs."
			: !a.settled || !b.settled
				? "Late landing. Try more damping."
				: low
					? "Low chassis. Angled landings can scrape."
					: "Straight runs only. Angled landings can differ.";
	return {
		warn: low || a.hit || b.hit || !a.settled || !b.settled,
		title: "Main " + a.label + " · Slipway " + b.label,
		detail: "Static centre " + height.toFixed(1) + " mm · " + hint,
	};
}

// Keep the last two settings in memory. A replay selection or A/B switch
// should not run extra probes. Never touch the active simulation.
export function probe(car: TestCar, outer?: TestCar) {
	const cache = new Map<string, ReturnType<typeof readRisk>>();
	return (setup: Setup) => {
		const key = setup.join("/");
		const saved = cache.get(key);
		if (saved) return saved;
		const risk = readRisk(
			simulate(car, setup, approach(false), true),
			simulate(car, setup, approach(true), "loft"),
		);
		if (outer) {
			const roller = rollerResult(simulate(outer, setup, rollerRun, "roller"));
			risk.warn ||= roller.warn;
			risk.title = "Roller " + roller.label + " · " + risk.title;
			if (roller.warn) risk.detail = "Check roller replay. " + risk.detail;
		}
		if (cache.size >= 2) cache.delete(Array.from(cache.keys())[0]);
		cache.set(key, risk);
		return risk;
	};
}
