import { type Model, p, ring, tau, type Paint, type V } from "./world-geometry";

const tide = -43;
type Plan = [number, number];

function water(m: Model) {
  m.tile(p.sea,0,tide,0,1186,2386);

  // Streaks of tinted resin around the edge, with short reflected strokes
  // beneath the red bridge. Keep all surfaces clear of the bench trim.
  for (const side of [-1,1]) {
    for (let i = 0; i < 36; i++) {
      const z = -1170+(i+(side < 0 ? 1 : 0))*65, w = 43+23*Math.cos(i*2.1+side);
      m.face(p.shoal,[side*585,tide+0.12,z],[side*(585-w),tide+0.12,z+26*side],
        [side*585,tide+0.12,z+65*side]);
    }
  }
  for (let i = 0; i < 28; i++) {
    const x = 164+Math.cos(i*2)*10, z = -340+i*12;
    const reach = 6+(i*7)%26;
    m.face(i%5 ? p.shoal : p.wave,[x-reach,tide+0.25,z],[x+3,tide+0.25,z+5],
      [x+23,tide+0.25,z-2]);
  }

  // Broken, tapered strokes follow the same swell across the whole inlet.
  for (let i = 0; i < 380; i++) {
    const x = m.random(-556,556), z = m.random(-1172,1172);
    const r = Math.hypot(x,Math.max(0,Math.abs(z)-550));
    if (r > 224 && r < 400) continue;
    for (let j = 0; j < 1+i%3; j++) {
      const dx = x+m.random(-11,11), dz = z+j*4.4;
      const y = tide+0.68+j*0.23+i%5*0.065;
      const l = m.random(4,24)/(1+j*0.45), h = m.random(0.6,2.2);
      const color = m.pick([p.shoal,p.shoal,p.wave,p.wave,p.foam]);
      m.face(color,[dx-l,y,dz],[dx-l*0.1,y,dz+h],[dx+l,y,dz-h],[dx+l*0.13,y,dz-h*0.65]);
    }
  }
}

// Asymmetric rings cut across a ledge to give the boulders distinct fracture planes.
function stone(m: Model, x: number, y: number, z: number, w: number, h: number, d: number) {
  const n = w > 16 ? 6 : 5;
  const phase = m.random(0,tau);
  const bottom = ring(n, t => [x+w*Math.cos(t),y,z-d*Math.sin(t)],phase);
  const waist = ring(n,t => [x+w*m.random(0.79,1.18)*Math.cos(t),
    y+h*m.random(0.38,0.79),z-d*m.random(0.81,1.12)*Math.sin(t)],phase+0.09);
  const crown = ring(n,t => [x+w*(0.55*Math.cos(t)+0.16),
    y+h*(0.89+0.11*Math.cos(t)),z-d*0.51*Math.sin(t)],phase-0.08);
  const color = m.pick([p.shale,p.granite,p.granite,p.flint,p.sand]);
  for (let i = 0; i < n; i++) {
    const j = (i+1)%n;
    m.face(p.flint,bottom[i],bottom[j],waist[j]);
    m.face(color,bottom[i],waist[j],waist[i]);
    m.face(color,waist[i],waist[j],crown[i]);
    m.face(i%3 ? color : p.sand,crown[i],waist[j],crown[j]);
  }
  m.face(color === p.flint ? p.granite : p.sand,...crown);
}

function tuft(m: Model, x: number, y: number, z: number, size: number) {
  const n = 5;
  const bush = ring(n,t => [x+Math.cos(t)*size,y-1,z-Math.sin(t)*size],m.random(0,tau));
  for (let i = 0; i < n; i++) {
    const a = bush[i], b = bush[(i+1)%n];
    m.face(i%2 ? p.olive : p.moss,a,b,[x,y+size*0.8,z]);
    const tip: V = [x+1.1*(a[0]-x),y+size*m.random(1,2),z+1.1*(a[2]-z)];
    m.face(i%2 ? p.grass : p.hay,[x,y,z],a,tip);
    m.face(p.olive,tip,a,[x,y,z]);
  }
}

// A windswept pine grows as a cluster of low, spreading, ragged fans on crooked limbs.
function pine(m: Model, x: number, y: number, z: number, h: number, lean: number) {
  const bend: V = [x+lean*0.25,y+h*0.42,z-3];
  const tip: V = [x+lean,y+h*0.91,z];
  m.rod(p.bark,[x,y-4,z],bend,h*0.044,6,h*0.031);
  m.rod(p.umber,bend,tip,h*0.033,6,h*0.016);
  const phase = m.random(0,tau);
  for (let k = 0; k < 6; k++) {
    const a = phase+k*2.4, w = h*(0.22-0.011*k);
    const dx = k === 5 ? 0 : Math.cos(a)*w, dz = k === 5 ? 0 : Math.sin(a)*w;
    const cx = x+lean*(0.35+0.13*k), cy = y+h*(0.48+k*0.086);
    if (k < 5) m.rod(p.bark,[cx,cy-h*0.105,z-2],[cx+dx,cy,z+dz],h*0.019,4,h*0.012);
    const n = 9, top: V = [cx+dx,cy+h*0.117,z+dz];
    const skirt = ring(n,t => [cx+dx+Math.cos(t)*w*m.random(0.75,1.19),
      cy+h*m.random(-0.056,0.012),z+dz-Math.sin(t)*w*m.random(0.72,1.14)],a);
    const shoulder = ring(n,t => [cx+dx+Math.cos(t)*w*0.52,
      cy+h*m.random(0.04,0.089),z+dz-Math.sin(t)*w*0.54],a);
    for (let i = 0; i < n; i++) {
      const j = (i+1)%n;
      m.face(p.pine,skirt[j],skirt[i],[cx+dx,cy-h*0.059,z+dz]);
      m.face(p.spruce,skirt[i],skirt[j],shoulder[j]);
      m.face(i%3 ? p.spruce : p.cypress,skirt[i],shoulder[j],shoulder[i]);
      m.face(k < 3 ? p.spruce : p.cypress,shoulder[i],shoulder[j],top);
    }
  }
}

// Shore outlines are hand drawn. The matching cuts in the foam, cork and moss are
// inset by different amounts so the granite shelves vary in height and overhang.
function island(m: Model, x: number, z: number, h: number, outline: Plan[], cap: Paint, rockiness = 1) {
  const n = outline.length;
  const area = outline.reduce((s,[a,b],i) => {
    const [c,d] = outline[(i+1)%n];
    return s+a*d-b*c;
  },0);
  if (area > 0) outline.reverse();
  const layer = (factor: number, height: number, jitter = 0): V[] =>
    outline.map(([a,b]) => [x+(a-x)*factor,height+m.random(-jitter,jitter),z+(b-z)*factor]);
  const base = layer(1,tide-9), low = layer(0.985,tide+9,5);
  const shelf = layer(0.86,h-14,4), lip = layer(0.875,h-8,3), sod = layer(0.80,h);
  const foam = layer(1.055,tide+0.35);
  for (let i = 0; i < n; i++) {
    const j = (i+1)%n;
    const slab = m.pick([p.shale,p.granite,p.flint,p.shale]);
    for (const [a,b,color] of [[base,low,p.basalt],[low,shelf,slab],[shelf,lip,p.sand],[lip,sod,p.olive]] as const) {
      m.face(color,a[i],a[j],b[i]);
      m.face(color,b[i],a[j],b[j]);
    }
    m.face(i%4 ? cap : p.moss,sod[i],sod[j],[x,h,z]);
    m.face(p.shoal,foam[i],foam[j],[x,tide+0.35,z]);
    const [ax,az] = outline[i], [bx,bz] = outline[j];
    const length = Math.hypot(ax-bx,az-bz);
    const count = Math.floor(length/32*rockiness);
    for (let k = 0; k < count; k++) {
      const f = (k+0.5)/count, a = ax+(bx-ax)*f, b = az+(bz-az)*f;
      const size = m.random(10,25), height = m.random(0.32,1.04)*(h-tide);
      const r = Math.hypot(a,Math.max(Math.abs(b)-550,0));
      const width = Math.min(size,Math.abs(310-r)-109,588-Math.abs(a),1187-Math.abs(b));
      if (width >= 6) stone(m,a,tide-5,b,width,height,width*0.85);
    }
    const [tx,,tz] = sod[i];
    tuft(m,tx+(x-tx)*0.08,h,tz+(z-tz)*0.08,m.random(3,9));
    if (i%2) stone(m,tx,h-4,tz,9,m.random(9,17),7);
  }
}

export function coast(m: Model) {
  water(m);
  island(m,-32,-521,90,[
    [-151,-533],[-119,-472],[-62,-415],[-22,-381],[37,-387],[114,-430],[153,-510],
    [131,-631],[72,-691],[8,-723],[-51,-712],[-103,-655],[-169,-616],
  ],p.moss,1.45);
  pine(m,-112,90,-566,89,-14);
  pine(m,26,90,-624,72,13);
  pine(m,74,90,-569,48,9);

  // Pine knoll inside the dock turn. The curved path passes on three sides.
  island(m,94,418,43,[
    [18,365],[61,345],[124,347],[174,379],[172,421],[145,473],
    [94,498],[46,475],[18,422],
  ],p.olive,0.32);
  pine(m,65,43,399,115,9);
  pine(m,110,43,436,91,16);
  pine(m,139,43,389,67,5);

  // Slopes outside the hairpins stay low in the annulus swept by the chase eye.
  island(m,-515,-385,37,[
    [-578,-218],[-524,-176],[-473,-237],[-444,-323],[-452,-462],
    [-441,-571],[-502,-655],[-576,-626],[-565,-494],
  ],p.olive);
  pine(m,-514,37,-355,102,-16);
  pine(m,-532,37,-453,78,12);
  island(m,12,-1070,64,[
    [-361,-1165],[-244,-1007],[-125,-995],[-32,-974],[42,-1001],
    [166,-971],[260,-1069],[294,-1161],[91,-1176],[-191,-1151],
  ],p.moss);
  pine(m,-179,64,-1096,129,-9);
  pine(m,-82,64,-1106,108,-17);
  pine(m,164,64,-1108,94,11);
  island(m,512,408,32,[
    [466,196],[531,136],[574,279],[566,454],[582,593],[494,655],
    [458,575],[442,496],[463,381],[441,291],
  ],p.olive);
  pine(m,510,32,348,101,13);
  pine(m,529,32,441,71,-10);
  island(m,-96,1087,27,[
    [-394,1162],[-357,1054],[-255,986],[-157,1011],[-85,982],[12,1018],
    [156,1002],[233,1134],[85,1174],[-241,1166],
  ],p.moss);
  pine(m,-212,27,1102,91,13);
  pine(m,-146,27,1113,62,8);
  pine(m,63,27,1106,105,-19);

  // A chain of skerries, with pale pools and broken white foam at the waterline.
  const skerries: V[] = [[-534,28,29],[-544,111,17],[-472,-89,20],
    [-418,858,48],[-352,917,30],[-343,878,16],[388,924,50],[436,867,26],
    [508,-555,40],[501,-470,21],[441,-811,53],[396,-867,25],[-457,-859,38],
    [-502,-765,22],[85,-323,26],[132,-293,13],[33,-218,20],[17,-262,12],
    [144,-17,17],[158,288,12]];
  for (const [x,z,r] of skerries) {
    m.face(p.shoal,...ring(9,t => [x+r*1.56*Math.cos(t),tide+0.4,z-r*1.25*Math.sin(t)]));
    stone(m,x,tide-9,z,r,r*1.52,r*0.79);
    stone(m,x+0.77*r,tide-4,z+0.33*r,r*0.48,r*0.74,r*0.45);
    for (let i = 0; i < 10; i++) {
      const a = tau*i/10;
      const point = (t: number, f: number): V =>
        [x+Math.cos(t)*r*f,tide+(i%2 ? 0.95 : 0.74),z-Math.sin(t)*r*f*0.82];
      m.face(i%2 ? p.foam : p.wave,point(a,1.29),point(a+0.48,1.24),point(a+0.22,1.07));
    }
  }
}
