import { Engine } from "@babylonjs/core/Engines/engine";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { Scene } from "@babylonjs/core/scene";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { MATS, isHardware } from "../art/car-palette";
import { linkage } from "../art/car-motion";
import { windowLight, workshopPaint } from "./paint";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh as Geometry } from "../art/types";

export async function renderer(canvas: HTMLCanvasElement, backend: string) {
	if (backend !== "gl" && (await WebGPUEngine.IsSupportedAsync)) {
		const gpu = new WebGPUEngine(canvas, {
			antialias: true,
			powerPreference: "high-performance",
			enableAllFeatures: false,
		});
		try {
			await gpu.initAsync();
			return gpu;
		} catch (error) {
			gpu.dispose();
			if (backend === "gpu") throw error;
			const fresh = canvas.cloneNode() as HTMLCanvasElement;
			canvas.replaceWith(fresh);
			canvas = fresh;
		}
	}
	if (backend === "gpu") throw new Error("No WebGPU adapter");
	const gl = new Engine(canvas, true, {
		audioEngine: false,
		powerPreference: "high-performance",
	});
	if (gl.webGLVersion < 2)
		throw new Error("This proof needs WebGL 2 or WebGPU.");
	return gl;
}

// Contact attenuation is smaller than the shadow map texels. Drape one shared
// vertex-alpha mesh over the driving surfaces and fade it as the truck lifts off.
function roadY(x: number, z: number) {
	if (x >= -0.182 && x <= -0.006 && z >= 0.044 && z <= 0.18)
		return (0.18 - z) * (0.032 / 0.136);
	if (x >= -0.405 && x <= -0.215 && z >= 0.06 && z <= 0.18)
		return (0.18 - z) * (0.026 / 0.12);
	if (x >= 0.205 && x <= 0.415 && z >= 0.195 && z <= 0.305) {
		const dz = z - 0.21;
		return (
			0.002 *
			Math.max(0, 1 - Math.abs(dz - Math.round(dz / 0.04) * 0.04) / 0.015)
		);
	}
	return 0;
}

function contactShadows(scene: Scene, roadY: (x: number, z: number) => number) {
	const mesh = new Mesh("contact", scene);
	const mat = new StandardMaterial("occlusion", scene);
	mat.disableLighting = true;
	mat.emissiveColor.set(0.012, 0.008, 0.006);
	mat.backFaceCulling = false;
	mesh.material = mat;
	mesh.hasVertexAlpha = true;
	mesh.isPickable = false;
	mesh.alwaysSelectAsActiveMesh = true;
	const n = 10,
		count = (n + 1) ** 2,
		patches = 5;
	const positions = new Float32Array(3 * count * patches);
	const colors = new Float32Array(4 * count * patches).fill(1);
	const indices: number[] = [];
	const falloff = new Float32Array(count);
	for (let j = 0; j <= n; j++) {
		for (let i = 0; i <= n; i++) {
			const k = j * (n + 1) + i;
			falloff[k] =
				Math.max(0, 1 - ((2 * i) / n - 1) ** 2 - ((2 * j) / n - 1) ** 2) ** 2;
			if (i === n || j === n) continue;
			for (let patch = 0; patch < patches; patch++) {
				const a = k + patch * count;
				indices.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
			}
		}
	}
	mesh.setVerticesData(VertexBuffer.PositionKind, positions, true);
	mesh.setVerticesData(VertexBuffer.ColorKind, colors, true);
	mesh.setIndices(indices);
	const center = new Vector3();
	function project(
		patch: number,
		hub: Vector3,
		pos: Vector3,
		q: Quaternion,
		steer: number,
	) {
		const body = patch === 4;
		hub.rotateByQuaternionToRef(q, center).addInPlace(pos);
		const gap = center.y - roadY(center.x, center.z) - (body ? 0.024 : 0.014);
		const alpha =
			(body ? 0.32 : 0.72) *
			Math.max(0, 1 - Math.max(0, gap) / (body ? 0.038 : 0.009));
		const c = Math.cos(steer),
			s = Math.sin(steer);
		for (let j = 0; j <= n; j++) {
			const v = ((j * 2) / n - 1) * (body ? 0.091 : 0.013);
			for (let i = 0; i <= n; i++) {
				const u = ((i * 2) / n - 1) * (body ? 0.056 : 0.015);
				const x = center.x + c * u + s * v,
					z = center.z - s * u + c * v;
				const k = j * (n + 1) + i,
					id = patch * count + k;
				positions[id * 3] = x;
				positions[id * 3 + 1] = roadY(x, z) + 0.00042;
				positions[id * 3 + 2] = z;
				colors[id * 4 + 3] = falloff[k] * alpha;
			}
		}
		if (body) {
			mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
			mesh.updateVerticesData(VertexBuffer.ColorKind, colors);
		}
	}
	return project;
}

export function prepare(
	engine: Engine | WebGPUEngine,
	geometry: Geometry[],
	outer: Geometry[] = [],
	height: (x: number, z: number) => number = roadY,
) {
	const scene = new Scene(engine);
	scene.useRightHandedSystem = true;
	scene.clearColor = new Color4(0.81, 0.8, 0.74, 1);
	const camera = new FreeCamera("camera", new Vector3(0, 0.2, 0.9), scene);
	camera.minZ = 0.005;
	camera.maxZ = 20;
	camera.fov = (50 * Math.PI) / 180;
	camera.inputs.clear();
	const sun = new DirectionalLight(
		"window",
		new Vector3(0.6, -1, -0.45).normalize(),
		scene,
	);
	sun.position.set(-1.8, 3, 1.35);
	sun.diffuse = new Color3(1, 0.858, 0.67);
	sun.intensity = 3.05;
	sun.shadowMinZ = 0.3;
	sun.shadowMaxZ = 6;
	sun.shadowFrustumSize = 2.75;
	const fill = new HemisphericLight("ceiling", Vector3.Up(), scene);
	fill.diffuse = new Color3(0.83, 0.91, 1);
	fill.groundColor = new Color3(0.57, 0.42, 0.31);
	fill.intensity = 0.65;
	const rim = new DirectionalLight(
		"skylight",
		new Vector3(-0.62, -0.44, 1).normalize(),
		scene,
	);
	rim.diffuse = new Color3(0.72, 0.85, 1);
	rim.specular = new Color3(0.69, 0.81, 1);
	rim.intensity = 0.63;
	const shadows = new ShadowGenerator(2048, sun);
	shadows.usePercentageCloserFiltering = true;
	shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
	shadows.bias = 0.000052;
	shadows.normalBias = 0.00038;
	shadows.setDarkness(0.1);
	scene.environmentTexture = windowLight(scene);
	scene.environmentIntensity = 0.91;
	const { material, controls } = workshopPaint(scene);
	let outside = false;
	const project = contactShadows(scene, (x, z) =>
		outside ? height(x, z) : roadY(x, z),
	);
	const chassis = new TransformNode("body", scene);
	chassis.rotationQuaternion = Quaternion.Identity();
	const wheelIDs = ["fl", "fr", "rl", "rr"];
	const groups = new Map<string, TransformNode>([["body", chassis]]);
	function node(id: string, i: number) {
		const t = new TransformNode(id, scene);
		groups.set(id, t);
		t.parent = chassis;
		t.position.set(i % 2 ? 0.035 : -0.035, -0.01, i < 2 ? -0.0525 : 0.0525);
		return t;
	}
	const axles = wheelIDs.map((id, i) => ({
		wheel: node(id, i),
		spring: node(`s${id}`, i),
		parts: new Map<string, Mesh>(),
	}));
	const panels: Mesh[] = [];
	const worlds = [
		new TransformNode("Inner pier", scene),
		new TransformNode("Outer harbor", scene),
	];
	worlds[1].setEnabled(false);
	const distant = new Set(outer);
	const groupsToDraw = [...geometry, ...outer];
	for (const g of groupsToDraw) {
		const mesh = new Mesh(g.group, scene);
		// The common mesh format is outward CCW, including in right-handed scenes.
		mesh.sideOrientation = PBRMaterial.CounterClockWiseSideOrientation;
		const data = new VertexData();
		data.positions = g.positions;
		data.normals = g.normals;
		data.indices = g.indices;
		mesh.material = material(g, data);
		if (g.group === "body" && !isHardware(g.color)) panels.push(mesh);
		data.applyToMesh(mesh);
		mesh.parent =
			g.group === "world"
				? worlds[Number(distant.has(g))]
				: (groups.get(g.group) ?? null);
		if (g.group.startsWith("s")) {
			const axle = axles[wheelIDs.indexOf(g.group.slice(1))];
			axle.parts.set(g.color, mesh);
		}
		mesh.receiveShadows = true;
		if (g.group !== "body" || g.color !== MATS.glass.color)
			shadows.addShadowCaster(mesh, false);
		mesh.isPickable = false;
		if (g.group === "world") mesh.freezeWorldMatrix();
	}
	controls(0, 1, 1, 1, 0, 1);
	scene.skipPointerMovePicking = true;
	const forward = new Vector3();
	const eye = new Vector3(),
		target = new Vector3();
	function position(p: Float32Array, view: number, broad = false) {
		if (broad !== outside) {
			outside = broad;
			worlds[0].setEnabled(!outside);
			worlds[1].setEnabled(outside);
			sun.shadowFrustumSize = outside ? 14.5 : 2.75;
			sun.shadowMaxZ = outside ? 21 : 6;
			// The large table has a 7 mm shadow texel. A tiny inner-harbor
			// bias leaves a moving diagonal comb across the asphalt.
			shadows.normalBias = outside ? 0.0038 : 0.00038;
			shadows.bias = outside ? 0.00014 : 0.000052;
			sun.position.set(-1.8, 3, 1.35).scaleInPlace(outside ? 2.7 : 1);
		}
		const q = chassis.rotationQuaternion;
		if (!q) throw new Error("Missing chassis rotation");
		chassis.position.set(p[0], p[1], p[2]);
		q.set(p[3], p[4], p[5], p[6]);
		for (let i = 0; i < 4; i++) {
			const { wheel, spring, parts } = axles[i];
			wheel.position.y = spring.position.y = p[7 + i];
			for (const [color, mesh] of parts) {
				const pose = linkage(color, i % 2 ? 1 : -1, wheel.position.y);
				mesh.position.y = pose.y;
				mesh.scaling.set(pose.scaleX, pose.scaleY, 1);
				mesh.rotation.z = pose.roll;
			}
			const side = i === 0 ? -1 : 1;
			const turn = Math.atan2(
				Math.sin(p[15]),
				Math.cos(p[15]) - (side * Math.sin(p[15])) / 3,
			);
			wheel.rotation.set(-p[11 + i], i < 2 ? -turn : 0, 0);
		}
		forward
			.set(-2 * (q.x * q.z + q.w * q.y), 0, 2 * (q.x * q.x + q.y * q.y) - 1)
			.normalize();
		const pos = chassis.position;
		const yaw = Math.atan2(-forward.x, -forward.z);
		for (let i = 0; i < 4; i++) {
			const { wheel } = axles[i];
			project(i, wheel.position, pos, q, yaw + wheel.rotation.y);
		}
		project(4, Vector3.ZeroReadOnly, pos, q, yaw);
		if (view === 3) {
			eye.set(-0.21, 0.185, -0.118);
			target.set(-0.094, 0.032, 0.128);
		} else if (view === 4) {
			eye.set(-0.09, 0.26, 0.195);
			target.set(-0.094, 0.018, 0.113);
		} else if (view === 2) {
			if (outside) eye.set(1.95, 8.1, 4.2);
			else eye.set(1.1, 1.45, 1.48);
			target.set(0, 0, 0);
		} else if (view === 1) {
			eye.set(pos.x + 0.16, pos.y + 0.085, pos.z - 0.19);
			target.copyFrom(pos);
		} else {
			forward.scaleToRef(-0.36, eye);
			eye.addInPlace(pos);
			eye.y += 0.17;
			forward.scaleToRef(0.16, target);
			target.addInPlace(pos);
			target.y += 0.018;
		}
		camera.position.copyFrom(eye);
		camera.setTarget(target);
	}
	return {
		scene,
		position,
		controls,
		shell(show: boolean) {
			for (const mesh of panels) mesh.setEnabled(show);
		},
	};
}
