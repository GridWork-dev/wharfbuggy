import type { Sample } from "./setup";
// An opt-in tour uses only driver inputs. It never participates in manual mode.
const points: [number, number][] = [];
for (let i = -10; i <= 42; i++) points.push([0.31, i * 0.01]);
for (let i = 0; i <= 64; i++) {
	const theta = (i * Math.PI) / 64;
	points.push([
		0.108 + 0.202 * Math.cos(theta),
		0.425 + 0.202 * Math.sin(theta),
	]);
}
for (let i = 42; i >= -14; i--) points.push([-0.094, i * 0.01]);
for (let i = 1; i <= 44; i++)
	points.push([
		-0.094 - 0.108 * (1 - Math.cos((i * Math.PI) / 44)),
		-0.14 - 0.01 * i,
	]);
for (let i = 59; i <= 72; i++) points.push([-0.31, -0.01 * i]);
export function tour() {
	let index = -1;
	return {
		reset() {
			index = -1;
		},
		read(p: Float32Array): Sample | null {
			if (p[2] < -0.5) index = -1;
			if (index < 0 && p[0] > 0.2 && p[2] >= 0 && p[2] < 0.06) index = 0;
			if (index < 0) return null;
			const fx = -2 * (p[3] * p[5] + p[6] * p[4]),
				fz = 2 * (p[3] * p[3] + p[4] * p[4]) - 1;
			const scale = 1 / Math.max(0.01, Math.hypot(fx, fz));
			const x = p[0] - 0.0525 * fx * scale,
				z = p[2] - 0.0525 * fz * scale;
			const dist = (i: number) =>
				(points[i][0] - x) ** 2 + (points[i][1] - z) ** 2;
			while (index + 1 < points.length && dist(index + 1) < dist(index))
				index++;
			const aim = Math.min(index + 12, points.length - 1);
			const lateral =
				((points[aim][1] - z) * fx - (points[aim][0] - x) * fz) * scale;
			const steer =
				Math.atan((0.21 * lateral) / Math.max(0.0001, dist(aim))) /
				((32 * Math.PI) / 180);
			const target = p[0] < 0 && p[2] > -0.03 && p[2] < 0.34 ? 1.72 : 0.98;
			const effort = (target - p[16] * 1.6) * 3 + 0.065;
			return [
				Math.min(1, Math.max(0, effort)),
				Math.min(1, Math.max(0, -effort)),
				Math.max(-1, Math.min(1, steer)),
			];
		},
	};
}

export function section(x: number, z: number) {
	if (Math.abs(x + 0.094) < 0.087 && z > 0.19 && z < 0.365) return "Net loft";
	if (Math.abs(x + 0.094) < 0.087 && z > -0.16 && z <= 0.19) return "Slipway";
	if (x > 0.203 && x < 0.417 && z < 0.02 && z > -0.36) return "Truss bridge";
	if (x < -0.43 && z > 0.26 && z < 0.55) return "Tuning mat";
	if (z < -0.5) return "Lighthouse";
	return "Short loop";
}

// Explicit recovery only. Nearest point on the main loop with its forward heading.
export function rejoin(x: number, z: number): [number, number, number] {
	const end = Math.max(-0.55, Math.min(0.55, z));
	const angle = Math.atan2(z - end, x);
	const laneX = 0.31 * Math.cos(angle);
	const atLeftTakeoff = laneX < 0 && z > -0.085 && z < 0.27;
	return [
		laneX,
		atLeftTakeoff ? 0.31 : end + 0.31 * Math.sin(angle),
		Math.atan2(Math.sin(angle), -Math.cos(angle)),
	];
}
