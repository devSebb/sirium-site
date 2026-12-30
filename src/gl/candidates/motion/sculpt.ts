import { bell, cos, limit, pi, sin } from './form';
import { Engraving, Inlay, Shade, Skin, type Point } from './etch';

// Width at the cheekbones, width at the jaw, bridge projection, eye spacing,
// brow angle, lip fullness, smile and the height of the forehead, in mm.
export const faces = {
  atrium:       [76, 64, 31, 33,  1, 4.9, .32, 242],
  contour:      [70, 55, 20, 30, .3, 3, .3, 242],
  baton:        [69, 45, 21, 31, 2, 4.3, .55, 245],
  survey:       [73, 56, 23, 32, 2, 4, 1.2, 239],
  folio:        [71, 53, 25, 29, -1, 3.8, 0, 248],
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
    square: [27, .68, .98, 6, 102, .62,  2, .997],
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
    [42, jaw*mandible, 82+undercut, -1], [56, jaw*angle, 80+undercut*.4, -42],
    [69, jaw+(width-jaw)*.21, 81, -61], [84, jaw+(width-jaw)*.57, 81, -83],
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
    const arc = lid + 2.6 - 3*u*u;
    const orbit = -6*bell(u*.84)*bell((y-lid)/11) + 4.8*bell(u)*bell((y-lid)/6.7)
      + bell(u)*(.98*bell((y-arc-2)/1.7) - .94*bell((y-arc-4.7)/1.3) + .82*bell((y-lid+3)/2.5));
    const brow = (fine?2.5:id==='atrium'?5.3:4.5)*bell((x-span)/21)*bell((y-149-tilt*u+3*u*u)/6.3);
    const cheek = cheekbone*bell((x-43)/19)*bell((y-113-.29*(x-39))/15)
      - (mature?4:fine?.6:1.9)*bell((x-51)/16)*bell((y-91)/16);
    const bridge = nose * bell(x/(9.6+.045*(142-y))) *
      (saddle*bell((y-121)/23)+.66*bell((y-tip)/10.3)+.1*bell((y-142)/17));
    const nostril = (fine?6:8.5)*bell((x-11)/5.6)*bell((y-100)/5.3)
      + 4.1*bell(x/4.1)*bell((y-96)/5.2) - 2.1*bell((x-8)/4)*bell((y-96)/2.5);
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
    const angle = bell((y-62)/27)*bell((z+8)/25)*bell((Math.abs(x)-jaw)/19);
    const nape = limit((18-z)/92);
    return [x,y-3*angle + 12*nape*nape*bell((y-68)/39),z];
  },1,true);
  // Draw only selected edges of a relief. No white eyeballs or luminous pupils.
  for (const s of [-1,1]) {
    const line = (kind: number, w: number, trace: (t: number) => Point) =>
      pen.stroke(kind,Array.from({length:13},(_,i)=>trace(i/12)),w,w*.68,.53,[0,0,1],1,20);
    // One soft crease above each orbital plane. Keep the expression in the
    // relief, with the section continuing over it all the way to the temple.
    line(Shade, fine?.73:1.03, t => {
      const u = t*2-1;
      return surface(s*(span+u*18), 147+.38*tilt*u-(fine?3.7:1.95)*u*u+1.65*sin(pi*t),.37);
    });
    const lid = (t: number, rise: number, offset: number) =>
      surface(s*(span+30*(t-.5)),131+tilt*(t-.5)+rise*sin(pi*t),offset);
    pen.patch(Inlay,28,8,(u,v)=>lid(u, -2.1+5.02*v, .62+sin(pi*u)*sin(pi*v)*1.39));
    line(Shade,.75,t=>lid(t,3.14,1.26));
    line(Skin,1.1,t=>lid(t,4.18,1.13));
    line(Skin,.7,t=>lid(t,-2.48,.71));
    if(mature || id === 'atrium') line(Shade,.28,t=>lid(t,-6.5,.34));
    line(Shade,.84,t=>surface(s*(id==='atrium'?25:id==='contour'?19:22)*t,71+smile*t*t+.54*sin(2*pi*t),.78));

    // The lobe joins the jaw. Tilt the upper rim backwards, cut a concha
    // into the cartilage, then roll the outside edge back into the skull.
    const ear = (a: number, r: number): Point => {
      const top = cos(a), edge = sin(a), shell = (1+.21*top-.12*edge);
      const y = 119+24.2*r*top;
      const z = 1.6+14*r*edge*shell-6*r*top;
      const helix = 5.13*bell((r-.84)/.15);
      const bowl = -2.4*bell((z-1)/5)*bell((y-117)/8);
      const lobe = 3*bell((y-100)/7);
      return [s*(width-3.1 + helix+bowl+lobe-.19*z-.26*r*top - 13*limit((r-.9)/.1)), y, z];
    };
    pen.patch(Skin,40,16,(u,v)=>ear(2*pi*u,v),1,true);
    pen.stroke(Skin, [[s*width,104,1],[s*(width+2),113,-4],[s*(width+2),126,-6],
      [s*(width+1),132,1]],2,1.64,.61,[s,0,0]);
    pen.stroke(Skin, [[s*width,114,7],[s*(width+2),118,6],[s*(width+1),122,8]],
      2.4,2.35,.53,[s,0,0]);
  }
  return { surface, skull, width, height, span };
}
export type Bust = ReturnType<typeof sculpt>;
