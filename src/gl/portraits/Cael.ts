import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  DoubleSide,
  type Material,
} from 'three';
import { clamp, lerp, pchip, smoothstep } from '../../math';

const PI = Math.PI;
const ease = smoothstep;
const bell = (v: number) => Math.exp(-v * v);
const puff = (x: number, y: number, w: number, h: number) => bell(x / w) * bell(y / h);
const scalp = (color: number, roughness = 0.68) => new MeshStandardMaterial({ color, roughness });
type Point = [number, number, number];

function patch(root: Group, m: Material, nx: number, ny: number) {
  const geo = new BufferGeometry();
  const xyz = new BufferAttribute(new Float32Array((nx + 1) * (ny + 1) * 3), 3);
  const uv = new BufferAttribute(new Float32Array((nx + 1) * (ny + 1) * 2), 2);
  const faces: number[] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const a = j * (nx + 1) + i;
      uv.setXY(a, i / nx, j / ny);
      if (i < nx && j < ny) faces.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1);
    }
  geo.setAttribute('position', xyz);
  geo.setAttribute('uv', uv);
  geo.setIndex(faces);
  const mesh = new Mesh(geo, m);
  root.add(mesh);
  function form(fn: (u: number, v: number, i: number) => Point) {
    for (let i = 0; i < uv.count; i++) xyz.setXYZ(i, ...fn(uv.getX(i), uv.getY(i), i));
    xyz.needsUpdate = true;
    geo.computeVertexNormals();
  }
  return { geo, mesh, form };
}

// Transverse sections from the underside of the chin to the vertex, measured in metres.
const planes = [
  [0.012, 0.001, 0.065, 0.063],
  [0.018, 0.034, 0.093, 0.032],
  [0.027, 0.054, 0.107, 0.012],
  [0.041, 0.073, 0.109, -0.023],
  [0.059, 0.083, 0.11, -0.06],
  [0.08, 0.088, 0.111, -0.082],
  [0.112, 0.098, 0.111, -0.11],
  [0.136, 0.101, 0.112, -0.126],
  [0.161, 0.101, 0.109, -0.137],
  [0.19, 0.104, 0.111, -0.14],
  [0.206, 0.105, 0.111, -0.139],
  [0.241, 0.102, 0.103, -0.13],
  [0.262, 0.094, 0.094, -0.115],
  [0.281, 0.079, 0.078, -0.101],
  [0.301, 0.046, 0.044, -0.067],
  [0.309, 0.001, -0.01, -0.012],
];
const profile = [1, 2, 3].map((i) =>
  pchip(
    planes.map((p) => p[0]),
    planes.map((p) => p[i]),
  ),
);
const [width, front, back] = profile;
function face(x: number, y: number) {
  const xx = Math.abs(x);
  const h = clamp(xx / width(y));
  const z =
    front(y) -
    lerp(0.112 - 0.036 * ease(0.09, 0.015, y), (front(y) - back(y)) * 0.5, ease(0.218, 0.274, y)) *
      (0.315 * h * h + 0.185 * h ** 4 + 0.18 * h ** 8 + 0.32 * (1 - Math.sqrt(1 - h * h)));
  return (
    z +
    0.008 * puff(xx - 0.052, y - 0.129, 0.032, 0.026) - // cheek
    0.008 * puff(xx - 0.042, y - 0.166, 0.03, 0.017) + // orbital socket
    0.009 * puff(xx - 0.038, y - 0.19, 0.035, 0.017) +
    0.015 * puff(xx, y - 0.149, 0.013, 0.045) + // bridge
    0.021 * puff(xx, y - 0.118, 0.019, 0.016) + // tip
    0.011 * puff(xx - 0.017, y - 0.111, 0.011, 0.01) -
    0.004 * puff(xx - 0.016, y - 0.107, 0.006, 0.003) +
    0.004 * puff(xx - 0.005, y - 0.094, 0.005, 0.009) +
    0.007 * puff(xx, y - 0.079, 0.035, 0.017) -
    0.004 * puff(xx - 0.04, y - 0.082, 0.008, 0.008) -
    0.005 * puff(xx, y - 0.055, 0.024, 0.009) +
    0.004 * puff(xx, y - 0.038, 0.024, 0.017)
  );
}

export function cael() {
  const bronze = new MeshStandardMaterial({ color: 0xeec67a, metalness: 0.68, roughness: 0.31 });
  const hair = scalp(0x221c21, 0.68),
    beard = scalp(0x2d2022, 0.73);
  const edge = scalp(0x3c1f23, 0.87);
  const root = new Group();
  const skin = scalp(0x955839, 0.64);
  const neutral = new Color(0x965737),
    blush = new Color(0xae5740);
  const skinGeo = new MeshStandardMaterial({ roughness: 0.67, vertexColors: true });
  const cranium = patch(root, skinGeo, 156, 130);
  const tint = new BufferAttribute(new Float32Array(157 * 131 * 3), 3);
  const c = new Color();
  cranium.form((u, v, i) => {
    const y = lerp(0.012, 0.309, v),
      a = (u - 0.5) * 2 * PI,
      x = width(y) * Math.sin(a);
    const xx = Math.abs(x),
      cos = Math.cos(a);
    const wall = face(x, y);
    const z = cos > 0 ? wall : lerp(face(width(y), y), back(y), Math.pow(-cos, 1.14));
    c.copy(neutral);
    if (cos > 0) {
      const rosy = 0.65 * puff(xx - 0.053, y - 0.128, 0.031, 0.021) + 0.43 * puff(xx, y - 0.117, 0.022, 0.018);
      const shadow =
        0.31 * puff(xx - 0.042, y - 0.167, 0.033, 0.019) +
        0.38 * puff(xx - 0.014, y - 0.108, 0.015, 0.006) +
        0.29 * puff(xx, y - 0.053, 0.027, 0.013) +
        0.17 * puff(xx - 0.039, y - 0.08, 0.011, 0.017);
      c.lerp(blush, rosy).multiplyScalar(1 - shadow);
    }
    const side = ease(0.06, 0.105, xx);
    const line = 0.058 + (0.025 * side + 0.087 * side ** 2) + 0.021 * bell((xx - 0.047) / 0.022);
    const shadow = (1 - ease(line - 0.004, line + 0.004, y)) * (cos > 0 ? ease(0.011, 0.027, y) : 0);
    const lip = bell((y - (0.092 + 0.002 * bell(xx / 0.009))) / 0.007) * bell(xx / 0.036);
    const scruff = 0.6 * lip + 0.74 * shadow;
    const noise = 0.5 + 0.5 * Math.sin(1321 * xx + Math.sin(y * 1500)) * Math.sin(1205 * y);
    c.lerp(beard.color, clamp(scruff * (0.93 + noise * 0.19)));
    tint.setXYZ(i, c.r, c.g, c.b);
    return [x, y, z];
  });
  cranium.geo.setAttribute('color', tint);
  const ball = new SphereGeometry(1, 30, 20);
  function ellipse(g: Group, m: Material, x: number, y: number, z: number, w: number, h: number, d: number) {
    const o = new Mesh(ball, m);
    o.scale.set(w, h, d);
    o.position.set(x, y, z);
    g.add(o);
    return o;
  }
  const highlight = new MeshBasicMaterial({ color: 0xfce3a9 });
  for (const s of [-1, 1]) {
    const ear = new Group();
    ear.position.set(s * 0.102, 0.137, -0.002);
    ear.rotation.z = -s * 0.26;
    ear.rotation.y = s * 0.66;
    root.add(ear);
    ellipse(ear, skin, 0, 0, 0, 0.017, 0.031, 0.012);
    ellipse(ear, scalp(0x763e31), 0, 0.003, 0.005, 0.012, 0.021, 0.008);
    ellipse(ear, skin, -s * 0.005, -0.008, 0.01, 0.007, 0.011, 0.005);
    const nostril = ellipse(root, edge, s * 0.014, 0.107, face(s * 0.014, 0.107) + 0.0005, 0.0058, 0.0018, 0.0014);
    nostril.rotation.z = s * 0.13;
    if (s < 0) continue;
    const hoop = new Mesh(new TorusGeometry(0.0104, 0.0021, 10, 32), bronze);
    hoop.position.set(0.002 * s, -0.019, 0.003);
    hoop.rotation.x = 1.38;
    ear.add(hoop);
    ellipse(ear, bronze, 0, -0.022, 0.011, 0.0055, 0.0045, 0.003);
    ellipse(ear, highlight, 0, -0.022, 0.014, 0.002, 0.0018, 0.001);
  }

  // Hair volume from a line-up at the temples. Clusters follow tight curves over the crown.
  const cap = patch(root, hair, 96, 32);
  function hairline(a: number) {
    const t = Math.abs(a);
    return (
      0.248 +
      0.004 * Math.cos(a * 5) -
      0.01 * ease(0.39, 0.61, t) -
      0.044 * ease(0.71, 0.84, t) -
      0.025 * ease(1.13, 1.39, t) -
      0.08 * ease(1.6, 2.34, t)
    );
  }
  function capPoint(a: number, f: number): Point {
    const b = hairline(a),
      y = b + (0.311 - b) * f;
    const t = Math.max(0, 1 - f ** 5);
    const r = width(y) + (0.004 + ease(0.192, 0.278, y) * 0.006) * t;
    const z = (front(y) + back(y)) * 0.5;
    return [Math.sin(a) * r, y + 0.008 * f, z + Math.cos(a) * ((front(y) - back(y)) * 0.5 + 0.011 * t)];
  }
  cap.form((u, v) => capPoint((u - 0.5) * 2 * PI, v));
  let seed = 64874;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const knots: number[] = [],
    shades: number[] = [],
    normals: number[] = [];
  const centre = new Vector3(0, 0.196, -0.012),
    axis = new Vector3(),
    local = new Vector3();
  const coil = new SphereGeometry(1, 7, 5).toNonIndexed().getAttribute('position');
  for (let band = 0; band < 13; band++) {
    const v = (band + 0.18) / 13;
    const count = Math.round(74 * Math.sqrt(1 - v));
    for (let j = 0; j < count; j++) {
      const a = PI * 2 * ((j + random() * 0.65) / count - 0.5);
      const xyz = capPoint(a, v + 0.024 * random());
      axis
        .set(...xyz)
        .sub(centre)
        .normalize();
      const radius = (0.0069 + random() * 0.005) * ease(0.19, 0.262, xyz[1]) * (band < 1 ? 0.64 : 1.21);
      if (radius < 0.0045) continue;
      const tint = hair.color.clone().multiplyScalar(0.55 + random() * 1.19);
      for (let k = 0; k < coil.count; k++) {
        const x = coil.getX(k),
          y = coil.getY(k),
          z = coil.getZ(k);
        const w = radius * (1 + 0.12 * Math.sin(7 * x + 5 * y - 3 * z));
        local.set(x, y, z).lerp(axis, 0.23).normalize();
        normals.push(local.x, local.y, local.z);
        knots.push(xyz[0] + x * w, xyz[1] + y * w * 1.06, xyz[2] + z * w);
        shades.push(tint.r, tint.g, tint.b);
      }
    }
  }
  const crown = new BufferGeometry();
  crown.setAttribute('position', new BufferAttribute(new Float32Array(knots), 3));
  crown.setAttribute('color', new BufferAttribute(new Float32Array(shades), 3));
  crown.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  root.add(new Mesh(crown, new MeshStandardMaterial({ vertexColors: true, roughness: 0.83 })));

  const eyeMaterial = new ShaderMaterial({
    uniforms: { gaze: { value: 0 } },
    vertexShader: `varying vec2 retina;
      void main(){ retina=vec2(position.x-sign(position.x)*.0415,position.y-.165);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 retina;
      uniform float gaze;
      void main(){
        vec2 p=retina*100.;
        p.x-=gaze;
        float r=length(p);
        vec3 c=vec3(.85,.728,.605)*(.75-.18*p.y);
        float radial=.82+.18*cos(26.*atan(p.y,p.x));
        vec3 iris=vec3(.245,.108,.033)*radial*(.42-.38*p.y);
        iris=mix(iris,vec3(.017,.01,.011),smoothstep(.95,1.12,r));
        iris=mix(iris,vec3(.013,.009,.012),1.-smoothstep(.64,.705,r));
        c=mix(c,iris,1.-smoothstep(1.19,1.23,r));
        c+=vec3(.96,.89,.78)*(1.-smoothstep(.144,.207,distance(p,vec2(-.37,.31))));
        c+=vec3(.56,.49,.37)*(1.-smoothstep(.035,.104,distance(p,vec2(.43,-.29))));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const upperLip = scalp(0x6e382d),
    lowerLip = scalp(0x924833, 0.52);
  const darkline = scalp(0x441f20);
  const upper = patch(root, upperLip, 48, 6),
    lower = patch(root, lowerLip, 48, 6);
  const mouth = patch(root, darkline, 48, 2);
  const eyes = [-1, 1].map((s) => {
    const e = eyeMaterial.clone();
    e.side = DoubleSide;
    const white = patch(root, e, 36, 10);
    const contour = patch(root, hair, 36, 2),
      lower = patch(root, edge, 36, 2);
    const brow = patch(root, beard, 30, 5),
      lid = patch(root, skin, 36, 6);
    const crease = patch(root, scalp(0x784233), 36, 2);
    return (blink: number, warm: number, look: number) => {
      e.uniforms.gaze.value = 0.25 * look - 0.062 * s;
      const xAt = (u: number) => s * 0.0415 + 0.0236 * (u * 2 - 1);
      const arc = (u: number) => Math.pow(Math.sin(u * PI), 0.8);
      const top = (u: number) => 0.163 + 0.0006 * s * (u * 2 - 1) + (0.0108 - 0.0017 * warm) * arc(u);
      const bottom = (u: number) => 0.163 + 0.0006 * s * (u * 2 - 1) - (0.0064 - 0.0018 * warm) * arc(u);
      const close = (u: number) => 0.163 + 0.0006 * s * (u * 2 - 1) + 0.0016 * arc(u);
      const hi = (u: number) => lerp(top(u), close(u), blink);
      const lo = (u: number) => lerp(bottom(u), close(u), blink);
      const curve = (u: number, y: number) => face(xAt(u), y) + arc(u) * 0.0055 + 0.001;
      white.form((u, v) => {
        const y = lerp(lo(u), hi(u), v);
        return [xAt(u), y, curve(u, y) + 0.0019 * Math.sin(v * PI) * arc(u)];
      });
      lid.form((u, v) => {
        const x = xAt(u),
          y = hi(u) + 0.008 * arc(u) * v;
        return [x, y, lerp(curve(u, y), face(x, y), v) + 0.0017 * arc(u) * Math.sin(PI * v)];
      });
      crease.form((u, v) => {
        const y = hi(u) + (0.006 + v * 0.0013) * arc(u);
        return [xAt(u), y, curve(u, y) - 0.0021 * arc(u)];
      });
      contour.form((u, v) => {
        const y = hi(u) + arc(u) * 0.0036 * (v - 0.32);
        return [xAt(u), y, curve(u, y) + 0.0013];
      });
      lower.form((u, v) => {
        const y = lo(u) + arc(u) * 0.001 * (v - 0.7);
        return [xAt(u), y, curve(u, y) + 0.00053];
      });
      brow.form((u, v) => {
        const f = s > 0 ? u : 1 - u;
        const x = s * (0.013 + 0.061 * f);
        const y =
          0.188 +
          0.0058 * Math.sin(PI * f) -
          0.004 * f +
          0.004 * warm * (1 - f) +
          0.0013 * s +
          0.0108 * (v - 0.48) * Math.pow(Math.sin(PI * f), 0.28) * (1.15 - 0.64 * f);
        return [x, y, face(x, y) + 0.0019 + 0.0022 * Math.sin(v * PI)];
      });
    };
  });
  let last = -1;
  function express(blink: number, warm: number, gaze: number) {
    for (const draw of eyes) draw(blink, warm, gaze);
    if (Math.abs(warm - last) < 0.002) return;
    last = warm;
    const shape = (u: number) => {
      const a = 2 * u - 1;
      const x = a * (0.036 + 0.004 * warm);
      const y = 0.076 + 0.0015 * bell(a / 0.28) + (0.0031 + 0.0049 * warm) * a * a * a * a;
      const full = 1 - a * a;
      return { x, y, full };
    };
    upper.form((u, v) => {
      const { x, y, full } = shape(u);
      const Y = y + (0.008 + 0.0024 * bell((Math.abs(x) - 0.009) / 0.007)) * v * full;
      return [x, Y, face(x, Y) + 0.0007 + full * (0.007 * (1 - v) + 0.002 * Math.sin(v * PI))];
    });
    lower.form((u, v) => {
      const { x, y, full } = shape(u);
      const Y = y - 0.012 * (1 - v) * full;
      return [x, Y, face(x, Y) + 0.0007 + full * (0.007 * v + 0.004 * Math.sin(v * PI))];
    });
    mouth.form((u, v) => {
      const { x, y, full } = shape(u);
      return [x, y + (v - 0.5) * 0.0027 * (0.48 + 0.52 * full), face(x, y) + 0.00125 + 0.007 * full];
    });
  }
  express(0, 0.35, 0);
  return { root, skin, express };
}
