export const HZ = 240;

export function summary(ms: number[]) {
	if (!ms.length) throw new Error("No intervals");
	const sorted = ms.slice().sort((a, b) => a - b);
	const pct = (p: number) => sorted[Math.ceil(p * sorted.length) - 1];
	return {
		samples: ms.length,
		mean: ms.reduce((a, b) => a + b, 0) / ms.length,
		p50: pct(0.5),
		p95: pct(0.95),
		p99: pct(0.99),
		max: pct(1),
		over25: ms.filter((v) => v > 25).length,
	};
}

export function ticks(debt: number, seconds: number) {
	const due = debt + Math.max(0, seconds) * HZ;
	const whole = Math.floor(due);
	return {
		count: Math.min(whole, 24),
		lost: Math.max(0, whole - 24),
		debt: due - whole,
	};
}

export function axis(value: number) {
	const deadZone = 0.09;
	return (
		Math.sign(value) *
		Math.max(0, (Math.min(1, Math.abs(value)) - deadZone) / (1 - deadZone))
	);
}

export function mixPose(
	a: Float32Array,
	b: Float32Array,
	t: number,
	out: Float32Array,
) {
	// Normalized linear blending follows the short arc between adjacent physics samples.
	const sign =
		a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
	for (let i = 0; i < a.length; i++) {
		let d = b[i] * (i >= 3 && i <= 6 ? sign : 1) - a[i];
		if (i >= 11 && i <= 14 && Math.abs(d) > Math.PI)
			d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
		out[i] = a[i] + d * t;
	}
	const len = Math.hypot(out[3], out[4], out[5], out[6]);
	for (let i = 3; i <= 6; i++) out[i] /= len;
	out[19] = b[19];
	return out;
}
