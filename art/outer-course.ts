// The Breakwater Outer course plan in METRES. sim/src/outer.rs mirrors every
// number and formula here; art/outer.test.ts checks both against each other.
// Heading 0 drives toward -Z. Positive curvature turns right, so the loop runs
// clockwise seen from above (+Y) and the infield is always on the right (r > 0).

export const HALF = 0.29; // asphalt half width (0.58 m road)
export const SHOULDER = 0.43; // sand shoulder outer edge
export const RADIUS = 0.014;

export type Kind = "asphalt" | "timber" | "gravel" | "cobble";
export const GRIP: Record<Kind, number> = { asphalt: 1.18, timber: 1.02, gravel: 0.86, cobble: 0.94 };
export const SHOULDER_GRIP = 0.84;
export const TURF_GRIP = 0.66;

const D = Math.PI / 180;
// [length m, curvature 1/m, surface]. Lengths of segments 6 and 12 close the loop.
export const PLAN: readonly (readonly [number, number, Kind])[] = [
  [2.6, 0, "asphalt"], //  0 start straight (flat)
  [1.0 * 90 * D, 1 / 1.0, "asphalt"], //  1 harbor sweeper R1.0
  [1.0, 0, "timber"], //  2 boardwalk
  [0.9 * 50 * D, -1 / 0.9, "gravel"], //  3 S left R0.9
  [0.9 * 50 * D, 1 / 0.9, "gravel"], //  4 S right R0.9
  [2.4, 0, "asphalt"], //  5 long wave straight
  [1.1 * 90 * D, 1 / 1.1, "cobble"], //  6 off-camber washboard R1.1
  [3.40429, 0, "asphalt"], //  7 rise and roller jump
  [0.8 * 45 * D, 1 / 0.8, "asphalt"], //  8 double apex A R0.8
  [0.9, 0, "asphalt"], //  9
  [0.8 * 45 * D, 1 / 0.8, "asphalt"], // 10 double apex B R0.8
  [1.0, 0, "asphalt"], // 11
  [0.85 * 40 * D, 1 / 0.85, "asphalt"], // 12 chicane R0.85
  [0.85 * 40 * D, -1 / 0.85, "asphalt"], // 13 chicane R0.85
  [2.04975, 0, "asphalt"], // 14 lighthouse straight
  [1.3 * 90 * D, 1 / 1.3, "asphalt"], // 15 slipway sweeper R1.3
];
export const START: readonly [number, number] = [-3.44, 1.27];

export interface Seg { x: number; z: number; t: number; len: number; k: number; kind: Kind; cx: number; cz: number }

export const SEGS: Seg[] = (() => {
  const out: Seg[] = [];
  let [x, z] = START, t = 0;
  for (const [len, k, kind] of PLAN) {
    const cx = k ? x + Math.cos(t) / k : 0, cz = k ? z + Math.sin(t) / k : 0;
    out.push({ x, z, t, len, k, kind, cx, cz });
    [x, z, t] = pointAt({ x, z, t, len, k, kind, cx, cz }, len);
  }
  return out;
})();

export function pointAt(s: Seg, d: number): [number, number, number] {
  if (!s.k) return [s.x + Math.sin(s.t) * d, s.z - Math.cos(s.t) * d, s.t];
  const t = s.t + s.k * d;
  return [s.cx - Math.cos(t) / s.k, s.cz - Math.sin(t) / s.k, t];
}

// Station along and offset to the right of one segment's centreline.
export function project(s: Seg, x: number, z: number): [number, number] {
  if (!s.k) {
    const dx = x - s.x, dz = z - s.z;
    return [dx * Math.sin(s.t) - dz * Math.cos(s.t), dx * Math.cos(s.t) + dz * Math.sin(s.t)];
  }
  const sg = Math.sign(s.k), vx = x - s.cx, vz = z - s.cz;
  const t = Math.atan2(-sg * vz, -sg * vx);
  let d = t - s.t - s.k * s.len / 2;
  d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
  return [s.len / 2 + d / s.k, 1 / s.k - sg * Math.hypot(vx, vz)];
}

export const smoother = (a: number, b: number, v: number) => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * u * (u * (u * 6 - 15) + 10);
};
const lat = (r: number) => 1 - smoother(0.36, 0.72, Math.abs(r));
const bump = (u: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, u)))) / 2;

export const WAVE = 5, CAMBER = 6, JUMP = 7;
export const RIPPLE = 0.08;

// Terrain surface height. All features are >= 0 and fade to exactly zero
// before each segment ends and 0.72 m from its centreline.
export function height(x: number, z: number, ripple = true) {
  let h = 0;
  {
    const [s, r] = project(SEGS[WAVE], x, z);
    if (s > 0.2 && s < 2.2 && Math.abs(r) < 0.72) h += 0.024 * (1 - Math.cos(2 * Math.PI * (s - 0.2))) / 2 * lat(r);
  }
  {
    const g = SEGS[CAMBER], [s, r] = project(g, x, z);
    if (s > 0 && s < g.len && Math.abs(r) < 0.72) {
      const w = smoother(0, 0.3, s) * (1 - smoother(g.len - 0.3, g.len, s));
      h += w * 0.03 * smoother(-0.36, 0.36, r) * (1 - smoother(0.4, 0.7, r));
      if (ripple) h += w * 0.0018 * (1 - Math.cos(2 * Math.PI * s / RIPPLE)) / 2 * (1 - smoother(0.27, 0.4, Math.abs(r)));
    }
  }
  {
    const [s, r] = project(SEGS[JUMP], x, z);
    if (s > 0.2 && s < 3.2 && Math.abs(r) < 0.72) {
      const deck = 0.018 * (smoother(0.2, 1.0, s) - smoother(2.8, 3.2, s));
      const roller = s < 1.65 ? 0.04 * bump((s - 1.45) / 0.2) : 0.04 * (1 - bump((s - 1.65) / 0.42));
      h += (deck + roller) * lat(r);
    }
  }
  return h;
}

// Distance from the centreline and the nearest segment.
export function nearest(x: number, z: number): [number, Seg] {
  let best = Infinity, seg = SEGS[0];
  for (const g of SEGS) {
    const [s, r] = project(g, x, z);
    let d: number;
    if (s >= 0 && s <= g.len) d = Math.abs(r);
    else {
      const [px, pz] = pointAt(g, s < 0 ? 0 : g.len);
      d = Math.hypot(x - px, z - pz);
    }
    if (d < best) { best = d; seg = g; }
  }
  return [best, seg];
}

export function grip(x: number, z: number) {
  const [d, g] = nearest(x, z);
  return d <= HALF ? GRIP[g.kind] : d <= SHOULDER ? SHOULDER_GRIP : TURF_GRIP;
}

export const LENGTH = SEGS.reduce((a, g) => a + g.len, 0);

// Table edge (perimeter collision walls) and solid hazards, axis-aligned in metres.
export const TABLE = { x0: -4.4, x1: 4.5, z0: -4.0, z1: 4.0, wall: 0.06, high: 0.07 } as const;
export const BASIN = { x: -0.4, z: -0.15, w: 1.6, d: 1.0, rim: 0.05, high: 0.035 } as const;
// [centre x, centre z, size x, size z, height]
export const HAZARDS: readonly (readonly [number, number, number, number, number])[] = [
  [1.0, -1.55, 0.6, 0.42, 0.26], // net loft workshop
  [2.45, -1.0, 0.3, 0.3, 0.5], // crane plinth
  [2.0, 1.55, 0.36, 0.28, 0.12], // crate stack
  [-1.84, -3.3, 0.5, 0.2, 0.09], // skiff on its cradle
  [-4.75, -3.3, 0.3, 0.3, 1.0], // lighthouse on the breakwater head (outside the wall)
];
