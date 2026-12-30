import { perform } from './perform';
import { MathUtils } from 'three';
import { gold, light, mint, ring, type Instrument } from './instrument';

export const instrument:Instrument = root=>{
  const band=ring(.091,.004);
  const trace=light(.012,gold);
  const latch=ring(.091,.005,mint);
  root.add(band,latch,trace);
  return g=>{
    const w=g.weight, wait=w['needs-you'], speak=w.speaking;
    const lower=w.approved*MathUtils.smoothstep(g.phase,.32,1.15);
    const close=w.approved*(1-MathUtils.smoothstep(g.phase,.9,1.28));
    root.position.z+=.034*wait-.068*w.listening;
    root.position.y+=.036*w.listening+.026*wait;
    g.right.copy(root.position);
    g.right.y-=.062+.04*w.thinking;
    g.right.z-=.12*lower;
    root.position.y+=(.037+.027*Math.sin(g.t*2.8))*w.thinking;
    root.position.y*=1-.956*lower;
    root.position.x*=1-lower;
    root.position.z*=1-lower;
    root.scale.setScalar(1+.11*speak*g.voice+3.04*lower);
    const theta=g.t*2.2;
    trace.position.set(.091*Math.sin(theta),.001,.091*Math.cos(theta));
    trace.scale.setScalar(.009+.012*speak*g.voice);
    trace.signal(wait,close);
    band.geometry.setDrawRange(0,Math.floor(72*(1-.28*wait))*42);
    latch.visible=close>.01;
    latch.geometry.setDrawRange(0,Math.floor(72*MathUtils.smoothstep(g.phase,0,.45))*42);
    band.rotation.x=-Math.PI/2+wait*.35;
  };
};

export const create = () => perform({
  cut: 'mantle', sitter: 'survey', finish: 'slice', anchor: 'palm',
  spacing: 0.026, hip: true,
}, instrument);
