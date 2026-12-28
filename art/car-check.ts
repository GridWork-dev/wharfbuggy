import { linkage } from "./car-motion";
import { MATS, hardware } from "./car-palette";
// Geometry checks for art/car.ts. Run: bun art/car-check.ts  (exit 1 on any failure)

import type { Mesh } from "./types";
import { car } from "./car";

const proc = (globalThis as unknown as { process: { argv: string[]; exit(code: number): never } }).process;
const failures: string[] = [];
const fail = (msg: string): void => {
  failures.push(msg);
};

const meshes: Mesh[] = car();

const GROUPS = ["body", "fl", "fr", "rl", "rr", "sfl", "sfr", "srl", "srr"] as const;
const WHEELS = { fl: [-0.035, -0.0525], fr: [0.035, -0.0525], rl: [-0.035, 0.0525], rr: [0.035, 0.0525] } as const;
const SPRING_OF = { sfl: "fl", sfr: "fr", srl: "rl", srr: "rr" } as const;
const KEYS = ["group", "color", "roughness", "metallic", "positions", "normals", "indices"];

// ---------------------------------------------------------------- schema and batching

const seen = new Set<string>();
const triByGroup = new Map<string, number>();
let tris = 0;
for (const m of meshes) {
  const keys = Object.keys(m).sort();
  if (keys.join() !== [...KEYS].sort().join()) fail(`${m.group}: unexpected keys ${keys.join()}`);
  if (!(GROUPS as readonly string[]).includes(m.group)) fail(`unknown group ${m.group}`);
  if (!/^#[0-9a-f]{6}$/.test(m.color)) fail(`${m.group}: bad color ${m.color}`);
  if (!(m.roughness >= 0 && m.roughness <= 1 && m.metallic >= 0 && m.metallic <= 1)) fail(`${m.group}: bad scalar`);
  const key = `${m.group}|${m.color}|${m.roughness}|${m.metallic}`;
  if (seen.has(key)) fail(`duplicate batch ${key}`);
  seen.add(key);
  if (m.positions.length % 3 || m.positions.length !== m.normals.length || m.indices.length % 3) fail(`${m.group} ${m.color}: array lengths`);
  const vc = m.positions.length / 3;
  for (const i of m.indices) if (!Number.isInteger(i) || i < 0 || i >= vc) fail(`${m.group} ${m.color}: index ${i} out of range`);
  for (const v of m.positions) if (!Number.isFinite(v)) fail(`${m.group}: non-finite position`);
  for (let k = 0; k < vc; k++) {
    const l = Math.hypot(m.normals[3 * k], m.normals[3 * k + 1], m.normals[3 * k + 2]);
    if (Math.abs(l - 1) > 1e-3) {
      fail(`${m.group} ${m.color}: normal length ${l}`);
      break;
    }
  }
  const t = m.indices.length / 3;
  tris += t;
  triByGroup.set(m.group, (triByGroup.get(m.group) ?? 0) + t);
}
for (const g of GROUPS) if (!triByGroup.has(g)) fail(`missing group ${g}`);
if (tris > 40000) fail(`triangle budget: ${tris} > 40000`);

// ---------------------------------------------------------------- orientation and closure

interface Pt {
  x: number;
  y: number;
  z: number;
}
const P = (m: Mesh, k: number): Pt => ({ x: m.positions[3 * k], y: m.positions[3 * k + 1], z: m.positions[3 * k + 2] });

let badWinding = 0;
let openEdges = 0;
let negVolume = 0;
const volumes: string[] = [];
for (const m of meshes) {
  // weld coincident positions (tolerance 3e-7 m) for the closure test
  const cell = 1e-6;
  const grid = new Map<string, number[]>();
  const weld: number[] = [];
  const vc = m.positions.length / 3;
  for (let k = 0; k < vc; k++) {
    const p = P(m, k);
    const cx = Math.floor(p.x / cell);
    const cy = Math.floor(p.y / cell);
    const cz = Math.floor(p.z / cell);
    let id = -1;
    for (let dx = -1; dx <= 1 && id < 0; dx++)
      for (let dy = -1; dy <= 1 && id < 0; dy++)
        for (let dz = -1; dz <= 1 && id < 0; dz++) {
          const list = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!list) continue;
          for (const j of list) {
            const q = P(m, j);
            if (Math.abs(q.x - p.x) < 3e-7 && Math.abs(q.y - p.y) < 3e-7 && Math.abs(q.z - p.z) < 3e-7) {
              id = weld[j];
              break;
            }
          }
        }
    weld.push(id < 0 ? k : id);
    const key = `${cx},${cy},${cz}`;
    const list = grid.get(key);
    if (list) list.push(k);
    else grid.set(key, [k]);
  }
  const edges = new Map<string, number>();
  let vol = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const ia = m.indices[t];
    const ib = m.indices[t + 1];
    const ic = m.indices[t + 2];
    const a = P(m, ia);
    const b = P(m, ib);
    const c = P(m, ic);
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    const nx = m.normals[3 * ia] + m.normals[3 * ib] + m.normals[3 * ic];
    const ny = m.normals[3 * ia + 1] + m.normals[3 * ib + 1] + m.normals[3 * ic + 1];
    const nz = m.normals[3 * ia + 2] + m.normals[3 * ib + 2] + m.normals[3 * ic + 2];
    if (gx * nx + gy * ny + gz * nz <= 0) badWinding++;
    vol += (a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x)) / 6;
    const w = [weld[ia], weld[ib], weld[ic]];
    for (let e = 0; e < 3; e++) {
      const p = w[e];
      const q = w[(e + 1) % 3];
      if (p === q) continue;
      const fwd = `${p},${q}`;
      const rev = `${q},${p}`;
      const r = edges.get(rev) ?? 0;
      if (r > 0) edges.set(rev, r - 1);
      else edges.set(fwd, (edges.get(fwd) ?? 0) + 1);
    }
  }
  let open = 0;
  for (const v of edges.values()) open += v;
  openEdges += open;
  if (vol <= 0) negVolume++;
  volumes.push(`${m.group}/${m.color} vol=${(vol * 1e6).toFixed(3)}cm3 open=${open}`);
}
if (badWinding) fail(`${badWinding} triangles wound against their normals`);
if (openEdges) fail(`${openEdges} unmatched directed edges (not watertight)`);
if (negVolume) fail(`${negVolume} meshes with non-positive signed volume`);

// ---------------------------------------------------------------- extents

const ext = (g: string): { min: number[]; max: number[] } => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes)
    if (m.group === g)
      for (let k = 0; k < m.positions.length; k++) {
        const a = k % 3;
        min[a] = Math.min(min[a], m.positions[k]);
        max[a] = Math.max(max[a], m.positions[k]);
      }
  return { min, max };
};
const bodyExt = ext("body");
const fmt = (v: number[]): string => v.map((x) => (x * 1000).toFixed(2)).join(", ");
if (bodyExt.min[0] < -0.043 || bodyExt.max[0] > 0.043) fail(`body width exceeds 86 mm: x ${fmt(bodyExt.min)} .. ${fmt(bodyExt.max)}`);
if (bodyExt.min[2] < -0.0825 - 1e-9 || bodyExt.max[2] > 0.0825 + 1e-9) fail(`body length exceeds 165 mm`);
if (bodyExt.min[1] < -0.024 + 0.006) fail(`body ground clearance under 6 mm (min y ${bodyExt.min[1]})`);

let wheelR = 0;
let wheelX = 0;
let hubX = 0;
for (const m of meshes)
  if (m.group in WHEELS)
    for (let k = 0; k < m.positions.length; k += 3) {
      const rad = Math.hypot(m.positions[k + 1], m.positions[k + 2]);
      // The new hemispherical hub seat also fits within the 16 mm tire width.
      if (rad > 0.001) wheelX = Math.max(wheelX, Math.abs(m.positions[k]));
      else hubX = Math.max(hubX, Math.abs(m.positions[k]));
      wheelR = Math.max(wheelR, rad);
    }
if (wheelR > 0.014 + 1e-7) fail(`wheel radius ${wheelR} > 0.014`);
if (wheelX > 0.008 + 1e-7) fail(`wheel half width ${wheelX} > 0.008`);
if (hubX > 0.008 + 1e-7) fail(`hub reaches ${hubX}`);

for (const s of Object.keys(SPRING_OF)) {
  const e = ext(s);
  if (e.max[1] > 0.023 + 1e-7) fail(`${s} top ${e.max[1]} above 0.023 (would pass the chassis mount)`);
}

// mirrored pairs must be exact mirrors
const sig = (g: string, mirror: boolean): number => {
  let s = 0;
  for (const m of meshes) if (m.group === g) for (let k = 0; k < m.positions.length; k += 3) s += (mirror ? -1 : 1) * m.positions[k] * 7 + m.positions[k + 1] * 3 + m.positions[k + 2];
  return s;
};
for (const [l, r] of [
  ["fl", "fr"],
  ["rl", "rr"],
  ["sfl", "sfr"],
  ["srl", "srr"],
] as const) {
  if (Math.abs(sig(l, true) - sig(r, false)) > 1e-6) fail(`${l} is not the mirror of ${r}`);
}

// ---------------------------------------------------------------- clearances

const STEERS: number[] = [];
for (let d = -39; d <= 39; d += 3) STEERS.push((d * Math.PI) / 180);
const TRAVEL = [-0.015, -0.013, -0.01, -0.006, -0.003, -0.0015, -0.001, 0.001];
// Rim outer lip 6.8 mm, with an envelope around all sidewall, tread and trim vertices.
const halfWidthAt = (r: number): number => (r < 0.0092 ? 0.0068 : 0.0078);
const inTire = (x: number, y: number, z: number): boolean => {
  const r = Math.hypot(y, z);
  // The 8 mm spherical hub seats against the stationary spindle with 0.1 mm engagement.
  if (r < 0.0058) return Math.hypot(x, r) < 0.00789;
  return r < 0.014 && Math.abs(x) < halfWidthAt(r);
};

const body = meshes.filter((m) => m.group === "body");
const bodyHits: string[] = [];
for (const [w, [wx, wz]] of Object.entries(WHEELS)) {
  const steers = wz < 0 ? STEERS : [0];
  for (const wy of TRAVEL) {
    let hits = 0;
    for (const s of steers) {
      const c = Math.cos(s);
      const sn = Math.sin(s);
      for (const m of body)
        for (let k = 0; k < m.positions.length; k += 3) {
          const dx = m.positions[k] - wx;
          const dy = m.positions[k + 1] - wy;
          const dz = m.positions[k + 2] - wz;
          if (Math.abs(dz) > 0.02 || Math.abs(dx) > 0.02 || Math.abs(dy) > 0.02) continue;
          const lx = c * dx - sn * dz;
          const lz = sn * dx + c * dz;
          if (inTire(lx, dy, lz)) hits++;
        }
    }
    if (hits) bodyHits.push(`${w} y=${wy}: ${hits}`);
  }
}
if (bodyHits.length) fail(`body intersects tire sweep: ${bodyHits.join("; ")}`);

const springHits: string[] = [];
for (const [s, w] of Object.entries(SPRING_OF)) {
  const steers = WHEELS[w][1] < 0 ? STEERS : [0];
  for (const wy of TRAVEL) {
    const k = (0.013 - wy) / 0.023;
    let hits = 0;

    for (const st of steers) {
      const c = Math.cos(st);
      const sn = Math.sin(st);
      for (const m of meshes)
        if (m.group === s) {
          const pose = linkage(m.color, Math.sign(WHEELS[w][0]), wy);
          const cos = Math.cos(pose.roll), sin = Math.sin(pose.roll);
          for (let q = 0; q < m.positions.length; q += 3) {
            const x = m.positions[q];
            const y = m.positions[q + 1] * k;
            const z = m.positions[q + 2];
            const px = x * pose.scaleX;
            const py = m.positions[q + 1] * pose.scaleY;
            for (const [dx, dy] of [[x, y], [px * cos - py * sin, pose.y + px * sin + py * cos]]) {
              const lx = c * dx - sn * z;
              const lz = sn * dx + c * z;
              if (inTire(lx, dy, lz)) hits++;
            }
          }
        }
    }
    if (hits) springHits.push(`${s} y=${wy}: ${hits}`);
  }
}
if (springHits.length) fail(`hardware intersects tire sweep: ${springHits.join("; ")}`);

// ---------------------------------------------------------------- visibility probes (ray casts, no rendering)

const NAME: Record<string, string> = {};
for (const [n, mat] of Object.entries(MATS)) {NAME[mat.color] = n; if(hardware[mat.color])NAME[hardware[mat.color]]=n;}
interface Tri3 { a: number[]; b: number[]; c: number[]; name: string; group: string }
const scene: Tri3[] = [];
for (const m of meshes) {
  let off = [0, 0, 0];
  let ys = 1;
  if (m.group in WHEELS) {
    const [x, z] = WHEELS[m.group as keyof typeof WHEELS];
    off = [x, -0.01, z];
  } else if (m.group in SPRING_OF) {
    const [x, z] = WHEELS[SPRING_OF[m.group as keyof typeof SPRING_OF]];
    off = [x, -0.01, z];
    ys = (0.013 - -0.01) / 0.023;
  }
  const V = (k: number): number[] => [m.positions[3 * k] + off[0], m.positions[3 * k + 1] * ys + off[1], m.positions[3 * k + 2] + off[2]];
  for (let t = 0; t < m.indices.length; t += 3) scene.push({ a: V(m.indices[t]), b: V(m.indices[t + 1]), c: V(m.indices[t + 2]), name: NAME[m.color] ?? m.color, group: m.group });
}
const cast = (o: number[], d: number[]): { name: string; group: string; t: number; front: boolean } | undefined => {
  let best: { name: string; group: string; t: number; front: boolean } | undefined;
  for (const tr of scene) {
    const e1 = [tr.b[0] - tr.a[0], tr.b[1] - tr.a[1], tr.b[2] - tr.a[2]];
    const e2 = [tr.c[0] - tr.a[0], tr.c[1] - tr.a[1], tr.c[2] - tr.a[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-20) continue;
    const inv = 1 / det;
    const s = [o[0] - tr.a[0], o[1] - tr.a[1], o[2] - tr.a[2]];
    const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv;
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
    if (v < 0 || u + v > 1) continue;
    const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
    if (t > 1e-9 && (!best || t < best.t)) best = { name: tr.name, group: tr.group, t, front: det > 0 };
  }
  return best;
};
const CHASE = [0, 0.17, 0.36];
const toward = (t: number[]): number[] => [t[0] - CHASE[0], t[1] - CHASE[1], t[2] - CHASE[2]];
const PROBES: [string, number[], number[], string[]][] = [
  ["headlight lens", [0.0225, 0.016, -0.3], [0, 0, 1], ["lamp"]],
  ["indicator", [0.0292, 0.016, -0.3], [0, 0, 1], ["amber"]],
  ["grille panel", [0.012, 0.0176, -0.3], [0, 0, 1], ["trim"]],
  ["rally lamp", [0.0062, 0.015, -0.3], [0, 0, 1], ["lamp"]],
  ["bull bar", [0.0, 0.0095, -0.3], [0, 0, 1], ["trim"]],
  ["front bumper", [0.0, 0.002, -0.3], [0, 0, 1], ["trim"]],
  ["windscreen", [0, 0.045, -0.3], [0, 0, 1], ["glass"]],
  ["hood", [0, 0.3, -0.06], [0, -1, 0], ["paint"]],
  ["roof", [0, 0.3, 0.0], [0, -1, 0], ["paint"]],
  ["side window", [0.3, 0.045, 0.0], [-1, 0, 0], ["glass"]],
  ["A pillar", [0.3, 0.04, -0.0205], [-1, 0, 0], ["paint"]],
  ["door", [0.3, 0.015, -0.01], [-1, 0, 0], ["paint"]],
  ["door handle", [0.3, 0.0247, 0.0075], [-1, 0, 0], ["chrome"]],
  ["sill", [0.3, -0.001, 0.0], [-1, 0, 0], ["trim"]],
  ["front flare", [0.3, AYp(0.0233), -0.0525], [-1, 0, 0], ["trim"]],
  ["front hub cap", [0.3, -0.01, -0.0525], [-1, 0, 0], ["wheel"]],
  ["wheel dish", [0.3, -0.01 + 0.0045, -0.0525], [-1, 0, 0], ["wheel"]],
  ["lug nut", [0.3, -0.01 + 0.0027, -0.0525], [-1, 0, 0], ["chrome"]],
  ["front tread", [0.035, -0.01, -0.3], [0, 0, 1], ["rubber"]],
  ["front coil via arch", [0.3, 0.008, -0.0525 + 0.0022], [-1, 0, 0], ["coil", "trim"]],
  ["fuel filler", [-0.3, 0.0215, 0.0285], [1, 0, 0], ["chrome"]],
  ["bed floor", [0, 0.3, 0.05], [0, -1, 0], ["liner"]],
  ["wheel tub", [0.024, 0.3, 0.0525], [0, -1, 0], ["liner"]],
  ["bed rail", [0.032, 0.3, 0.05], [0, -1, 0], ["paint"]],
  ["tailgate", [0, 0.018, 0.3], [0, 0, -1], ["paint"]],
  ["tail lamp", [0.030, 0.022, 0.3], [0, 0, -1], ["red"]],
  ["tail amber", [0.030, 0.014, 0.3], [0, 0, -1], ["amber"]],
  ["reverse lamp", [0.030, 0.0108, 0.3], [0, 0, -1], ["lens"]],
  ["high stop lamp", [0, 0.056, 0.3], [0, 0, -1], ["red"]],
  ["headrest inside cab", [0.013, 0.048, 0.014], [0, 0, -1], ["seat"]],
  ["steering boss inside cab", [-0.0134, 0.0384, -0.005], [0, 0, -1], ["trim"]],
  ["rear window", [0, 0.045, 0.3], [0, 0, -1], ["glass"]],
  ["mirror glass", [0.040, 0.0355, 0.3], [0, 0, -1], ["mirror"]],
  ["rear diff cover", [0, -0.01, 0.3], [0, 0, -1], ["chrome"]],
  ["rear damper", [0.021, -0.003, 0.3], [0, 0, -1], ["coil", "alloy"]],
  ["exhaust tip", [0.018, -0.004, 0.3], [0, 0, -1], ["chrome"]],
  ["skid plate", [0.003, -0.3, -0.07], [0, 1, 0], ["alloy"]],
  ["skid slot", [0.0055, -0.3, -0.0725], [0, 1, 0], ["trim"]],
  // from the chase eye (0.36 m behind, 0.17 m up) toward specific targets
  ["chase: rear tread", CHASE, toward([0.04, -0.012, 0.066]), ["rubber"]],
  ["chase: bed floor", CHASE, toward([0.0, 0.0125, 0.03]), ["liner"]],
  ["chase: rear window", CHASE, toward([0.0, 0.045, 0.0165]), ["glass"]],
  ["chase: tail lamp", CHASE, toward([-0.03, 0.022, 0.0801]), ["red"]],
  ["chase: roof", CHASE, toward([0.0, 0.0585, 0.0]), ["paint"]],
];
function AYp(r: number): number {
  return -0.004 + r;
}
let probeFails = 0;
const probeLines: string[] = [];
for (const [label, o, dRaw, want] of PROBES) {
  const l = Math.hypot(dRaw[0], dRaw[1], dRaw[2]);
  const d = dRaw.map((v) => v / l);
  const hit = cast(o, d);
  const ok = hit !== undefined && want.includes(hit.name) && !hit.front === false ? true : hit !== undefined && want.includes(hit.name);
  const facing = hit ? (hit.front ? "front face" : "BACK face") : "";
  if (!ok || (hit && !hit.front)) probeFails++;
  probeLines.push(`${ok && hit?.front ? "ok  " : "BAD "} ${label}: ${hit ? `${hit.group}/${hit.name} at ${(hit.t * 1000).toFixed(1)} mm, ${facing}` : "miss"} (want ${want.join("|")})`);
}
if (probeFails) fail(`${probeFails} visibility probes hit the wrong surface`);

// ---------------------------------------------------------------- report

console.log(`built ${meshes.length} meshes`);
console.log(`triangles ${tris}: ${[...triByGroup].map(([g, t]) => `${g} ${t}`).join(", ")}`);
console.log(`body extent mm  min ${fmt(bodyExt.min)}  max ${fmt(bodyExt.max)}`);
console.log(`wheel max radius ${(wheelR * 1000).toFixed(3)} mm, half width ${(wheelX * 1000).toFixed(3)} mm, hub to ${(hubX * 1000).toFixed(2)} mm`);
for (const s of Object.keys(SPRING_OF)) {
  const e = ext(s);
  console.log(`${s} extent mm  min ${fmt(e.min)}  max ${fmt(e.max)}`);
}
console.log(`winding errors ${badWinding}, open edges ${openEdges}, non-positive volumes ${negVolume}`);
console.log(`body vs tire sweep (vertex samples): ${bodyHits.length ? bodyHits.join("; ") : "clear"}`);
console.log(`spring hardware vs steered tire: ${springHits.length ? springHits.join("; ") : "clear"}`);
for (const l of probeLines) console.log(l);
if (proc.argv.includes("--volumes")) for (const v of volumes) console.log(v);
if (failures.length) {
  console.log(`FAIL (${failures.length})`);
  for (const f of failures) console.log(`  - ${f}`);
  proc.exit(1);
}
console.log("PASS");
