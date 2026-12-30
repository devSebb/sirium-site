import { Color, ShaderMaterial, Matrix4, type MeshStandardMaterial } from 'three';
import { TONE } from '../kit';
import { ink } from './instrument';

export type Surface = 'slice' | 'glass' | 'silk' | 'grain' | 'indigo' | 'copper' | 'porcelain' | 'eclipse';
export function projection(surface: Surface, pitch: number) {
  const dark = surface === 'eclipse' || surface === 'indigo';
  const gold = new Color(surface === 'copper' ? 0xff9665 : 0xffbd66);
  const body = new Color(surface === 'indigo' ? 0x274fc1 : surface === 'eclipse' ? 0x423653 :
    surface === 'porcelain' ? 0xffe8cb : surface === 'copper' ? 0xcc5943 : 0xcd792c);
  const shared = {
    gold: {value:gold}, body: {value:body}, toRig: {value: new Matrix4()},
    top: {value:2}, clock: {value:0}, voice: {value:0}, dusk: {value:0},
    grain: {value:Number(surface==='grain')}, silk: {value:Number(surface==='silk')},
    glass: {value:Number(surface==='glass'||surface==='porcelain')},
    deep: {value:Number(dark)}, pitch: {value:pitch},
  };
  function projector(weave: number, density: number) {
    return new ShaderMaterial({
      uniforms: { ...shared, weave:{value:weave}, density:{value:density} },
      depthWrite:true,
      vertexShader: `
        uniform mat4 toRig;
        varying vec3 positionW, viewN, eye, objectPoint;
        void main(){
          vec4 p = modelViewMatrix * vec4(position,1.);
          positionW = (toRig * modelMatrix * vec4(position,1.)).xyz;
          objectPoint = position;
          viewN = normalMatrix * normal;
          eye = -p.xyz;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        varying vec3 positionW, viewN, eye, objectPoint;
        uniform vec3 gold, body;
        uniform float top, pitch, clock, voice, dusk, grain, silk, glass, deep, density, weave;
        float stripe(float q) {
          float fw=max(.001,fwidth(q));
          float h=abs(fract(q+.5)-.5);
          float a=1.-smoothstep(.009,.052+fw*.45,h);
          return mix(a,.095,smoothstep(.26,1.,fw));
        }
        void main(){
          vec3 p = positionW;
          if(p.y>top)discard;
          vec3 n=normalize(viewN), v=normalize(eye);
          if (!gl_FrontFacing) n = -n;
          float facing=clamp(dot(n,v),0.,1.);
          float fres=pow(1.-facing,2.3);
          float soft=pow(1.-facing,.68);
          float noon=max(0.,dot(normalize(vec3(-.58,.76,.32)),n));
          float q = p.y / pitch;
          float theta=atan(objectPoint.x,objectPoint.z+.00001);
          float thread=stripe(objectPoint.x*36.+.065*sin(objectPoint.y*6.+theta*2.));
          float level=stripe(q);
          float weaveLine=mix(level,thread,silk*.91);
          float dots=stripe(q*1.5)*stripe(theta*23.);
          float line=mix(weaveLine,dots*4.,grain)*weave*(1.-.87*glass);
          float sweep=exp(-90.*pow(abs(fract(.08*clock-p.y*.45)-.5),2.));
          float glint=pow(max(0.,dot(n,normalize(vec3(-.7,.23,.66)))),13.);
          float reflectance=pow(max(0.,dot(n,normalize(vec3(.84,.48,.24)))),14.);
          vec3 edge=mix(gold,vec3(1.,.89,.62),.48);
          vec3 c=body*(.052+.25*noon+.041*soft)*density;
          c+=mix(gold,vec3(.29,.55,1.),deep)*(.12*soft+.12*glint+.25*reflectance+.24*glass*glint);
          c+=edge*((.7+.47*noon+.34*sweep)*line+.19*soft+1.08*fres);
          c+=gold*voice*exp(-abs(p.y-1.35)*6.)*(.21+.7*line);
          c+=gold*.12*sweep*weave;
          if (density==0.) c=edge*1.3;
          c+=vec3(1.,.82,.54)*exp(-abs(top-p.y)*68.)*2.;
          c+=mix(vec3(.009,.006,.008),vec3(.009,.013,.052),deep);
          if (!gl_FrontFacing) c *= .57;
          gl_FragColor=vec4(c*(1.-.15*dusk),1.);
          #include <colorspace_fragment>
        }`,
    });
  }
  return {shared, cloth:projector(1,1), face:projector(.6,1.38), hair:projector(.21,.36),
    hem:projector(.1,0), edge:ink(TONE.lightHot)};
}
export type Finish = ReturnType<typeof projection>;

/** A grazing reflection on the machines catches the hall's light at night.
 * Keep the daylight response and the environment's own specular highlights. */
export function nightEdge(material: MeshStandardMaterial, finish: Finish) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uDusk = finish.shared.dusk;
    shader.fragmentShader = 'uniform float uDusk;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.45);
       vec3 reflection = mix(vec3(0.22, 0.29, 0.5), vec3(0.91, 0.55, 0.2), 0.5 - normal.x * 0.45);
       outgoingLight += uDusk * (reflection * (0.31 * rim + 0.012) + diffuseColor.rgb * 0.11);
       #include <opaque_fragment>`,
    );
  };
}
