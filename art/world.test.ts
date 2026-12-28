import { expect, test } from "bun:test";
import { world } from "./world";
import type { Mesh } from "./types";

// Sample actual triangle interiors instead of testing a second copy of the road function.
function deckHeight(meshes: Mesh[], x: number, z: number) {
	let high = -Infinity;
	for (const { positions: p, indices: ix } of meshes) {
		for (let k = 0; k < ix.length; k += 3) {
			const a = 3 * ix[k],
				b = 3 * ix[k + 1],
				c = 3 * ix[k + 2];
			const x1 = p[b] - p[a],
				x2 = p[c] - p[a],
				z1 = p[b + 2] - p[a + 2],
				z2 = p[c + 2] - p[a + 2];
			const det = x1 * z2 - z1 * x2;
			if (det >= -1e-15) continue;
			const u = ((x - p[a]) * z2 - (z - p[a + 2]) * x2) / det;
			const v = (x1 * (z - p[a + 2]) - z1 * (x - p[a])) / det;
			if (u < -0.00001 || v < -0.00001 || u + v > 1.00001) continue;
			const y = (1 - u - v) * p[a + 1] + u * p[b + 1] + v * p[c + 1];
			if (y < 0.05) high = Math.max(high, y);
		}
	}
	return high;
}

test("road and tire samples agree within half a millimeter on both wheel tracks", () => {
	const meshes = world();
	for (const offset of [-0.035, 0.035]) {
		for (const [z, y] of [
			[0.51, 0],
			[0.181, 0],
			[0.12, 0.013],
			[0.061, (0.026 * 0.119) / 0.12],
			[0.059, 0],
			[-0.33, 0],
		]) {
			expect(Math.abs(deckHeight(meshes, -0.31 + offset, z) - y)).toBeLessThan(
				0.0005,
			);
		}
		for (const [z, y] of [
			[-0.26, 0],
			[0.17, 0],
			[0.21, 0.002],
			[0.25, 0.002],
			[0.29, 0.002],
			[0.31, 0],
		]) {
			expect(Math.abs(deckHeight(meshes, 0.31 + offset, z) - y)).toBeLessThan(
				0.0005,
			);
		}
		for (const end of [-1, 1])
			for (let i = 0; i <= 12; i++) {
				const t = (i * Math.PI) / 12;
				const y = deckHeight(
					meshes,
					(0.31 + offset) * Math.cos(t),
					end * (0.55 + (0.31 + offset) * Math.sin(t)),
				);
				expect(Math.abs(y)).toBeLessThan(0.0005);
			}
	}
});

test("the loft, slipway, landing, garage and original loop clear a full truck", () => {
	const meshes = world();
	// Conservative top-down boxes for actual scenery triangles in the swept
	// volume. Ignore the floor paint and the sloping boards themselves.
	const obstacles: number[][] = [];
	for (const { positions: p, indices: ix, normals } of meshes) {
		expect(normals.every(Number.isFinite)).toBe(true);
		for (let k = 0; k < ix.length; k += 3) {
			const a = 3 * ix[k],
				b = 3 * ix[k + 1],
				c = 3 * ix[k + 2];
			const low = Math.min(p[a + 1], p[b + 1], p[c + 1]);
			const high = Math.max(p[a + 1], p[b + 1], p[c + 1]);
			if (low > 0.095 || high < 0.003) continue;
			const x = [p[a], p[b], p[c]],
				z = [p[a + 2], p[b + 2], p[c + 2]];
			if (
				Math.min(...z) >= 0.044 &&
				Math.max(...z) <= 0.18 &&
				Math.max(...x) <= -0.006 &&
				high < 0.033
			)
				continue;
			obstacles.push([
				Math.min(...x),
				Math.max(...x),
				Math.min(...z),
				Math.max(...z),
				...x,
				...z,
			]);
		}
	}
	// 165 x 86 mm swept rectangle. Sample the whole body and not just wheel centers.
	function clear(x: number, z: number, yaw = 0) {
		const c = Math.cos(yaw),
			s = Math.sin(yaw);
		const dx = 0.043 * Math.abs(c) + 0.0825 * Math.abs(s);
		const dz = 0.043 * Math.abs(s) + 0.0825 * Math.abs(c);
		for (const box of obstacles) {
			const [l, r, b, t] = box;
			if (l > x + dx || r < x - dx || b > z + dz || t < z - dz) continue;
			// Separating axes of the rectangle and the projected triangle.
			const axis = (a: number, b: number) => {
				const radius =
					0.043 * Math.abs(a * c + b * s) + 0.0825 * Math.abs(b * c - a * s);
				const d = [0, 1, 2].map(
					(i) => (box[4 + i] - x) * a + (box[7 + i] - z) * b,
				);
				return Math.min(...d) > radius || Math.max(...d) < -radius;
			};
			if (
				axis(c, s) ||
				axis(-s, c) ||
				[0, 1, 2].some((i) => {
					const j = (i + 1) % 3;
					return axis(box[7 + i] - box[7 + j], box[4 + j] - box[4 + i]);
				})
			)
				continue;
			throw new Error(
				`Scenery at ${[l, r, b, t]} overlaps truck at ${[x, z, yaw]}`,
			);
		}
	}
	for (let i = 0; i <= 110; i++) {
		const t = (i * Math.PI) / 110;
		for (const side of [-1, 1]) {
			clear(side * 0.31, 0.55 - i * 0.01);
			clear(0.31 * Math.cos(t), side * (0.55 + 0.31 * Math.sin(t)), side * t);
		}
		clear(0.108 + 0.202 * Math.cos(t), 0.425 + 0.202 * Math.sin(t), t);
		clear(-0.094, 0.425 - (i * 0.565) / 110);
		clear(
			-0.202 + 0.108 * Math.cos(t),
			-0.14 - (0.44 * i) / 110,
			-Math.atan((0.108 * Math.PI * Math.sin(t)) / 0.44),
		);
	}
	clear(-0.504, 0.4);
	for (const side of [-1, 1]) {
		for (let i = 0; i <= 30; i++) {
			const a = (i * Math.PI) / 30,
				r = 0.202 + side * 0.035;
			const y = deckHeight(
				meshes,
				0.108 + r * Math.cos(a),
				0.425 + r * Math.sin(a),
			);
			expect(Math.abs(y)).toBeLessThan(0.0005);
		}
		for (const z of [
			0.42, 0.34, 0.28, 0.21, 0.181, 0.179, 0.112, 0.045, 0.043, 0, -0.14,
		]) {
			const y = deckHeight(meshes, -0.094 + side * 0.035, z);
			const target = z >= 0.044 && z <= 0.18 ? (0.032 * (0.18 - z)) / 0.136 : 0;
			expect(Math.abs(y - target)).toBeLessThan(0.0005);
		}
		for (let i = 0; i <= 20; i++) {
			const x = -0.202 + 0.108 * Math.cos((i * Math.PI) / 20) + side * 0.035;
			expect(Math.abs(deckHeight(meshes, x, -0.14 - 0.022 * i))).toBeLessThan(
				0.0005,
			);
		}
		expect(
			Math.abs(deckHeight(meshes, -0.504 + side * 0.035, 0.4)),
		).toBeLessThan(0.0005);
	}
});
