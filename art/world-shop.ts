import { type Model, p, ring, tau, type Paint, type V } from "./world-geometry";

function bench(m: Model) {
  // The blue resin sits inside a shallow, maple-edged plywood tray.
  m.box(p.umber,0,-85,0,1199.4,76,2399.4);
  for (const s of [-1,1]) {
    m.box(p.maple,595*s,-32,0,10,64,2400);
    m.box(p.maple,0,-32,1195*s,1180,64,10);
    m.box(p.birch,588*s,-26,0,5,51,2378);
    m.box(p.birch,0,-26,1188*s,1171,51,5);
    for (let i = 0; i < 8; i++) {
      const y = -68-i*6.5;
      const color = [p.birch,p.oak,p.cherry,p.maple][i%4];
      m.box(color,600*s,y,0,1.4,5.8,2399);
      m.box(color,0,y,1200*s,1199,5.8,1.4);
    }
    for (let i = -10; i <= 10; i++) {
      m.post(p.brass,595*s,i*112,-2,0.4,2.3,7);
      if (i%2 === 0) m.post(p.brass,i*56,1195*s,-2,0.4,2.3,7);
    }
    for (const e of [-1,1]) {
      const x = 523*s, z = 1125*e;
      m.box(p.cedar,x,-469,z,94,700,94);
      m.box(p.iron,x,-797,z,99,42,99);
      m.beam(p.oak,[x,-448,z],[x,-154,z-295*e],56,42);
      m.beam(p.oak,[x,-461,z],[x-282*s,-155,z],56,42);
    }
    m.box(p.oak,530*s,-186,0,50,130,2160);
    m.box(p.cherry,0,-186,1133*s,958,130,48);
    m.box(p.cedar,0,-655,1125*s,965,76,58);
  }
}

// Local +Z points into the room, +X follows the wall. The four stations share joinery.
export function station(m: Model, originX: number, originZ: number, nx: number, nz: number) {
  const pt = (x: number, y: number, z: number): V => [originX+nz*x+nx*z,y,originZ-nx*x+nz*z];
  const box = (c: Paint,x: number,y: number,z: number,w: number,h: number,d: number) =>
    m.box(c,...pt(x,y,z),nx ? d : w,h,nx ? w : d);
  const panel = (c: Paint,x: number,y: number,z: number,w: number,h: number) =>
    m.face(c,pt(x-w/2,y-h/2,z),pt(x+w/2,y-h/2,z),pt(x+w/2,y+h/2,z),pt(x-w/2,y+h/2,z));
  const beam = (c: Paint,a: V,b: V,w: number,h = w) => m.beam(c,pt(...a),pt(...b),w,h);
  const rod = (c: Paint,a: V,b: V,r: number,n = 8,top = r) => m.rod(c,pt(...a),pt(...b),r,n,top);
  const circle = (c: Paint,x: number,y: number,z: number,r: number,n = 8) =>
    m.face(c,...ring(n,a => pt(x+r*Math.cos(a),y+r*Math.sin(a),z)));

  function wall(length: number, color: Paint) {
    box(color,0,375,-51,length,2390,100);
    box(p.umber,0,-735,16,length,168,34);
    box(p.cedar,0,1450,32,length-8,116,70);
    for (const s of [-1,1]) box(p.cedar,s*(length/2-85),355,43,98,2340,92);
  }

  function windowBay(x: number, w: number, columns: number) {
    // Skylight at the top, sunlit haze at the sill. Distant hills behind real muntins.
    const sill = 46, h = 1300;
    panel(p.sky,x,sill+h/2,9,w,h);
    panel(p.ivory,x,sill+357,11,w,714);
    const n = 24;
    for (let j = 0; j < 2; j++) {
      const pos = (i: number, base: boolean) => pt(x-w/2+w*i/n,
        sill+(base ? 0 : 264-j*148+Math.sin(i*0.71+j*3)*64+Math.cos(i*0.33)*39),13+j*2);
      for (let i = 0; i < n; i++)
        m.face(j ? p.sage : p.foam,pos(i,true),pos(i+1,true),pos(i+1,false),pos(i,false));
    }
    box(p.umber,x,sill-14,72,w+136,56,154);
    box(p.maple,x,sill+7,93,w+162,24,180);
    box(p.umber,x,sill+h,43,w+116,86,93);
    for (let i = 0; i <= columns; i++) {
      const strong = i === 0 || i === columns || i%3 === 0;
      const u = x-w/2+i*w/columns;
      box(p.umber,u,sill+h/2,strong ? 54 : 35,strong ? 55 : 24,h,strong ? 74 : 35);
      if (strong) box(p.oak,u+19,sill+h/2,91,8,h-3,8);
    }
    for (let i = 1; i < 4; i++) {
      const y = sill+i*h/4;
      box(p.umber,x,y,39,w,27,35);
      box(p.cedar,x,y+9,53,w-5,8,12);
    }
  }

  function counter(x: number, w: number) {
    box(p.umber,x,-88,275,w-38,135,464);
    box(p.oak,x,-43,293,w,62,574);
    box(p.maple,x,-13,293,w+6,12,581);
    for (const s of [-1,1]) {
      box(p.cedar,x+s*(w/2-82),-458,450,86,720,92);
      beam(p.cherry,[x+s*(w/2-82),-373,450],[x+s*(w/2-347),-90,450],53);
    }
  }

  function cabinet(x: number, y: number, w: number, rows: number, cols: number, depth: number) {
    const pitch = 148, h = rows*pitch, width = (w-40)/cols;
    box(p.deepSage,x,y+h/2,depth/2,w,h+33,depth);
    box(p.sage,x,y+h+18,depth/2,w+16,17,depth+16);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const u = x+(i-(cols-1)/2)*width, v = y+(j+0.5)*pitch;
        box(p.sage,u,v,depth,width-10,pitch-10,25);
        panel(p.deepSage,u,v+28,depth+14,105,43);
        panel(p.tin,u,v+28,depth+16,99,38);
        panel(p.linen,u,v+28,depth+18,86,25);
        for (const s of [-1,1]) box(p.steel,u+54*s,v-14,depth+28,13,21,37);
        box(p.tin,u,v-18,depth+44,122,17,15);
      }
    }
  }

  function pegboard(x: number, y: number, w: number) {
    box(p.cedar,x,y+423,37,w,846,67);
    panel(p.oak,x,y+423,73,w-60,791);
    for (let j = 0; j < 13; j++) {
      for (let i = 56; i < w-32; i += 62) {
        panel(p.umber,x-w/2+i,y+52+j*62,75,11,11);
      }
    }
    // T-square with inch marks, mallet, nesting saw frame, and a screwdriver rack.
    const left = x-w/2+142;
    box(p.steel,left,y+404,106,65,649,13);
    box(p.iron,left+49,y+700,115,244,61,36);
    for (let i = 0; i < 20; i++) panel(p.black,left-21,y+104+i*28,115,i%4 ? 15 : 23,4);
    const hx = left+249;
    beam(p.bark,[hx-38,y+225,128],[hx,y+682,128],38,34);
    box(p.iron,hx,y+652,125,179,70,72);
    box(p.steel,hx-82,y+652,125,41,84,82);
    box(p.oak,hx+86,y+652,125,42,84,82);
    const rack = x+53;
    box(p.umber,rack,y+429,125,351,44,117);
    for (let i = 0; i < 5; i++) {
      const u = rack+(i-2)*63;
      rod(i%2 ? p.red : p.iron,[u,y+440,133],[u,y+627-i*15,133],24);
      rod(p.tin,[u,y+392,133],[u,y+447,133],21);
      rod(p.steel,[u,y+155+i*21,133],[u,y+395,133],7,6);
    }
    const saw = x+w/2-215;
    for (const v of [207,711]) box(p.iron,saw,y+v,111,228,27,32);
    box(p.iron,saw+99,y+459,111,30,486,33);
    box(p.tin,saw-94,y+458,111,17,489,4);
    beam(p.oxide,[saw-51,y+201,111],[saw-31,y+75,111],49,34);
    for (const dx of [-76,78]) circle(p.steel,saw+dx,y+710,130,12);
  }

  function can(x: number, y: number, z: number, r: number, h: number, c: Paint) {
    rod(c,[x,y,z],[x,y+h,z],r,10);
    for (const level of [y+5,y+h-3]) rod(p.steel,[x,level-4,z],[x,level+4,z],r+3,10);
    panel(p.linen,x,y+h*0.56,z+r+1,r*0.93,h*0.42);
  }

  function pencils(x: number, z: number) {
    can(x,-7,z,62,142,p.deepSage);
    rod(p.black,[x,137,z],[x,141,z],54,12);
    for (let i = 0; i < 9; i++) {
      const a = i*tau/9;
      const u = x+Math.cos(a)*35, v = z+Math.sin(a)*35;
      const top: V = [u+Math.cos(a)*43,m.random(201,309),v+Math.sin(a)*41];
      rod(m.pick([p.oak,p.red,p.iron,p.yellow]),[u,115,v],top,7,6);
      rod(p.birch,top,[top[0]+Math.cos(a)*6,top[1]+23,top[2]+Math.sin(a)*5],7,6,1.1);
    }
  }

  function lamp(x: number) {
    const a: V = [x,39,331], b: V = [x-173,369,331], c: V = [x+94,604,331];
    rod(p.deepSage,[x,-7,331],[x,24,331],142,18,123);
    rod(p.brass,[x,24,331],a,48,12,37);
    for (const s of [-1,1]) {
      const joint: V = [b[0]+s*17,b[1],b[2]];
      beam(p.deepSage,[x+s*17,39,331],joint,17,21);
      beam(p.deepSage,joint,[c[0]+s*17,c[1],331],17,21);
    }
    for (const [u,v,w] of [a,b,c]) {
      rod(p.iron,[u,v,w-22],[u,v,w+22],32,12);
      rod(p.brass,[u,v,w+22],[u,v,w+30],17,8);
    }
    rod(p.brass,c,[x+148,629,331],21);
    rod(p.deepSage,[x+139,642,331],[x+184,552,331],56,16,86);
    rod(p.deepSage,[x+182,556,331],[x+212,496,331],86,16,157);
    rod(p.brass,[x+212,496,331],[x+216,488,331],158,16);
    rod(p.glow,[x+215,490,331],[x+217,486,331],144,16);
    rod(p.ivory,[x+217,486,331],[x+237,446,331],57,12,37);
  }

  function shelves(x: number, w: number) {
    for (const s of [-1,1]) box(p.umber,x+s*w/2,587,205,55,1222,371);
    for (let j = 0; j < 4; j++) {
      const y = j*312+70;
      box(p.oak,x,y,224,w,38,388);
      if (j%2 === 1) {
        let left = x-w/2+45;
        for (let i = 0; i < 11; i++) {
          const h = m.random(160,262), d = m.random(257,319), width = m.random(35,66);
          const u = left+width/2;
          box(m.pick([p.oxide,p.iron,p.sage,p.umber,p.jade]),u,y+19+h/2,d/2+38,width,h,d);
          panel(p.birch,u,y+44,d+40,width-8,8);
          panel(p.linen,u,y+0.7*h,d+40,width-16,47);
          left += width+4;
        }
        box(p.cherry,x+w/2-232,y+113,223,353,186,270);
        box(p.oak,x+w/2-232,y+201,223,371,27,281);
        panel(p.bark,x+w/2-232,y+125,360,118,39);
      } else {
        for (let i = 0; i < 5; i++)
          can(x+(i-2)*w/5,y+19,234,m.random(56,87),m.random(140,254),
            m.pick([p.deepSage,p.steel,p.oxide,p.iron,p.cedar]));
      }
    }
  }
  return {wall, windowBay, counter, cabinet, pegboard, can, pencils, lamp, shelves};
}

export function workshop(m: Model) {
  bench(m);
  m.box(p.dusk,0,-851,0,4500,62,5400);
  const north = station(m,0,-2660,0,1);
  north.wall(4480,p.wall);
  north.windowBay(-1224,1590,5);
  north.cabinet(79,-755,821,10,2,514);
  north.counter(1338,1524);
  north.pegboard(1322,136,1424);
  north.pencils(1006,375);
  north.can(1773,-7,278,107,202,p.iron);
  north.can(2002,-7,338,78,132,p.oxide);

  const west = station(m,-2230,0,1,0);
  west.wall(5320,p.putty);
  west.windowBay(-168,2680,8);
  west.counter(-94,3160);
  west.lamp(-806);
  west.pencils(-301,340);
  west.cabinet(275,-754,1570,4,3,527);
  west.can(635,-7,251,76,206,p.oxide);
  west.can(817,-7,362,93,132,p.steel);

  const south = station(m,0,2660,0,-1);
  south.wall(4480,p.putty);
  south.counter(-253,3250);
  south.windowBay(777,1571,5);
  south.shelves(-1001,1334);
  south.pencils(225,266);
  south.can(1165,-7,247,92,149,p.deepSage);
  south.can(929,-7,353,75,175,p.steel);
  south.cabinet(-614,-769,1904,4,4,538);

  const east = station(m,2230,0,-1,0);
  east.wall(5320,p.wall);
  east.counter(0,3700);
  east.shelves(-971,1284);
  east.pegboard(841,123,1674);
  east.cabinet(303,-739,1523,4,3,536);
  east.lamp(50);
  east.can(917,-7,285,97,172,p.steel);
  east.pencils(1198,356);
}
