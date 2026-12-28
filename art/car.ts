// Wharfbuggy: miniature single-cab desert pickup, built procedurally in physical meters.
// Chassis frame: X right, Y up, forward -Z, origin at the center of mass (rest height 0.024 m).
// Wheel and spring groups are authored at the wheel center; see docs/interface.md.

import { MATS,hardware } from "./car-palette";
import type { Mesh } from "./types";
import {
  Geo,
  MIRROR_X,
  arc,
  axisFrame,
  cylX,
  frame,
  insetConvex,
  lathe,
  rbox,
  roundPath,
  roundPoly,
  rrect,
  sideFrame,
  slab,
  sphere,
  translate,
  tube,
  xf,
  type Corner,
  type LP,
  type Mat,
  type V2,
  type V3,
} from "./car-geo";

// ---------------------------------------------------------------- shared dimensions

const WZ = 0.0525; // wheel center |z|
const WY = -0.01; // loaded wheel center y
const AY = -0.004; // arch center height (side view)
const AR = 0.0216; // arch opening radius
const BW = 0.0345; // body side half width
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- materials

type MatName = keyof typeof MATS;

class Bucket {
  readonly geos = new Map<MatName, Geo>();

  add(mat: MatName, g: Geo, m?: Mat): this {
    let t = this.geos.get(mat);
    if (!t) {
      t = new Geo();
      this.geos.set(mat, t);
    }
    t.append(g, m);
    return this;
  }

  /** Adds the part and its mirror across the X = 0 plane. */
  sym(mat: MatName, g: Geo): this {
    return this.add(mat, g).add(mat, g, MIRROR_X);
  }

  merge(o: Bucket, m?: Mat): this {
    for (const [mat, g] of o.geos) this.add(mat, g, m);
    return this;
  }

  warp(f: (p: V3) => V3): this {
    for (const [mat, g] of this.geos) this.geos.set(mat, g.warp(f));
    return this;
  }
}

function smooth01(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** Arc points as polygon corners, interior points only (end points are supplied separately). */
function arcInterior(cz: number, cy: number, r: number, a0: number, a1: number, step: number): Corner[] {
  const pts = arc(cz, cy, r, a0, a1, step);
  return pts.slice(1, -1).map((p) => [p[0], p[1]] as const);
}

/** Small domed screw head lathed about +X, base at x = 0. */
function screwHead(rad: number, h: number, segs: number): Geo {
  return lathe(
    [
      [h, 0],
      [h * 0.7, rad * 0.75],
      [0.15 * h, rad, true],
      [-h * 0.6, rad, true],
      [-h * 0.6, 0],
    ],
    segs,
  );
}

// ---------------------------------------------------------------- body shell

function cabLower(): Geo {
  const r = 0.004;
  const R = AR + r;
  const zN = -0.0725;
  const yB = 0.004;
  const zBack = 0.0145;
  const yJ1 = AY + Math.sqrt(R * R - (zN + WZ) ** 2);
  const dz2 = Math.sqrt(R * R - (yB - AY) ** 2);
  const zJ2 = -WZ + dz2;
  const a0 = Math.atan2(yB - AY, dz2) / DEG;
  const a1 = Math.atan2(yJ1 - AY, zN + WZ) / DEG;
  const corners: Corner[] = [
    [zN, yJ1, 0.0002],
    [zN, 0.026, 0.0022],
    [zBack, 0.0275, 0.0006],
    [zBack, yB, 0.0006],
    [zJ2, yB, 0.0002],
    ...arcInterior(-WZ, AY, R, a0, a1, 7.5),
  ];
  return new Geo().append(slab(roundPoly(corners, 10), BW, r, 4), sideFrame(0));
}

/** Silhouette of the greenhouse in (z, y), CCW: bottom-front, bottom-rear, roof-rear, roof-front. */
const GH_HALF = 0.0315;
const GH_R = 0.0035;
const WS0: V2 = [-0.03, 0.0305];
const WS1: V2 = [-0.0125, 0.0585];
const RW0: V2 = [0.017, 0.0305];
const RW1: V2 = [0.015, 0.0585];
const GH_BOTTOM = 0.026;

function lineAtY(a: V2, b: V2, y: number): V2 {
  return [a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]), y];
}

const GH_SIL: V2[] = [lineAtY(WS0, WS1, GH_BOTTOM), lineAtY(RW0, RW1, GH_BOTTOM), RW1, WS1];

function greenhouseWarp(p: V3): V3 {
  const t = smooth01((p[1] - 0.0315) / 0.027);
  const s = 1 - 0.12 * t;
  const u = Math.min(1, Math.abs(p[0]) / GH_HALF);
  const crown = 0.0008 * (1 - u * u) * smooth01((p[1] - 0.05) / 0.0085);
  return [p[0] * s, p[1] + crown, p[2]];
}

/** Frame for a panel lying on a straight silhouette edge: U = X, V along the edge, W outward. */
function edgeFrame(origin: V2, dir: V2, out: V2, lift: number): Mat {
  const o: V3 = [0, origin[1] + out[1] * lift, origin[0] + out[0] * lift];
  return frame(o, [1, 0, 0], [0, dir[1], dir[0]], [0, out[1], out[0]]);
}

function unit2(a: V2): V2 {
  const l = Math.hypot(a[0], a[1]);
  return [a[0] / l, a[1] / l];
}

function greenhouse(body: Bucket): void {
  const b = new Bucket();
  // A hollow die-cast cab. Four separate panes let the far side show through.
  b.add("paint", rbox(-GH_HALF, GH_HALF, 0.0534, 0.0585, -0.0173, 0.0177, 0.0023, 3, "y", 0.004));
  b.add("paint", rbox(-GH_HALF, GH_HALF, 0.027, 0.0334, -0.0303, 0.0169, 0.0015, 2, "y", 0.003));
  for (const [base, top, depth, width] of [
    [WS0, WS1, 0.0055, 0.006],
    [RW0, RW1, -0.0059, 0.0129],
  ] as const) {
    const z0 = lineAtY(base, top, 0.031)[0];
    const z1 = lineAtY(base, top, 0.055)[0];
    const post = slab([[z0, 0.031], [z0 + depth, 0.031], [z1 + depth, 0.055], [z1, 0.055]], width / 2, 0.00085, 2);
    b.sym("paint", new Geo().append(post, sideFrame(GH_HALF - width / 2)));
  }
  const win = insetConvex(GH_SIL, [0.032 - GH_BOTTOM, 0.0044, 0.004, 0.0033]);
  const winC: Corner[] = win.map((p) => [p[0], p[1], 0.0008] as const);
  b.sym("glass", new Geo().append(slab(roundPoly(winC, 45), 0.0002, 0.00012, 1), sideFrame(0.0306)));
  b.sym("trim", rbox(0.0302, 0.0317, 0.0329, 0.0339, -0.0233, 0.0116, 0.0002, 1, "x"));

  // windscreen on the raked front wall
  const wsDir = unit2([WS1[0] - WS0[0], WS1[1] - WS0[1]]);
  const wsOut: V2 = [-wsDir[1], wsDir[0]];
  const wsLen = Math.hypot(WS1[0] - WS0[0], WS1[1] - WS0[1]);
  const wsHalfX = GH_HALF - GH_R - 0.0006;
  const wsF = edgeFrame(WS0, wsDir, wsOut, -0.0004);
  b.add("glass", slab(rrect(-wsHalfX, 0.0016, wsHalfX, wsLen - 0.004, 0.0016, 30), 0.00018, 0.00015, 1), wsF);

  // wipers resting at the base of the screen
  for (const [x0, x1] of [
    [-0.0238, -0.0048],
    [0.0012, 0.0202],
  ] as const) {
    const path: V3[] = [xf(wsF, [x0, 0.0031, 0.0008]), xf(wsF, [x1, 0.0041, 0.0008])];
    b.add("trim", tube(path, 0.00028, 5));
  }

  // rear window on the near-vertical back wall
  const rwDir = unit2([RW1[0] - RW0[0], RW1[1] - RW0[1]]);
  const rwOut: V2 = [rwDir[1], -rwDir[0]];
  const rwLen = Math.hypot(RW1[0] - RW0[0], RW1[1] - RW0[1]);
  const rwF = edgeFrame(RW0, rwDir, rwOut, -0.0003);
  b.add("glass", slab(rrect(-0.0205, 0.0018, 0.0205, rwLen - 0.004, 0.001, 45), 0.00018, 0.00015, 1), rwF);

  // Black seals, a high stop light and the satin rear-view mirror.
  b.add("trim", rbox(-0.0204, 0.0204, 0.0326, 0.034, 0.016, 0.0173, 0.0002, 1));
  b.add("trim", rbox(-0.008, 0.008, 0.054, 0.0569, 0.0163, 0.018, 0.0004, 1));
  b.add("red", rbox(-0.0072, 0.0072, 0.0546, 0.0564, 0.0178, 0.0184, 0.0002, 1));
  b.add("satin", rbox(-0.0053, 0.0053, 0.049, 0.052, -0.0145, -0.013, 0.0005, 1));
  b.add("trim", tube([[0, 0.051, -0.0136], [0, 0.054, -0.0136]], 0.00055, 6));
  body.merge(b.warp(greenhouseWarp));

  // Saddle-coloured high backs, separate headrests, dash pad and a three-spoke wheel.
  body.add("liner", rbox(-0.028, 0.028, 0.0328, 0.0336, -0.024, 0.014, 0.0002, 1));
  body.sym("seat", rbox(0.0038, 0.023, 0.0331, 0.0455, 0.003, 0.009, 0.0016, 2, "z", 0.003, 45));
  body.sym("seat", rbox(0.0077, 0.0191, 0.0454, 0.0508, 0.005, 0.0096, 0.0013, 1, "z", 0.002, 45));
  body.sym("liner", rbox(0.007, 0.0198, 0.0336, 0.0441, 0.0025, 0.0041, 0.0006, 1, "z", 0.001, 45));
  body.add("satin", rbox(-0.027, 0.027, 0.033, 0.0374, -0.024, -0.016, 0.0012, 2, "z", 0.002, 45));
  const steering = axisFrame([-0.0134, 0.0384, -0.012], [0, 0.45, 1]);
  const rim: LP[] = [[0.00068, 0.0058], [0, 0.0065], [-0.00068, 0.0058], [0, 0.0051]];
  body.add("trim", lathe(rim, 18, true), steering);
  body.add("trim", cylX(-0.006, 0.0008, 0.0015, 8), steering);
  for (const angle of [0, Math.PI / 2, 1.5 * Math.PI]) {
    const end: V3 = [0, 0.0058 * Math.cos(angle), 0.0058 * Math.sin(angle)];
    body.add("alloy", tube([[0, 0, 0], end], 0.00046, 5), steering);
  }
}

function flare(cz: number): Geo {
  const r = 0.0012;
  const Ri = 0.021 + r;
  const Ro = 0.0256 - r;
  const yc = -0.001 + r;
  const ao = Math.asin((yc - AY) / Ro) / DEG;
  const ai = Math.asin((yc - AY) / Ri) / DEG;
  const outer = arc(cz, AY, Ro, ao, 180 - ao, 10);
  const inner = arc(cz, AY, Ri, 180 - ai, ai, 10);
  const pts: Corner[] = [];
  outer.forEach((p, k) => { pts.push([p[0], p[1], k === 0 || k === outer.length - 1 ? 0.0002 : 0]); });
  inner.forEach((p, k) => { pts.push([p[0], p[1], k === 0 || k === inner.length - 1 ? 0.0002 : 0]); });
  return new Geo().append(slab(roundPoly(pts, 30), 0.00525, r, 2), sideFrame(0.03525));
}

function flareScrews(cz: number): Geo {
  const g = new Geo();
  const head = screwHead(0.0006, 0.0003, 6);
  for (const a of [28, 66, 114, 152]) {
    const rr = 0.0233;
    const z = cz + Math.cos(a * DEG) * rr;
    const y = AY + Math.sin(a * DEG) * rr;
    g.append(head, translate([0.0405, y, z]));
  }
  return g;
}

function bedSide(): Geo {
  const r = 0.0018;
  const R = AR + r;
  const zF = 0.0213;
  const zR = 0.0772;
  const yT = 0.0297;
  const yB = 0.0018;
  const dz = Math.sqrt(R * R - (yB - AY) ** 2);
  const a1 = Math.atan2(yB - AY, dz) / DEG;
  const a0 = 180 - a1;
  const corners: Corner[] = [
    [zF, yB, 0.0002],
    [zF, yT, 0.0012],
    [zR, yT, 0.0012],
    [zR, yB, 0.0002],
    [WZ + dz, yB, 0.0002],
    ...arcInterior(WZ, AY, R, a1, a0, 9),
    [WZ - dz, yB, 0.0002],
  ];
  return new Geo().append(slab(roundPoly(corners, 22), 0.0025, r, 2), sideFrame(0.032));
}

function annulusSector(cz: number, cy: number, ri: number, ro: number, yCut: number, step: number): V2[] {
  const ao = Math.asin((yCut - cy) / ro) / DEG;
  const ai = Math.asin((yCut - cy) / ri) / DEG;
  const pts: Corner[] = [];
  const outer = arc(cz, cy, ro, ao, 180 - ao, step);
  const inner = arc(cz, cy, ri, 180 - ai, ai, step);
  outer.forEach((p, k) => { pts.push([p[0], p[1], k === 0 || k === outer.length - 1 ? 0.0001 : 0]); });
  inner.forEach((p, k) => { pts.push([p[0], p[1], k === 0 || k === inner.length - 1 ? 0.0001 : 0]); });
  return roundPoly(pts, 30);
}

function nose(body: Bucket): void {
  const zF = -0.0765;
  // grille: black panel with satin horizontal bars
  body.add("trim", rbox(-0.0145, 0.0145, 0.0105, 0.0215, zF - 0.0005, zF + 0.0006, 0.0003, 1, "z", 0.0012));
  for (const y of [0.0128, 0.016, 0.0192]) {
    body.add("satin", rbox(-0.0137, 0.0137, y - 0.0005, y + 0.0005, zF - 0.0009, zF - 0.0002, 0.00025, 1, "z", 0.0004));
  }
  body.add("satin", rbox(-0.0006, 0.0006, 0.011, 0.021, zF - 0.0008, zF - 0.0002, 0.00025, 1, "z", 0.0003));
  // square headlights: chrome bezel, domed lens, reflector glint
  const bezel = rbox(0.0172, 0.0278, 0.0113, 0.0208, zF - 0.0007, zF + 0.0004, 0.0004, 1, "z", 0.0012);
  const lens = rbox(0.0182, 0.0268, 0.0121, 0.02, zF - 0.0012, zF, 0.0005, 2, "z", 0.001);
  body.sym("chrome", bezel).sym("lamp", lens);
  // Prismatic ridges catch the window separately from the glowing centres.
  for (const dx of [-0.003, -0.001, 0.001, 0.003]) {
    body.sym("lens", tube([[0.0225 + dx, 0.013, zF - 0.0012], [0.0225 + dx, 0.019, zF - 0.0012]], 0.00016, 5));
  }
  // slim amber indicators wrapping the outer edge of each headlight
  body.sym("amber", rbox(0.0283, 0.0302, 0.0125, 0.0196, zF - 0.0005, zF + 0.0004, 0.0003, 1, "z", 0.0005));
  // bumper, bull bar and the pair of round rally lamps
  body.add("trim", rbox(-0.0365, 0.0365, -0.0005, 0.0065, -0.0825, -0.075, 0.0016, 2, "y", 0.004));
  const bar = roundPath(
    [
      [-0.0255, 0.004, -0.079],
      [-0.0215, 0.0095, -0.0808],
      [0.0215, 0.0095, -0.0808],
      [0.0255, 0.004, -0.079],
    ],
    0.003,
    4,
  );
  body.add("trim", tube(bar, 0.0009, 8));
  for (const cx of [-0.0062, 0.0062]) {
    const f = axisFrame([cx, 0.015, -0.079], [0, 0, -1]);
    const housing = lathe(
      [
        [0.0027, 0],
        [0.0027, 0.004, true],
        [0.002, 0.0042],
        [0.0006, 0.0037],
        [-0.0003, 0.002],
        [-0.0005, 0],
      ],
      14,
    );
    const ring: LP[] = [];
    for (let k = 0; k < 5; k++) {
      const a = (2 * Math.PI * k) / 5;
      ring.push([0.0029 + Math.cos(a) * 0.00045, 0.0039 + Math.sin(a) * 0.00045]);
    }
    const lensDome = lathe(
      [
        [0.0034, 0],
        [0.00332, 0.0018],
        [0.003, 0.0037, true],
        [0.0026, 0.0037, true],
        [0.0026, 0],
      ],
      14,
    );
    body.add("satin", housing, f).add("chrome", lathe(ring, 14, true), f).add("lamp", lensDome, f);
    body.add("trim", rbox(cx - 0.0006, cx + 0.0006, 0.009, 0.0115, -0.0812, -0.08, 0.0002, 1, "z", 0.0002));
  }
  // aluminium skid plate with slots
  const skid = roundPoly(
    [
      [-0.079, 0.0002, 0.0001],
      [-0.066, -0.0101, 0.0015],
      [-0.059, -0.0101, 0.0001],
      [-0.059, -0.0109, 0.0001],
      [-0.0664, -0.0109, 0.0015],
      [-0.0794, -0.0006, 0.0001],
    ],
    15,
  );
  body.add("alloy", slab(skid, 0.012, 0.0003, 1), sideFrame(0));
  const dir = unit2([0.013, -0.0103]);
  const out: V2 = [dir[1], -dir[0]];
  const mid: V2 = [-0.0725, -0.00495];
  const slotF = edgeFrame(mid, dir, out, 0.0013);
  for (const x of [-0.0055, 0, 0.0055]) {
    body.add("trim", slab(rrect(x - 0.0012, -0.0028, x + 0.0012, 0.0028, 0.0008, 30), 0.0002, 0.00015, 1), slotF);
  }
  // cowl panel at the base of the windscreen
  body.add("trim", rbox(-0.027, 0.027, 0.0296, 0.0314, -0.0345, -0.0295, 0.0004, 1, "z", 0.0006));
  // hood fasteners
  const hoodY = (z: number): number => 0.026 + (0.0015 * (z + 0.0725)) / 0.087 + 0.004;
  const head = screwHead(0.0006, 0.0003, 6);
  for (const [x, z] of [
    [0.0255, -0.07],
    [0.0255, -0.041],
  ] as const) {
    body.sym("chrome", new Geo().append(head, frame([x, hoodY(z) - 0.0001, z], [0, 1, 0], [1, 0, 0], [0, 0, -1])));
  }
}

function cabSides(body: Bucket): void {
  // fender flares with fasteners
  for (const cz of [-WZ, WZ]) {
    body.sym("trim", flare(cz)).sym("chrome", flareScrews(cz));
  }
  // rock sliders below the doors
  body.sym("trim", rbox(0.0322, 0.0372, -0.0032, 0.0014, -0.0275, 0.03, 0.0012, 2, "z", 0.0018));
  // door shut lines
  const xs0 = BW - 0.00005;
  const xs1 = BW + 0.0001;
  const line = new Geo()
    .append(rbox(xs0, xs1, 0.0045, 0.027, -0.0282, -0.0279, 0, 1, "x", 0, 90))
    .append(rbox(xs0, xs1, 0.0045, 0.027, 0.0124, 0.0127, 0, 1, "x", 0, 90))
    .append(rbox(xs0, xs1, 0.0044, 0.0047, -0.0282, 0.0127, 0, 1, "x", 0, 90));
  body.sym("trim", line);
  // door handles
  body.sym("chrome", rbox(0.0343, 0.035, 0.0243, 0.0251, 0.0055, 0.0095, 0.0002, 1, "x", 0.0003));
  // mirrors: base, arm, chrome head and glass
  body.sym("trim", rbox(0.03, 0.0347, 0.0298, 0.0334, -0.0277, -0.0237, 0.0006, 1, "z", 0.0008));
  body.sym("trim", tube([[0.0338, 0.0325, -0.0257], [0.0384, 0.0352, -0.0251]], 0.0006, 6));
  body.sym("chrome", rbox(0.0378, 0.0426, 0.0335, 0.0375, -0.026, -0.0238, 0.0006, 1, "z", 0.001));
  body.sym("mirror", rbox(0.0383, 0.0421, 0.0339, 0.0371, -0.0241, -0.0235, 0.0001, 1, "z", 0.0006));
  // fuel filler on the left bed side
  const cap = new Geo().append(cylX(-0.0003, 0.0002, 0.0016, 16), translate([-BW, 0.0215, 0.0285]));
  body.add("chrome", cap);
}

function bed(body: Bucket): void {
  body.sym("paint", bedSide());
  body.add("paint", rbox(-0.03, 0.03, 0.004, 0.0313, 0.0195, 0.0228, 0.0012, 2, "z", 0.0014));
  // floor with notches around the wheel tubs
  const floor: V2[] = [
    [-0.0292, 0.0231],
    [0.0292, 0.0231],
    [0.0292, 0.036],
    [0.0187, 0.036],
    [0.0187, 0.069],
    [0.0292, 0.069],
    [0.0292, 0.0745],
    [-0.0292, 0.0745],
    [-0.0292, 0.069],
    [-0.0187, 0.069],
    [-0.0187, 0.036],
    [-0.0292, 0.036],
  ];
  body.add("liner", slab(floor, 0.001, 0.0003, 1, true), frame([0, 0.0115, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]));
  for (const x of [-0.015, -0.0075, 0, 0.0075, 0.015]) {
    body.add("liner", rbox(x - 0.0007, x + 0.0007, 0.0122, 0.0131, 0.0236, 0.074, 0.0003, 1, "z", 0.0004, 90));
  }
  const tub = slab(annulusSector(WZ, AY, 0.0217, 0.0227, 0.0111, 10), 0.0055, 0.0006, 1);
  body.sym("liner", new Geo().append(tub, sideFrame(0.0245)));
  const side = arc(WZ, AY, 0.022, 43, 137, 9);
  body.sym("liner", new Geo().append(slab(side, 0.0006, 0.0003, 1), sideFrame(0.0192)));
  // rear corner posts, tailgate and lamps
  body.sym("paint", rbox(0.025, 0.0343, 0.0005, 0.0313, 0.0712, 0.0792, 0.0016, 2, "y", 0.0022));
  body.add("paint", rbox(-0.0252, 0.0252, 0.003, 0.0308, 0.0744, 0.0789, 0.0014, 2, "z", 0.0018));
  body.add("paint", rbox(-0.02, 0.02, 0.0085, 0.025, 0.0783, 0.0793, 0.0003, 1, "z", 0.0015));
  body.add("trim", rbox(-0.004, 0.004, 0.0262, 0.028, 0.0784, 0.0794, 0.0003, 1, "z", 0.0008));
  body.sym("chrome", rbox(0.0266, 0.0336, 0.009, 0.0292, 0.0786, 0.0797, 0.0003, 1, "z", 0.001));
  body.sym("red", rbox(0.0272, 0.033, 0.016, 0.0285, 0.079, 0.0801, 0.0004, 1, "z", 0.0008));
  body.sym("amber", rbox(0.0272, 0.033, 0.0124, 0.0156, 0.079, 0.08, 0.0003, 1, "z", 0.0006));
  body.sym("lens", rbox(0.0272, 0.033, 0.0096, 0.012, 0.079, 0.08, 0.0003, 1, "z", 0.0006));
  for (const y of [0.0185, 0.0258]) {
    body.sym("satin", tube([[0.0273, y, 0.0801], [0.0329, y, 0.0801]], 0.00018, 5));
  }
  // rear bumper and hitch
  body.add("trim", rbox(-0.036, 0.036, -0.001, 0.005, 0.076, 0.0825, 0.0016, 2, "y", 0.004));
  body.add("trim", rbox(-0.0028, 0.0028, -0.004, -0.0006, 0.077, 0.0825, 0.0004, 1, "z", 0.0006));
}

// Screen-printed petrol stripes with a cream keyline and stepped wake on the bed.
function livery(body: Bucket): void {
  for (const [mat, y, h] of [["stripe", 0.0221, 0.0029], ["piping", 0.0199, 0.00064]] as const) {
    for (const [a, b] of [[-0.0276, 0.0121], [0.023, 0.065]]) {
      const shift = b > 0.02 ? h * 0.84 : 0;
      const band = slab([[a, y-h/2], [b, y-h/2], [b+shift, y+h/2], [a, y+h/2]], 0.00008, 0, 1);
      body.sym(mat, new Geo().append(band, sideFrame(BW + 0.00006)));
    }
  }
  for (const z of [0.066, 0.0682]) {
    const slash = slab([[z, 0.02065], [z+0.0013, 0.02065], [z+0.0037, 0.02355], [z+0.0024, 0.02355]], 0.00008, 0, 1);
    body.sym("stripe", new Geo().append(slash, sideFrame(BW + 0.00006)));
  }
  // Inset tailgate plaque with a pair of polished raised chevrons.
  body.add("stripe", rbox(-0.019, 0.019, 0.0112, 0.016, 0.0791, 0.0795, 0.00014, 1, "z", 0.0008, 45));
  for (const x of [-0.0024, 0.0006]) {
    const chevron: V2[] = [[x, 0.012], [x+0.0014, 0.012], [x+0.0026, 0.0136], [x+0.0014, 0.0152], [x, 0.0152], [x+0.0012, 0.0136]];
    body.add("piping", slab(chevron, 0.0001, 0, 1), translate([0, 0, 0.07955]));
  }
  // Twin stamped bonnet ribs.
  const line = (z: number, h: number): V3 => [0.013, 0.030 + 0.0015 * (z+0.0725) / 0.087 + h, z];
  body.sym("paint", tube([line(-0.069, -0.00055), line(-0.065, -0.00012), line(-0.036, -0.00012)], 0.00085, 8));
}

function chassis(body: Bucket): void {
  // ladder frame
  body.sym("chassis", rbox(0.0085, 0.0135, -0.0095, -0.0035, -0.043, 0.043, 0.0008, 1, "x", 0.001, 45));
  for (const c of [-0.03, 0.034]) {
    body.add("chassis", rbox(-0.009, 0.009, -0.006, -0.0036, c - 0.002, c + 0.002, 0.0006, 1, "z", 0.0008, 45));
  }
  body.sym("trim", rbox(0.009, 0.013, -0.003, 0.0005, -0.078, -0.0745, 0.0005, 1, "x", 0.0006, 45));
  body.sym("trim", rbox(0.009, 0.013, -0.0045, 0.0005, 0.073, 0.08, 0.0005, 1, "x", 0.0006, 45));
  // differentials with chrome covers and pinion housings
  for (const s of [-1, 1]) {
    const z = s * WZ;
    body.add("chassis", sphere(0.0052, 12, 6), translate([0, WY, z]));
    const cover = lathe(
      [
        [0.0058, 0],
        [0.0056, 0.002],
        [0.0046, 0.0036, true],
        [0.0036, 0.0036, true],
        [0.0036, 0],
      ],
      12,
    );
    body.add("chrome", cover, axisFrame([0, WY, z], [0, 0, s]));
    body.add("chassis", cylX(0, 0.0058, 0.0024, 10), axisFrame([0, WY + 0.0005, z - s * 0.003], [0, 0, -s]));
  }
  // drive shafts with joints
  for (const [a, b] of [
    [[0, -0.009, -0.0444], [0, -0.008, -0.007]],
    [[0, -0.008, 0.017], [0, -0.009, 0.0444]],
  ] as const) {
    body.add("alloy", tube([a, b], 0.001, 6));
    for (const p of [a, b]) body.add("satin", cylX(-0.001, 0.001, 0.0016, 8), axisFrame(p, [0, 0, 1]));
  }
  // transmission, spur cover and motor
  body.add("chassis", rbox(-0.0075, 0.0075, -0.0115, -0.003, -0.007, 0.017, 0.0012, 1, "z", 0.0016));
  body.add("trim", rbox(-0.006, 0.006, -0.006, 0.006, 0.0165, 0.0195, 0.0008, 1, "z", 0.0035));
  const mf = axisFrame([0, 0.001, 0.0195], [0, 0, 1]);
  body.add("alloy", cylX(0, 0.0115, 0.0045, 16), mf);
  for (const x of [0.0035, 0.0075]) body.add("alloy", cylX(x, x + 0.0006, 0.0049, 16), mf);
  body.add("trim", cylX(0.0115, 0.0135, 0.004, 16), mf);
  body.add("chrome", cylX(-0.0006, 0, 0.0012, 10), mf);
  // servo and shock mounts
  body.add("trim", rbox(-0.006, 0.006, -0.009, -0.003, -0.066, -0.059, 0.0006, 1, "z", 0.0008, 45));
  for (const z of [-WZ, WZ]) body.sym("trim", rbox(0.018, 0.024, 0.0125, 0.0186, z - 0.0035, z + 0.0035, 0.0005, 1, "z", 0.0007, 45));
  // Stamped shock bridges and triangulated tower braces locate each coil.
  for (const z of [-WZ,WZ]) {
    body.add("alloy", rbox(-.021,.021,.0128,.0154,z-.002,z+.002,.00046,1,"x",.0007));
    for(const side of [-1,1]){
      body.add("chassis",tube([[side*.011,-.005,z*.73],[side*.016,.014,z]],.0018,8));
      body.add("satin",tube([[side*.011,-.005,z*.75],[side*.010,-.005,z]],.0017,8));
      body.add("chrome",sphere(.0016,6,4),translate([side*.021,.0185,z]));
    }
  }
  // Strapped pack, controller, heat sink and two braided motor leads.
  body.add("stripe", rbox(-.013,.013,-.003,.007,-.036,-.009,.0007,1,"x",.0012,90));
  for (const z of [-.030,-.015]) body.add("satin",rbox(-.0136,.0136,-.003,.0076,z-.0016,z+.0016,.0003,1,"y",.0005,90));
  body.add("amber",rbox(-.010,.010,.007,.00725,-.024,-.021,.0001,1,"y",.0003,90));
  body.add("satin",rbox(-.012,.012,-.003,.003,-.005,.014,.0005,1,"x",.0009,90));
  for(let i=-3;i<=3;i++)body.add("alloy",rbox(i*.0026-.00065,i*.0026+.00065,.003,.005,-.004,.012,.00025,1,"x",.00032,90));
  for(const side of [-1,1]) body.add(side===1?"red":"amber",tube(roundPath([[side*.010,.006,-.010],[side*.014,.008,.003],[side*.012,.010,.021],[side*.004,.002,.030]],.003,3),.00078,6));
  // exhaust exiting under the rear bumper
  body.add("alloy", cylX(0, 0.012, 0.0022, 12), axisFrame([0.0158, -0.0028, 0.02], [0, 0, 1]));
  const ex = roundPath(
    [
      [0.0158, -0.0028, 0.031],
      [0.016, -0.003, 0.04],
      [0.0168, -0.0035, 0.07],
      [0.018, -0.004, 0.0775],
    ],
    0.006,
    3,
  );
  body.add("alloy", tube(ex, 0.0009, 6));
  body.add("chrome", cylX(0, 0.0032, 0.0011, 12), axisFrame([0.018, -0.004, 0.0773], [0, 0, 1]));
}

function bodyWarp(p: V3): V3 {
  const u = Math.min(1, Math.abs(p[0]) / BW);
  const crown = 0.0006 * (1 - u * u) * smooth01((p[1] - 0.02) / 0.008) * smooth01((-0.0305 - p[2]) / 0.005);
  return [p[0], p[1] + crown, p[2]];
}

function body(): Bucket {
  const b = new Bucket();
  b.add("paint", cabLower());
  greenhouse(b);
  nose(b);
  cabSides(b);
  bed(b);
  livery(b);
  b.warp(bodyWarp);
  // front wheel-well liners close the arch tunnel
  const plate: Corner[] = [];
  const a0 = Math.asin((0.0008 - AY) / 0.0193) / DEG;
  for (const p of arc(-WZ, AY, 0.0193, a0, 180 - a0, 8)) plate.push([p[0], p[1], 0]);
  b.sym("trim", new Geo().append(slab(roundPoly(plate), 0.0006, 0.0003, 1), sideFrame(0.0155)));

  return b;
}

// ---------------------------------------------------------------- wheel (authored outboard = +X)

function wheel(): Bucket {
  const b = new Bucket();
  const tire: LP[] = [
    [0.006, 0.008, true],
    [0.0064, 0.0086],
    [0.0071, 0.0096],
    [0.0074, 0.0106],
    [0.0072, 0.0116],
    [0.0066, 0.0123],
    [0.0056, 0.0127],
    [-0.0056, 0.0127],
    [-0.0066, 0.0123],
    [-0.0072, 0.0116],
    [-0.0074, 0.0106],
    [-0.0071, 0.0096],
    [-0.0064, 0.0086],
    [-0.006, 0.008, true],
  ];
  b.add("rubber", lathe(tire, 32, true));
  // chunky staggered shoulder lugs, chevron skew
  const lugCore: V2[] = [
    [-0.0008, 0.0122],
    [0.0055, 0.0122],
    [0.0074, 0.0104],
    [0.0076, 0.0122],
    [0.0057, 0.01399],
    [-0.0008, 0.01399],
  ];
  const lug = slab(lugCore, 0.0016, 0, 1, true);
  const lugM = new Geo().append(lug, MIRROR_X);
  const pitches = 16;
  for (let k = 0; k < pitches; k++) {
    for (const side of [1, -1]) {
      const th0 = (2 * Math.PI * k) / pitches + (side < 0 ? Math.PI / pitches : 0);
      const g = side > 0 ? lug : lugM;
      b.add(
        "rubber",
        g.warp((p) => {
          const th = th0 + (p[2] + 0.35 * p[0]) / 0.0135;
          return [p[0], p[1] * Math.cos(th), p[1] * Math.sin(th)];
        }),
      );
    }
  }
  // Raised compound stripe moulded into the shoulder. Leave the tread radius alone.
  b.add("sidewall", lathe([[0.00748, 0.00982, true], [0.00762, 0.01027, true],
    [0.007, 0.01027, true], [0.007, 0.00982, true]], 32, true));
  // white dish steel wheel
  const rim: LP[] = [
    [0.0057, 0],
    [0.0053, 0.0013],
    [0.0049, 0.0017, true],
    [0.0049, 0.0037, true],
    [0.004, 0.0045],
    [0.0037, 0.006],
    [0.0042, 0.0072],
    [0.0057, 0.0081],
    [0.0068, 0.0087],
    [0.0064, 0.0092, true],
    [0.0058, 0.0084, true],
    [-0.0058, 0.0084, true],
    [-0.0068, 0.0089, true],
    [-0.0066, 0.0072, true],
    // Recess for the fixed kingpin, with a spherical seat concentric with steering.
    [-0.0042, 0.0058, true],
    [-0.00566, 0.00566],
    [-0.00693, 0.004],
    [-0.00773, 0.00207],
    [-0.008, 0],
  ];
  b.add("wheel", lathe(rim, 32));
  // dark relief holes in the dish
  const hole = cylX(0.0034, 0.0041, 0.0006, 6);
  for (let k = 0; k < 6; k++) {
    const a = (2 * Math.PI * (k + 0.5)) / 6;
    b.add("rubber", hole, translate([0, Math.cos(a) * 0.006, Math.sin(a) * 0.006]));
  }
  // lug nuts
  const nut = lathe(
    [
      [0.0057, 0],
      [0.0057, 0.00055, true],
      [0.0047, 0.00055, true],
      [0.0047, 0],
    ],
    6,
    false,
    Math.PI / 6,
  );
  for (let k = 0; k < 5; k++) {
    const a = (2 * Math.PI * k) / 5;
    b.add("chrome", nut, translate([0, Math.cos(a) * 0.0027, Math.sin(a) * 0.0027]));
  }

  return b;
}

// ---------------------------------------------------------------- suspension corner (authored for +X side)

function coilPath(cx: number, cz: number, y0: number, y1: number, R: number, wire: number): V3[] {
  const turns = 5.5;
  const e = 0.75;
  const pe = 2 * wire + 0.0001;
  const H = y1 - y0 - 2 * wire;
  const pm = (H - 2 * e * pe) / (turns - 2 * e);
  const perTurn = 10;
  const n = Math.ceil(turns * perTurn);
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (turns * i) / n;
    const h = t < e ? t * pe : t > turns - e ? H - (turns - t) * pe : e * pe + (t - e) * pm;
    const a = 2 * Math.PI * t;
    out.push([cx + R * Math.cos(a), y0 + wire + h, cz + R * Math.sin(a)]);
  }
  return out;
}

function springCorner(front: boolean): Bucket {
  const b = new Bucket();
  const cx = front ? -0.0152 : -0.014;
  const up = axisFrame([cx, 0, 0], [0, 1, 0]);
  // The coil compresses between two rigid collars. The chrome rod retracts into
  // the damper barrel, which travels with the hub. All coordinates at static load.
  b.add("coil", tube(coilPath(cx, 0, 0.003, 0.021, 0.00255, 0.00049), 0.00049, 5));
  b.add("alloy", cylX(0.0024, 0.009, 0.00156, 10), up);
  b.add("alloy", cylX(0.0024, 0.003, 0.0032, 12), up);
  b.add("alloy", cylX(0.008, 0.0088, 0.00185, 10), up);
  b.add("chrome", cylX(0.006, 0.021, 0.00074, 10), up);
  b.add("satin", cylX(0.021, 0.0217, 0.0032, 12), up);
  b.add("satin", cylX(0.0217, 0.023, 0.00175, 10), up);

  // Short upright keeps the outer pivot inside the swept rim at both steering stops.
  b.add("trim", rbox(cx - 0.001, -0.00955, -0.0022, 0.0025, -0.0013, 0.0013, 0.00045, 1, "z", 0.0007));
  b.add("trim", sphere(0.0015, 8, 4), translate([-0.011, 0, 0]));
  b.add("trim", cylX(-0.0107, -0.0079, 0.0008, 8));
  // The fork straddles the half shaft. Its pin sits across the upright.
  b.add("trim", cylX(-0.0032, 0.0032, 0.0011, 8), axisFrame([-0.014, 0, 0], [0, 0, 1]));
  // Half shaft and paired radius rods pivot together about the differential.
  b.add("chassis", cylX(-0.034, -0.014, 0.00145, 10));
  for (const sign of [-1, 1]) {
    b.add("chassis", tube([[-0.014, 0, sign * 0.0027], [-0.034, 0, sign * 0.004]], 0.00082, 6));
  }
  return b;
}

// ---------------------------------------------------------------- output

function round(v: number, q: number): number {
  const r = Math.round(v * q) / q;
  return r === 0 ? 0 : r;
}

function toMeshes(group: string, b: Bucket, m?: Mat): Mesh[] {
  const out: Mesh[] = [];
  const names = [...b.geos.keys()].sort();
  for (const name of names) {
    const src = b.geos.get(name);
    if (!src) throw new Error("Missing geometry group");
    const g = m ? new Geo().append(src, m) : src;
    if (g.triCount === 0) continue;
    const mat = MATS[name];
    out.push({
      group,
      color: mat.color,
      roughness: mat.roughness,
      metallic: mat.metallic,
      positions: g.p.map((v) => round(v, 1e7)),
      normals: g.n.map((v) => round(v, 1e5)),
      indices: g.i.slice(),
    });
  }
  return out;
}

/** The Wharfbuggy pickup: body, four wheels and four suspension groups. */
export function car(): Mesh[] {
  const w = wheel();
  const frameParts = new Bucket();
  chassis(frameParts);
  const sF = springCorner(true);
  const sR = springCorner(false);
  return [
    ...toMeshes("body", body()),
    ...toMeshes("body", frameParts).map(m=>({...m,color:hardware[m.color]??m.color})),
    ...toMeshes("fl", w, MIRROR_X),
    ...toMeshes("fr", w),
    ...toMeshes("rl", w, MIRROR_X),
    ...toMeshes("rr", w),
    ...toMeshes("sfl", sF, MIRROR_X),
    ...toMeshes("sfr", sF),
    ...toMeshes("srl", sR, MIRROR_X),
    ...toMeshes("srr", sR),
  ];
}
