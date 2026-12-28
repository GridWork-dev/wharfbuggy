import type { Mesh } from "./types";
import { Model, p, ring, type Paint, type V } from "./world-geometry";
import { coast } from "./world-coast";
import { harbor } from "./world-harbor";
import { quay, rail } from "./world-quay";
import { workshop } from "./world-shop";

// r measures out from the stadium spine. s increases in the direction of travel.
type Path = (s: number, r: number, y: number) => V;

function road(m: Model) {
  function section(at: Path, a: number, b: number, turn: boolean, index: number, openInner = false, openOuter = false) {
    function band(color: Paint, inner: number, outer: number, y: number) {
      m.face(color, at(a,outer,y), at(a,inner,y), at(b,inner,y), at(b,outer,y));
    }
    band(p.road, 205, 415, 0);
    for (const side of [-1, 1]) {
      const r = 310 + side * 105, edge = r + side * 18;
      band(p.tar, Math.min(r,edge), Math.max(r,edge), 0);
      const open = side < 0 ? openInner : openOuter;
      const stripe = r - side * 6;
      if (!open || index%3 === 1) band(p.linen, stripe-1.65, stripe+1.65, 0.28);
      if (open) continue;

      // A masonry cutwater under the overhanging cap. A dark reveal separates each stone.
      const e = (s: number, y: number, inset = 0) => at(s,edge-side*inset,y);
      const wall = [e(a,-51), e(b,-51), e(b,-7), e(a,-7)];
      const coping = [e(a,-7), e(b,-7), e(b,0), e(a,0)];
      m.face(index%3 === 0 ? p.flint : p.shale, ...(side > 0 ? wall.reverse() : wall));
      m.face(p.sand, ...(side > 0 ? coping.reverse() : coping));

      const curb = (s: number): V[] => [e(s,0,1), e(s,0,16), e(s,5,16), e(s,5,1)];
      const start = curb(a+(b-a)*0.019), end = curb(b-(b-a)*0.019);
      const apex = turn && index >= 8 && index < 40;
      const paint = apex ? (index%4 < 2 ? p.red : p.ivory) : (index%5 ? p.sand : p.granite);
      m.loft(paint, side > 0 ? start.reverse() : start, side > 0 ? end.reverse() : end);
      if (turn && side > 0) {
        if (index % 2 === 0) {
          const [x,,z] = e(a,0,8);
          m.box(p.steel,x,12,z,4.6,23,4.6);
          m.box(index%4 ? p.tin : p.yellow,x,24,z,5,3,5);
        }
        m.beam(p.tin,e(a,18,8),e(b,18,8),2.5,5);
      }
    }
  }

  for (const side of [-1,1]) {
    const turn: Path = (s,r,y) => [side*r*Math.cos(s), y, side*(550+r*Math.sin(s))];
    const step = Math.PI/48;
    for (let i = 0; i < 48; i++) {
      const t = i*step;
      section(turn, t, t+step, true, i, side > 0, side > 0 && i >= 40);
      if (side < 0) {
        rail(m, turn(t,195,0), turn(t+step,195,0), i%3 === 0);
      }
      if (i%4 === 1) {
        for (let k = 0; k < 2; k++) {
          const a = t+k*step, b = a+step;
          m.face(p.ivory,turn(a,312,0.3),turn(a,308,0.3),turn(b,308,0.3),turn(b,312,0.3));
        }
      }
    }

    const straight: Path = (s,r,y) => [side*r,y,side*s];
    const cuts = side < 0 ? [-550,-350,-180,-60,-20,40,270,510,550] : [-550,-360,20,195,225,235,265,275,305,350,550];
    function run(a: number, b: number) {
      const n = Math.max(1,Math.round((b-a)/59));
      const step = (b-a)/n;
      for (let i = 0; i < n; i++) {
        const start = a+i*step, end = a+(i+1)*step;
        const openInner = side > 0 ? a >= 350 : a < -350 || (a >= 40 && a < 510);
        const openOuter = side < 0 && a < -20;
        section(straight,start,end,false,i,openInner,openOuter);
        if (!openInner) rail(m,straight(start,195,0),straight(end,195,0),true,side < 0 && a < 40 ? 50 : 25);
        if (!openOuter) rail(m,straight(start,425,0),straight(end,425,0),true,side < 0 && a >= -20 && a < 270 ? 72 : 25);
      }
      for (let s = a+16; s+42 < b; s += 84) m.tile(p.ivory,side*310,0.3,side*(s+21),4,42);
    }
    for (let i = 0; i < cuts.length-1; i++) {
      const a = cuts[i], b = cuts[i+1];
      if (side > 0 && a === -360) continue;
      if ((side < 0 && a === -180) || (side > 0 && [195,235,275].includes(a))) {
        // Leave the exact footprint of each raised surface out of the asphalt.
        for (const sign of [-1,1]) {
          const x = side*310+sign*100;
          if (side < 0) {
            m.tile(p.road,x,0,120,10,120);
            m.tile(p.linen,x-sign,0.28,120,3.3,120);
          }
          if (side < 0 && sign < 0) continue;
          const edge = side*310+sign*114;
          rail(m, [edge,0,side*a], [edge,0,side*b],true,side < 0 ? 50 : 25);
          m.box(p.shale,edge,-25,side*(a+b)/2,18,50,b-a);
          m.box(p.sand,edge,2.5,side*(a+b)/2,15,5,b-a-1);
        }
      } else run(a,b);
    }
  }

  // A scattering of lighter aggregate on the chip seal. Keep it out of the paint.
  for (let i = 0; i < 690; i++) {
    const side = m.random() < 0.5 ? -1 : 1;
    const r = 310 + (i%2 ? 1 : -1)*m.random(6,93);
    const s = m.random(-550,1524);
    if (s < 550 && (side < 0 ? s > -184 && s < -56 : s > -364 && s < 309)) continue;
    const a = Math.max(0,s-550)/310;
    const x = side*r*Math.cos(a), z = side*(s < 550 ? s : 550+r*Math.sin(a));
    const y = i%3 ? 0.22 : 0.36;
    m.face(i%3 ? p.fleck : p.tar,[x,y,z],[x+0.3,y,z+m.random(1,4)],[x+m.random(0.8,2.3),y,z]);
  }
}

function fixtures(m: Model) {
  const ramp = (x: number, z: number, h = 0): V => [x,(180-z)*26/120+h,z];
  m.face(p.cedar,[-405,0,180],[-405,26,60],[-405,0,60]);
  m.face(p.cedar,[-215,0,180],[-215,0,60],[-215,26,60]);
  m.face(p.cedar,[-405,0,60],[-405,26,60],[-215,26,60],[-215,0,60]);
  const plank = (color: Paint, x: number, w: number, h: number) =>
    m.face(color, ramp(x,60,h), ramp(x,180,h), ramp(x+w,180,h), ramp(x+w,60,h));
  for (let i = 0; i < 10; i++) plank(i%3 ? p.maple : p.oak,-405+i*19,19,0);
  for (const side of [-1,1]) {
    const x = -310+side*86;
    plank(p.iron,x-6,12,0.28);
    for (let k = 0; k < 7; k++) {
      const z = 64+k*16;
      m.face(p.yellow,ramp(x-6,z,0.56),ramp(x-6,z+8,0.56),ramp(x+6,z+12,0.56),ramp(x+6,z+4,0.56));
    }
    for (const z of [80,116,152]) {
      const chevron = [ramp(-310,z,0.28),ramp(-310,z+9,0.28),
        ramp(-310+side*52,z+25,0.28),ramp(-310+side*52,z+16,0.28)];
      m.face(p.ivory,...(side > 0 ? chevron : chevron.reverse()));
    }
  }

  for (const z of [210,250,290]) {
    m.face(p.tar,[205,0,z+15],[205,2,z],[205,0,z-15]);
    m.face(p.tar,[415,0,z+15],[415,0,z-15],[415,2,z]);
    for (let k = 0; k < 15; k++) {
      const x = k === 0 ? 205 : 212+30*Math.floor((k-1)/2)+(k%2 ? 0 : 16);
      const end = x+(k%2 ? 16 : (k === 0 || k === 14 ? 7 : 14));
      for (const sign of [-1,1]) {
        const edge = z+15*sign;
        const patch: V[] = [[x,2,z],[x,0,edge],[end,0,edge],[end,2,z]];
        m.face(k%2 ? p.yellow : p.tar,...(sign > 0 ? patch : patch.reverse()));
      }
    }
  }
}

function bridge(m: Model) {
  m.box(p.umber,310,-6,-170,223,11,380);
  // Flush caulking keeps the entire span at the contact plane, including the joints.
  for (let i = 0; i <= 20; i++) {
    const edge = i === 0 || i === 20;
    const offset = i === 0 ? 0.1375 : i === 20 ? -0.1375 : 0;
    m.tile(p.umber,310,0,-360+i*19+offset,221,edge ? 0.275 : 0.55);
  }
  for (let i = 0; i < 20; i++) {
    const z = -350.5+i*19;
    m.box([p.oak,p.maple,p.oak,p.cherry][i%4],310,-2,z,221,4,18.45);
    for (const x of [214,406]) {
      m.tile(p.iron,x,0.25,z,3,3);
      m.tile(p.linen,x+(310-x)*0.07,0.25,z,2.8,18.45);
    }
  }
  for (const z of [-348,8]) {
    m.box(p.granite,310,-32,z,251,39,23);
    m.box(p.sand,310,-14,z,258,8,26);
  }
  // Open pony truss. Even the top chords and gussets stay outside the lane.
  for (const side of [-1,1]) {
    const x = 310+side*116;
    m.box(p.oxide,x,-5,-170,14,17,378);
    m.box(p.red,x,4,-170,15,5,380);
    m.box(p.vermilion,x,20,-170,5,5,376);
    const crown = [8,78,105,115,118,115,105,78,8];
    const node = (i: number, y: number): V => [x,y,-358+47*i];
    for (let i = 0; i < crown.length; i++) {
      const y = crown[i], top = node(i,y), foot = node(i,5);
      if (i > 0 && i < 8) {
        m.beam(p.red,foot,top,6,7);
        m.box(p.oxide,x,7,top[2],12,9,15);
      }
      if (i < 8) {
        const next = node(i+1,crown[i+1]);
        m.beam(p.red,top,next,10,10);
        m.beam(p.vermilion,[x,y+5,top[2]],[x,next[1]+5,next[2]],13,2.5);
        if (i > 0 && i < 7) {
          m.beam(p.red,i%2 ? top : foot,i%2 ? node(i+1,6) : next,6,6);
        }
      }
      for (const sign of [-1,1]) {
        const dx = x+sign*5;
        m.box(p.red,dx,y,top[2],2.5,12,12);
        for (const dz of [-3,3]) {
          const bolt = ring(6,t => [dx+sign*1.6,y+1.45*Math.sin(t),top[2]+dz+1.45*Math.cos(t)]);
          m.face(p.oxide,...(sign > 0 ? bolt.reverse() : bolt));
        }
      }
    }
  }
}

export function world(): Mesh[] {
  const m = new Model();
  road(m);
  fixtures(m);
  bridge(m);
  quay(m);
  coast(m);
  harbor(m);
  workshop(m);
  return m.meshes();
}
