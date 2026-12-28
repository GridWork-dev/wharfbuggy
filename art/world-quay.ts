import { type Model, p, ring, type V } from "./world-geometry";

// Low rubbed steel over a painted toe board. Use taller stays beside a landing.
export function rail(m: Model, a: V, b: V, post = true, h = 25) {
  const level = ([x,,z]: V, y: number): V => [x,y,z];
  m.beam(p.iron,level(a,7),level(b,7),7,9);
  for (let y = h-5; y >= 17; y -= 22)
    m.beam(p.tin,level(a,y),level(b,y),3,4);
  if (post) {
    m.post(p.steel,a[0],a[2],-2,h,4,6);
    m.post(p.yellow,a[0],a[2],h-3,h+1,4.5,6);
  }
}

// Long straight quays have timber piles and a line of caulking at the water.
function piles(m: Model, a: V, b: V, h = 32) {
  const count = Math.ceil(Math.hypot(b[0]-a[0],b[2]-a[2])/58);
  const at = (i: number, y: number): V =>
    [a[0]+(b[0]-a[0])*i/count,y,a[2]+(b[2]-a[2])*i/count];
  m.beam(p.cedar,at(0,-9),at(count,-9),10,17);
  m.beam(p.shoal,at(0,-42.6),at(count,-42.6),26,0.6);
  for (let i = 0; i < count; i++) {
    const start = at(i,0), end = at(i+1,0);
    rail(m,start,end,true,h);
    m.post(p.bark,start[0],start[2],-51,3,6.5);
    m.post(p.hay,start[0],start[2],1,5,7);
  }
}

function slipway(m: Model) {
  const top = (x: number, z: number, offset = 0): V => [x,(180-z)*32/136+offset,z];
  for (const x of [-182,-6]) {
    const side: V[] = [[x,0,180],[x,32,44],[x,0,44]];
    m.face(p.umber,...(x < -94 ? side : side.reverse()));
  }
  m.face(p.jade,[-182,0,44],[-182,32,44],[-6,32,44],[-6,0,44]);
  for (let i = 0; i < 11; i++) {
    const x = -182+i*16;
    const plank = i === 0 || i === 10 ? p.jade : [p.maple,p.oak,p.birch,p.maple][i%4];
    m.face(plank,top(x,44),top(x,180),top(x+16,180),top(x+16,44));
    if (i > 0) m.face(p.cedar,top(x,44,0.16),top(x,180,0.16),top(x+0.6,180,0.16),top(x+0.6,44,0.16));
  }
  for (const s of [-1,1]) {
    const x = -94+s*80;
    for (let k = 0; k < 8; k++) {
      const z = 48+16*k;
      m.face(k%2 ? p.ivory : p.yellow,top(x-5,z,0.24),top(x-5,z+9,0.24),
        top(x+5,z+9,0.24),top(x+5,z,0.24));
    }
    for (const z of [63,101,139]) {
      const half = [top(-94,z,0.32),top(-94,z+10,0.32),
        top(-94+s*50,z+29,0.32),top(-94+s*50,z+19,0.32)];
      m.face(p.jade,...(s > 0 ? half : half.reverse()));
    }
  }
}

function cuttingMat(m: Model) {
  // The mat is inset in the counter. Its whole upper face, including the
  // entrance over the curved runoff, is on the same plane as the asphalt.
  m.box(p.oak,-504,-9,400,142,18,300);
  m.box(p.black,-504,-2,400,126,3.5,243);
  m.tile(p.jade,-504,0.12,400,124,242);
  for (let i = -11; i <= 11; i++) {
    const long = i%5 === 0;
    m.tile(p.teal,-504,0.18,400+i*10,110,long ? 0.8 : 0.36);
    m.tile(p.linen,-559,0.26,400+i*10,long ? 8 : 4,1);
  }
  for (let i = -5; i <= 5; i++)
    m.tile(p.verdigris,-504+i*10,0.22,400,i%5 ? 0.32 : 0.7,220);
  for (const s of [-1,1]) {
    for (const t of [-1,1]) {
      m.tile(p.yellow,-504+s*45,0.32,400+t*80,3,26);
      m.tile(p.yellow,-504+s*36,0.32,400+t*92,20,3);
      m.tile(p.ivory,-504+s*35,0.32,400+t*52.5,11,3);
    }
  }
  // Brass sockets, articulated desk lamp and shade stay beyond the left rail.
  for (let i = 0; i < 6; i++) {
    const z = 447+i*12;
    m.post(p.steel,-584,z,-5,9+i,5.7,8);
    m.post(p.black,-584,z,9+i,10+i,3.7,6);
  }
  m.post(p.iron,-579,322,-10,8,17,12);
  const a: V = [-579,11,322], b: V = [-589,103,366], c: V = [-527,155,339];
  for (const [u,v] of [[a,b],[b,c]]) m.beam(p.brass,u,v,5);
  for (const q of [a,b,c]) m.rod(p.iron,[q[0],q[1],q[2]-5],[q[0],q[1],q[2]+5],6);
  m.post(p.deepSage,-527,339,126,152,26,16,9);
  m.post(p.brass,-527,339,123,127,26,16);
  m.post(p.glow,-527,339,121,123,21,16);
  m.box(p.cherry,-584,-12,400,18,22,300);

  const start: V = [-433,0,20], corner: V = [-575,0,250], back: V = [-575,0,550];
  m.face(p.maple,start,corner,[-433,0,250]);
  const at = (i: number): V => [-433*Math.cos(i*Math.PI/48),0,550+433*Math.sin(i*Math.PI/48)];
  for (let i = 0; i < 8; i++) m.face(i%2 ? p.oak : p.maple,back,at(i+1),at(i));
  piles(m,start,corner);
  piles(m,corner,back);
  piles(m,back,at(8));

  // Inlaid spanner, ring end and open jaw, visible ahead of the parked car.
  const x = -503, z = 543;
  m.tile(p.iron,x,0.24,z,38,6);
  for (const [r,c,y] of [[9,p.iron,0.28],[5,p.oak,0.34]] as const)
    m.face(c,...ring(8,t => [x-20+r*Math.cos(t),y,z-r*Math.sin(t)]));
  for (const s of [-1,1])
    m.beam(p.iron,[x+16,0.23,z],[x+26,0.23,z+8*s],5,0.36);
}

export function quay(m: Model) {
  // Bridge the inside of the last bend with radial boards and a broad apron.
  for (let i = 0; i < 48; i++) {
    const at = (j: number): V => [187*Math.cos(j*Math.PI/48),0,550+187*Math.sin(j*Math.PI/48)];
    m.face(i%3 ? p.oak : p.maple,[0,0,550],at(i+1),at(i));
  }
  const plank = (a: number, b: number, x: number, width: number, n: number) => {
    const d = (b-a)/n;
    for (let i = 0; i < n; i++) {
      const z = a+(i+0.5)*d;
      m.tile([p.oak,p.maple,p.oak,p.cherry,p.oak][i%5],x,0,z,width,d);
      m.tile(p.umber,x,0.13,z+d/2-0.32,width,0.64);
      for (const side of [-1,1]) m.tile(p.iron,x+side*(width/2-15),0.18,z,1.9,1.9);
    }
  };
  plank(350,550,0,374,12);
  plank(180,350,-93.5,187,10);
  // Extra 22 mm of real planking outside the old test corridor.
  plank(-350,44,-82.5,209,24);
  m.face(p.oak,[0,0,44],[0,0,95],[22,0,44]);
  m.tile(p.cedar,-184.5,0,112,5,136);
  m.tile(p.cedar,-3,0,112,6,136);
  m.face(p.oak,[-187,0,-510],[-187,0,-350],[22,0,-350]);
  for (let i = 1; i < 20; i++) {
    const w = i*187/20;
    m.tile(p.umber,-187+w/2,0.18,-510+i*8,w,0.65);
  }
  piles(m,[22,0,-350],[-195,0,-510]);
  piles(m,[0,0,350],[0,0,95],72);
  piles(m,[0,0,95],[22,0,44],72);
  piles(m,[22,0,44],[22,0,-350],72);
  const cove: V[] = [[0,0,350],[0,0,424],[35,0,497],[101,0,523],[160,0,496],[195,0,424],[195,0,350]];
  for (let i = 1; i < cove.length; i++) piles(m,cove[i-1],cove[i]);

  // Broken enamel edge follows the inner radius into the shed, then picks
  // up again after the landing. Leave the middle free for the tire line.
  for (let i = 0; i < 19; i++) {
    const at = (t: number): V => [108+133*Math.cos(t),0.34,425+133*Math.sin(t)];
    m.beam(i%3 ? p.ivory : p.yellow,at(i*Math.PI/19),at((i+0.64)*Math.PI/19),5,0.22);
  }
  for (const x of [-164,-24]) {
    for (const z of [200,241,282,323,364,405]) m.tile(p.ivory,x,0.33,z,4,23);
  }
  for (let i = 0; i < 8; i++)
    m.beam(p.ivory,[-27-21*i,0.31,-154-37*i],[-39-21*i,0.31,-175-37*i],4,0.21);
  slipway(m);
  cuttingMat(m);
}
