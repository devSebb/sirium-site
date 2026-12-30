import { Color, ShaderMaterial, Matrix4, type MeshStandardMaterial } from 'three';
import { TONE } from '../kit';
import { ink } from './instrument';

export type Surface = 'slice' | 'glass' | 'silk' | 'grain' | 'indigo' | 'copper' | 'porcelain' | 'eclipse';
export function projection(surface: Surface, pitch: number, intensity = 1) {
  const dark = surface === 'eclipse' || surface === 'indigo';
  const gold = new Color(surface === 'copper' ? 0xff9665 : 0xffbd66);
  const body = new Color(surface === 'indigo' ? 0x274fc1 : surface === 'eclipse' ? 0x423653 :
    surface === 'porcelain' ? 0xffe8cb : surface === 'copper' ? 0xcc5943 : 0xcd792c);
  const shared = {
    gold: {value:gold}, body: {value:body}, toRig: {value: new Matrix4()},
    top: {value:2}, clock: {value:0}, voice: {value:0}, dusk: {value:0},
    grain: {value:Number(surface==='grain')}, silk: {value:Number(surface==='silk')},
    glass: {value:Number(surface==='glass'||surface==='porcelain')},
    energy: {value:intensity}, deep: {value:Number(dark)}, pitch: {value:pitch},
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
        uniform float energy, top, pitch, clock, voice, dusk, grain, silk, glass, deep, density, weave;
        float stripe(float q) {
          float fw=max(.001,fwidth(q));
          float h=abs(fract(q+.5)-.5);
          float w=sqrt(.0016+.2*fw*fw);
          float core=.04/w*exp(-h*h/(w*w));
          return mix(core+.13*exp(-h*h*36.),.11,smoothstep(.24,.8,fw));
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
          float q = (p.y+.11*p.z+.001*sin(p.x*27.+p.y*22.)) / (pitch*.445);
          float theta=atan(objectPoint.x,objectPoint.z+.00001);
          float thread=stripe(p.x*105.+.28*sin(p.y*12.+p.x*8.)+p.z*29.);
          float level=stripe(q);
          float weaveLine=mix(level,thread,silk);
          float dots=stripe(q*1.28+.27*sin(21.*theta))*stripe(theta*16.+.3*cos(q));
          float line=mix(weaveLine,dots*11.,grain)*weave*(1.-glass);
          if (grain>.5) line *= .22 + 1.59*fract(sin(floor(q*1.28)*46.+floor(theta*16.)*7.)*245.5);
          float sweep=exp(-90.*pow(abs(fract(.08*clock-p.y*.45)-.5),2.));
          float glint=pow(max(0.,dot(n,normalize(vec3(-.7,.23,.66)))),13.);
          float reflectance=pow(max(0.,dot(n,normalize(vec3(.84,.48,.24)))),14.);
          vec3 edge=mix(gold,vec3(1.,.68,.29),.61);
          vec3 c=body*(.043+.19*noon*noon+.026*soft)*density;
          c+=mix(gold,vec3(.29,.55,1.),deep)*(.044*soft+.053*glint+.12*reflectance+.24*glass*glint);
          c+=edge*((.37+.27*noon+.17*sweep)*line+.11*soft+1.09*fres);
          // The projection originates under the wrap. The light breaks across
          // the seam and falls off below the breastbone and under the chin.
          vec3 heart=(objectPoint-vec3(.013,1.361,.115))/vec3(.064,.076,.061);
          float source=dot(heart,heart);
          float core=1.21*exp(-source*2.25) + .38*exp(-source*.48);
          c+=gold*(core+.72*line*exp(-source*.43))*(1.-grain)*(1.-deep)*(1.-silk)*(1.-glass)*energy*energy;
          c+=edge*.085*smoothstep(.75,1.,soft);
          float shade=smoothstep(1.476,1.552,p.y)*(1.-smoothstep(.045,.091,length(p.xz)));
          c*=1.-.32*shade;
          c+=gold*voice*exp(-abs(p.y-1.35)*6.)*(.21+.7*line);
          c+=gold*.032*sweep*weave;
          c*=mix(vec3(1.,.82,.6),vec3(1.),deep)*energy;
          if (density==0.) c=edge*1.4;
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
  const knit = !!material.userData.knit;
  material.customProgramCacheKey = () => knit ? 'steward-knit' : 'steward-brushed';
  material.onBeforeCompile = shader => {
    if (knit) {
      shader.vertexShader = 'varying vec3 fabricPoint;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n fabricPoint = position;');
      shader.fragmentShader = 'varying vec3 fabricPoint;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float stitch = 69.*atan(fabricPoint.x, fabricPoint.z+.01) + .17*sin(fabricPoint.y*314.);
         float fibre = sin(stitch)*.5 + .5;
         float fade = 1.-smoothstep(.9,3.4,fwidth(stitch));
         diffuseColor.rgb *= .84+fade*(.24-.63*fibre*fibre*fibre);`);
    }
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
