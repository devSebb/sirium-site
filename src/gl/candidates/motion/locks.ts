import { Engraving, Hair, Gold, Shade, Enamel, Light, type Point } from './etch';
import { bell, cos, limit, pi, sin } from './form';
import type { Human, Bust } from './sculpt';

export function coiffure(id: Human, b: Bust, pen: Engraving) {
  const {skull, height} = b;
  const short = id === 'atrium' || id === 'contour' || id === 'concourse' || id === 'folio';
  const fade = id === 'folio' || id === 'atrium' || id === 'contour';
  const part = id === 'survey' || id === 'baton' || id === 'index' || id === 'iris';
  if (id === 'armillary') {
    cartographer(b, pen);
    return;
  }
  const tailored = id === 'baton' || id === 'index' || id === 'iris' || id === 'ephemeris';
  const thickness = tailored ? 1.8 : fade ? 1.7 : short ? 5 : 8;
  const rise = tailored ? 1.7 : fade ? 4.5 : short ? 7 : 8;
  const hairline = (a: number) => {
    const arc = Math.abs(a);
    const temple = bell((arc-.9)/.22);
    const front = limit((cos(a)+.24)/1.06);
    const nape = 83 + 19*bell((arc-pi)/.7);
    if (id === 'atrium') return 103 + 100*front + 38*bell((arc-1.55)/.35)
      + 14*temple - 9*bell((arc-1.23)/.1) + 1.4*sin(7*a);
    return nape + (fade?117:111)*front + 48*bell((arc-1.55)/.35)
      + 15*temple - 15*bell((arc-1.2)/.125) + (part ? 10*sin(a*2+.23) : 0)
      + (id === 'contour' ? 6+8*temple-9*bell(a/.32) : 0) + (id === 'concourse' ? 9*sin(3*a) : 2*sin(a*5-.2))
      + (id === 'folio' ? 14*temple+10*front : 0);
  };
  const crown = (a: number, v: number, lift = 0): Point => {
    const h = hairline(a);
    const theta = v*pi*.5;
    const y = h + (height-h)*sin(theta);
    const [x,,z] = skull(a,y);
    const roll = .5+.5*sin(29*a+7*v);
    const r = (.9+thickness*(1-(1-v)**6)+lift+.44*roll)*cos(theta);
    const bias = part ? -2 : 2;
    return [x+r*sin(a)+bias*v*v,y+rise*v + lift*sin(theta),z+r*cos(a)-3*v];
  };
  if (id!=='contour') pen.patch(Hair, 110, 22, (u,v)=>crown((u*2-1)*pi,v),fade ? 118 : 94,true);
  // The hairline has its own thickness and meets the temple all the way around.
  if (!fade) pen.patch(Shade,110,1,(u,v)=>crown((u*2-1)*pi,0,-3*v),1,true);
  if (id === 'folio') return glasses(b,pen,id);
  if (id === 'contour') {
    // A single swept envelope keeps the section lines continuous above
    // both temples and rolls into the part near the forehead.
    pen.patch(Hair,116,30,(u,v)=>{
      const a=(2*u-1)*pi;
      const f=sin(v*pi*.5);
      const lift=(3+8*bell(a/.85))*sin(pi*v)**.72;
      const [x,y,z]=crown(a,v,lift);
      return [x-5*f, y+4*bell((a-.65)/1.1)*sin(pi*v), z];
    },100,true);
    return;
  }
  if (short) {
    for(let i=-30; i<=30; i++) {
      const a = i*(fade?.06:.086);
      const w = .5+.5*cos(a);
      const sweep: Point[] = [];
      for (let j=0;j<=9;j++) {
        const v = j/9;
        const angle = a + v*(id==='concourse'?1.05:.51) + .041*sin(a*7+v*4)*v;
        sweep.push(crown(angle,v*.91,(.45+w)*(fade?.55:1)));
      }
      pen.stroke(Hair, sweep, fade?.85:1.21,fade?.69:1.38,.34,[sin(a),.45,cos(a)],3,15);
    }
  }
  if (id === 'index' || id === 'palimpsest') glasses(b,pen,id);
  if(id === 'baton') batonSweep(pen);
  if(id === 'survey' || id === 'concourse') wave(pen,id);
  if (id === 'index') pageboy(pen);
  if (id === 'iris') fan(pen);
  if (id === 'eclipse' || id === 'palimpsest') chignon(pen,id === 'eclipse');
  if (id === 'parallax') terraces(pen);
  if (id === 'ephemeris' || id === 'murmuration') flight(pen,id === 'ephemeris');
}

// Wind a broad, continuous forelock over the part. Each strand has a different
// root and follows the curve of the temple back behind the ear.
function wave(pen: Engraving, id: 'survey' | 'concourse') {
  const short = id === 'concourse';
  const rise = short ? -13 : 24;
  const side = 1;
  const count = short ? 5 : 8;
  for(let i=0; i<count; i++) {
    const f = i/(count-1);
    const swell = sin(pi*f);
    const lock: Point[] = [
      [side*(-46+26*f), 182+24*f, 55-18*f],
      [side*(-34+16*f), 223+13*f+rise, 90-28*f+6*swell],
      [side*(4+23*f), 216+25*f+rise, 91-52*f],
      [side*(47+12*f), 192+36*f+rise*.48, 68-51*f],
      [side*(69+9*f), 171+36*f, 32-72*f],
      [side*(74-11*f), 158+22*f, -38-46*f],
      [side*49, 111+26*f, -85],
    ];
    if (!short) {
      // A lifted, asymmetric wave and a second return over the ear.
      lock[0] = [-50,180+31*f,54-21*f];
      lock[1] = [-27,209+24*f,84-14*f];
      lock[2] = [24,231+32*f+5*sin(f*9),88-34*f];
      lock[3] = [55,196+42*f+7*sin(f*7),71-30*f];
      lock[4] = [73,182+29*f,36-34*f];
    } else {
      lock.forEach(p=>{p[2]-=10; p[1]+=8*bell((p[1]-188)/18);});
    }
    pen.stroke(Hair,lock,short?6:10,short?4.2:7.8,.44,[0,1,.55],16,36);
  }
  for (let i=0;i<9;i++) {
    const t=i/8;
    pen.stroke(Hair,[[-side*(41-9*t),199+41*t,58-14*t],[-side*65,181+41*t,44-49*t],
      [-side*73,144+42*t,24-62*t],[-side*72,156+19*t,-39-14*t],[-side*55,124,-85]],
      6,4.6,.53,[-side,.4,.3],12);
  }
  if (!short) {
    for (let i=-4;i<=4;i++) {
      const x=i*14, drop=x*x*.009;
      pen.stroke(Hair,[[x*.6,222,51],[x*.84,260-drop,38],[x,261-drop,-16],
        [x,230-drop*.7,-79],[x*.65,139,-110]],12,8,.44,[0,1,0],15);
    }
  }
}

function batonSweep(pen: Engraving) {
  // Windswept silver silk, combed low above one ear. A soft valley along
  // the part lets the key light describe the curl without a solid cap.
  for (let i=0;i<=13;i++) {
    const t=i/13;
    const root=49-29*t;
    pen.stroke(Hair,[[root,197+27*t,71-42*t],[14-29*t,216+29*t+6*sin(7*t),93-37*t],
      [-25-18*t,189+53*t+9*sin(8*t),84-52*t],[-69-5*t,166+48*t+5*sin(8*t),50-49*t],
      [-75+9*t,164+44*t,2-72*t],[-64+11*t,141+39*t,-65-38*t],
      [-34+20*t,96+42*t,-93]], 8.4,5.6+2.8*sin(16*t),.49,[0,.73,1],11,39);
    if (i%2 === 0) {
      pen.stroke(Hair,[[37,203+8*t,53-48*t],[64,183+19*t,52-44*t],
        [75,155+20*t,6-41*t],[61,145+21*t,-74],[39,103,-95]],10,6.5,.5,[1,.2,.1],12);
    }
  }
  for (let i=0;i<11;i++){
    const t=i/10, x=60-109*t;
    pen.stroke(Hair,[[41-14*t,202,49],[41-47*t,232+6*t,41],[x,242-24*(x/60)**2,-31],
      [x,205-11*t,-84],[x*.64,128,-100]],11,7,.31,[0,1,0],12);
  }
  // Lift separate fine locks above the broad sweep at the part, tuck the
  // lower ends back into the nape and leave the ear clear.
  for (let i=0; i<22; i++) {
    const t=i/21, f=sin(19*t), drop=sin(6*t)*6;
    pen.stroke(Hair,[[40,207+16*t,55],[8,221+36*t,94-52*t+f*4],
      [-36,191+57*t+drop,75-61*t],[-73,172+43*t+drop,33-72*t],
      [-76+7*t,155+41*t,-21-54*t],[-61+11*t,122+34*t,-91],
      [-28,85+25*t,-94]],1.18+f*.41,1.62,.54,[0,1,1],3,28);
  }
  pen.stroke(Hair,[[18,197,64],[-6,182,83],[-39,173,69],[-59,154,50],[-62,138,43]],
    3.6,3.3,.7,[0,0,1],8);
}

function glasses(b: Bust, pen: Engraving, id: Human) {
  const rim = id === 'folio' ? 20 : id === 'palimpsest' ? 24 : 23;
  const oval = id === 'folio' ? .8 : 1;
  for (const s of [-1,1]) {
    const cx = b.span + 1;
    const edge = (a: number, r: number): Point =>
      [s*(cx+r*cos(a)),133+oval*r*sin(a),(id==='folio'?90:96)-.16*r*cos(a)];
    pen.stroke(Gold,Array.from({length:33},(_,i)=>edge(pi*i/16,rim)),1.26,1.26,0,[0,0,1],1,48);
    pen.stroke(Gold,[edge(.08,rim),[s*67,135,87],[s*(b.width+3),139,19],
      [s*(b.width+2),139,-10],[s*(b.width+2),116,-22]],1.18,1.2,.08,[0,1,0]);
    pen.stroke(Light,[edge(.12,rim),edge(.32,rim),edge(.57,rim)],.68,1.65,.45);
  }
  const x=b.span+1-rim, edgeZ=id==='folio'?93:99;
  pen.stroke(Gold,[[-x,134,edgeZ],[-6,138,edgeZ+2],[0,139,edgeZ+3],[6,138,edgeZ+2],[x,134,edgeZ]],1.15,1.2,.04);
}

/** An asymmetric pageboy cut and a fan made from its negative spaces. */
function pageboy(pen: Engraving) {
  // A single silk sheet from the part to the turned-under ends. The front
  // edge rises asymmetrically, exposing one temple and the cheek behind it.
  const swept = (u: number,v: number):Point=>{
    const a=(2*u-1)*pi;
    const sweep=sin(a+.5);
    const fringe=limit((cos(a-.16)-.39)/.58);
    const hem=52+14*sweep+144*fringe+14*bell((a+1.32)/.5);
    const t=v*pi*.5;
    const y=hem+(254-hem)*sin(t);
    const cap=Math.sqrt(Math.max(0,1-limit((y-146)/108)**2));
    const turn=1-.34*bell(v/.14)*(1-fringe);
    const roll=(1+.043*sin(4*a+v*3))*(1+.025*sin(7*a+v*3));
    const x=83*sin(a)*cap*turn*roll+7*sin(t);
    const z=-16+cos(a)*(cos(a)>0?117:105)*cap*turn*roll;
    return [x,y,z];
  };
  pen.patch(Hair,128,54,swept,113,true);
  pen.patch(Hair,128,10,(u,v)=>{
    const [x,y,z]=swept(u,0);
    return [x*(1-.62*v),y+24*v-6*sin(pi*v),z*(1-.59*v)];
  },101,true);
  for(let i=0;i<6;i++) {
    const t=i/5;
    const path = Array.from({length:24},(_,k):Point=>{
      const v=k/23;
      const [x,y,z]=swept(.55-v*.382, .015+.2*t*sin(pi*v)+.09*v);
      return [x*1.008,y+.8,z*1.008];
    });
    pen.stroke(Hair,path,1.05,1.12,.65,[-1,.5,.5],3,36);
  }
}

function fan(pen: Engraving) {
  for (const s of [-1,1]) {
    for (let i=0; i<13; i++) {
      const f=i/12, long = s === -1;
      const flip=(long?45:23)*sin(f*pi);
      const tip = 15+114*f;
      const pts: Point[]=[
        [22,222+21*sin(f*pi),55-117*f],
        [s*(47+8*f),222+21*sin(f*pi),67-142*f],
        [s*(74+9*sin(pi*f)),181+23*sin(pi*f),55-154*f],
        [s*(78+flip*.46),123+15*f,36-151*f],
        [s*(74+flip),tip+19,5-110*f],
        [s*(57+flip*1.51),tip,-3-85*f],
      ];
      if(long) {
        pts[0]=[27,205+32*sin(pi*f),65-118*f];
        pts[1]=[-26,204+42*sin(pi*f),77-156*f];
        pts[2]=[-72,155+43*f,54-141*f];
      }
      pen.stroke(Hair,pts,7.6,3.85,.31,[s,.5,.34],10,30);
      if (i%3===0) {
        const edge = pts.map(([x,y,z]):Point=>[x+5*s,y+2,z+2]);
        pen.stroke(Gold,edge,1.45,1.45,.35,[s,0,0]);
      }
    }
  }
  for(let j=-6;j<=6;j++){
    const x = 11*j;
    pen.stroke(Hair,[[x*.6,222,-60],[x,185,-116+Math.abs(x)*.44],
      [x*1.15,114,-120+Math.abs(x)*.44],[x,75,-75+Math.abs(x)*.32],[x*.8,66,-58]],
      13,8,.39,[0,0,-1],11);
  }
}


function chignon(pen: Engraving, lunar: boolean) {
  const level=lunar?155:206;
  for(const s of [-1,1]) for(let i=0;i<11;i++){
    const t=i/10;
    pen.stroke(Hair,[[s*(53-45*t),164+39*t,48+16*t],[s*(70-46*t),168+57*t,21+22*t],
      [s*(69-56*t),153+88*t,-54+13*t],[s*(58-45*t),105+109*t,-94],[0,level,-137]],
      8.7,3.3,.5,[s,1,0],14);
  }
  // A section through the bun is a scroll. Two oppositely wound rolls pin
  // the changing sheet of light on the archivist, one eclipse on the astronomer.
  const count=lunar?1:2;
  for(let i=0;i<count;i++){
    const cx=lunar?0:(i?1:-1)*43;
    const radius=lunar?53:41;
    const cy=lunar?level:level+10*(i?1:-1);
    const cz=lunar?-140:-115;
    const roll = (a: number,r:number,depth:number):Point=>[cx+depth,cy+r*cos(a),cz+r*sin(a)];
    pen.patch(lunar?Enamel:Hair,60,29,(u,v)=>
      roll(2*pi*u,radius*sin(v*pi),radius*cos(v*pi)),32,true);
    for(const s of [-1,1]) {
      const turns=lunar?1.0:2.7;
      const band = Array.from({length:57},(_,n)=>{
        const t=n/56, a=t*turns*2*pi;
        const r=radius*(lunar?.97:.12+.88*t);
        return roll(a,r,s*(.8+Math.sqrt(Math.max(0,radius**2-r**2))));
      });
      pen.stroke(Gold,band,1.65,1.5,.03,[s,0,0],1,96);
    }
  }
  if(lunar) {
    // A broken ecliptic. The lit tips pass behind the ears so the face is clear.
    for(const r of [107,115]){
      const arc = Array.from({length:57},(_,i):Point=>{
        const a = (.06+1.87*i/56)*pi;
        return [r*sin(a),172+r*cos(a),-116+36*cos(a)-41*sin(a)];
      });
      pen.stroke(r===107?Light:Gold,arc,r===107?2.2:1,1.4,.35,[0,0,1],1,85);
    }
  }
}

function cartographer(b: Bust, pen: Engraving) {
  for(let j=0;j<4;j++) {
    const path = Array.from({length:61},(_,i):Point=>{
      const a=i/60*pi*2, y=178+11*j+21*cos(a-.8+j*.28);
      const [x,,z]=b.skull(a,y);
      return [x+1.2*sin(a),y,z+1.2*cos(a)];
    });
    pen.stroke(j===1?Light:Gold,path,j===1?1.54:.76,1,.12,[0,1,0],1,80);
  }
  for(const s of [-1,1]) {
    for(let j=0;j<22;j++){
      const t=(j+.5)/22;
      pen.stroke(Hair,[[s*(7+58*t),57+52*t*t,82-54*t*t],
        [s*(6+56*t),37+27*t,83-55*t*t],[s*43*t,24+23*t*t,73-50*t*t],
        [s*35*t,17+15*t*t,62-55*t*t]],6,4.6,.44,[s*t,0,1],8);
    }
    pen.stroke(Hair,[[0,86,87],[s*15,83,88],[s*26,74,80],[s*33,55,71]],4.5,4,.54,[0,0,1],7);
  }
}

function terraces(pen: Engraving) {
  // The head is sectioned like the model. The diminishing courses follow
  // the dome, ending in an oculus above one temple.
  for(let j=0;j<8;j++) {
    pen.motion = j;
    const f=j/7, r=Math.sqrt(1-.982*f*f);
    const turn = (a:number, v:number):Point => {
      const x=84*r*sin(a);
      return [x-21*f,177+12.6*j+10*cos(a)*r+x*(.19-.38*f)+v*7.8,
        -17+112*r*cos(a)+17*f];
    };
    pen.patch(Hair,86,5,(u,v)=>turn(2*pi*u,v),91,true);
    pen.patch(Enamel,86,1,(u,v)=>{
      const [x,y,z]=turn(2*pi*u,1);
      return [x*(1-v)-21*f*v,y*(1-v)+(184+12.6*j)*v,z*(1-v)+(-17+17*f)*v];
    },1,true);
    pen.stroke(j===7?Light:Gold,Array.from({length:61},(_,i)=>turn(2*pi*i/60,0)),
      1.04,1.17,.06,[0,1,0],1,84);
  }
}

function flight(pen: Engraving, stars: boolean) {
  if (stars) {
    // Float an orbital ephemeris away from the body. One stroke breaks
    // across the part and rejoins the star field past the far temple.
    for (let j=0; j<3; j++) {
      const track = Array.from({length:48},(_,k):Point=>{
        const a = .1*j+2*pi*(.08+.88*k/47);
        return [(118+j*6)*sin(a),195+(.55-.31*j)*113*sin(a)+28*cos(a),
          -36+(131+j*5)*cos(a)];
      });
      pen.stroke(j===1?Light:Gold,track,1.14,1.28,.45,[0,1,0],1,66);
      const [x,y,z] = track[8+j*13];
      pen.stroke(Light,[[x,y-5,z],[x,y,z],[x,y+5,z]],4.5,4.5,.62);
    }
  }
  // Golden pinions for the flock. The conductor's locks follow longer
  // ellipses with points of starlight set along their outer edges.
  for (const side of [-1,1]) for(let i=0;i<14;i++) {
    const t=i/13, f=sin(pi*t);
    const reach=stars?214:164;
    const bias=stars?side*16:0;
    const path:Point[]=[
      [side*(7+56*t),203-41*t,75-49*t],
      [side*(16+57*t),244-75*t,46-36*t],
      [side*(18+61*t),255-110*t+17*f, -49],
      [side*(14+65*t+18*f),234-122*t+29*f+bias, -115-13*f],
      [side*(31+35*t+31*f)+bias,207-88*t+(stars?-47:28)*f+bias,-reach+56*t+9*sin(i*7)],
    ];
    const edge = path.map(([x,y,z]):Point=>[x+side*4,y+6,z]);
    pen.stroke(Hair,path,stars?9.4:12,7,.82,[side*t,1-t,0],15,30);
    pen.stroke(i%3===0?Light:Gold,edge,stars?1.35:1.9,1.5,.47,[side*t,1-t,0],1,24);
    if (i%2===0) {
      const [x,y,z]=edge[4];
      pen.motion = -i - (side < 0 ? 1 : 2);
      pen.stroke(Light,[[x,y,z-4],[x,y,z-8],[x,y,z-12]],2.5,2.5,.52,[0,1,0]);
      if (!stars) for (let j=0;j<3;j++) {
        const a = x+side*(12+j*4), h=y+13*sin(i+j*4), k=z-16-j*10;
        pen.motion -= 1;
        pen.stroke(j===0?Light:Gold,[[a-4,h,k],[a,h+2,k-2],[a+4,h,k-4]],1.7,1.8,.6,[0,1,0]);
      }
      pen.motion = 0;
    }
  }
}
