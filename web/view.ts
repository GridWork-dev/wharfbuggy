import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import type { Mesh } from "../art/types";

// Index only static scenery that can stand between the lens and the body.
// Each triangle is visited once per cast, even where several grid cells meet.
export function cameraObstacles(geometry: Mesh[]) {
	const cell = 0.07;
	const bound = 96;
	const grid = new Map<number, number[]>(),
		tri: number[] = [];
	const id = (x: number, z: number) => x * 4096 + z;
	for (const g of geometry) {
		if (g.group !== "world") continue;
		const p = g.positions;
		for (let i = 0; i < g.indices.length; i += 3) {
			const a = g.indices[i] * 3,
				b = g.indices[i + 1] * 3,
				c = g.indices[i + 2] * 3;
			const x = p[a],
				y = p[a + 1],
				z = p[a + 2];
			if (
				Math.max(y, p[b + 1], p[c + 1]) < 0.023 ||
				Math.min(y, p[b + 1], p[c + 1]) > 0.45
			)
				continue;
			const x0 = Math.floor(Math.min(x, p[b], p[c]) / cell),
				x1 = Math.floor(Math.max(x, p[b], p[c]) / cell);
			const z0 = Math.floor(Math.min(z, p[b + 2], p[c + 2]) / cell),
				z1 = Math.floor(Math.max(z, p[b + 2], p[c + 2]) / cell);
			if (x0 > bound || x1 < -bound || z0 > bound || z1 < -bound) continue;
			const t = tri.length;
			tri.push(
				x,
				y,
				z,
				p[b] - x,
				p[b + 1] - y,
				p[b + 2] - z,
				p[c] - x,
				p[c + 1] - y,
				p[c + 2] - z,
			);
			for (let j = Math.max(-bound, x0); j <= Math.min(bound, x1); j++)
				for (let k = Math.max(-bound, z0); k <= Math.min(bound, z1); k++) {
					const key = id(j, k);
					let items = grid.get(key);
					if (!items) {
						items = [];
						grid.set(key, items);
					}
					items.push(t);
				}
		}
	}
	const seen = new Uint32Array(tri.length / 9);
	let stamp = 0;
	return (origin: Vector3, direction: Vector3) => {
		stamp++;
		const { x: dx, y: dy, z: dz } = direction;
		const steps = Math.ceil((Math.max(Math.abs(dx), Math.abs(dz)) * 2) / cell);
		let fraction = 1;
		for (let step = 0; step <= steps; step++) {
			const t = step / Math.max(steps, 1);
			if (t > fraction + 0.5) break;
			const x = (origin.x + dx * t) / cell,
				z = (origin.z + dz * t) / cell;
			for (let j = Math.floor(x - 0.26); j <= Math.floor(x + 0.26); j++)
				for (let k = Math.floor(z - 0.26); k <= Math.floor(z + 0.26); k++) {
					const entries = grid.get(id(j, k));
					if (!entries) continue;
					for (const index of entries) {
						if (seen[index / 9] === stamp) continue;
						seen[index / 9] = stamp;
						const ax = tri[index + 3],
							ay = tri[index + 4],
							az = tri[index + 5],
							bx = tri[index + 6],
							by = tri[index + 7],
							bz = tri[index + 8];
						const hx = dy * bz - dz * by,
							hy = dz * bx - dx * bz,
							hz = dx * by - dy * bx;
						const det = ax * hx + ay * hy + az * hz;
						if (Math.abs(det) < 1e-10) continue;
						const sx = origin.x - tri[index],
							sy = origin.y - tri[index + 1],
							sz = origin.z - tri[index + 2];
						const u = (sx * hx + sy * hy + sz * hz) / det;
						if (u < 0 || u > 1) continue;
						const qx = sy * az - sz * ay,
							qy = sz * ax - sx * az,
							qz = sx * ay - sy * ax;
						const v = (dx * qx + dy * qy + dz * qz) / det;
						if (v < 0 || v + u > 1) continue;
						const f = (bx * qx + by * qy + bz * qz) / det;
						if (f > 0 && f < fraction) fraction = f;
					}
				}
		}
		return fraction;
	};
}
export function liveView(
	camera: FreeCamera,
	geometry: Mesh[],
	canvas: HTMLCanvasElement,
	inspect: () => boolean,
	outside: Mesh[] = [],
) {
	const harborCast = cameraObstacles(geometry);
	const outsideCast = cameraObstacles(outside);
	const at = new Vector3(),
		target = new Vector3(),
		offset = new Vector3(),
		forward = new Vector3();
	let prevX = 0,
		prevZ = 0,
		velocityHeading = 0,
		pace = 0;
	let last = -1,
		heading = 0,
		y = 0.027,
		range = 1;
	let orbit = 2.19,
		elevation = 0.27,
		zoom = 1,
		drag = -1,
		x = 0,
		z = 0;
	canvas.addEventListener("pointerdown", (e) => {
		if (!inspect()) return;
		drag = e.pointerId;
		canvas.setPointerCapture(drag);
		x = e.clientX;
		z = e.clientY;
	});
	canvas.addEventListener("pointermove", (e) => {
		if (drag !== e.pointerId || !inspect()) return;
		orbit -= (e.clientX - x) * 0.009;
		elevation = Math.min(
			1.31,
			Math.max(0.08, elevation + (e.clientY - z) * 0.007),
		);
		x = e.clientX;
		z = e.clientY;
	});
	canvas.addEventListener("lostpointercapture", () => {
		drag = -1;
	});
	canvas.addEventListener(
		"wheel",
		(e) => {
			if (!inspect()) return;
			e.preventDefault();
			zoom = Math.min(1.65, Math.max(0.73, zoom * Math.exp(e.deltaY * 0.001)));
		},
		{ passive: false },
	);
	return {
		reset() {
			last = -1;
		},
		apply(p: Float32Array, mode: number, dt: number, outer = false) {
			const cast = outer ? outsideCast : harborCast;
			const snap = mode !== last;
			last = mode;
			const ratio = canvas.clientWidth / Math.max(1, canvas.clientHeight);
			camera.fov = 0.86;
			if (mode === 2) return;
			const aim = Math.atan2(
				-2 * (p[3] * p[5] + p[6] * p[4]),
				1 - 2 * (p[3] * p[3] + p[4] * p[4]),
			);
			const follow = (hz: number) => (snap ? 1 : 1 - Math.exp(-dt * hz));
			const dx = p[0] - prevX,
				dz = p[2] - prevZ;
			prevX = p[0];
			prevZ = p[2];
			// Keep the road in frame through a slide. The lens follows a blend
			// of vehicle yaw and the measured travel direction, never a line.
			const delta = (a: number, b: number) =>
				Math.atan2(Math.sin(a - b), Math.cos(a - b));
			const moving = !snap && p[16] > 0.22 && Math.hypot(dx, dz) > 0.0002;
			const travel = moving ? Math.atan2(dx, -dz) : aim;
			velocityHeading += delta(travel, velocityHeading) * follow(14);
			const lead =
				aim +
				Math.max(-0.35, Math.min(0.35, delta(velocityHeading, aim))) * 0.52;
			heading += delta(lead, heading) * follow(outer ? 6.8 : 9.6);
			pace += (Math.min(1, Math.abs(p[16]) / 1.9) - pace) * follow(4);
			y += (p[1] - y) * follow(10);
			forward.set(Math.sin(heading), 0, -Math.cos(heading));
			if (mode === 1) {
				at.set(p[0], p[1] + 0.004, p[2]);
				target.copyFrom(at);
				const r = 0.231 * zoom * Math.max(1, 1.12 / ratio);
				offset.set(
					Math.sin(orbit) * Math.cos(elevation) * r,
					Math.sin(elevation) * r,
					Math.cos(orbit) * Math.cos(elevation) * r,
				);
				camera.fov = 0.75;
			} else {
				at.set(p[0], y + 0.013, p[2]);
				const speed = pace;
				const back = outer ? 0.415 + speed * 0.127 : 0.365 + speed * 0.076;
				forward.scaleToRef(-back, offset);
				offset.y = outer ? 0.204 + speed * 0.095 : 0.186 + speed * 0.056;
				offset.scaleInPlace(Math.min(1.43, Math.max(1, 0.74 / ratio)));
				forward.scaleToRef(0.118 + (outer ? 0.127 : 0.069) * speed, target);
				target.addInPlace(at);
				target.y += 0.005;
				// Duck under the net loft while either truck or trailing lens is in the portal.
				const loft = Math.max(
					0,
					Math.min(
						1,
						(0.17 - Math.abs(p[0] + 0.094)) / 0.072,
						(0.55 - p[2]) / 0.12,
						(p[2] + 0.17) / 0.2,
					),
				);
				if (!outer && loft > 0) {
					const flank = Math.max(
						-0.152,
						Math.min(-0.036, p[0] - forward.x * 0.225),
					);
					offset.x += (flank - p[0] - offset.x) * loft;
					offset.y += (0.082 - at.y - offset.y) * loft;
					offset.z += (-forward.z * 0.225 - offset.z) * loft;
					target.y += (0.012 - target.y) * loft;
					camera.fov += loft * 0.21;
				}
			}
			const fraction = cast(at, offset);
			const available =
				fraction === 1 ? 1 : Math.max(0, fraction - 0.012 / offset.length());
			if (available < range || snap) range = available;
			else range += (available - range) * follow(9);
			if (mode === 0 && range * offset.length() < 0.129) {
				// A roof can fill the entire chase line. Move the lens just over the hood.
				forward.scaleToRef(0.048, camera.position);
				camera.position.addInPlace(at);
				camera.position.y = p[1] + 0.04;
				forward.scaleToRef(0.29, target);
				target.addInPlace(at);
				target.y -= 0.02;
				camera.fov = 1.12;
			} else {
				offset.scaleToRef(
					Math.max(0.104 / offset.length(), range),
					camera.position,
				);
				camera.position.addInPlace(at);
			}
			camera.setTarget(target);
		},
	};
}
