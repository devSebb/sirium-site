import { Group, MathUtils, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { glow, TONE, type Candidate, type Mood } from '../kit';
import { cos, limit, sin } from './form';
import { ring, type Gesture, type Instrument } from './instrument';
import { nightEdge, projection, type Finish, type Surface } from './projection';
import { machine, portrait, type Sitter } from './portrait';
import { arm, coat, leg, wardrobe, type Cut } from './tailor';

type Anchor = 'palm' | 'rail' | 'table' | 'orbit';
interface Design {
  cut: Cut;
  sitter: Sitter;
  finish: Surface;
  anchor: Anchor;
  spacing?: number;
  slim?: boolean;
  stride?: number;
  lean?: number;
  hip?: boolean;
  scale?: number;
  /** Optional fittings for one specific performance. Both groups follow the skeleton. */
  fittings?: (rig: { body: Group; head: Group; figure: Group; finish: Finish }) => void | ((g: Gesture) => void);
  headpiece?: (head: Group, finish: Finish) => void | ((g: Gesture) => void);
  bearing?: number;
  /** Signed transfer of weight to the supporting leg. */
  balance?: number;
  tone?: number;
  trim?: number;
}

/** Movement studies use one skeleton and lighting language, with the two palms
 * constrained by the design's independent moving assembly. */
export function perform(design: Design, instrument: Instrument): Candidate {
  const {sitter,cut,anchor,slim=false,spacing=.019,lean=0,hip=false} = design;
  const robot=machine(sitter);
  const root=new Group(), figure=new Group(), body=new Group(), head=new Group(), prop=new Group();
  root.add(figure);
  figure.add(body);
  body.add(head,prop);
  const m=projection(design.finish,spacing,sitter==='contour'?.39:sitter==='folio'?.54:sitter==='concourse'?.57:1);
  if (design.tone !== undefined) m.shared.body.value.setHex(design.tone);
  if (design.trim !== undefined) m.shared.gold.value.setHex(design.trim);
  const tailor=wardrobe(cut,robot,m);
  coat(body,cut,slim,tailor);
  head.position.set(0,robot ? 1.506 : 1.499,robot ? -.008 : .003);
  if (sitter === 'dial') head.scale.set(1.05,.913,1.035);
  if (!robot) head.scale.set(.987,.97,.982);
  if (sitter === 'arcade') head.scale.x = .92;
  const animateHead = design.headpiece ? design.headpiece(head,m) : portrait(head, sitter, m);
  const rightArm=arm(body,1,robot,slim,tailor), leftArm=arm(body,-1,robot,slim,tailor);
  const rightLeg=leg(figure,1,slim,tailor), leftLeg=leg(figure,-1,slim,tailor);
  const animateFittings = design.fittings?.({ body, head, figure, finish: m });
  // The hall can attach and scale the actor after its first update. Resolve the
  // cutting plane from the draw transform so the sweep always uses local metres.
  const project = () => { m.shared.toRig.value.copy(root.matrixWorld).invert(); };
  figure.traverse(node => {
    if (!(node instanceof Mesh)) return;
    if (node.material.isShaderMaterial) node.onBeforeRender = project;
    if (robot && node.material instanceof MeshStandardMaterial) nightEdge(node.material, m);
  });
  const play=instrument(prop);
  const surround=ring(.375,.0036,TONE.light);
  surround.position.y=.007;
  root.add(surround);
  const spark=glow(TONE.light,.22,.73);
  root.add(spark);
  const haze=(robot ? [] : [.54,1.28,1.65]).map(y=>{
    const lamp=glow(design.finish==='indigo'?0x788cff:TONE.light,y>1.6?.51:1.02,.23);
    lamp.position.set(0,y,-.10);
    body.add(lamp);
    return lamp;
  });
  const right=new Vector3(),left=new Vector3();
  const pose={right,left} as Gesture;
  let phase=0, previous:Mood='idle', walk=0, speed=0;
  const approach=MathUtils.damp;
  const table=anchor==='table';
  const held=anchor==='palm'||anchor==='rail';
  const stride=design.stride??.068;
  const scale=design.scale??.989;
  // Idle eye lines from the original drawings. A turn to listen still wins.
  const bearing: Partial<Record<Sitter, number>> = {
    atrium: -1.19, baton: .73, folio: .57, contour: .89, dial: .32, survey: .91, concourse: .51, armillary: -.31, ephemeris: .79,
    palimpsest: -.16, index: .22, parallax: -.91, murmuration: .43,
  };
  const restingYaw = design.bearing ?? bearing[sitter] ?? (held ? .54 : table ? -.73 : .31);

  return {root,update(f){
    const w=f.weight, wait=w['needs-you'], away=w.unbound;
    const live=!f.reduced;
    const t=live?f.time:0;
    const voice=live?f.voice:.42*w.speaking;
    if(previous!==f.mood) phase=0;
    previous=f.mood;
    phase=live?phase+f.dt:5;
    const breath=sin(t*1.79+.5);
    const key=live?f.beat:0;
    const arrival=MathUtils.smoothstep(f.presence,0,1);
    const present=arrival*(1-MathUtils.smoothstep(away,.23,.995));
    const gesture=.11*w.listening+.09*wait-.14*away;
    // The platform remains when unbound, allowing a full body to re-form above it.
    surround.scale.setScalar(.72+.28*arrival+.08*gesture);
    spark.position.set(.375*surround.scale.x*sin(t*.52),.012,.375*surround.scale.x*cos(t*.52));
    spark.material.opacity=.28+.34*present+.25*key;
    root.visible=f.presence>0;
    figure.visible=present>.018;
    figure.scale.setScalar(scale);
    figure.rotation.y=.045*breath+.08*gesture-.82*away-.24*(1-arrival);
    m.shared.top.value=robot?2:present*1.99;
    m.shared.clock.value=t;
    m.shared.dusk.value=f.night;
    m.shared.voice.value=voice;
    for (const lamp of haze) lamp.material.opacity=.23*MathUtils.smoothstep(present*1.99-lamp.position.y,-.10,.14);

    const moving=live?Math.min(1, Math.hypot(f.travel.x,f.travel.z)*1.8):0;
    speed=f.dt>0&&live?approach(speed,moving,13,f.dt):moving;
    walk+=speed*f.dt*7.4;
    const step=sin(walk)*speed;
    const crouch=.26*w.thinking+key*w.approved;
    const balance = (design.balance ?? 0) * (1-speed) * (1-.6*w.thinking);
    const shift = .038 * balance;
    rightLeg(step,Math.max(0,cos(walk))*speed,crouch+Math.max(0,-balance),stride,shift);
    leftLeg(-step,Math.max(0,-cos(walk))*speed,crouch+Math.max(0,balance),stride,shift);
    body.position.set(shift-.013+.007*breath+.012*step, .005*breath+.012*step*step-.01*crouch,.007*w.listening);
    body.rotation.y=lean-.18*balance+.028*breath+.115*w.thinking+.06*step+.21*wait+.44*w.listening*f.look.yaw+.05*w.speaking*sin(3*t);
    body.rotation.x=.067*w.listening+.049*key*w.approved+.052*w.thinking;
    body.rotation.z=.017+.042*balance-.012*breath+.029*wait+.032*w.listening-.038*w.thinking-.02*f.travel.x*Number(live);
    // Pitch around the waist, keeping the feet and outstretched instruments in their envelope.
    body.position.x += .998 * sin(body.rotation.z);
    body.position.z -= .998 * sin(body.rotation.x);
    right.set(.258,.804,.052-.12*step);
    left.set(-.273,.816,.046+.12*step);
    if (hip) left.set(-.185,1.037,.081);
    prop.rotation.set(0,0,0);
    prop.scale.setScalar(1);
    if (table) {
      prop.position.set(0,1.12,.32);
      right.set(.15,1.10,.305); left.set(-.15,1.10,.305);
    } else if (held) {
      prop.position.set(anchor==='palm'?.32:.225,1.17,.25);
      right.copy(prop.position);
      right.y-=anchor==='palm'?.055:.025;
    } else prop.position.set(0,1.03,0);
    Object.assign(pose,f);
    pose.t=t;
    pose.phase=phase;
    pose.voice=voice;
    pose.yaw=restingYaw+.062*sin(t*.71)+.13*w.thinking;
    const tilt = sitter==='atrium'?-.18:sitter==='folio'?-.11:sitter==='baton'?.14:sitter==='survey'?-.145:sitter==='contour'?-.065:0;
    pose.pitch=.045+tilt*w.idle+.34*w.thinking+.045*wait+.25*key*w.approved;
    play(pose);
    animateFittings?.(pose);
    if (table) {
      // Advance both wrists with the brief. At rest it returns close to the waist.
      const reach=.042*wait-.034*w.listening;
      const lift=.035*w.thinking-.047*w.approved+.026*key*w.speaking;
      prop.position.z+=reach; left.z+=reach; right.z+=reach;
      prop.position.y+=lift; left.y+=lift; right.y+=lift;
    }
    // Let the task lead the posture. A nod settles before the attention turn.
    const turn=.16*w.idle+.79*w.listening+.58*w.speaking+.29*wait;
    const yaw=pose.yaw*(1-.93*w.listening-.52*w.speaking-.61*w.thinking)+turn*f.look.yaw;
    head.rotation.set(pose.pitch+f.look.pitch*turn+.055*w.listening-.047*voice,
      yaw,.022*breath-.102*w.listening-.063*wait,'YXZ');
    animateHead?.(pose);
    prop.visible=present>.48;
    prop.scale.multiplyScalar(Math.max(.00001,MathUtils.smoothstep(present,.48,.79)));
    rightArm(right);
    leftArm(left,hip);
    if(robot){
      // Physical machines step in as a unit. No disconnected parts during assembly.
      figure.scale.multiplyScalar(Math.max(.0001,present));
    } else {
      // The gold cut reaches the collar before the head turns.
      const top=limit(present*1.99);
      head.visible=present>.765;
      body.scale.y=1-.025*(1-top);
    }
  }};
}
