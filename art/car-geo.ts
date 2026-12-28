// Procedural geometry kernel for the Wharfbuggy mesh. Plain math, no dependencies.
// Every primitive builds closed, outward-facing (CCW) triangle sets with analytic normals.

export type V2 = readonly [number, number];
export type V3 = readonly [number, number, number];

const EPS_AREA = 1e-18;

function norm3(x: number, y: number, z: number): V3 {
  const l = Math.hypot(x, y, z);
  if (l < 1e-30) return [0, 1, 0];
  return [x / l, y / l, z / l];
}

export function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function scale(a: V3, s: number): V3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
export function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function unit(a: V3): V3 {
  return norm3(a[0], a[1], a[2]);
}

/** Affine 3x4 matrix, row major: [r0 c0..c2 t0, r1 ..., r2 ...]. */
export type Mat = readonly number[];

export function frame(o: V3, u: V3, v: V3, w: V3): Mat {
  return [u[0], v[0], w[0], o[0], u[1], v[1], w[1], o[1], u[2], v[2], w[2], o[2]];
}
export function translate(o: V3): Mat {
  return frame(o, [1, 0, 0], [0, 1, 0], [0, 0, 1]);
}
export const MIRROR_X: Mat = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

function det3(m: Mat): number {
  return (
    m[0] * (m[5] * m[10] - m[6] * m[9]) -
    m[1] * (m[4] * m[10] - m[6] * m[8]) +
    m[2] * (m[4] * m[9] - m[5] * m[8])
  );
}

/** Inverse-transpose of the 3x3 part (cofactor / det). Returned row major 3x3. */
function invT3(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number): number[] {
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  // inverse = adj / det where adj = cofactor^T; inverse^T = cofactor / det
  return [A / det, B / det, C / det, D / det, E / det, F / det, G / det, H / det, I / det];
}

export class Geo {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly i: number[] = [];

  get vertexCount(): number {
    return this.p.length / 3;
  }
  get triCount(): number {
    return this.i.length / 3;
  }

  vert(p: V3, n: V3): number {
    const nn = unit(n);
    this.p.push(p[0], p[1], p[2]);
    this.n.push(nn[0], nn[1], nn[2]);
    return this.p.length / 3 - 1;
  }

  private pos(k: number): V3 {
    return [this.p[3 * k], this.p[3 * k + 1], this.p[3 * k + 2]];
  }
  private nor(k: number): V3 {
    return [this.n[3 * k], this.n[3 * k + 1], this.n[3 * k + 2]];
  }

  /** Adds a triangle, wound CCW as seen from the side its vertex normals face. Drops degenerate ones. */
  tri(a: number, b: number, c: number): void {
    if (a === b || b === c || a === c) return;
    const pa = this.pos(a);
    const g = cross(sub(this.pos(b), pa), sub(this.pos(c), pa));
    const area2 = dot(g, g);
    if (area2 < EPS_AREA * EPS_AREA) return;
    const s = add(add(this.nor(a), this.nor(b)), this.nor(c));
    if (dot(g, s) < 0) this.i.push(a, c, b);
    else this.i.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  append(o: Geo, m?: Mat): this {
    const base = this.vertexCount;
    if (!m) {
      for (const v of o.p) this.p.push(v);
      for (const v of o.n) this.n.push(v);
      for (const v of o.i) this.i.push(v + base);
      return this;
    }
    const it = invT3(m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]);
    for (let k = 0; k < o.vertexCount; k++) {
      const x = o.p[3 * k];
      const y = o.p[3 * k + 1];
      const z = o.p[3 * k + 2];
      this.p.push(
        m[0] * x + m[1] * y + m[2] * z + m[3],
        m[4] * x + m[5] * y + m[6] * z + m[7],
        m[8] * x + m[9] * y + m[10] * z + m[11],
      );
      const nx = o.n[3 * k];
      const ny = o.n[3 * k + 1];
      const nz = o.n[3 * k + 2];
      const nn = norm3(
        it[0] * nx + it[1] * ny + it[2] * nz,
        it[3] * nx + it[4] * ny + it[5] * nz,
        it[6] * nx + it[7] * ny + it[8] * nz,
      );
      this.n.push(nn[0], nn[1], nn[2]);
    }
    const flip = det3(m) < 0;
    for (let t = 0; t < o.i.length; t += 3) {
      const a = o.i[t] + base;
      const b = o.i[t + 1] + base;
      const c = o.i[t + 2] + base;
      if (flip) this.i.push(a, c, b);
      else this.i.push(a, b, c);
    }
    return this;
  }

  /** Smooth non-linear deformation. Normals follow the numeric Jacobian (inverse transpose). */
  warp(f: (p: V3) => V3): Geo {
    const out = new Geo();
    const h = 1e-7;
    let flip = false;
    for (let k = 0; k < this.vertexCount; k++) {
      const p = this.pos(k);
      const q = f(p);
      const dx = scale(sub(f([p[0] + h, p[1], p[2]]), f([p[0] - h, p[1], p[2]])), 1 / (2 * h));
      const dy = scale(sub(f([p[0], p[1] + h, p[2]]), f([p[0], p[1] - h, p[2]])), 1 / (2 * h));
      const dz = scale(sub(f([p[0], p[1], p[2] + h]), f([p[0], p[1], p[2] - h])), 1 / (2 * h));
      // Jacobian columns dx, dy, dz
      const it = invT3(dx[0], dy[0], dz[0], dx[1], dy[1], dz[1], dx[2], dy[2], dz[2]);
      const det = dot(dx, cross(dy, dz));
      if (k === 0) flip = det < 0;
      const n = this.nor(k);
      out.p.push(q[0], q[1], q[2]);
      const nn = norm3(
        it[0] * n[0] + it[1] * n[1] + it[2] * n[2],
        it[3] * n[0] + it[4] * n[1] + it[5] * n[2],
        it[6] * n[0] + it[7] * n[1] + it[8] * n[2],
      );
      out.n.push(nn[0], nn[1], nn[2]);
    }
    for (let t = 0; t < this.i.length; t += 3) {
      const a = this.i[t];
      const b = this.i[t + 1];
      const c = this.i[t + 2];
      if (flip) out.i.push(a, c, b);
      else out.i.push(a, b, c);
    }
    return out;
  }
}

// ---------------------------------------------------------------- 2D helpers

function area2(poly: readonly V2[]): number {
  let s = 0;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k];
    const b = poly[(k + 1) % poly.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

function cleanPoly(poly: readonly V2[]): V2[] {
  const out: V2[] = [];
  for (const p of poly) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 1e-8) continue;
    out.push(p);
  }
  while (out.length > 1) {
    const a = out[0];
    const b = out[out.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-8) out.pop();
    else break;
  }
  return out;
}

/** A polygon corner with an optional fillet radius. */
export type Corner = readonly [number, number, number?];

/** Fillets polygon corners. Arc segments step at most `stepDeg` degrees. */
export function roundPoly(corners: readonly Corner[], stepDeg = 12): V2[] {
  const out: V2[] = [];
  const n = corners.length;
  for (let k = 0; k < n; k++) {
    const prev = corners[(k + n - 1) % n];
    const cur = corners[k];
    const next = corners[(k + 1) % n];
    const rad = cur[2] ?? 0;
    if (rad <= 0) {
      out.push([cur[0], cur[1]]);
      continue;
    }
    const ax = prev[0] - cur[0];
    const ay = prev[1] - cur[1];
    const bx = next[0] - cur[0];
    const by = next[1] - cur[1];
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    const ua: V2 = [ax / la, ay / la];
    const ub: V2 = [bx / lb, by / lb];
    const cosA = Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1]));
    const ang = Math.acos(cosA); // interior angle between the edges
    if (ang < 1e-4 || ang > Math.PI - 1e-4) {
      out.push([cur[0], cur[1]]);
      continue;
    }
    let d = rad / Math.tan(ang / 2);
    const dMax = 0.49 * Math.min(la, lb);
    const r = d > dMax ? (dMax * Math.tan(ang / 2)) : rad;
    d = Math.min(d, dMax);
    const t1: V2 = [cur[0] + ua[0] * d, cur[1] + ua[1] * d];
    const t2: V2 = [cur[0] + ub[0] * d, cur[1] + ub[1] * d];
    const bis = unit([ua[0] + ub[0], ua[1] + ub[1], 0]);
    const cd = r / Math.sin(ang / 2);
    const c: V2 = [cur[0] + bis[0] * cd, cur[1] + bis[1] * cd];
    const a1 = Math.atan2(t1[1] - c[1], t1[0] - c[0]);
    let a2 = Math.atan2(t2[1] - c[1], t2[0] - c[0]);
    let da = a2 - a1;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    a2 = a1 + da;
    const segs = Math.max(2, Math.ceil(Math.abs(da) / ((stepDeg * Math.PI) / 180)));
    for (let s = 0; s <= segs; s++) {
      const a = a1 + (da * s) / segs;
      out.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]);
    }
  }
  return cleanPoly(out);
}

/** Points along a circular arc (degrees), inclusive of both ends. */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, stepDeg = 7.5): V2[] {
  const segs = Math.max(1, Math.ceil(Math.abs(a1 - a0) / stepDeg));
  const out: V2[] = [];
  for (let s = 0; s <= segs; s++) {
    const a = ((a0 + ((a1 - a0) * s) / segs) * Math.PI) / 180;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

/** Rounded rectangle core: corner radius `cr` sampled finely (used as slab cores). */
export function rrect(x0: number, y0: number, x1: number, y1: number, cr: number, stepDeg = 15): V2[] {
  const c = Math.max(cr, 1e-5);
  return roundPoly(
    [
      [x0, y0, c],
      [x1, y0, c],
      [x1, y1, c],
      [x0, y1, c],
    ],
    stepDeg,
  );
}

function pointInTri(p: V2, a: V2, b: V2, c: V2): boolean {
  const d1 = (p[0] - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - b[1]);
  const d2 = (p[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (p[1] - c[1]);
  const d3 = (p[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (p[1] - a[1]);
  const e = 1e-20;
  const neg = d1 < -e || d2 < -e || d3 < -e;
  const pos = d1 > e || d2 > e || d3 > e;
  return !(neg && pos);
}

/** Ear clipping for a simple CCW polygon. Returns index triples. */
export function triangulate(poly: readonly V2[]): number[] {
  const idx = poly.map((_, k) => k);
  const out: number[] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 100000) {
    let best = -1;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length];
      const ib = idx[k];
      const ic = idx[(k + 1) % idx.length];
      const a = poly[ia];
      const b = poly[ib];
      const c = poly[ic];
      const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cr <= 1e-16) continue;
      let ok = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        const p = poly[j];
        if ((p[0] === a[0] && p[1] === a[1]) || (p[0] === b[0] && p[1] === b[1]) || (p[0] === c[0] && p[1] === c[1])) continue;
        if (pointInTri(p, a, b, c)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        best = k;
        break;
      }
    }
    if (best < 0) throw new Error(`triangulate: no ear found (${idx.length} left)`);
    const ia = idx[(best + idx.length - 1) % idx.length];
    const ib = idx[best];
    const ic = idx[(best + 1) % idx.length];
    out.push(ia, ib, ic);
    idx.splice(best, 1);
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

// ---------------------------------------------------------------- primitives

/**
 * Rounded slab. `core` is a simple polygon in the canonical XY plane, extruded along Z to ±half.
 * The silhouette is the core dilated by `r` in-plane, with quarter-round edges of radius `r`
 * (seg steps each). Caps at ±half are the flat core. `sharp` keeps polygon corners faceted.
 */
export function slab(coreIn: readonly V2[], half: number, r: number, seg: number, sharp = false): Geo {
  let core = cleanPoly(coreIn);
  if (area2(core) < 0) core = core.slice().reverse();
  const n = core.length;
  const g = new Geo();
  const rr = Math.min(r, half);
  // edge normals (outward for CCW)
  const en: V2[] = [];
  for (let k = 0; k < n; k++) {
    const a = core[k];
    const b = core[(k + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    en.push([dy / l, -dx / l]);
  }
  const mit: V2[] = [];
  const kk: number[] = [];
  for (let k = 0; k < n; k++) {
    const e0 = en[(k + n - 1) % n];
    const e1 = en[k];
    const m = unit([e0[0] + e1[0], e0[1] + e1[1], 0]);
    const c = m[0] * e1[0] + m[1] * e1[1];
    mit.push([m[0], m[1]]);
    kk.push(1 / Math.max(c, 0.25));
  }
  // rings: list of [offsetScale (0..1 of r), w, normalW, normalPlaneScale]
  type Ring = { o: number; w: number; nw: number; np: number };
  const rings: Ring[] = [];
  if (rr > 0) {
    const segs = Math.max(1, seg);
    for (let j = 0; j <= segs; j++) {
      const phi = (Math.PI / 2) * (j / segs);
      const s = j === segs ? 1 : Math.sin(phi);
      const c = j === segs ? 0 : Math.cos(phi);
      rings.push({ o: s, w: j === 0 ? half : half - rr + rr * c, nw: c, np: s });
    }
    const inner = half - rr > 1e-9;
    for (let j = segs; j >= 0; j--) {
      if (j === segs && !inner) continue;
      const phi = (Math.PI / 2) * (j / segs);
      const s = j === segs ? 1 : Math.sin(phi);
      const c = j === segs ? 0 : Math.cos(phi);
      rings.push({ o: s, w: j === 0 ? -half : -(half - rr + rr * c), nw: -c, np: s });
    }
  } else {
    rings.push({ o: 0, w: half, nw: 0, np: 1 }, { o: 0, w: -half, nw: 0, np: 1 });
  }
  // positions per vertex per ring
  const P: V3[][] = [];
  for (let k = 0; k < n; k++) {
    const row: V3[] = [];
    const c = core[k];
    const m = mit[k];
    for (const ring of rings) {
      const d = ring.o * rr * kk[k];
      row.push([c[0] + m[0] * d, c[1] + m[1] * d, ring.w]);
    }
    P.push(row);
  }
  const nrm = (pn: V2, ring: Ring): V3 => [pn[0] * ring.np, pn[1] * ring.np, ring.nw];
  if (!sharp) {
    const ids: number[][] = [];
    for (let k = 0; k < n; k++) ids.push(rings.map((ring, j) => g.vert(P[k][j], nrm(mit[k], ring))));
    for (let k = 0; k < n; k++) {
      const a = ids[k];
      const b = ids[(k + 1) % n];
      for (let j = 0; j + 1 < rings.length; j++) g.quad(a[j], b[j], b[j + 1], a[j + 1]);
    }
  } else {
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const e = en[k];
      const a = rings.map((ring, j) => g.vert(P[k][j], nrm(e, ring)));
      const b = rings.map((ring, j) => g.vert(P[k2][j], nrm(e, ring)));
      for (let j = 0; j + 1 < rings.length; j++) g.quad(a[j], b[j], b[j + 1], a[j + 1]);
    }
  }
  const tris = triangulate(core);
  const top = core.map((c) => g.vert([c[0], c[1], half], [0, 0, 1]));
  const bot = core.map((c) => g.vert([c[0], c[1], -half], [0, 0, -1]));
  for (let t = 0; t < tris.length; t += 3) {
    g.tri(top[tris[t]], top[tris[t + 1]], top[tris[t + 2]]);
    g.tri(bot[tris[t]], bot[tris[t + 1]], bot[tris[t + 2]]);
  }
  return g;
}

/** A profile point for lathe(): [x, r, sharp?]. */
export type LP = readonly [number, number, boolean?];

/**
 * Surface of revolution about +X. Profile runs from the axis (or as a closed loop) with the
 * outside on the right-hand side when walking it in the (x, r) plane.
 */
export function lathe(profile: readonly LP[], segs: number, closed = false, phase = 0): Geo {
  const g = new Geo();
  const m = profile.length;
  // per segment normals in (x, r): right-hand perpendicular of the walking direction
  const segN: V2[] = [];
  const count = closed ? m : m - 1;
  for (let k = 0; k < count; k++) {
    const a = profile[k];
    const b = profile[(k + 1) % m];
    const dx = b[0] - a[0];
    const dr = b[1] - a[1];
    const l = Math.hypot(dx, dr) || 1;
    segN.push([dr / l, -dx / l]);
  }
  // each profile point yields one or two vertex columns (two when sharp)
  type Col = { x: number; r: number; nIn: V2; nOut: V2 };
  const cols: Col[] = [];
  for (let k = 0; k < m; k++) {
    const pt = profile[k];
    const prev = closed ? segN[(k + count - 1) % count] : k > 0 ? segN[k - 1] : undefined;
    const next = closed ? segN[k] : k < count ? segN[k] : undefined;
    const a = prev ?? next;
    const b = next ?? prev;
    if (!a || !b) throw new Error("Profile requires an adjacent segment");
    if (pt[2]) cols.push({ x: pt[0], r: pt[1], nIn: a, nOut: b });
    else {
      const s = unit([a[0] + b[0], a[1] + b[1], 0]);
      cols.push({ x: pt[0], r: pt[1], nIn: [s[0], s[1]], nOut: [s[0], s[1]] });
    }
  }
  const ring = (x: number, r: number, nn: V2): number[] => {
    const ids: number[] = [];
    for (let s = 0; s < segs; s++) {
      const t = phase + (2 * Math.PI * s) / segs;
      const c = Math.cos(t);
      const sn = Math.sin(t);
      ids.push(g.vert([x, r * c, r * sn], [nn[0], nn[1] * c, nn[1] * sn]));
    }
    return ids;
  };
  const inR: number[][] = [];
  const outR: number[][] = [];
  for (const c of cols) {
    const rIn = ring(c.x, c.r, c.nIn);
    inR.push(rIn);
    outR.push(c.nIn[0] === c.nOut[0] && c.nIn[1] === c.nOut[1] ? rIn : ring(c.x, c.r, c.nOut));
  }
  for (let k = 0; k < count; k++) {
    const a = outR[k];
    const b = inR[(k + 1) % m];
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      g.quad(a[s], a[s2], b[s2], b[s]);
    }
  }
  return g;
}

/** Closed cylinder along +X from x0 to x1. */
export function cylX(x0: number, x1: number, r: number, segs: number): Geo {
  const a = Math.max(x0, x1);
  const b = Math.min(x0, x1);
  return lathe(
    [
      [a, 0],
      [a, r, true],
      [b, r, true],
      [b, 0],
    ],
    segs,
  );
}

/** Sphere-ish dome cap etc.: a full sphere about +X. */
export function sphere(r: number, segs: number, rings: number): Geo {
  const prof: LP[] = [];
  for (let k = 0; k <= rings; k++) {
    const a = (Math.PI * k) / rings;
    prof.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return lathe(prof, segs);
}

/** Tube along a polyline path with capped ends (parallel-transport frames). */
export function tube(path: readonly V3[], radius: number, sides: number): Geo {
  const g = new Geo();
  const n = path.length;
  const T: V3[] = [];
  for (let k = 0; k < n; k++) {
    const a = path[Math.max(0, k - 1)];
    const b = path[Math.min(n - 1, k + 1)];
    T.push(unit(sub(b, a)));
  }
  const t0 = T[0];
  let N: V3 = Math.abs(t0[1]) < 0.9 ? unit(cross(t0, [0, 1, 0])) : unit(cross(t0, [1, 0, 0]));
  const rings: number[][] = [];
  const ringPos: V3[][] = [];
  for (let k = 0; k < n; k++) {
    const t = T[k];
    N = unit(sub(N, scale(t, dot(N, t))));
    const B = cross(t, N);
    const ids: number[] = [];
    const ps: V3[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (2 * Math.PI * s) / sides;
      const d = add(scale(N, Math.cos(a)), scale(B, Math.sin(a)));
      const p = add(path[k], scale(d, radius));
      ps.push(p);
      ids.push(g.vert(p, d));
    }
    rings.push(ids);
    ringPos.push(ps);
  }
  for (let k = 0; k + 1 < n; k++) {
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      g.quad(rings[k][s], rings[k][s2], rings[k + 1][s2], rings[k + 1][s]);
    }
  }
  for (const [k, dir] of [
    [0, scale(T[0], -1)],
    [n - 1, T[n - 1]],
  ] as const) {
    const c = g.vert(path[k], dir);
    const ids = ringPos[k].map((p) => g.vert(p, dir));
    for (let s = 0; s < sides; s++) g.tri(c, ids[s], ids[(s + 1) % sides]);
  }
  return g;
}

/** Quadratic-Bezier-rounded polyline: corners rounded with radius-ish `cut` and `steps` samples. */
export function roundPath(pts: readonly V3[], cut: number, steps: number): V3[] {
  const out: V3[] = [pts[0]];
  for (let k = 1; k + 1 < pts.length; k++) {
    const p = pts[k];
    const a = pts[k - 1];
    const b = pts[k + 1];
    const da = sub(a, p);
    const db = sub(b, p);
    const la = Math.hypot(da[0], da[1], da[2]);
    const lb = Math.hypot(db[0], db[1], db[2]);
    const c = Math.min(cut, la * 0.45, lb * 0.45);
    const p0 = add(p, scale(da, c / la));
    const p2 = add(p, scale(db, c / lb));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      out.push(add(add(scale(p0, u * u), scale(p, 2 * u * t)), scale(p2, t * t)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// ---------------------------------------------------------------- placement helpers

/** Canonical slab (core in XY, thickness along Z) to side-profile placement: core (z, y), thickness along X. */
export function sideFrame(cx: number): Mat {
  return frame([cx, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]);
}
/** Canonical slab to front-facing placement: core (x, y), thickness along Z, centred at z. */
export function frontFrame(cz: number): Mat {
  return translate([0, 0, cz]);
}
/** Canonical slab to plan placement: core (x, z), thickness along Y, centred at y. */
export function planFrame(cy: number): Mat {
  return frame([0, cy, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]);
}

/** Rounded box from silhouette bounds. `r` edge radius, `cr` in-plane corner radius (>= r). Axis = thickness axis. */
export function rbox(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  r: number,
  seg = 2,
  axis: "x" | "y" | "z" = "z",
  cr = r,
  stepDeg?: number,
): Geo {
  const c = Math.max(cr - r, 1e-5);
  const st = stepDeg ?? (cr < 0.0008 ? 45 : cr < 0.0025 ? 30 : 18);
  if (axis === "z") {
    const core = rrect(x0 + r, y0 + r, x1 - r, y1 - r, c, st);
    return new Geo().append(slab(core, (z1 - z0) / 2, r, seg), frontFrame((z0 + z1) / 2));
  }
  if (axis === "x") {
    const core = rrect(z0 + r, y0 + r, z1 - r, y1 - r, c, st);
    return new Geo().append(slab(core, (x1 - x0) / 2, r, seg), sideFrame((x0 + x1) / 2));
  }
  const core = rrect(x0 + r, z0 + r, x1 - r, z1 - r, c, st);
  return new Geo().append(slab(core, (y1 - y0) / 2, r, seg), planFrame((y0 + y1) / 2));
}

/** Map canonical +X lathe axis onto direction `d` at origin `o`. */
export function axisFrame(o: V3, d: V3): Mat {
  const u = unit(d);
  const helper: V3 = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const v = unit(cross(helper, u));
  const w = cross(u, v);
  return frame(o, u, v, w);
}

/** Applies an affine matrix to a point. */
export function xf(m: Mat, p: V3): V3 {
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
    m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
    m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
  ];
}

/** Insets a convex CCW polygon edge by edge (distance per edge, edge k runs p[k] -> p[k+1]). */
export function insetConvex(p: readonly V2[], d: readonly number[]): V2[] {
  const n = p.length;
  const lines: { o: V2; t: V2 }[] = [];
  for (let k = 0; k < n; k++) {
    const a = p[k];
    const b = p[(k + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    const nx = -dy / l;
    const ny = dx / l;
    const dk = d[k];
    lines.push({ o: [a[0] + nx * dk, a[1] + ny * dk], t: [dx / l, dy / l] });
  }
  const out: V2[] = [];
  for (let k = 0; k < n; k++) {
    const L0 = lines[(k + n - 1) % n];
    const L1 = lines[k];
    const den = L0.t[0] * L1.t[1] - L0.t[1] * L1.t[0];
    const wx = L1.o[0] - L0.o[0];
    const wy = L1.o[1] - L0.o[1];
    const s = (wx * L1.t[1] - wy * L1.t[0]) / den;
    out.push([L0.o[0] + L0.t[0] * s, L0.o[1] + L0.t[1] * s]);
  }
  return out;
}
