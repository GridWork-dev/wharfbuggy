import { expect, test } from "bun:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { prepare } from "../web/render";
import { car } from "./car";
import { MATS } from "./car-palette";
import { linkage } from "./car-motion";
import { world } from "./world";

test("closed Wharfbuggy meshes clear the wheel sweep and pass visibility probes", async () => {
	const proc = Bun.spawn(
		[process.execPath, `${import.meta.dir}/car-check.ts`],
		{
			stdout: "pipe",
			stderr: "inherit",
		},
	);
	const report = await new Response(proc.stdout).text();
	expect(await proc.exited, report).toBe(0);
	expect(report).toContain("body vs tire sweep (vertex samples): clear");
	expect(report).toContain("spring hardware vs steered tire: clear");
});

test("both pivots stay seated and the coil spans the collars across all ride heights", () => {
	for (const side of [-1, 1]) {
		for (const y of [-0.015, -0.013, -0.01, -0.005, -0.001, 0.001]) {
			const shaft = linkage(MATS.chassis.color, side, y);
			const height = (x: number) =>
				y + shaft.y - side * x * shaft.scaleX * Math.sin(shaft.roll);
			expect(height(0.035)).toBeCloseTo(-0.01, 8);
			expect(height(0.014)).toBeCloseTo(y, 8);
			const coil = linkage(MATS.coil.color, side, y);
			expect(coil.y + 0.003 * coil.scaleY).toBeCloseTo(0.003, 8);
			expect(y + coil.y + 0.021 * coil.scaleY).toBeCloseTo(0.011, 8);
			expect(coil.scaleY).toBeGreaterThan(0);
		}
	}
});

test("offline scene keeps camera framing, fades contact in flight and responds to each control", () => {
	const engine = new NullEngine();
	// NullEngine implements 2D raw uploads only. Keep one CPU face for the
	// texture handle. The renderer integrates irradiance from all six faces.
	engine.createRawCubeTexture = (
		faces,
		size,
		format,
		type,
		mip,
		invert,
		mode,
	) => {
		expect(faces?.length).toBe(6);
		return engine.createRawTexture(
			faces?.[0] ?? null,
			size,
			size,
			format,
			mip,
			invert,
			mode,
			null,
			type,
		);
	};
	try {
		const { scene, controls, position } = prepare(engine, [
			...world(),
			...car(),
		]);
		const pose = new Float32Array([
			0, 0.024, 0, 0, 0, 0, 1, -0.01, -0.01, -0.01, -0.01, 0, 0, 0, 0, 0,
		]);
		for (const [view, x, y, z] of [
			[0, 0, 0.194, 0.36],
			[1, 0.16, 0.109, -0.19],
			[2, 1.1, 1.45, 1.48],
		]) {
			position(pose, view);
			const camera = scene.activeCamera;
			expect(camera?.position.x).toBeCloseTo(x, 6);
			expect(camera?.position.y).toBeCloseTo(y, 6);
			expect(camera?.position.z).toBeCloseTo(z, 6);
		}
		const contact = scene.getMeshByName("contact");
		const maxShadow = () =>
			Math.max(
				...Array.from(contact?.getVerticesData("color") ?? []).filter(
					(_, i) => i % 4 === 3,
				),
			);
		expect(maxShadow()).toBeGreaterThan(0.5);
		pose[1] = 0.15;
		position(pose, 0);
		expect(maxShadow()).toBe(0);
		function finish(color: string) {
			const m = scene.materials.find((m) => m.name.includes(color));
			if (!(m instanceof PBRMaterial))
				throw new Error(`Missing finish ${color}`);
			return m;
		}
		expect(finish(MATS.glass.color).alpha).toBeLessThan(0.5);
		expect(finish(MATS.paint.color).clearCoat.isEnabled).toBeTrue();
		const red = finish(MATS.red.color);
		const idle = red.emissiveColor.r;
		controls(1, 1, 1, 1, 0, 1);
		expect(red.emissiveColor.r).toBeGreaterThan(idle + 1);
		const trim = [
			MATS.sidewall,
			MATS.coil,
			MATS.alloy,
			MATS.satin,
			MATS.chrome,
		];
		for (const [i, mat] of trim.entries()) {
			const material = scene.materials.find(
				(m) =>
					(m.name.startsWith("wheel-") || m.name.startsWith("suspension-")) &&
					m.name.includes(mat.color),
			);
			if (!(material instanceof PBRMaterial))
				throw new Error(`Missing part ${mat.color}`);
			const before = material.albedoColor.clone();
			const args: [number, number, number, number, number, number] = [
				0, 1, 1, 1, 0, 1,
			];
			args[i + 1] = i === 3 ? 2 : 1.25;
			controls(...args);
			expect(material.albedoColor.equals(before)).toBeFalse();
			controls(0, 1, 1, 1, 0, 1);
			expect(material.albedoColor.equals(before)).toBeTrue();
		}
	} finally {
		engine.dispose();
	}
});
