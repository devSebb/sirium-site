import { Color, DoubleSide, Group, MathUtils, Mesh, ShaderMaterial, Vector3 } from 'three';
import { finish, glow, TONE, type Candidate } from '../kit';
import { Engraving, Hair, type Point } from './etch';
import { add, bell, cut, piping } from './form';
import { ink } from './instrument';
import { projection } from './projection';
import { sculpt } from './sculpt';
import { arm, leg } from './tailor';

const cloudField = `
float hash(vec3 p) {
  p = fract(p * .1031);
  p += dot(p,p.yzx + 33.33);
  return fract((p.x+p.y)*p.z);
}
float noise(vec3 p) {
  vec3 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),
                 mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),
                 mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float cloud(vec3 p) {
  p*=vec3(7.,19.,8.);
  float swell=noise(p*.52);
  float billows=.56*noise(p)+.26*noise(p*2.1)+.12*noise(p*4.3)+.06*noise(p*8.6);
  float bank=sin(p.y*.72+1.4*swell);
  return billows+.16*bank+.17*swell;
}
vec3 morning(vec3 p,float clock, float day) {
  p+=vec3(-clock*.028,clock*.004,clock*.009);
  float field=cloud(p);
  float mass=smoothstep(.59,.72,field);
  float lit=smoothstep(-.05,.07,field-cloud(p+vec3(-.012,.018,.005)));
  vec3 blue=mix(vec3(.015,.19,.39),vec3(.065,.52,.76),.55+.44*sin(p.y*5.+.6));
  vec3 vapor=mix(vec3(.34,.60,.73),vec3(1.0,.95,.80),lit);
  return mix(blue,vapor,mass)*day;
}
`;

export function create(): Candidate {
  const root=new Group(), figure=new Group(), body=new Group(), head=new Group();
  root.add(figure);
  figure.add(body);
  body.add(head);
  head.position.set(0,1.492,.007);
  const day=projection('porcelain',.02);
  const sky=new ShaderMaterial({
    uniforms:{clock:day.shared.clock,dusk:day.shared.dusk,toRig:day.shared.toRig},
    vertexShader:`
      uniform mat4 toRig;
      varying vec3 point, normalV, eye;
      void main() {
        point=(toRig*modelMatrix*vec4(position,1.)).xyz;
        vec4 mv=modelViewMatrix*vec4(position,1.);
        normalV=normalMatrix*normal;
        eye=-mv.xyz;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      uniform float clock,dusk;
      varying vec3 point, normalV, eye;
      ${cloudField}
      void main() {
        vec3 n=normalize(normalV);
        float soft=max(0.,dot(n,normalize(vec3(-.5,.8,.55))));
        float rim=pow(1.-max(0.,dot(n,normalize(eye))),3.);
        vec3 c=morning(point,clock,(.61+.36*soft)*(1.-.13*dusk));
        c+=rim*vec3(.19,.27,.29);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const ivory=finish(0xece0c6,.69,.13,0xdecdb1,.25);
  ivory.side=DoubleSide;
  const brass=finish(0xc08b42,.32,.68,0xe2b26a,.24);
  const fabric={cloth:ivory,dark:sky,hem:brass,skin:sky,cable:ivory};

  // The standing collar and front opening are cut into the same folded panel.
  const jacket=cut([[1.057,.156,.115,-.010],[1.068,.157,.118,-.010],[1.175,.156,.120],
    [1.295,.181,.136,.006],[1.385,.200,.113,-.008],[1.421,.181,.096,-.016],
    [1.454,.107,.077,-.017],[1.488,.074,.067,-.017],[1.519,.071,.064,-.015]],(p,a)=>{
    const front=Math.max(0,Math.cos(a));
    p.y-=.038*MathUtils.smoothstep(p.y,1.418,1.487)*front**5;
    p.y+=.018*front*bell((p.y-1.057)/.1);
    p.z+=.004*Math.cos(10*a+12*p.y)*bell((p.y-1.09)/.18);
  },72,4);
  add(body,jacket,ivory);
  piping(body,brass,.00165,[.055,1.075,.103],[.053,1.175,.116],[.044,1.282,.138],
    [.020,1.366,.116],[-.025,1.419,.076],[-.030,1.472,.047]);
  add(body,cut([[.851,.156,.112,-.005],[.925,.172,.134,-.009],[1.03,.145,.114,-.008],
    [1.112,.136,.103,-.009]],undefined,48),sky);
  add(body,cut([[1.459,.059,.050,-.014],[1.51,.052,.048,-.012],[1.565,.045,.044,-.004],
    [1.600,.033,.031,.003]],undefined,40),sky);

  const pen=new Engraving();
  const bust=sculpt('survey',pen);
  const crown=(a:number,v:number,lift:number):Point=>{
    const start=103+96*Math.max(0,Math.cos(a))**.75+20*bell((Math.abs(a)-1.45)/.34);
    const y=start+(bust.height-start)*Math.sin(v*Math.PI/2);
    const [x,,z]=bust.skull(a,y);
    const swell=(5+lift)*Math.cos(v*Math.PI/2);
    return [x+swell*Math.sin(a)-6*v,y+(8+lift)*v,z+swell*Math.cos(a)-5*v];
  };
  pen.patch(Hair,72,20,(u,v)=>crown((2*u-1)*Math.PI,v,0),70,true);
  for(let i=0;i<29;i++){
    const a=i*Math.PI*2/29;
    const path:Point[]=[];
    for(let j=0;j<=9;j++){
      const t=j/9;
      const v=.10+.79*t+.092*Math.sin(t*7+i*1.9);
      path.push(crown(a-.72*t+.22*Math.sin(t*8+i),v,6+5*Math.sin(t*8+i)**2));
    }
    pen.stroke(Hair,path,5.5+2*Math.sin(i*2.1)**2,5.4,.49,[Math.sin(a),.64,Math.cos(a)],8,16);
  }
  pen.mount(head,day,3,false);
  // Keep the sculpted sockets, lids, lips and ears while giving the locks
  // a cool satin reflection and letting blue light climb into the nape.
  const portrait=head.children[0];
  if(portrait instanceof Mesh && portrait.material instanceof ShaderMaterial){
    const material=portrait.material;
    material.fragmentShader=material.fragmentShader.replace('float engraving',cloudField+'\nfloat engraving')
      .replace('c += pearl*exp',`
        if(kind<.5){
          vec3 skin=vec3(.58,.31,.17)*(.45+.69*sun+.22*bounce);
          skin*=occlusion*(1.-.24*features);
          skin+=vec3(.22,.14,.096)*rim;
          float nape=1.-smoothstep(58.,115.,p.y+max(0.,p.z)*.9);
          c=mix(skin,morning(p*.001+vec3(.1,1.49,0.),clock,.65+.28*sun),nape);
        }
        if(kind>.5 && kind<1.5){
          float fibers=engraving(grainUV.x*code.y*1.7+.24*sin(grainUV.y*8.));
          c=vec3(.64,.73,.8)*(.43+.51*sun+.15*bounce+.24*satin+.33*rim+.20*fibers)*occlusion;
        }
        c += pearl*exp`);
  }
  head.traverse(node=>{
    if(node instanceof Mesh && node.material instanceof ShaderMaterial){
      node.onBeforeRender=()=>{day.shared.toRig.value.copy(root.matrixWorld).invert();};
    }
  });

  function sleeve(side:number) {
    const start=body.children.length;
    const pose=arm(body,side,false,true,fabric);
    const forearm=body.children[start+1];
    if(forearm instanceof Mesh) forearm.material=sky;
    return pose;
  }
  const offer=sleeve(1), free=sleeve(-1);
  const boot={...fabric,skin:ivory};
  const rightLeg=leg(figure,1,true,boot), leftLeg=leg(figure,-1,true,boot);

  figure.traverse(node=>{
    if(node instanceof Mesh && node.material===sky){
      node.onBeforeRender=()=>{day.shared.toRig.value.copy(figure.matrixWorld).invert();};
    }
  });

  const warm=new Color(0xffe0a6), amber=new Color(TONE.amber), mint=new Color(TONE.mint);
  const lampHousing=cut([[-.014,0,0],[-.013,.044,.044],[-.008,.056,.056],
    [.005,.057,.057],[.009,.052,.052],[.016,.036,.036],[.018,0,0]],(p,a)=>{
    const scallop=1+.018*Math.cos(a*8);
    p.x*=scallop;
    p.z*=scallop;
  },48,3);
  const lens=cut([[-.017,0,0],[-.016,.031,.031],[-.012,.050,.050],[-.006,.051,.051],
    [-.003,0,0]],undefined,48,2);
  function lantern(){
    const shell=new Group();
    body.add(shell);
    add(shell,lampHousing,brass);
    add(shell,lens,ink(0xffdf9c));
    add(shell,lens,ink(0xffdf9c),0,.025,0).scale.set(.68,-.53,.68);
    const halo=glow(0xffcf80,.30,.78);
    halo.position.y=-.016;
    shell.add(halo);
    const color=new Color();
    return {shell,signal(wait:number,pass:number,opacity:number){
      color.copy(warm).lerp(amber,wait).lerp(mint,pass);
      shell.children.forEach(node=>{
        if(node instanceof Mesh && node.material !== brass) node.material.color.copy(color);
      });
      halo.material.color.copy(color);
      halo.material.opacity=opacity;
    }};
  }
  const lead=lantern(), echo=lantern();
  const right=new Vector3(), left=new Vector3();
  const a=new Vector3(), b=new Vector3(), target=new Vector3();
  let cycle=0, pace=0;
  return {root,update(f){
    const w=f.weight, listen=w.listening, think=w.thinking, talk=w.speaking;
    const wait=w['needs-you'], pass=w.approved, away=w.unbound;
    const time=f.reduced?0:f.time;
    const arrive=MathUtils.smoothstep(f.presence,0,1);
    const visible=arrive*(1-away);
    const requested=f.reduced?0:Math.min(1,Math.hypot(f.travel.x,f.travel.z)*2.1+.72*(1-arrive)+away);
    pace=f.reduced?0:MathUtils.damp(pace,requested,9,f.dt);
    cycle+=pace*f.dt*8.4;
    const step=Math.sin(cycle)*pace;
    const breath=Math.sin(time*1.9);
    const pulse=f.reduced?.52:.5+.5*Math.sin(time*3.5);
    const nod=pass*(.10+.10*pulse);
    root.visible=visible>.008;
    figure.scale.setScalar(.988*(.89+.11*visible));
    figure.rotation.y=.42-.40*listen+.29*(1-arrive)+.45*away+.076*step;
    figure.position.z=.11*away-.10*(1-arrive);
    day.shared.clock.value=time;
    day.shared.dusk.value=f.night;
    body.position.set(.008*step,.005*breath+.014*step*step,-.020*listen);
    body.rotation.set(.023*pace+.044*listen-.024*wait,.08*step+.18*wait-.14*listen,.026*listen-.025*think);
    head.rotation.set(.23*think+.10*wait+nod-.055*listen+f.look.pitch*(listen+.4*talk),
      f.look.yaw*(.2+.58*listen)+.13*wait-.18*think,-.16*listen+.026*breath,'YXZ');
    rightLeg(step,Math.max(0,Math.cos(cycle))*pace,.17*think,.126);
    leftLeg(-step,Math.max(0,-Math.cos(cycle))*pace,.17*think,.126);

    const phrase=f.reduced?.44:f.voice*.66+f.beat*.34;
    right.set(.232,1.022+.017*breath,.195-.045*step);
    left.set(-.232,.853,.055+.13*step);
    right.lerp(target.set(.23,.853,.015),listen)
      .lerp(target.set(.16,1.092,.226),think)
      .lerp(target.set(.21+.09*pulse,1.095+.075*phrase,.23+.028*pulse),talk)
      .lerp(target.set(.207,1.088,.353),wait)
      .lerp(target.set(.11,1.112,.252),pass)
      .lerp(target.set(.24,.865,.062),away);
    left.lerp(target.set(-.19,1.012,-.109),listen)
      .lerp(target.set(-.169,1.015,.154),think)
      .lerp(target.set(-.197,1.025,.186),pass*.75);
    offer(right);
    free(left);

    const orbit=time*1.22;
    a.set(.277,1.089+.024*breath,.255+.041*step);
    b.set(-.259,.933+.021*Math.cos(time*1.7),-.039);
    a.lerp(target.set(.21,.957,-.218),listen);
    b.lerp(target.set(-.205,1.062,-.192),listen);
    a.lerp(target.set(right.x+.095*Math.cos(orbit),right.y+.138+.048*Math.sin(orbit),right.z+.074*Math.sin(orbit)),think);
    b.lerp(target.set(right.x-.095*Math.cos(orbit),right.y+.138-.048*Math.sin(orbit),right.z-.074*Math.sin(orbit)),think);
    a.lerp(target.set(right.x,right.y+.088+.036*phrase,right.z+.048),talk);
    a.lerp(target.set(right.x,right.y+.076,right.z+.051),wait);
    b.lerp(target.set(-.238,.900,-.15),wait);
    const join=.007+.042*(1-pulse);
    a.lerp(target.set(right.x+join,right.y+.103,right.z+.036),pass);
    b.lerp(target.set(right.x-join,right.y+.103,right.z+.036),pass);
    a.lerp(target.set(.12,.81,.392),1-arrive);
    b.lerp(target.set(-.18,1.21,-.14),1-arrive);
    a.lerp(target.set(.16,.842,.253),away);
    b.lerp(target.set(-.12,1.11,-.06),away);
    lead.shell.position.copy(a);
    echo.shell.position.copy(b);
    lead.shell.rotation.set(.23*(1-arrive)-.09*pace,0,.075*breath*(1-wait));
    echo.shell.rotation.z=-.079*Math.sin(time*1.6);
    echo.shell.scale.setScalar(1-.46*wait-.48*pass*pulse);
    lead.signal(wait,pass,.61+.32*pass*pulse);
    echo.signal(wait*.19,pass,.55+.33*pass*pulse);
  }};
}
