import { expect, test } from "bun:test";
import { line, outer } from "./outer";
import { BASIN, HALF, HAZARDS, LENGTH, SEGS, START, TABLE, grip, height, nearest } from "./outer-course";

test("racing line is a closed, evenly spaced loop from a flat spawn straight", () => {
  const l = line();
  expect(l[0]).toEqual([START[0], START[1]]);
  expect(LENGTH).toBeGreaterThan(16);
  expect(LENGTH).toBeLessThan(23);
  for (let i = 0; i < l.length; i++) {
    const [x, z] = l[i], [u, v] = l[(i + 1) % l.length];
    expect(Math.hypot(u - x, v - z)).toBeLessThanOrEqual(0.06);
  }
  for (const [x, z] of l.slice(0, 41)) {
    expect(x).toBeCloseTo(START[0], 9);
    expect(height(x, z)).toBe(0);
  }
  expect(l[1][1]).toBeLessThan(l[0][1]);
});

test("terrain is continuous, non-negative and has its features", () => {
  let worst = 0, peak = 0;
  for (let x = TABLE.x0; x < TABLE.x1; x += 0.0131) {
    for (let z = TABLE.z0; z < TABLE.z1; z += 0.0371) {
      const h = height(x, z);
      expect(h).toBeGreaterThanOrEqual(0);
      worst = Math.max(worst, Math.abs(height(x + 0.001, z) - h), Math.abs(height(x, z + 0.001) - h));
      peak = Math.max(peak, h);
    }
  }
  expect(worst).toBeLessThan(0.00035); // slope < 0.35 (roller flanks), no steps
  expect(peak).toBeGreaterThan(0.05);
  expect(peak).toBeLessThan(0.07);
});

test("hazards and walls stay clear of the road and its shoulders", () => {
  for (const [x, z, w, d] of [...HAZARDS, [BASIN.x, BASIN.z, BASIN.w + BASIN.rim, BASIN.d + BASIN.rim]]) {
    for (let u = -0.5; u <= 0.5; u += 0.05)
      for (let v = -0.5; v <= 0.5; v += 0.05) expect(nearest(x + u * w, z + v * d)[0]).toBeGreaterThan(0.6);
  }
  for (const [x, z] of line()) {
    expect(Math.min(x - TABLE.x0, TABLE.x1 - x, z - TABLE.z0, TABLE.z1 - z)).toBeGreaterThan(0.85);
  }
  for (const g of SEGS) if (g.k) expect(1 / Math.abs(g.k)).toBeGreaterThanOrEqual(0.75);
  expect(grip(START[0], START[1])).toBe(1.18);
  expect(grip(START[0] + HALF + 0.05, START[1])).toBe(0.84);
  expect(grip(START[0] + 0.6, START[1])).toBe(0.66);
});

test("mesh budget and sane values", () => {
  const meshes = outer();
  let tris = 0;
  for (const m of meshes) {
    tris += m.indices.length / 3;
    for (const v of m.positions) expect(Number.isFinite(v)).toBe(true);
    for (const v of m.normals) expect(Number.isFinite(v)).toBe(true);
  }
  expect(tris).toBeLessThan(110_000);
  expect(meshes.length).toBeLessThan(56);
  console.log(`outer: ${tris} triangles in ${meshes.length} palette batches, loop ${LENGTH.toFixed(3)} m`);
});

test("road faces point up at the spawn and along each marked lane", () => {
  const m=outer().find(m=>m.color==="#484c51");
  if (!m) throw Error("Missing road");
  expect(m.normals.filter((_,i)=>i%3===1).every(y=>y>0.85)).toBe(true);
});
