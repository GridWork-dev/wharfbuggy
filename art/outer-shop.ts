import { type Model,p,type V } from "./world-geometry";
import { station } from "./world-shop";

// The club hall is a wall of workbenches, parts drawers and sunlit glazing.
// Keep all tall decoration behind the physical table rail.
export function clubHall(m:Model) {
  for (const [x,z,dx,dz,length] of [[-540,-5140,0,1,12100],[-540,5140,0,-1,12100],[-6590,0,1,0,10300],[5510,0,-1,0,10300]]){
    const w=station(m,x,z,dx,dz);
    w.wall(length,p.wall);
    w.windowBay(-2360,3370,9);
    w.windowBay(2300,2150,6);
    w.pegboard(220,170,1330);
    w.shelves(4200,1260);
    w.counter(-400,length-1100);
    w.lamp(-1060);
    w.pencils(-820,266);
    for (let i=0;i<8;i++) w.can(1100+i*143,-7,m.random(190,366),m.random(68,104),m.random(99,246),[p.iron,p.oxide,p.steel,p.jade][i%4]);
    for(const side of [-1,1])w.cabinet(side*2230,-765,2450,4,4,520);
  }
  m.box(p.bark,-530,-870,0,12200,60,10480);
  for(let i=-4;i<=4;i++) {

    for(const side of [-1,1]){
      m.beam(p.cedar,[i*1230,1020,side*5080],[i*1230,1740,side*4220],86,86);
      m.box(p.glow,i*1230,1600,side*4640,86,28,710);
    }
  }
  // Cut-paper firs and tall club pennants along the outside of the table.
  function fir(x:number,z:number,h:number) {
    m.post(p.bark,x,z,-14,h/2,12,6);
    for(let i=0;i<3;i++)m.post([p.pine,p.spruce,p.cypress][i],x,z,h*(0.18+0.21*i),h*(0.68+0.16*i),h*(0.235-0.042*i),7,2);
  }
  for(let i=0;i<68;i++){
    const x=m.random(-4300,4400);
    fir(x, (i%2?1:-1)*m.random(4100,4370),m.random(190,510));
    if(i%3===0)fir(m.random(4610,4760),m.random(-3960,3960),m.random(240,460));
  }
  for(let i=0;i<14;i++){
    const z=-3850+i*575;
    const x=-4470;
    m.post(p.steel,x,z,-60,430,4,6);
    const paint = i%3 ? p.jade : p.oxide;
    for(const side of [-1,1]){
      const pennant: V[]=[[x+side*2,410,z],[x+side*2,330,z],[x+side*2,340,z+100],[x+side*2,401,z+100]];
      m.face(paint,...(side>0?pennant.reverse():pennant));
      m.box(p.linen,x+side*3,370,z+25,2,74,12);
    }
  }
}
