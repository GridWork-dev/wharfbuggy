import { clubHall } from "./outer-shop";
import type { Mesh } from "./types";
import { Model, p, type Paint, type V } from "./world-geometry";
import { rail } from "./world-quay";
import { BASIN, HALF, HAZARDS, JUMP, LENGTH, SEGS, SHOULDER, TABLE, height, pointAt } from "./outer-course";

// The Breakwater Outer course: a 22.7 m clockwise loop on a big sunlit diorama
// table. The plan lives in metres in ./outer-course; Model authors millimetres.
const MM = 1000;

// Walk the loop at an even arc-length step. Returns [x, z, heading, segment].
function stations(step: number) {
  const n = Math.ceil(LENGTH / step), ds = LENGTH / n;
  const out: [number, number, number, number][] = [];
  let i = 0, base = 0;
  for (let k = 0; k < n; k++) {
    const d = k * ds;
    while (d > base + SEGS[i].len && i < SEGS.length - 1) base += SEGS[i++].len;
    const [x, z, t] = pointAt(SEGS[i], d - base);
    out.push([x, z, t, i]);
  }
  return out;
}

/** Closed racing line in metres: [x, z], spacing about 0.05 m, first point is the spawn. */
export function line(): [number, number][] {
  return stations(0.05).map(([x, z]) => [x, z]);
}

const at = (x: number, z: number, lift = 0): V => [x * MM, (height(x, z) + lift) * MM, z * MM];

// Lateral cuts of the ribbon, metres to the right of the centreline.
const CUTS = [-0.7, -0.56, -0.43, -0.37, -0.31, -HALF, -0.2, -0.1, -0.012, 0.012, 0.1, 0.2, HALF, 0.31, 0.37, 0.43, 0.56, 0.7];

function ribbon(m: Model) {
  const st = stations(0.02);
  const rise = SEGS.slice(0,JUMP).reduce((sum,seg)=>sum+seg.len,0);
  for (let k = 0; k < st.length; k++) {
    const a = st[k], b = st[(k + 1) % st.length];
    const seg = SEGS[a[3]];
    const edge = (q: typeof a, r: number) => at(q[0] + Math.cos(q[2]) * r, q[1] + Math.sin(q[2]) * r);
    for (let j = 0; j < CUTS.length - 1; j++) {
      const r0 = CUTS[j], r1 = CUTS[j + 1], mid = Math.abs((r0 + r1) / 2);
      let color: Paint;
      if (mid > SHOULDER) color = p.olive;
      else if (mid > 0.31) color = p.sand;
      else if (mid > HALF) color = seg.k ? ((k >> 2) % 2 ? p.red : p.ivory) : p.linen;
      else if (seg.kind === "timber") color = (k >> 1) % 3 === 0 ? p.maple : (k >> 1) % 3 === 1 ? p.oak : p.cherry;
      else if (seg.kind === "gravel") color = (k * 7 + j * 3) % 5 < 2 ? p.flint : p.shale;
      else if (seg.kind === "cobble") color = ((k >> 1) + j) % 2 ? p.granite : p.putty;
      else if (mid < 0.02) color = (k % 6 < 3) && !seg.k ? p.linen : p.road;
      else color = p.road;
      const station=k*LENGTH/st.length-rise;
      if(a[3]===JUMP && station>0.85 && station<2.24){
        if (mid>HALF && mid<0.31) color=(k>>2)%2?p.yellow:p.jade;
        if (mid<0.02) color=p.road;
      }
      // Start/finish checker 0.3 m ahead of the spawn.
      if (mid <= HALF && a[3] === 0 && k >= 15 && k < 19) color = (k + j) % 2 ? p.black : p.ivory;
      m.face(color, edge(a, r0), edge(a, r1), edge(b, r1), edge(b, r0));
    }
  }
}

// Follow the uphill surface with short paint segments. Leave the crest
// clear so the end of the chevrons reads as a takeoff from chase height.
function rollerMarks(m: Model) {
  function surface(s:number,r:number) {
    const [x,z,t]=pointAt(SEGS[JUMP],s);
    return at(x+Math.cos(t)*r,z+Math.sin(t)*r,0.00065);
  }
  for(const s of [1.06,1.19,1.32,1.45]) {
    for (const side of [-1,1]) {
      for(let i=0;i<10;i++) {
        function end(n:number,ds:number){return surface(s+ds-0.084*n/10,side*n*0.019)}
        const quad=[end(i,0),end(i+1,0),end(i+1,0.026),end(i,0.026)];
        m.face(p.yellow,...(side===1?quad:quad.reverse()));
      }
    }
  }
}

// Coarse turf under the ribbon, dropped 3 mm so the finer road always wins.
function ground(m: Model) {
  const cell = 0.15;
  const nx = Math.round((TABLE.x1 - TABLE.x0) / cell), nz = Math.round((TABLE.z1 - TABLE.z0) / cell);
  const dx = (TABLE.x1 - TABLE.x0) / nx, dz = (TABLE.z1 - TABLE.z0) / nz;
  const g = (x: number, z: number): V => [x * MM, (height(x, z, false) - 0.003) * MM, z * MM];
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x = TABLE.x0 + i * dx, z = TABLE.z0 + j * dz;
      m.face(p.olive, g(x, z), g(x, z + dz), g(x + dx, z + dz), g(x + dx, z));
    }
  }
}

// Timber frame of the diorama table, a low steel rail on three sides and a
// granite breakwater wall on the sea side (x0).
function table(m: Model) {
  const { x0, x1, z0, z1, wall } = TABLE;
  const w = wall * MM, X0 = x0 * MM, X1 = x1 * MM, Z0 = z0 * MM, Z1 = z1 * MM;
  m.box(p.cedar, (X0 + X1) / 2, -40, Z0 - w / 2 - 40, X1 - X0 + 2 * w + 160, 80, 80);
  m.box(p.cedar, (X0 + X1) / 2, -40, Z1 + w / 2 + 40, X1 - X0 + 2 * w + 160, 80, 80);
  m.box(p.cedar, X1 + w / 2 + 40, -40, 0, 80, 80, Z1 - Z0 + w);
  m.box(p.oak, (X0 + X1) / 2, -6, Z0 - w / 2, X1 - X0, 12, w);
  m.box(p.oak, (X0 + X1) / 2, -6, Z1 + w / 2, X1 - X0, 12, w);
  m.box(p.oak, X1 + w / 2, -6, 0, w, 12, Z1 - Z0);
  const fence = (a: V, b: V) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 300);
    for (let i = 0; i < n; i++) {
      const f = (t: number): V => [a[0] + (b[0] - a[0]) * t, 0, a[2] + (b[2] - a[2]) * t];
      rail(m, f(i / n), f((i + 1) / n), true, 60);
    }
  };
  fence([X0, 0, Z0], [X1, 0, Z0]);
  fence([X1, 0, Z0], [X1, 0, Z1]);
  fence([X1, 0, Z1], [X0, 0, Z1]);

  // Breakwater: dressed granite blocks with a sand coping, boulders and sea outside.
  for (let z = Z0; z < Z1; z += 200) {
    m.box((z / 200) % 2 ? p.granite : p.shale, X0 - w / 2, 25, z + 100, w, 70, 196);
  }
  m.box(p.sand, X0 - w / 2, 63, 0, w + 10, 6, Z1 - Z0);
  for (let z = Z0 + 60; z < Z1; z += 140) {
    const r = m.random(26, 44);
    m.box(m.pick([p.basalt, p.flint, p.shale]), X0 - w - r - m.random(0, 40), -12 + r / 3, z + m.random(-30, 30), r * 1.6, r, r * 1.4);
  }
  m.face(p.sea, [X0 - 2200, -24, Z0 - 600], [X0 - 2200, -24, Z1 + 600], [X0 - w, -24, Z1 + 600], [X0 - w, -24, Z0 - 600]);
  for (let i = 0; i < 9; i++) {
    const x = X0 - 260 - i * 220, z = Z0 + m.random(0, Z1 - Z0 - 900);
    m.face(i % 2 ? p.wave : p.foam, [x - 6, -23, z], [x - 6, -23, z + 700], [x + 6, -23, z + 700], [x + 6, -23, z]);
  }
}

function landmarks(m: Model) {
  const [shop, crane, crates, skiff, light] = HAZARDS.map(([x, z, w, d, h]) => ({ x: x * MM, z: z * MM, w: w * MM, d: d * MM, h: h * MM }));

  // Net loft workshop: lime-washed walls, oxide gable roof, sunlit windows.
  {
    const { x, z, w, d, h } = shop, eave = h * 0.62;
    m.box(p.wall, x, eave / 2, z, w, eave, d);
    const a: V = [x - w / 2 - 12, eave, z - d / 2 - 12], b: V = [x + w / 2 + 12, eave, z - d / 2 - 12];
    const c: V = [x + w / 2 + 12, eave, z + d / 2 + 12], e: V = [x - w / 2 - 12, eave, z + d / 2 + 12];
    const r0: V = [x - w / 2 - 12, h, z], r1: V = [x + w / 2 + 12, h, z];
    m.face(p.oxide, a, r0, r1, b);
    m.face(p.oxide, c, r1, r0, e);
    m.face(p.wall, [x - w / 2, eave, z - d / 2], [x - w / 2, eave, z + d / 2], [x - w / 2, h - 4, z]);
    m.face(p.wall, [x + w / 2, eave, z + d / 2], [x + w / 2, eave, z - d / 2], [x + w / 2, h - 4, z]);
    for (const dx of [-0.3, 0, 0.3]) m.box(dx ? p.glow : p.deepSage, x + dx * w, dx ? eave * 0.55 : eave * 0.35, z + d / 2 + 1, dx ? 60 : 70, dx ? 50 : eave * 0.7, 3);
    m.box(p.basalt, x + w * 0.3, h + 10, z - d * 0.2, 30, 70, 30);
    for (let i = 0; i < 6; i++) m.post(p.umber, x - w / 2 - 80 - i * 70, z + d / 2 + 40, 0, 120, 5, 6);
    m.beam(p.jade, [x - w / 2 - 80, 100, z + d / 2 + 40], [x - w / 2 - 430, 100, z + d / 2 + 40], 3, 60);
  }
  // Harbor crane: yellow plinth, lattice mast and a jib reaching over the basin.
  {
    const { x, z, w, h } = crane;
    m.box(p.granite, x, 15, z, w, 30, w);
    m.box(p.yellow, x, 60, z, w * 0.7, 60, w * 0.7);
    m.box(p.oxide, x, 130, z + 40, 90, 70, 110);
    m.beam(p.yellow, [x, 90, z], [x, h + 220, z], 36, 36);
    m.beam(p.yellow, [x, h + 200, z + 120], [x - 980, h + 140, z + 700], 28, 34);
    m.beam(p.iron, [x, h + 260, z], [x - 980, h + 160, z + 700], 4, 4);
    m.rod(p.iron, [x - 900, h + 140, z + 650], [x - 900, 180, z + 650], 1.6, 5);
    m.box(p.red, x - 900, 170, z + 650, 26, 22, 26);
  }
  // Crate stack and fuel drums.
  {
    const { x, z, w, d } = crates, s = Math.min(w, d) / 2;
    for (const [dx, dz, y] of [[-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 1, 0], [-0.5, 0, 1], [0.5, 0, 1]])
      m.box(y ? p.cedar : p.oak, x + dx * (w / 2 - s / 2), s / 2 + y * s, z + dz * (d / 2 - s / 2), s * 0.96, s * 0.96, s * 0.96);
    for (const dz of [-40, 40]) m.post(p.red, x + w / 2 + 70, z + dz, 0, 70, 26, 10);
  }
  // Skiff resting on its cradle.
  {
    const { x, z, w, d, h } = skiff;
    for (const dx of [-0.3, 0.3]) m.box(p.umber, x + dx * w, 20, z, 16, 40, d);
    m.box(p.teal, x, 52, z, w * 0.8, h - 40 - 14, d);
    m.box(p.teal, x + w * 0.45, 56, z, w * 0.1, h - 40 - 24, d * 0.6);
    m.box(p.ivory, x, h - 6, z, w * 0.9, 6, d * 0.9);
  }
  // Lighthouse on the breakwater head.
  {
    const { x, z, w, h } = light, r = w / 2;
    m.post(p.granite, x, z, -24, 60, r * 1.25, 12);
    for (let i = 0; i < 6; i++) m.post(i % 2 ? p.red : p.ivory, x, z, 60 + i * (h - 260) / 6, 60 + (i + 1) * (h - 260) / 6, r * (1 - i * 0.05), 14, r * (1 - (i + 1) * 0.05));
    m.post(p.glow, x, z, h - 200, h - 110, r * 0.62, 12);
    m.post(p.iron, x, z, h - 110, h - 80, r * 0.8, 12);
    m.post(p.red, x, z, h - 80, h, r * 0.72, 12, 4);
  }
  // Harbor basin: still water inside a low granite rim, two moored boats.
  {
    const bx = BASIN.x * MM, bz = BASIN.z * MM, bw = BASIN.w * MM, bd = BASIN.d * MM, rim = BASIN.rim * MM, rh = BASIN.high * MM;
    m.tile(p.shoal, bx, 1, bz, bw, bd);
    m.tile(p.sea, bx, 1.5, bz, bw - 120, bd - 120);
    m.box(p.granite, bx, rh / 2, bz - bd / 2, bw + rim, rh, rim);
    m.box(p.granite, bx, rh / 2, bz + bd / 2, bw + rim, rh, rim);
    m.box(p.granite, bx - bw / 2, rh / 2, bz, rim, rh, bd - rim);
    m.box(p.granite, bx + bw / 2, rh / 2, bz, rim, rh, bd - rim);
    for (const [dx, dz, c] of [[-0.25, -0.2, p.red], [0.2, 0.15, p.verdigris]] as const) {
      m.box(c, bx + dx * bw, 8, bz + dz * bd, 220, 16, 70);
      m.box(p.linen, bx + dx * bw + 20, 22, bz + dz * bd, 70, 14, 50);
      m.post(p.birch, bx + dx * bw - 40, bz + dz * bd, 16, 150, 2.5, 5);
    }
    for (let i = 0; i < 5; i++) m.post(p.bark, bx - bw / 2 + 120 + i * 300, bz - bd / 2 - 50, 0, 40, 8, 6);
  }
}

// A sparse strip of model grass and flowers. Keep the racing surface and
// recovery shoulders clear, with clusters low enough to drive right over.
function verge(m: Model) {
  for (const [x,z,t] of stations(0.095)) {
    for(const side of [-1,1]) {
      if (m.random()<0.33) continue;
      const r=side*m.random(0.46,0.66);
      const u=x+Math.cos(t)*r, v=z+Math.sin(t)*r;
      for(let i=0;i<7;i++) {
        const a=u+m.random(-0.042,0.042), b=v+m.random(-0.04,0.04);
        const [px,y,pz]=at(a,b,-0.001);
        const h=m.random(5,17), w=m.random(2,6);
        const c=i===1&&m.random()<0.38?m.pick([p.ivory,p.yellow]):m.pick([p.moss,p.cypress,p.spruce]);
        const tip:V=[px+m.random(-2,2),y+h,pz+m.random(-3,3)];
        const q:V=[px+w,y,pz-w*0.6], l:V=[px-w,y,pz+w*0.6];
        m.face(c,l,q,tip);
        m.face(c,q,l,tip);
      }
    }
  }
}

export function outer(): Mesh[] {
  const m = new Model();
  ribbon(m);
  rollerMarks(m);
  ground(m);
  table(m);
  landmarks(m);
  clubHall(m);
  verge(m);
  return m.meshes();
}
