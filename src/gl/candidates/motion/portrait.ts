import { Group, Mesh, SphereGeometry, TorusGeometry, type Material } from 'three';
import { finish, TONE } from '../kit';
import { add, bell, cos, cut, limit, pi, piping, sin } from './form';
import type { Finish } from './projection';

export type Hair = 'cropped' | 'wave' | 'bob' | 'knot' | 'pixie' | 'dial' | 'flute' | 'lens';
export const machine = (hair: Hair) => ['dial','flute','lens'].includes(hair);

function spectacles(head: Group, rim: Material) {
  for (const s of [-1,1]) {
    const frame = add(head,new TorusGeometry(.024,.0016,6,40),rim, s*.033,.127,.09);
    frame.rotation.y = s*.19;
    piping(head,rim,.0016,[s*.058,.131,.085],[s*.068,.135,.042],[s*.07,.139,-.018]);
  }
  piping(head,rim,.0019,[-.01,.13,.092],[0,.134,.097],[.01,.13,.092]);
}

/** A low-detail projected profile. No eyeballs, mouth or dark eye sockets. */
export function portrait(head: Group, hair: Hair, glasses: boolean, slim: boolean, m: Finish) {
  if (machine(hair)) return receiver(head,hair,m);
  const skin = cut([
    [.026,.003,.003,.057],[.029,.023,.022,.052],[.041,.041,.047,.035],
    [.058,.055,.07,.011],[.08,.061,.083,0],[.105,.066,.092,-.008],
    [.129,.068,.096,-.013],[.151,.07,.097,-.012],[.171,.072,.094,-.014],
    [.201,.068,.081,-.016],[.228,.051,.062,-.016],[.243,.028,.035,-.017],[.248,0,0,-.018],
  ], (p,a)=>{
    const x = Math.abs(p.x), y = p.y;
    const nose = .02*bell(x/.012)*bell((y-.105)/.011)+.01*bell(x/.01)*bell((y-.119)/.026);
    const cheek = .007*bell((x-.038)/.021)*bell((y-.113)/.019);
    const brow = .005*bell((y-.144)/.009)*bell((x-.028)/.029);
    const lip = .003*bell((y-.074)/.007)*bell(x/.017);
    p.z += limit(cos(a)*2)*(nose+cheek+brow+lip);
    if (slim) p.x *= .93 - .09*bell((y-.05)/.026);
  },64,5);
  add(head,skin,m.face);
  for(const s of [-1,1]) {
    const ear = add(head,new SphereGeometry(1,14,10),m.face,.066*s,.108,-.012);
    ear.scale.set(.009,.024,.015);
    ear.rotation.x=.18;
  }
  // A swept cap whose fringe comes down to the temple, then follows the nape.
  const bob=hair==='bob', wave=hair==='wave', knot=hair==='knot', short=hair==='cropped';
  const tress = (a:number, v:number) => {
    const fringe=limit((cos(a)+.12)/.72);
    const base=(bob?.039:short?.097:.094)+(bob?.144:short?.085:.088)*fringe+.01*sin(3*a+.42);
    const h=short?.011:wave?.03:bob?.017:.021;
    const t=Math.acos(limit(1-(.249-base)/.129)) + Math.max(0,.12-base)/.129;
    const theta=t*(1-v);
    const r=sin(Math.min(theta,pi*.5));
    const sweep=sin(pi*v)*sin(a*.5)*sin(a*.5);
    const breadth=short?.073:bob?.089:.078;
    const x=sin(a)*r*(breadth+.002*sweep)+h*(.77*sin(v*pi)-.28*v);
    const z=-.012+cos(a)*r*(.103+.004*fringe+h*.41)-.004*sweep
      +.021*(1-fringe)*(1-v)*(bob?.14:1)-.17*h*v;
    const y=.12+.129*(theta>pi*.5?pi*.5-theta:cos(theta))+h*(sin(pi*.5*v)+.51*fringe*sin(v*pi));
    return [x,y,z];
  };
  const crown=cut([[0,0,0],[1,0,0]],(p,a,v)=>{
    const [x,y,z]=tress(a,v);
    p.set(x,y,z);
  },64,20);
  add(head,crown,m.hair);
  if(!bob&&!knot) {
    const lock=add(head,new SphereGeometry(1,28,16),m.hair,.008,.223,.036);
    lock.scale.set(.064,.038+(wave?.012:.004),.069);
    lock.rotation.set(.25,.23,.15);
  }
  if(knot) {
    const coil=add(head,new SphereGeometry(1,24,16),m.hair,0,.167,-.112);
    coil.scale.set(.061,.055,.054);
    const clasp=add(head,new TorusGeometry(.049,.0025,6,40),m.hem,0,.163,-.129);
    clasp.rotation.x=.18;
  }
  for(let i=0;i<8;i++){
    const side=(i-3.5)*.31;
    piping(head,m.hem,.0011,...[.01,.17,.34,.52,.68,.83,.94].map(v=>tress(side+v*1.82,v)));
  }
  if(glasses) spectacles(head,m.hem);
  return undefined;
}

function receiver(head:Group, hair:Hair, m:Finish) {
  const ceramic=finish(hair==='flute'?TONE.ceramic:hair==='lens'?0x384c6a:0xb6aa93,.27,.66);
  const joint=finish(TONE.bronze,.34,.63);
  const lens=hair==='lens';
  const shell=cut([[.029,0,0],[.038,.041,.048],[.058,.064,.08],
    [.103,.083,.095],[.161,.086,.097],[.203,.076,.085],[.232,.052,.058],[.246,0,0]],
  (p,a)=>{
    if (hair==='flute') {
      p.x*=1+.26*cos(a)**2;
      p.z*=1+.18*sin(a)**2;
    }
    p.z-=.016;
    if (lens) p.y-=.36*p.z;
  },48,4);
  add(head,shell,ceramic);
  const grill = cut([[.052,0,0],[.064,.032,.012],[.098,.056,.025],
    [.148,.062,.026],[.192,.056,.022],[.215,.036,.012],[.224,0,0]],(p,a)=>{
    p.z+=.062+.003*sin(a*44);
    if(lens) p.y-=.36*p.z;
  },176,4);
  add(head,grill,finish(TONE.brass,.28,.75,0xffac4d,.09));
  if (hair === 'flute') {
    // Fluted jambs run up to the curve of the little vaulted roof.
    for (const side of [-1, 1]) {
      for (let j = 1; j <= 4; j++) {
        const x = side * .012 * j;
        piping(head, j === 4 ? m.edge : joint, .002,
          [x, .068 + .006*j, .077], [x, .128, .092 - .00065*j*j],
          [x, .176 - .003*j, .088 - .00055*j*j], [x*.8, .211 - .003*j, .066]);
      }
    }
  }
  for(const s of [-1,1]){
    const hub=add(head,new TorusGeometry(.032,.006,8,36),joint,s*.082,.141,-.011);
    hub.rotation.y=pi/2;
    if (lens) {
      const rail = add(head, new TorusGeometry(.099, .0034, 8, 56, pi*1.43), m.edge,
        s*.042, .138, -.012);
      rail.rotation.set(-.46, pi/2, 0, 'XYZ');
    }
  }
  const seam = new Mesh(new SphereGeometry(1,10,12),m.edge);
  head.add(seam);
  seam.position.set(.003,lens?.11:.14,.091);
  return seam;
}
