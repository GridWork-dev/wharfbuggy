import type { Sample } from "./setup";

type Point = [number, number];
const limit = (a: number) => Math.min(1, Math.max(-1, a));
export function harborLine(points: Point[]) {
	const n = points.length;
	const at = (i: number) => points[(i + n) % n];
	const lengths = points.map(([x, z], i) =>
		Math.hypot(x - at(i + 1)[0], z - at(i + 1)[1]),
	);
	const distance = lengths.reduce((a, b) => a + b, 0);
	if (n < 4 || distance <= 0) throw Error("Missing driving line");
	const ahead = (index: number, d: number) => {
		for (let k = 0; k < n; k++) {
			const len = lengths[index];
			if (len > d) {
				const a = at(index),
					b = at(index + 1);
				return [
					a[0] + ((b[0] - a[0]) * d) / len,
					a[1] + ((b[1] - a[1]) * d) / len,
				];
			}
			d -= len;
			index = (index + 1) % n;
		}
		return at(index);
	};
	function nearest(x: number, z: number) {
		let closest = 0,
			cost = Infinity;
		for (let i = 0; i < n; i++) {
			const d = (points[i][0] - x) ** 2 + (points[i][1] - z) ** 2;
			if (d < cost) {
				closest = i;
				cost = d;
			}
		}
		return closest;
	}
	return {
		distance,
		nearest,
		recover(x: number, z: number): [number, number, number] {
			const i = nearest(x, z),
				a = at(i),
				b = ahead(i, 0.14);
			return [a[0], a[1], Math.atan2(a[0] - b[0], a[1] - b[1])];
		},
		// Only called in the explicitly selected demo. Manual controls never
		// have access to a target, centerline or a lane correction.
		pilot(p: Float32Array): Sample {
			const fx = -2 * (p[3] * p[5] + p[6] * p[4]),
				fz = 2 * (p[3] * p[3] + p[4] * p[4]) - 1;
			const x = p[0] - fx * 0.0525,
				z = p[2] - fz * 0.0525;
			const i = nearest(x, z);
			const [tx, tz] = ahead(i, 0.24),
				[farX, farZ] = ahead(i, 0.7);
			const lateral = (tz - z) * fx - (tx - x) * fz;
			const curve = Math.abs((farZ - z) * fx - (farX - x) * fz);
			const rack = Math.atan(
				(0.21 * lateral) / Math.max(0.01, (tx - x) ** 2 + (tz - z) ** 2),
			);
			const speed = 1.54 - 0.54 * Math.min(1, curve * 4.6);
			const demand = limit(0.12 + 2.9 * (speed - p[16]));
			return [
				Math.max(0, demand),
				Math.max(0, -demand),
				limit(rack / ((32 * Math.PI) / 180)),
			];
		},
	};
}

// A small route outline drawn once. Only the position and vehicle heading
// change while driving. World +Z points down the map.
export function routeMap(points: Point[]) {
	const map = document.getElementById("map") as HTMLCanvasElement;
	const pen = map.getContext("2d");
	if (!pen) throw Error("Missing map");
	const extent = (k: number) => Math.max(...points.map((a) => Math.abs(a[k])));
	const factor = 135 / Math.max(extent(0), extent(1));
	const line = new Path2D();
	for (const [x, z] of points) line.lineTo(x * factor, z * factor);
	line.closePath();
	return (p: Float32Array, show: boolean) => {
		map.hidden = !show;
		if (!show) return;
		pen.setTransform(1, 0, 0, 1, 160, 160);
		pen.clearRect(-160, -160, 320, 320);
		for (const [width, color] of [
			[22, "#0c242bc4"],
			[11, "#f7f8f2e7"],
		] as const) {
			pen.lineWidth = width;
			pen.lineJoin = "round";
			pen.strokeStyle = color;
			pen.stroke(line);
		}
		pen.translate(p[0] * factor, p[2] * factor);
		pen.rotate(
			Math.atan2(
				-2 * (p[3] * p[5] + p[6] * p[4]),
				1 - 2 * (p[3] ** 2 + p[4] ** 2),
			),
		);
		pen.fillStyle = "#ffcd23";
		pen.strokeStyle = "#13363a";
		pen.lineWidth = 4;
		pen.beginPath();
		pen.moveTo(0, -22);
		pen.lineTo(15, 14);
		pen.lineTo(0, 8);
		pen.lineTo(-15, 14);
		pen.closePath();
		pen.fill();
		pen.stroke();
	};
}
