import { Engine } from "@babylonjs/core/Engines/engine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import "@babylonjs/core/Materials/Textures/baseTexture.polynomial";
import { CubeMapToSphericalPolynomialTools } from "@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import { MATS } from "../art/car-palette";
import type { Mesh } from "../art/types";
import { p } from "../art/world-geometry";

// Ray-project the three banks of workshop windows onto a single seamless cube.
// Values are linear light. The floor is dark to ground reflections on the chrome.
function workshop(x: number, y: number, z: number): number[] {
	const wallX = 2.23 / Math.abs(x);
	const wallZ = 2.66 / Math.abs(z);
	const roof = 1.55 / y;
	const wall = Math.min(wallX, wallZ);
	if (y < 0) {
		const bounce = Math.max(0, 1 + 3 * y);
		return [10 + bounce * 20, 11 + bounce * 10, 12 + bounce * 4];
	}
	if (roof < wall) {
		const u = x * roof,
			v = z * roof;
		if (Math.abs(Math.sin(4.8 * u)) < 0.15) return [28, 17, 10];
		if (Math.abs(u) < 0.92 && Math.abs(Math.abs(v) - 0.69) < 0.16)
			return [255, 240, 207];
		return [73, 66, 56];
	}
	const h = wall * y;
	const west = wallX < wallZ;
	const center = west ? 0.168 : z < 0 ? -1.224 : -0.777;
	const span = west ? 2.68 : 1.58;
	const u = ((west ? z : x) * wall - center) / span + 0.5;
	const v = (h - 0.046) / 1.3;
	if ((!west || x < 0) && u > 0 && u < 1 && v > 0 && v < 1) {
		const bar = (t: number) => Math.abs(t - Math.round(t)) < 0.052;
		if (bar(u * (west ? 8 : 5)) || bar(v * 4)) return [22, 14, 8];
		if (v < 0.15 + 0.036 * Math.sin(22 * u)) return [69, 95, 79];
		return [249 - 53 * v, 247 - 14 * v, 223 + 32 * v];
	}
	if (h < 0.085 || h > 1.4) return [47, 24, 11];
	if (u > 1.1 || (west && x > 0)) {
		if (Math.abs(Math.sin(h * 10)) < 0.17) return [44, 23, 12];
		return Math.sin(u * 65) > 0 ? [17, 27, 24] : [34, 18, 12];
	}
	return [62, 46, 31];
}

export function windowLight(scene: Scene) {
	const size = 128;
	const faces = Array.from({ length: 6 }, (_, face) => {
		const bytes = new Uint8Array(size * size * 4);
		for (let j = 0; j < size; j++) {
			const v = (2 * j + 1) / size - 1;
			for (let i = 0; i < size; i++) {
				const u = (2 * i + 1) / size - 1;
				const sign = face % 2 ? -1 : 1;
				const rgb =
					face < 2
						? workshop(sign, -v, -sign * u)
						: face < 4
							? workshop(u, sign, sign * v)
							: workshop(sign * u, -v, sign);
				const k = 4 * (j * size + i);
				bytes.set(rgb, k);
				bytes[k + 3] = 255;
			}
		}
		return bytes;
	});
	const format = Engine.TEXTUREFORMAT_RGBA,
		type = Engine.TEXTURETYPE_UNSIGNED_BYTE;
	const env = new RawCubeTexture(scene, faces, size, format, type, true, false);
	env.gammaSpace = false;
	env.lodGenerationScale = 0.87;
	// Integrate the same pixels on the CPU so neither backend needs a readback.
	const [right, left, up, down, front, back] = faces;
	env.sphericalPolynomial =
		CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial(
			{
				right,
				left,
				up,
				down,
				front,
				back,
				size,
				format,
				type,
				gammaSpace: false,
			},
			16,
		);
	return env;
}

type Finish = "flock" | "timber" | "asphalt" | "flake" | "resin";
const timber = new Set(
	[p.maple, p.oak, p.cedar, p.cherry, p.birch, p.umber].map((m) => m[0]),
);
const water = new Set([p.sea[0], p.shoal[0], p.wave[0]]);
function finish(g: Mesh): Finish | undefined {
	if (g.group === "world") {
		if (timber.has(g.color)) return "timber";
		if (g.color === p.olive[0]) return "flock";
		if (water.has(g.color)) return "resin";
		if (g.color === p.road[0] || g.color === p.tar[0]) return "asphalt";
	}
	if (g.group === "body" && g.color === MATS.paint.color) return "flake";
}

// Periodic, mipmapped surface detail. No image loads or per-frame canvas work.
function grain(scene: Scene, kind: Finish) {
	const size = 128;
	const pixels = new Uint8Array(size * size * 4);
	let seed = 2718;
	for (let j = 0; j < size; ++j) {
		for (let i = 0; i < size; ++i) {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
			const noise = seed / 4294967296;
			const x = (i * 2 * Math.PI) / size,
				y = (j * 2 * Math.PI) / size;
			const wave = Math.sin(
				y * 11 + 1.5 * Math.sin(x + y * 2) + 0.6 * Math.cos(3 * x),
			);
			const k = 4 * (j * size + i);
			let value: number;
			if (kind === "timber")
				value = 220 + 13 * wave + 8 * Math.cos(37 * y + 3 * wave) + 14 * noise;
			else if (kind === "asphalt")
				value =
					177 + 75 * noise + 6 * Math.sin(x + 3 * y + Math.cos(5 * x - y));
			else if (kind === "flock")
				value =
					179 +
					50 * noise +
					15 * Math.sin(x + 2 * Math.cos(2 * y)) +
					10 * Math.cos(4 * y + wave);
			else if (kind === "resin") value = 229 + 16 * wave + 8 * noise;
			else value = 235 + 20 * noise;
			pixels[k] = pixels[k + 1] = pixels[k + 2] = value;
			pixels[k + 3] = 255;
		}
	}
	const tex = RawTexture.CreateRGBATexture(
		pixels,
		size,
		size,
		scene,
		true,
		false,
	);
	tex.gammaSpace = false;
	tex.wrapU = tex.wrapV = RawTexture.WRAP_ADDRESSMODE;
	return tex;
}

function mapGrain(g: Mesh, data: VertexData, kind: Finish) {
	const scale =
		kind === "flake"
			? 0.026
			: kind === "asphalt"
				? 0.16
				: kind === "flock"
					? 0.57
					: 0.24;
	const uv = new Float32Array((g.positions.length / 3) * 2);
	for (let k = 0, t = 0; k < g.positions.length; k += 3) {
		const x = g.positions[k],
			y = g.positions[k + 1],
			z = g.positions[k + 2];
		uv[t++] = (Math.abs(g.normals[k]) > 0.7 ? z : x) / scale;
		uv[t++] = (Math.abs(g.normals[k + 1]) > 0.7 ? z : y) / scale;
	}
	data.uvs = uv;
}

export function workshopPaint(scene: Scene) {
	const materials = new Map<string, PBRMaterial>();
	const textures = new Map<Finish, RawTexture>();
	const tunable = new Map<string, PBRMaterial>();
	function material(g: Mesh, data: VertexData) {
		const surface = finish(g);
		if (surface) mapGrain(g, data, surface);
		const world = g.group === "world";
		const key = [
			world
				? "world"
				: g.group === "body"
					? "body"
					: g.group.startsWith("s")
						? "suspension"
						: "wheel",
			g.color,
			g.roughness,
			g.metallic,
		].join("-");
		const cached = materials.get(key);
		if (cached) return cached;
		const m = new PBRMaterial(key, scene);
		materials.set(key, m);
		m.albedoColor = Color3.FromHexString(g.color).toLinearSpace();
		m.roughness = g.roughness;
		m.metallic = g.metallic;
		if (surface) {
			let texture = textures.get(surface);
			if (!texture) {
				texture = grain(scene, surface);
				textures.set(surface, texture);
			}
			m.albedoTexture = texture;
			m.albedoColor.scaleInPlace(surface === "flake" ? 1.04 : 1.12);
		}
		if (world) {
			if (g.color === p.sky[0]) m.emissiveColor.set(0.42, 0.61, 0.76);
			if (g.color === p.glow[0]) m.emissiveColor.set(1.3, 0.74, 0.26);
			if (surface === "resin") {
				m.clearCoat.isEnabled = true;
				m.clearCoat.roughness = 0.23;
				m.clearCoat.intensity = 0.46;
			}
			return m;
		}
		if (
			g.color === MATS.red.color ||
			(g.group !== "body" &&
				!(g.group.startsWith("s") && g.color === MATS.chrome.color))
		) {
			tunable.set(g.color, m);
		}
		switch (g.color) {
			case MATS.paint.color:
			case MATS.stripe.color:
			case MATS.piping.color:
			case MATS.wheel.color:
				m.clearCoat.isEnabled = true;
				m.clearCoat.roughness = 0.105;
				m.clearCoat.intensity = 0.95;
				m.environmentIntensity = 1.28;
				break;
			case MATS.glass.color:
				m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
				m.alpha = 0.33;
				m.albedoColor.set(0.016, 0.052, 0.071);
				m.useRadianceOverAlpha = m.useSpecularOverAlpha = true;
				m.environmentIntensity = 2.1;
				break;
			case MATS.mirror.color:
			case MATS.chrome.color:
				m.environmentIntensity = 1.55;
				break;
			case MATS.lamp.color:
				m.emissiveColor.set(0.95, 0.76, 0.48);
				break;
			case MATS.amber.color:
				m.emissiveColor.set(0.27, 0.06, 0.003);
				break;
			case MATS.liner.color:
				m.environmentIntensity = 0.53;
				break;
		}
		return m;
	}

	function controls(
		brake: number,
		tires: number,
		springs: number,
		damping: number,
		rideMm: number,
		gearing: number,
	) {
		tunable
			.get(MATS.red.color)
			?.emissiveColor.set(
				0.085 + brake * 1.75,
				0.004 + brake * 0.046,
				0.003 + brake * 0.014,
			);
		// Compound stripes, spring wires, damper barrels, preload collars and hub nuts.
		const t = (tires - 0.75) * 2,
			s = (springs - 0.75) * 2;
		const d = (damping - 0.75) * 2,
			r = (rideMm + 2) / 4,
			g = (gearing - 0.75) * 2;
		tunable
			.get(MATS.sidewall.color)
			?.albedoColor.set(0.12 + 0.87 * t, 0.52 + 0.25 * t, 0.71 - 0.68 * t);
		tunable
			.get(MATS.coil.color)
			?.albedoColor.set(
				0.98 - 0.35 * s,
				0.49 * (1 - s) ** 4,
				0.003 + 0.22 * s ** 4,
			);
		tunable
			.get(MATS.alloy.color)
			?.albedoColor.set(0.18 + 0.79 * d, 0.45, 0.82 - 0.75 * d);
		tunable
			.get(MATS.satin.color)
			?.albedoColor.set(0.08 + 0.88 * r, 0.14 + 0.4 * r, 0.51 - 0.45 * r);
		tunable
			.get(MATS.chrome.color)
			?.albedoColor.set(0.5 + 0.49 * g, 0.71, 0.94 - 0.84 * g);
	}
	return { material, controls };
}
