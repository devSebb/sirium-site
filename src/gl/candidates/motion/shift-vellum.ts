import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh,
  MathUtils, Mesh, Object3D, Vector3,
} from 'three';
import { finish, TONE, type Candidate, type Frame } from '../kit';
import { Engraving, Hair, type Point } from './etch';
import { cut } from './form';
import { perform } from './perform';
import { sculpt } from './sculpt';

const bindings = 17;
const layers = 3;
const waist = 1.083;
const tau = 2 * Math.PI;
const { sin, cos, max } = Math;
const { lerp, smoothstep } = MathUtils;

function leaf(openWidth: number, length: number, flare: number) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const cols = 8, rows = 21;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols, x = 2 * u - 1;
      const width = openWidth * (.62 + .38 * v);
      positions.push(x * width, -length * v + .014 * x * x * v ** 9,
        flare * v ** .78 + .024 * sin(Math.PI * u) * sin(2.2 * v)
        + .016 * x * v ** 3 + .008 * sin(7 * v + 3 * u) * v);
      uv.push(u, v);
      if (j < rows && i < cols) {
        const a = j * (cols + 1) + i, b = a + cols + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function vellum() {
  const material = finish(0xfff4dd, .73, .09, TONE.lightHot, .20);
  material.side = DoubleSide;
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 folioUV;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nfolioUV = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 folioUV;')
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 p = folioUV;
        float edge = min(min(p.x, 1. - p.x) * .24, min(p.y, 1. - p.y));
        float gilt = 1. - smoothstep(.001, .003, abs(edge - .007));
        float spine = 1. - smoothstep(.003, .012, abs(p.x - .083));
        float stitch = 1. - smoothstep(.009, .023, abs(fract(p.y * 9. + .5) - .5));
        stitch *= 1. - smoothstep(.046, .072, abs(p.x - .083));
        float fibres = sin(790. * p.x + 19. * sin(36. * p.y)) * sin(1154. * p.y - 87. * p.x);
        vec2 seal = vec2((p.x-.54)*.7, fract(3. * p.y)-.62);
        float ruling = 1. - smoothstep(.003, .008, abs(length(seal) - .16));
        ruling *= smoothstep(-.075, -.04, seal.y) * smoothstep(.25, .35, p.y);
        diffuseColor.rgb *= (.86 + .043 * fibres - .07 * ruling) * (.37+.63*smoothstep(0.,.011,edge));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62,.35,.12),
          clamp(.56 * gilt + .44 * spine + .68 * stitch, 0., .78));
      `);
  };
  return material;
}

export function create(): Candidate {
  const paper = vellum();
  const ivory = finish(0xe8d6b4, .72, .05, TONE.lightHot, .20);
  const cuffs = finish(0xd1aa69, .44, .45, TONE.light, .19);
  const skin = finish(0xdeaf85, .75, 0, 0xefac72, .21);
  const boots = finish(0xbe9f71, .70, .05, TONE.light, .14);
  const cloth = finish(0xc5ad83, .88, 0, TONE.lightHot, .11);
  const candidate = perform({
    cut: 'shirt', anchor: 'orbit', sitter: 'concourse', finish: 'porcelain', slim: true, bearing: .085,
    stride: .045, scale: .987,
    headpiece(head, surface) {
      const pen = new Engraving();
      const { skull, height } = sculpt('concourse', pen);
      pen.patch(Hair, 76, 21, (u, v) => {
        const a = (u - .5) * tau;
        const base = 78 + 124 * max(0, cos(a + .22)) ** .75 + 15 * sin(a) ** 2;
        const y = lerp(base, height, sin(v * Math.PI / 2));
        const [x,,z] = skull(a, y);
        const roll = (5 + 3 * sin(19 * a + 6 * v)) * cos(v * Math.PI / 2);
        return [x + roll * sin(a) - 5 * v, y + 10 * v, z + roll * cos(a)];
      }, 70, true);
      for (let n = 0; n < 8; n++) {
        const d = n * 4;
        const points: Point[] = [
          [38 - d, 227 + d * .5, 45], [13 - d, 249 + d * .28, 41 - d],
          [-43 - d * .65, 239 - d * .38, 47 - d], [-70 - d * .23, 208 - d, 44 - d * 1.5],
          [-73 + d * .38, 160 - d * .55, 24 - d * 2.6], [-47, 103 + d * .28, -79],
        ];
        pen.stroke(Hair, points, 7, 4.6, .57, [0, 0, 1], 12);
      }
      for (let n = 0; n < 6; n++) {
        const x = -30 + n * 10;
        pen.stroke(Hair, [[x * .7,151,-112], [x,123,-136], [x*.8,95,-143], [x*.2,79,-111]], 9, 8, .45, [0,0,-1], 10);
      }
      pen.mount(head, surface, 2, false);
      const [portrait, light] = head.children;
      head.remove(light);
      if (portrait instanceof Mesh) {
        const porcelain = finish(0xffffff, .73, 0, 0xc97752, .04);
        porcelain.side = DoubleSide;
        porcelain.onBeforeCompile = shader => {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec3 pattern; varying vec3 feature;')
            .replace('#include <uv_vertex>', '#include <uv_vertex>\nfeature = vec3(pattern.x, uv);');
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 feature;')
            .replace('#include <color_fragment>', `
              #include <color_fragment>
              vec3 tint = vec3(.40,.193,.107);
              if (feature.x > .5 && feature.x < 1.5) {
                float strand = .5 + .5 * sin(feature.y * 230. + 3. * sin(feature.z * 12.));
                tint = mix(vec3(.080,.030,.020), vec3(.28,.133,.063), strand);
              }
              if (feature.x > 2.5 && feature.x < 3.5) tint = vec3(.23,.104,.057);
              if (feature.x > 5.5) {
                float pupil = 1. - smoothstep(.10,.21, length((feature.yz - vec2(.50,.51))*vec2(1.,.34)));
                tint = mix(vec3(.59,.46,.34), vec3(.043,.025,.016), pupil);
              }
              diffuseColor.rgb *= tint;
            `);
        };
        portrait.material = porcelain;
      }
    },
    fittings({ body, figure, finish: surface }) {
      figure.traverse(node => {
        if (!(node instanceof Mesh)) return;
        if (node.material === surface.cloth) node.material = ivory;
        if (node.material === surface.hem) node.material = cuffs;
        if (node.material === surface.face) node.material = node.parent === figure ? boots : skin;
        if (node.material === surface.hair) node.material = cloth;
      });

      const skirt = new InstancedMesh(leaf(.096, .79, .224), paper, bindings * layers);
      skirt.frustumCulled = false;
      body.add(skirt);
      const colors = [0x927448, 0xcdb38c, 0xf1dbb5].map(hex => new Color(hex));
      for (let i = 0; i < bindings * layers; i++) skirt.setColorAt(i, colors[i % layers]);

      const liner = new Mesh(cut([[.29,.314,.248],[.39,.29,.232],[.65,.236,.195],
        [.88,.173,.147],[waist,.133,.105]], (p,a) => {
        p.z += .007 * cos(17 * a);
        p.x += .009 * sin(17 * a);
      }, 68), cloth);
      const belt = new Mesh(cut([[waist-.016,.142,.118,-.007],[waist+.016,.139,.114,-.007]], undefined, 60, 1), cuffs);
      body.add(liner, belt);

      const sheet = new Mesh(leaf(.113, .268, .036), paper);
      sheet.frustumCulled = false;
      const pagePositions = sheet.geometry.getAttribute('position');
      const rest = pagePositions.array.slice();
      const tabMaterial = finish(TONE.amber, .42, .26, TONE.amber, .85);
      const tab = new Mesh(leaf(.014, .034, 0), tabMaterial);
      tabMaterial.side = DoubleSide;
      sheet.add(tab);
      body.add(sheet);
      const stamp = new Object3D();
      const grip = new Vector3();
      const amber = new Color(TONE.amber), mint = new Color(TONE.mint);

      return g => {
        const w = g.weight;
        const wait = w['needs-you'], approve = w.approved, talk = w.speaking;
        const flutter = g.reduced ? 0 : sin(g.t * 2.2);
        const arrive = g.reduced ? 0 : sin(Math.PI * smoothstep(g.presence, .16, .99));
        const walk = g.reduced ? 0 : Math.min(1, Math.hypot(g.travel.x, g.travel.z) * 2);
        const unbind = w.unbound;
        figure.position.z = g.reduced ? 0 : -.105 * (1 - g.presence) - .11 * unbind;
        const scan = g.reduced ? 0 : g.t * 2.2;

        for (let i = 0; i < bindings; i++) {
          const a = (i + .42) / bindings * tau;
          const thumb = max(0, cos(a - .56)) ** 8 * (.57 + .43 * cos(i * .69 - scan));
          for (let j = 0; j < layers; j++) {
            const spread = .035 * j + .081 * arrive + w.thinking * thumb * (.11 + j * .085);
            const lag = g.reduced ? 0 : sin(2.5 * g.t - i * .53 + j * .6);
            stamp.position.set((.136 + .006 * j) * sin(a), waist - j * .007, (.115 + .005 * j) * cos(a) - .007);
            stamp.rotation.set(-spread + .07 * unbind + .014 * lag + .08 * walk * lag, a + j * .026,
              .058 * sin(a * 3 + j) + .035 * arrive * cos(a), 'YXZ');
            stamp.scale.set(.94 + .025 * j + .09 * cos(i * 2.45), 1 - .047 * j + .029 * sin(i * 3.1), .89 + .09 * j);
            stamp.updateMatrix();
            skirt.setMatrixAt(i * layers + j, stamp.matrix);
          }
        }
        skirt.instanceMatrix.needsUpdate = true;

        const lift = g.reduced ? 1 : smoothstep(g.phase, .12, .96);
        const peel = g.reduced ? 0 : (wait + talk) * sin(Math.PI * lift);
        const returnPage = g.reduced ? 0 : approve * (1 - smoothstep(g.phase, 0, 1.05));
        const offer = wait * lift, read = talk * lift;
        const gather = offer + read + .42 * returnPage;
        sheet.position.set(.102 + .15 * offer - .047 * read, waist + .092 * offer + .219 * read + .06 * peel,
          .132 + .307 * offer + .181 * read + .12 * returnPage + .042 * peel);
        sheet.rotation.set(-.23 - .49 * offer - .92 * read - .33 * peel, .31 - .32 * offer + .18 * read,
          .043 + .21 * offer - .19 * read, 'YXZ');
        sheet.scale.set(.43 + .57 * gather, .64 + .36 * gather, 1);
        const curl = .115 * peel + .033 * offer + .027 * read + .005 * flutter;
        for (let k = 0; k < pagePositions.count; k++) {
          const v = -rest[3 * k + 1] / .268;
          pagePositions.setZ(k, rest[3 * k + 2] + curl * v * v);
        }
        pagePositions.needsUpdate = true;
        sheet.geometry.computeVertexNormals();
        tab.position.set(.076, -.065, .022 + .074 * curl);
        tab.rotation.z = -.08;
        tab.scale.setScalar(.84 + .35 * (wait + approve));
        tabMaterial.color.copy(amber).lerp(mint, approve);
        tabMaterial.emissive.copy(tabMaterial.color);
        tabMaterial.emissiveIntensity = .34 + .52 * (wait + approve);
        sheet.visible = g.presence > .75 && unbind < .6;

        sheet.updateMatrix();
        grip.set(-.044, .019, -.06).applyMatrix4(sheet.matrix);
        g.right.set(.178 + .005 * flutter, waist-.046, .103);
        g.right.lerp(grip, max(gather, peel, approve * .72));
        g.right.z = Math.min(g.right.z, .395);
        g.right.x += w.thinking * (.041 + .019 * cos(scan));
        g.right.y -= w.thinking * (.094 + .024 * sin(scan));
        g.left.set(-.182 - .075 * offer - .05 * arrive - .13*w.idle, waist-.064-.12*offer, .092+.152*w.idle);
        g.left.x += .071 * w.listening + .194 * read;
        g.left.y += .601 * w.listening + .19 * read;
        g.left.z -= .049 * w.listening;
        g.left.z += read * (.171 + .024 * flutter);
        g.pitch += .14 * read + .25 * approve - .11 * wait;
        g.yaw -= .27 * w.listening;
      };
    },
  }, () => () => {});

  const travel = { x: 0, y: 0, z: 0 };
  const frame = { travel } as Frame;
  return {
    root: candidate.root,
    update(input) {
      Object.assign(frame, input);
      const entering = input.presence > .05 && input.presence < .95 ? .29 : 0;
      travel.x = input.travel.x;
      travel.y = input.travel.y;
      travel.z = input.travel.z + entering - .30 * input.weight.unbound;
      frame.travel = travel;
      candidate.update(frame);
    },
  };
}
