import type { Mesh } from "./types";

// Author in millimetres on the model maker's bench. Only the mesh writer converts to metres.
export type V = [number, number, number];
export type Paint = readonly [string, number, number];
const paint = (color: string, roughness = 0.78, metallic = 0): Paint => [color, roughness, metallic];

// Reuse the workshop's wood, enamel, brass and tin in the little model, too.
export const p = {
  black: paint("#20262b"), tar: paint("#353b42"), road: paint("#484c51"), fleck: paint("#5a5b5b"),
  iron: paint("#34434a", 0.48, 0.47), steel: paint("#879699", 0.41, 0.62),
  tin: paint("#d0cebd", 0.38, 0.45), brass: paint("#e8ab51", 0.34, 0.6),
  red: paint("#dd3925", 0.43, 0.16), vermilion: paint("#fa5730", 0.4, 0.18),
  oxide: paint("#922d20", 0.56, 0.2), yellow: paint("#f8b837", 0.53),
  ivory: paint("#fff5dc"), linen: paint("#e2d7bb"), glow: paint("#ffdf89", 0.26),
  sea: paint("#146479", 0.24), shoal: paint("#238592", 0.32),
  wave: paint("#49a8ac", 0.3), foam: paint("#a4dcd2", 0.33),
  jade: paint("#196467", 0.54), teal: paint("#298884", 0.51), verdigris: paint("#58aaa0", 0.55),
  glass: paint("#254352", 0.18, 0.13), sky: paint("#afd5df", 0.28),
  basalt: paint("#5c5550"), shale: paint("#877c70"), granite: paint("#a79781"),
  sand: paint("#c6b59b"), flint: paint("#766b62"),
  pine: paint("#193e35"), spruce: paint("#2d5740"), cypress: paint("#47704c"),
  olive: paint("#728143"), moss: paint("#939b52"), grass: paint("#b8b962"), hay: paint("#d9bf77"),
  bark: paint("#523628"), umber: paint("#704732"), cedar: paint("#905737"),
  cherry: paint("#ab6640"), oak: paint("#c28953"), maple: paint("#dca369"), birch: paint("#efc48c"),
  sage: paint("#738877", 0.54, 0.11), deepSage: paint("#415d52", 0.5, 0.12),
  putty: paint("#b4997c"), wall: paint("#d4bea0"), dusk: paint("#918275"),
};

export const tau = Math.PI * 2;
export const add = (a: V, b: V): V => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
export const sub = (a: V, b: V): V => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
export const scale = (a: V, n: number): V => [a[0]*n, a[1]*n, a[2]*n];
export const cross = (a: V, b: V): V =>
  [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
export const unit = (a: V) => scale(a, 1 / Math.hypot(...a));
export const up: V = [0, 1, 0];
export const ring = (n: number, fn: (angle: number, i: number) => V, phase = 0) =>
  Array.from({length: n}, (_, i) => fn(phase + tau * i / n, i));

function axes(z: V) {
  const x = unit(cross(Math.abs(z[1]) > 0.98 ? [0, 0, 1] : up, z));
  return {x, y: cross(z, x)};
}

export class Model {
  private materials = new Map<Paint, Mesh>();
  private seed = 12813;

  random(lo = 0, hi = 1) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return lo + (hi - lo) * this.seed / 0x100000000;
  }

  pick(choices: readonly Paint[]) {
    return choices[Math.floor(this.random(0, choices.length))];
  }

  meshes() { return Array.from(this.materials.values()); }

  // Convex planar polygons, wound CCW as seen from their exposed side.
  face(color: Paint, ...points: V[]) {
    const [a, b, c] = [points[0], points[1], points[2]];
    const normal = unit(cross(sub(b, a), sub(c, a))).map(v => Math.round(v * 1e5) / 1e5);
    let mesh = this.materials.get(color);
    if (!mesh) {
      const [hex, roughness, metallic] = color;
      mesh = { group: "world", color: hex, roughness, metallic, positions: [], normals: [], indices: [] };
      this.materials.set(color, mesh);
    }
    const start = mesh.positions.length / 3;
    for (const point of points) {
      for (const v of point) mesh.positions.push(Math.round(v * 1000) / 1e6);
      mesh.normals.push(...normal);
    }
    for (let i = 2; i < points.length; i++) mesh.indices.push(start, start+i-1, start+i);
  }

  tile(color: Paint, x: number, y: number, z: number, w: number, d: number) {
    const a = w / 2, b = d / 2;
    this.face(color, [x-a,y,z-b], [x-a,y,z+b], [x+a,y,z+b], [x+a,y,z-b]);
  }

  // Ring order follows the outward normal of the end cap.
  loft(color: Paint, start: V[], end: V[], caps = true) {
    for (let i = 0; i < start.length; i++) {
      const j = (i + 1) % start.length;
      this.face(color, start[i], start[j], end[j], end[i]);
    }
    if (caps) {
      this.face(color, ...start.slice().reverse());
      this.face(color, ...end);
    }
  }

  box(color: Paint, x: number, y: number, z: number, w: number, h: number, d: number) {
    const a = w/2, b = h/2;
    const layer = (k: number): V[] => [[x-a,y-b,k], [x+a,y-b,k], [x+a,y+b,k], [x-a,y+b,k]];
    this.loft(color, layer(z-d/2), layer(z+d/2));
  }

  beam(color: Paint, a: V, b: V, width: number, height = width) {
    const {x, y} = axes(unit(sub(b, a)));
    const u = scale(x, width/2), v = scale(y, height/2);
    const layer = (q: V) => [sub(sub(q,u),v), sub(add(q,u),v), add(add(q,u),v), add(sub(q,u),v)];
    this.loft(color, layer(a), layer(b));
  }

  rod(color: Paint, a: V, b: V, r: number, n = 8, tip = r) {
    const {x, y} = axes(unit(sub(b, a)));
    const layer = (q: V, radius: number) => ring(n, t =>
      add(q, add(scale(x, Math.cos(t)*radius), scale(y, Math.sin(t)*radius))));
    this.loft(color, layer(a, r), layer(b, tip));
  }

  post(color: Paint, x: number, z: number, bottom: number, top: number, radius: number, n = 8, tip = radius) {
    this.rod(color, [x,bottom,z], [x,top,z], radius, n, tip);
  }
}
