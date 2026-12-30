import { bell, cos, limit, pi, sin } from './form';
import { Engraving, Gold, Ink, Shade, Skin, Bronze, type Point } from './etch';

// Width at the cheekbones, width at the jaw, bridge projection, eye spacing,
// brow angle, lip fullness, smile and the height of the forehead, in mm.
export const faces = {
  atrium:       [79, 63, 27, 34,  1, 4.3, .62, 243],
  contour:      [69, 55, 22, 29, 0, 3, .15, 248],
  baton:        [70, 46, 18, 31, 2, 5, .8, 240],
  survey:       [73, 56, 23, 32, 2, 4, 1.2, 239],
  folio:        [68, 50, 28, 28, -1, 3, 0, 253],
  index:        [70, 45, 19, 32,  4, 5, 1.6, 242],
  concourse:    [76, 60, 24, 33,  1, 5, 2.3, 242],
  parallax:     [73, 57, 23, 32,  3, 4, 1.1, 239],
  palimpsest:   [73, 52, 22, 30, 1, 5, 1, 242],
  eclipse:      [73, 48, 18, 33, 3, 6.4, 1.2, 246],
  armillary:    [77, 59, 27, 30, -1, 4, 1.6, 240],
  iris:         [68, 44, 18, 30,  5, 5, 1.2, 235],
  murmuration:  [71, 51, 19, 32,  2, 6, 3.2, 237],
  ephemeris:    [73, 53, 25, 32,  3, 4, 1.7, 241],
} as const;
export type Human = keyof typeof faces;

export function sculpt(id: Human, pen: Engraving) {
  const [width, jaw, nose, span, tilt, lip, smile, height] = faces[id];
  const mature = id === 'armillary' || id === 'folio' || id === 'concourse';
  const fine = ['baton','index','palimpsest','eclipse','iris','murmuration'].includes(id);
  // Different lower faces in profile and plan. The narrow face and the long
  // face carry their weight below the cheek. The round face carries it higher.
  const form = {
    atrium:'square', contour:'long', baton:'heart', survey:'square', folio:'long',
    index:'oval', concourse:'broad', parallax:'square', palimpsest:'round', eclipse:'heart',
    armillary:'broad', iris:'oval', murmuration:'round', ephemeris:'long',
  }[id];
  const [chin, mandible, angle, cheekbone, tip, saddle, undercut, length] = {
    square: [30, .72, .96, 6, 103, .55,  1, 1.04],
    long:   [28, .75, .98, 4, 100, .66, 1, 1.055],
    heart:  [21, .65, .91, 7, 104, .47, -3, .944],
    oval:   [22, .65, .89, 4, 105, .41, -5, .91],
    round:  [23, .69, .98, 4, 104, .37, -5, .89],
    broad:  [31, .75, .98, 7, 101, .59,  2, .97],
  }[form]!;
  // Chin, mandibular angle, lower lip, philtrum, maxilla, temples and vault.
  // Each station gives height, half width, front and back in the sagittal plane.
  const planes = [
    [27, .5, 61, 60], [29, chin*.59, 73+undercut, 42], [34, chin, 80+undercut, 22],
    [42, jaw*mandible, 82+undercut, 2], [56, jaw*angle, 80+undercut*.4, -33],
    [69, jaw+(width-jaw)*.21, 81, -63], [84, jaw+(width-jaw)*.57, 81, -90],
    [101, width-3, 79, -108], [115, width-1, 80, -117],
    [128, width-2, 79, -121], [139, width-3, 79, -122],
    [151, width-3, 83, -122], [165, width-2, 82, -120],
    [188, width, 78, -116], [205, width-3, 70, -105],
    [height-15, width*.75, 52, -86], [height-5, width*.46, 24, -61],
    [height, .1, -19, -19.2],
  ];
  pen.stretch = length;
  function station(y: number) {
    let k = 0;
    while (k < planes.length-2 && y > planes[k+1][0]) k++;
    const a = planes[Math.max(0,k-1)], b = planes[k], c = planes[k+1], d = planes[Math.min(planes.length-1,k+2)];
    const t = limit((y-b[0])/(c[0]-b[0]));
    const cubic = (n: number) => {
      const from = (c[n]-a[n]) * (c[0]-b[0]) / (c[0]-a[0]);
      const to = (d[n]-b[n]) * (c[0]-b[0]) / (d[0]-b[0]);
      return b[n] + t*(from + t*(3*(c[n]-b[n])-2*from-to + t*(2*(b[n]-c[n])+from+to)));
    };
    return [cubic(1), cubic(2), cubic(3)];
  }
  function relief(x: number, y: number) {
    x = Math.abs(x);
    const u = (x-span)/15, lid = 132 + .45*tilt*u;
    const orbit = -7.2*bell(u*.8)*bell((y-lid)/11) + 3.9*bell(u)*bell((y-lid)/6.2);
    const brow = (fine?2.4:id==='atrium'?7:4.7)*bell((x-span)/21)*bell((y-149-tilt*u+3*u*u)/6.3);
    const cheek = cheekbone*bell((x-43)/19)*bell((y-113-.29*(x-39))/15)
      - (mature?4:fine?.6:1.9)*bell((x-51)/16)*bell((y-91)/16);
    const bridge = nose * bell(x/(9.6+.045*(142-y))) *
      (saddle*bell((y-121)/23)+.66*bell((y-tip)/10.8)+.1*bell((y-142)/17));
    const nostril = (fine?6:8.5)*bell((x-11)/5.4)*bell((y-99)/5.6) + 4.1*bell(x/3.6)*bell((y-96)/5.2);
    const mouth = 71 + smile*(x/22)**2;
    const lips = lip * bell(x/19) * (bell((y-mouth-3.2-.75*bell((x-5)/3))/2.9)
      + 1.15*bell((y-mouth+3.6)/3.4)) - 1.3*bell((x-22)/4)*bell((y-mouth)/3);
    const chin = (fine?1.1:2.7)*bell(x/22)*bell((y-45)/7) - 1.8*bell(x/16)*bell((y-57)/4);
    return cheek+orbit+brow+bridge+nostril+lips+chin + 2.6*bell(x/26)*bell((y-83)/15);
  }
  function depth(x: number, y: number, c: number, front: number, back: number) {
    const blend = limit((67-y)/39) + limit((y-189)/44);
    const side = -11 + blend*((front+back)*.5+11) + (fine?16:9)*bell((y-55)/28);
    if (c < 0) return side+(side-back)*c;
    const taper = 1-c*c;
    return side+(front-side)*c + c*(taper*(fine?16:22)*bell((y-122)/82)+relief(x,y));
  }
  function surface(x: number, y: number, offset = 0): Point {
    const [r,f,b] = station(y);
    const c = Math.sqrt(Math.max(0,1-(x/r)**2));
    return [x, y, depth(x,y,c,f,b) + offset];
  }
  const skull = (a: number, y: number): Point => {
    const [r,f,b] = station(y);
    const x = r*sin(a);
    return [x,y,depth(x,y,cos(a),f,b)];
  };
  // Concentrate the samples where a millimetre makes a difference to expression.
  let y = 0, radius = 0, fore = 0, rear = 0;
  pen.patch(Skin, 144, 123, (u,v) => {
    if (u === 0) {
      y = v < .68 ? 27+v*197 : 160.96 + (height-160.96)*sin((v-.68)*pi/.64);
      [radius,fore,rear] = station(y);
    }
    const a = 2*pi*u;
    const x = radius*sin(a);
    const z = depth(x,y,cos(a),fore,rear);
    // The rear edge of the mandible descends below the ear, then meets
    // the chin on a shallower plane. Keep the mouth and the ear fixed.
    const corner = (fine ? 8 : form === 'long' ? 16 : 11)
      * bell((y-65)/32) * bell((z+21)/38) * bell((Math.abs(x)-jaw)/21);
    return [x,y-corner,z];
  },1,true);
  // Draw only selected edges of a relief. No white eyeballs or luminous pupils.
  for (const s of [-1,1]) {
    const line = (kind: number, w: number, trace: (t: number) => Point) =>
      pen.stroke(kind,Array.from({length:13},(_,i)=>trace(i/12)),w,w*.68,.53,[0,0,1],1,20);
    line(Shade, fine?1.27:1.9, t => {
      const u = t*2-1;
      return surface(s*(span+u*20), 147 + .38*tilt*u - (fine?3.7:1.95)*u*u + 1.65*sin(pi*t),.53);
    });
    const eyelid = (t: number, raised: number, z: number) =>
      surface(s*(span+31*(t-.5)),131+tilt*(t-.5)+raised*sin(pi*t),z);
    // A recessed almond, a bronze iris and a folded lid catch the same key
    // as the cheek. The far corner of the lid stays in shadow.
    pen.patch(Bronze, 22, 7, (u,v) => eyelid(u, -2.45 + 5.68*v, .54+sin(pi*u)*sin(pi*v)*1.38));
    pen.patch(Shade, 16, 7, (u,v) => eyelid(.49 + .043*s + (u-.5)*.34, -2.15 + 5.13*v, 2.28-.8*(2*u-1)**2));
    line(Shade,1.01,t=>eyelid(t,3.41,2.08));
    line(Skin,.64,t=>eyelid(t,-2.75,.89));
    line(Skin,1.2,t=>eyelid(t,5.54,1.31));
    if(mature || id === 'atrium') {
      line(Shade,.25,t=>eyelid(t,-7.7, .45));
    }
    line(Ink,.95,t=>surface(s*(5+9*t),97-.5*t+sin(pi*t),.47));
    line(Shade,1.25,t=>surface(s*(id==='atrium'?25:id==='contour'?19:22)*t,71+smile*t*t+.61*sin(2*pi*t),1.36));
    line(Gold,.32,t=>surface(s*15*t,67.3+smile*t*t,.45));

    // Fold the outer helix over a cut bowl. The ear tips back with the jaw.
    const ear = (a: number, r: number): Point => [
      s*(width-16+18*r+1.4*r*cos(a)-4.2*r*sin(a)),
      117+21.6*r*cos(a), -3+12.5*r*sin(a)-6*r*cos(a),
    ];
    pen.patch(Skin,32,8,(u,v)=>ear(2*pi*u,v),1,true);
    pen.patch(Skin,32,6,(u,v)=> {
      const [x,y,z] = ear(2*pi*u,1);
      return [x - s*v*23, y, z - 7*sin(pi*v)];
    },1,true);
    pen.stroke(Skin, Array.from({length:21},(_,i)=>ear(2*pi*i/20,1)),2.6,2.7,.18,[s,0,0]);
    pen.stroke(Shade, [[s*(width+1),103,1],[s*(width+3),116,-6],[s*(width+3),127,-7],
      [s*(width+2),132,-2]],2.8,1,.7,[s,0,0]);
    pen.stroke(Gold, [[s*(width+3),105,1],[s*(width+4),114,-4],[s*(width+5),125,-3],
      [s*(width+4),129,3]],.65,.74,.42,[s,0,0]);
  }
  return { surface, skull, width, height, span };
}
export type Bust = ReturnType<typeof sculpt>;
