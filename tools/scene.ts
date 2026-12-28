import { mkdir } from "node:fs/promises";
import { car } from "../art/car";
import type { Mesh } from "../art/types";
import { world } from "../art/world";

const meshes: Mesh[] = [...world(), ...car()];
const expected = new Set([
	"world",
	"body",
	"fl",
	"fr",
	"rl",
	"rr",
	"sfl",
	"sfr",
	"srl",
	"srr",
]);
let triangles = 0;
const groups = new Set<string>();
for (const m of meshes) {
	const { positions: p, normals: n, indices: i } = m;
	if (
		!expected.has(m.group) ||
		!/^#[0-9a-f]{6}$/i.test(m.color) ||
		![m.roughness, m.metallic].every((v) => v >= 0 && v <= 1) ||
		!p.length ||
		p.length % 3 ||
		n.length !== p.length ||
		i.length % 3 ||
		!i.length ||
		!p.every(Number.isFinite) ||
		!n.every(Number.isFinite) ||
		!i.every((k) => Number.isInteger(k) && k >= 0 && k < p.length / 3)
	)
		throw new Error(`Bad mesh ${m.group} ${m.color}`);
	for (let k = 0; k < n.length; k += 3)
		if (Math.abs(Math.hypot(n[k], n[k + 1], n[k + 2]) - 1) > 0.001)
			throw new Error(`Bad normal ${m.group}`);
	groups.add(m.group);
	triangles += i.length / 3;
	// Keep the same, sub-micron precision in both importers.
	m.positions = p.map((v) => Math.round(v * 1e7) / 1e7);
	m.normals = n.map((v) => Math.round(v * 1e6) / 1e6);
}
if (groups.size !== expected.size)
	throw new Error(
		"Missing group: " +
			[...expected].filter((group) => !groups.has(group)).join(", "),
	);
await mkdir("assets", { recursive: true });
const bytes = await Bun.write("assets/scene.json", JSON.stringify(meshes));
process.stdout.write(
	`${JSON.stringify({
		meshes: meshes.length,
		groups: groups.size,
		triangles,
		bytes,
	})}\n`,
);
