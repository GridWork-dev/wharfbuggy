import { expect, test } from "bun:test";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { cameraObstacles } from "./view";

test("roof truncates camera boom in both directions, the opening beside it is clear", () => {
	const hit = cameraObstacles([
		{
			group: "world",
			metallic: 0,
			roughness: 1,
			color: "#ffffff",
			positions: [-0.2, 0.14, -0.2, 0.2, 0.14, -0.2, 0, 0.14, 0.2],
			indices: [0, 1, 2],
			normals: [],
		},
	]);
	expect(hit(new Vector3(0, 0.04, 0), new Vector3(0, 0.2, 0))).toBeCloseTo(0.5);
	expect(hit(new Vector3(0, 0.24, 0), new Vector3(0, -0.2, 0))).toBeCloseTo(
		0.5,
	);
	expect(hit(new Vector3(-0.5, 0.04, 0), new Vector3(0.4, 0.2, 0))).toBe(1);
	expect(hit(new Vector3(0, 0.04, 0), new Vector3(0.1, 0.05, 0))).toBe(1);
});

import { liveView } from "./view";
import type { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
test("a rapid body yaw does not throw the following camera across the road", () => {
	const camera = { position: new Vector3(), setTarget() {} };
	const canvas = {
		clientWidth: 1440,
		clientHeight: 900,
		addEventListener() {},
	};
	const lens = liveView(
		camera as unknown as FreeCamera,
		[],
		canvas as unknown as HTMLCanvasElement,
		() => false,
	);
	const p = new Float32Array(21);
	p[6] = 1;
	p[1] = 0.024;
	p[16] = 1.9;
	lens.apply(p, 0, 1 / 60, true);
	expect(camera.position.z).toBeGreaterThan(0.5);
	p[2] = -0.03;
	p[4] = -Math.sin(Math.PI / 8);
	p[6] = Math.cos(Math.PI / 8);
	lens.apply(p, 0, 1 / 60, true);
	expect(Math.abs(camera.position.x)).toBeLessThan(0.05);
});
