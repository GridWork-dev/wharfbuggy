import { add, type Model, p, scale, tau, type Paint, type V } from "./world-geometry";

function lighthouse(m: Model) {
  const x = -37, z = -495;
  const radial = (a: number, r: number, y: number): V =>
    [x+Math.cos(a)*r,y,z+Math.sin(a)*r];
  const drum = (paint: Paint, y: number, top: number, r: number, end = r) =>
    m.post(paint,x,z,y,top,r,20,end);

  drum(p.shale,86,96,53);
  drum(p.sand,95,101,51,49);
  drum(p.ivory,100,242,43,27);
  drum(p.linen,101,108,45,44);
  drum(p.linen,230,241,30,38);
  drum(p.red,240,248,41);
  drum(p.ivory,247,251,43);
  drum(p.iron,251,262,26);
  drum(p.glow,262,297,23);
  drum(p.iron,297,301,27);
  drum(p.oxide,300,303,32);
  drum(p.red,303,318,32,10);
  drum(p.vermilion,318,321,10,5);
  m.post(p.brass,x,z,321,337,2);
  m.post(p.brass,x,z,333,339,3.8,8,1.8);
  for (let i = 0; i < 16; i++) {
    const a = i*tau/16, b = (i+1)*tau/16;
    m.beam(p.iron,radial(a,39,251),radial(a,39,269),1.8);
    for (const y of [260,269]) m.beam(p.iron,radial(a,39,y),radial(b,39,y),1.6);
    if (i%2 === 0) {
      m.beam(p.iron,radial(a,23,261),radial(a,23,298),2.8);
      m.beam(p.iron,radial(a,23,279),radial(a+tau/8,23,279),1.6);
    }
  }

  // The reveals follow the batter of the tower. The windows spiral up to the lantern.
  function opening(a: number, bottom: number, top: number, w: number, door = false) {
    const point = (u: number, y: number, depth: number) =>
      add(radial(a,43-16*(y-100)/142+depth,y),scale([Math.sin(a),0,-Math.cos(a)],u));
    const panel = (color: Paint, half: number, depth: number, margin: number) =>
      m.face(color,point(-half,bottom-margin,depth),point(half,bottom-margin,depth),
        point(half,top+margin,depth),point(-half,top+margin,depth));
    panel(p.linen,w+2,1.2,2);
    panel(door ? p.jade : p.glass,w,1.8,0);
    if (!door) {
      const mid = (top+bottom)/2;
      m.beam(p.tin,point(-w,mid,2.6),point(w,mid,2.6),1);
    } else {
      m.rod(p.brass,point(5,top-16,2),point(5,top-16,4),1.5,6);
    }
    m.beam(p.sand,point(-w-3,bottom,2),point(w+3,bottom,2),4,2);
  }
  opening(0.83,101,136,10,true);
  for (let i = 0; i < 6; i++) opening(0.83+i*tau/6,150+i*11,166+i*11,4.4);
  for (let i = 0; i < 3; i++) {
    const r = 49+i*6, h = 10-i*3;
    m.beam(p.sand,radial(0.83,r,90+h/2),radial(0.83,r+6,90+h/2),27,h);
  }

  // Keeper's cottage, low enough to leave clear sky behind the gallery.
  m.box(p.linen,49,111,-511,65,43,47);
  m.box(p.sand,49,93,-511,68,8,49);
  for (const sign of [-1,1]) {
    m.beam(p.oxide,[49,147,-511],[49,131,-511+sign*29],74,4);
    const dx = 49+sign*32.5;
    const gable: V[] = [[dx,132,-487.5],[dx,132,-534.5],[dx,145,-511]];
    m.face(p.linen,...(sign > 0 ? gable : gable.reverse()));
    m.box(p.glass,49+sign*18,114,-487,13,14,2);
    m.box(p.ivory,49+sign*18,114,-485.6,1.6,15,1);
  }
  m.box(p.jade,49,107,-487,13,27,2.6);
  m.box(p.iron,83,113,-511,2,14,12);
  m.box(p.shale,28,146,-519,9,20,8);
  m.box(p.sand,28,156,-519,11,3,10);
}

function crate(m: Model, x: number, y: number, z: number, s: number) {
  m.box(p.umber,x,y+s*0.45,z,s-0.82,s*0.87,s-0.82);
  for (const sign of [-1,1]) {
    for (const k of [0,1,2]) {
      m.box(k === 1 ? p.cedar : p.oak,x,y+s*(0.16+0.28*k),z+sign*s*0.502,s,s*0.24,1);
      m.box(p.cherry,x+sign*s*0.502,y+s*(0.16+0.28*k),z,1,s*0.24,s-1.2);
    }
    m.box(p.maple,x+sign*s*0.36,y+s*0.45,z,s*0.11,s*0.9,s+2.6);
  }
  m.box(p.oak,x,y+s*0.9,z,s*0.97,1,s*0.97);
  m.beam(p.maple,[x+s*0.54,y+1,z-s*0.44],[x+s*0.54,y+s*0.82,z+s*0.44],1.6,2);
}

function lifebelt(m: Model, x: number, y: number, z: number, r: number) {
  const point = (a: number): V => [x+r*Math.cos(a),y+r*Math.sin(a),z];
  for (let i = 0; i < 20; i++)
    m.beam(i%5 ? p.vermilion : p.ivory,point(i*tau/20),point((i+1)*tau/20),6,6.5);
}

function dock(m: Model) {
  for (const x of [16,72]) m.box(p.bark,x,-14,218,9,13,254);
  for (let i = 0; i < 25; i++) {
    const z = 100+i*10;
    m.box(m.pick([p.oak,p.cherry,p.maple,p.oak]),44,-5,z,84,5,9.5);
    for (const x of [16,72]) m.tile(p.umber,x,-2.2,z,1.6,1.6);
  }
  for (const z of [102,153,216,278,336]) {
    m.post(p.bark,83,z,-50,11,5.7);
    m.post(p.maple,83,z,10,12,5.9);
    m.post(p.hay,83,z,4,7,6.5);
    m.post(p.iron,69,z,-3,5,3.8);
    m.post(p.iron,69,z,4,6,5);
  }
  for (const z of [127,185,250,305]) {
    const point = (a: number): V => [87,-17+11*Math.sin(a),z+11*Math.cos(a)];
    for (let i = 0; i < 12; i++)
      m.beam(p.black,point(i*tau/12),point((i+1)*tau/12),6,5);
    m.rod(p.hay,[86,-9,z],[74,0,z],1.3,5);
  }
  crate(m,27,-2.5,298,26);
  crate(m,54,-2.5,298,21);
  crate(m,30,21,297,18);
  crate(m,26,-2.5,130,24);
  for (const x of [21,43]) {
    m.post(p.oxide,x,182,-3,24,9);
    for (const y of [1,18]) m.post(p.tin,x,182,y,y+2,9.5);
    m.post(p.brass,x+4,182,24,26,2);
  }
}

// An open clinker-built launch with a cream gunwale, thwarts and a mooring.
function launch(m: Model) {
  const hull = (w: number, y: number, inset = 0): V[] =>
    [[126-w*0.75,y,218-inset],[126+w*0.75,y,218-inset],[126+w,y,176],[126+w*0.8,y+2,121],
      [126+w*0.44,y+5,103],[126,y+9,89+inset],[126-w*0.44,y+5,103],[126-w*0.8,y+2,121],[126-w,y,176]];
  m.loft(p.oxide,hull(16,-51),hull(22,-36),false);
  m.loft(p.red,hull(22,-36),hull(24,-25),false);
  m.loft(p.ivory,hull(24,-25),hull(25,-20),false);
  m.loft(p.maple,hull(25,-20),hull(21,-20,4),false);
  m.loft(p.cedar,hull(21,-20,4),hull(17,-38),false);
  for (const z of [128,163,196]) m.box(p.birch,126,-24,z,z === 128 ? 36 : 42,3,11);
  m.rod(p.oak,[115,-20,113],[138,-20,191],1.6);
  m.beam(p.maple,[138,-20,191],[142,-20,207],6,3);
  m.rod(p.hay,[126,-11,89],[83,6,102],1.1,5);
  m.rod(p.hay,[109,-19,218],[83,6,216],1.1,5);
  for (const sign of [-1,1]) {
    for (let i = 0; i < 9; i++) {
      const x = 126+sign*(i < 2 ? 16 : 26), z = 98+i*14;
      m.face(i%3 ? p.wave : p.foam,[x-3,-41,z],[x,-41,z+12],[x+2,-41,z+3]);
    }
  }
  // Bell buoy and interrupted rings of light on the open water.
  for (const [x,z] of [[68,-100],[136,-226]]) {
    m.post(p.red,x,z,-48,-29,13,12,9);
    m.post(p.linen,x,z,-29,-22,9,12,5);
    m.post(p.iron,x,z,-22,-8,2.5);
    m.post(p.glow,x,z,-9,-4,4);
    m.post(p.red,x,z,-4,-1,6,8,1);
    for (let i = 0; i < 12; i++) {
      const a = tau*i/12, r = i%2 ? 23 : 17;
      const pt = (t: number): V => [x+r*Math.cos(t),-42,z+r*Math.sin(t)];
      m.beam(i%2 ? p.wave : p.foam,pt(a),pt(a+0.36),2,0.4);
    }
  }
}

function boathouse(m: Model) {
  const ridge = -94, mid = 277;
  for (const side of [-1,1]) {
    const x = ridge+side*95;
    m.box(p.jade,x,52,mid,8,110,134);
    for (let i = 0; i < 13; i++) {
      const z = 217+i*10;
      m.box(i%4 ? p.teal : p.verdigris,x+side*4,53,z,2,106,9.4);
    }
    for (const z of [214,277,340]) {
      m.box(p.cedar,x,54,z,13,110,10);
      m.box(p.maple,x,82,z,14,4,11);
      m.box(p.iron,x,11,z,15,22,12);
    }
    for (const z of [245,309]) {
      for (const sign of [-1,1]) {
        // Glazed lights on both the quay and tunnel faces.
        m.box(p.birch,x+sign*5,67,z,3,37,46);
        m.box(p.glass,x+sign*7,67,z,2,32,41);
        for (const dz of [-7,7]) m.box(p.birch,x+sign*8,67,z+dz,2,33,1.6);
        m.box(p.birch,x+sign*8,67,z,2,1.5,42);
        m.box(p.oak,x+sign*6,48,z,10,3,50);
      }
    }
    // Standing-seam tin, copper flashing, and exposed eave ends.
    const sheet = (c: Paint, z: number, y: number, w: number, h: number) =>
      m.beam(c,[ridge,156+y,z],[ridge+side*106,104+y,z],w,h);
    sheet(p.iron,mid,0,152,5);
    for (let i = 0; i < 15; i++) {
      sheet(i%5 === 0 ? p.teal : p.jade,207+i*10,3.2,9.9,1.3);
      sheet(p.verdigris,202+i*10,4.8,1.6,2.1);
    }
    for (const z of [203,351]) sheet(p.birch,z,-2,5,8);
    m.box(p.iron,ridge+side*105,103,mid,5,6,156);

    const z = mid+side*69;
    const gable: V[] = [[ridge-95,105,z],[ridge+95,105,z],[ridge,154,z]];
    m.face(p.teal,...(side > 0 ? gable : gable.reverse()));
    m.box(p.umber,ridge,107,z,198,10,8);
    m.box(p.birch,ridge,109,z+side*5,196,4,3);
    for (let i = -6; i <= 6; i++) {
      const height = 41-Math.abs(i)*6.3;
      m.box(p.jade,ridge+i*12,111+height/2,z+side,2,height,2);
    }
    for (const sign of [-1,1]) {
      const u = ridge+sign*92;
      m.box(p.maple,u,51,z,7,102,6);
      m.box(p.jade,u,26,z+side*3,8,52,3);
      for (const y of [14,33]) m.box(p.yellow,u,y,z+side*5,8,7,2);
      m.beam(p.brass,[u,92,z],[u,92,z+side*14],2.5);
      m.post(p.glow,u,z+side*13,81,90,4);
      m.post(p.red,u,z+side*13,89,94,7,10,1.6);
    }
    lifebelt(m,ridge,129,z+side*6,12);
  }
  m.box(p.verdigris,ridge,160,mid,9,5,156);
  m.box(p.oak,ridge,106,mid,194,8,7);
  m.post(p.iron,-145,248,130,176,6);
  m.post(p.oxide,-145,248,174,178,8);
  m.post(p.iron,-145,248,181,186,10,8,1);
  m.post(p.iron,-145,248,176,182,2);
  // Wind pennant above the fish quay, echoed by the lead-in buoys.
  m.post(p.brass,-94,315,160,206,1.6);
  for (const sign of [-1,1]) {
    const flag: V[] = [[-94,204,315],[-94,187,315],[-52,193,311]];
    m.face(p.vermilion,...(sign > 0 ? flag : flag.reverse()));
  }
}

export function harbor(m: Model) {
  lighthouse(m);
  dock(m);
  launch(m);
  boathouse(m);
}
