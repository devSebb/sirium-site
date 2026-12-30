import {
  AdditiveBlending, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute,
  Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, CircleGeometry, ShaderMaterial,
  TorusGeometry, Vector3,
} from 'three';
import { finish, TONE, type Candidate } from '../kit';

const UP = new Vector3(0, 1, 0);

function foil(u: number, v: number): Vector3 {
  const chord = 0.35 * (1 - u ** 2.35) ** 0.76;
  return new Vector3(
    0.014 + 0.522 * u,
    0.105 * u ** 3 + chord * (0.62 * (v - 0.45) + 0.25 * Math.sin(Math.PI * v)),
    -0.22 * u ** 2 + chord * (v - 0.48),
  );
}

function grid(across: number, down: number, point: (u: number, v: number) => Vector3) {
  const positions: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= across; i++) {
    for (let j = 0; j <= down; j++) {
      const u = i / across;
      const v = j / down;
      positions.push(...point(u, v).toArray());
      uv.push(u, v);
      const k = i * (down + 1) + j;
      if (i < across && j < down) indices.push(k, k + 1, k + down + 1, k + 1, k + down + 2, k + down + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function create(): Candidate {
  const root = new Group();
  const airframe = new Group();
  const suspension = new Group();
  const dial = new Group();
  const needle = new Group();
  const counterweight = new Group();
  root.add(airframe);
  airframe.add(suspension);
  suspension.add(dial, counterweight);
  dial.add(needle);
  suspension.position.y = -0.075;
  dial.position.y = -0.20;

  const brass = finish(TONE.brass, 0.29, 0.68, TONE.bronze, 0.22);
  const gilt = finish(TONE.gilt, 0.29, 0.55, TONE.light, 0.18);
  const dark = finish(TONE.ink, 0.39, 0.39);
  const ivory = finish(TONE.ceramic, 0.64, 0.08, TONE.ceramic, 0.18);
  const glow = new MeshBasicMaterial({ color: TONE.lightHot });
  const amber = new Color(TONE.amber);
  const mint = new Color(TONE.mint);

  function ring(parent: Group, radius: number, wire: number, x: number, y: number, z: number, material = brass) {
    const mesh = new Mesh(new TorusGeometry(radius, wire, 8, 48), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function drum(parent: Group, radius: number, depth: number, z: number, material = brass) {
    const mesh = new Mesh(new CylinderGeometry(radius, radius, depth, 48), material);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.z = z;
    parent.add(mesh);
    return mesh;
  }

  const silk = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: { time: { value: 0 }, night: { value: 0 } },
    vertexShader: `
      varying vec2 st;
      varying vec3 n, viewDir;
      void main() {
        st = uv;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        n = normalMatrix * normal;
        viewDir = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float time, night;
      varying vec2 st;
      varying vec3 n, viewDir;
      void main() {
        float rim = pow(1. - abs(dot(normalize(n), normalize(viewDir))), 2.);
        float twill = cos(565. * st.x + 73. * st.y) * cos(380. * st.y);
        float pulse = pow(.5 + .5 * cos(10. * st.x - time * 1.55 + st.y), 5.);
        vec3 silk = mix(vec3(.53,.32,.15), vec3(1.,.84,.60), .65 + .23 * pulse + .055 * twill);
        gl_FragColor = vec4(silk * (.74 + .27 * rim + .17 * night), .48 + .28 * rim + .10 * pulse);
        #include <colorspace_fragment>
      }`,
  });

  function wing(side: number) {
    const fin = new Group();
    airframe.add(fin);
    fin.scale.x = side;
    fin.add(new Mesh(grid(36, 16, foil), silk));
    // The perimeter and curved battens follow the same camber as the woven membrane.
    const wires: BufferGeometry[] = [];
    function batten(length: number, width: number, center: (u: number) => Vector3, chordwise = false) {
      wires.push(grid(length, 5, (u, v) => {
        const p = center(u);
        const angle = v * Math.PI * 2;
        const cross = width * Math.sin(angle);
        return p.add(new Vector3(chordwise ? cross : 0, width * Math.cos(angle), chordwise ? 0 : cross));
      }));
    }
    for (const edge of [0, 1]) batten(44, 0.0028, (u) => foil(u, edge));
    batten(40, 0.002, (u) => foil(u, 0.44));
    for (let i = 0; i < 10; i++) {
      batten(15, 0.0017, (v) => foil((i + 0.7) / 11 + v * (0.04 + i * 0.006), v), true);
    }
    for (const geometry of wires) fin.add(new Mesh(geometry, gilt));
    const collar = ring(fin, 0.081, 0.007, 0.242, -0.045, -0.027);
    collar.rotation.x = Math.PI * 0.31;
    collar.scale.y = 0.72;
    const rotor = ring(fin, 0.073, 0.0023, 0.242, -0.047, -0.026, gilt);
    rotor.rotation.copy(collar.rotation);
    rotor.scale.copy(collar.scale);
    return fin;
  }

  const port = wing(-1);
  const starboard = wing(1);
  const keel = new Mesh(new IcosahedronGeometry(1, 1), brass);
  keel.scale.set(0.023, 0.077, 0.030);
  keel.position.y = -0.025;
  airframe.add(keel);
  const bail = ring(suspension, 0.126, 0.0048, 0, -0.145, 0);
  bail.scale.set(0.88, 1.27, 1);
  const rearBail = ring(suspension, 0.125, 0.0025, 0, -0.145, -0.015, gilt);
  rearBail.scale.copy(bail.scale);
  drum(dial, 0.093, 0.065, 0, brass);
  drum(dial, 0.084, 0.068, 0, dark);
  for (const side of [-1, 1]) {
    drum(dial, 0.077, 0.004, side * 0.035, ivory);
    ring(dial, 0.083, 0.004, 0, 0, side * 0.037, gilt);
    ring(dial, 0.064, 0.00085, 0, 0, side * 0.038);
  }

  const marks: number[] = [];
  const pointer: number[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 48; i++) {
      const angle = i * Math.PI / 24;
      const length = i % 4 === 0 ? 0.010 : 0.004;
      const inner = 0.074 - length;
      const z = side * 0.038;
      marks.push(Math.sin(angle - .012) * inner, Math.cos(angle - .012) * inner, z,
        Math.sin(angle + .012) * inner, Math.cos(angle + .012) * inner, z,
        Math.sin(angle) * 0.075, Math.cos(angle) * 0.075, z);
    }
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      marks.push(Math.sin(a) * .058, Math.cos(a) * .058, side * .038,
        Math.sin(a + .2) * .019, Math.cos(a + .2) * .019, side * .038, 0, 0, side * .038);
    }
    pointer.push(0, .067, side * .042, -.008, -.006, side * .045, 0, -.054, side * .042,
      0, -.054, side * .042, .008, -.006, side * .045, 0, .067, side * .042);
  }
  function detail(points: number[], material: MeshBasicMaterial) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    return new Mesh(geometry, material);
  }
  dial.add(detail(marks, new MeshBasicMaterial({ color: TONE.walnut, side: DoubleSide })));
  needle.add(detail(pointer, new MeshBasicMaterial({ color: TONE.ink, side: DoubleSide })));
  drum(needle, 0.009, 0.10, 0, gilt);
  const lens = new Mesh(new IcosahedronGeometry(0.014, 1), glow);
  lens.position.set(0, -0.101, 0.011);
  dial.add(lens);
  counterweight.position.set(-0.106, -0.195, 0);
  const crescent = new Mesh(new TorusGeometry(0.034, 0.004, 8, 36, Math.PI * 1.37), gilt);
  crescent.rotation.z = 1.08;
  crescent.position.set(-0.016, -0.06, 0);
  crescent.scale.x = 0.79;
  counterweight.add(crescent);

  const beamMaterial = new MeshBasicMaterial({
    color: TONE.light, transparent: true, depthWrite: false, blending: AdditiveBlending,
  });
  const beam = new Mesh(new CylinderGeometry(0.0007, 0.0026, 1, 10, 1, true), beamMaterial);
  root.add(beam);

  const water = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: {
      target: { value: new Vector3() }, time: { value: 0 }, level: { value: 1 },
      pulse: { value: 0 }, tint: { value: new Color(TONE.light) },
    },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = position.xy * vec2(.58, .47);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform vec3 target, tint;
      uniform float time, level, pulse;
      void main() {
        vec2 d = p - target.xz;
        float r = length(d);
        vec2 q = p * 37. + .34 * sin(p.yx * 23. + time);
        float folds = abs(sin(q.x + sin(q.y)) + sin(q.y - q.x * .6));
        float caustic = exp(-8. * folds) * exp(-11. * r);
        float spot = exp(-145. * r);
        float ripple = exp(-440. * abs(r - (.024 + .138 * pulse))) * (1. - pulse);
        float edge = 1. - smoothstep(.77, 1., length(p / vec2(.58, .47)));
        float stone = max(1. - smoothstep(.112, .117, distance(p, vec2(.19, .19))),
                          1. - smoothstep(.112, .117, distance(p, vec2(-.22, .26))));
        float swell = .5 + .5 * sin(76. * p.y + 2. * sin(10. * p.x) - 1.6 * time);
        vec3 base = mix(vec3(.025, .13, .15) + .04 * swell, vec3(.44, .36, .25) + .05 * swell, stone);
        vec3 color = base + tint * level * (.39 * caustic + 1.6 * spot + .91 * ripple);
        gl_FragColor = vec4(color, edge * (.74 + .26 * stone));
        #include <colorspace_fragment>
      }`,
  });
  const pool = new Mesh(new CircleGeometry(1, 64), water);
  pool.rotation.x = Math.PI / 2;
  pool.scale.set(.58, .47, 1);
  pool.position.y = 0.006;
  root.add(pool);

  const start = new Vector3();
  const end = new Vector3();
  const direction = new Vector3();
  let approvalAge = 1;
  let wasApproved = false;

  return {
    root,
    update(frame) {
      const { weight: w, presence, reduced, look, travel, night } = frame;
      const t = reduced ? 0 : frame.time;
      const arrival = 1 - presence;
      const phrasing = w.speaking * (reduced ? .45 : frame.voice);
      const beat = reduced ? 0 : frame.beat;
      const approved = frame.mood === 'approved';
      if (approved && !wasApproved) approvalAge = 0;
      approvalAge = Math.min(1, approvalAge + frame.dt * .85);
      wasApproved = approved;

      airframe.position.set(-.085 * arrival, 1.512 - .30 * arrival - .13 * w.unbound + .023 * Math.sin(t * 1.4), -.11 * (arrival + w.unbound));
      airframe.rotation.set(.14 + look.pitch * .43 + .17 * phrasing,
        look.yaw * (.45 + .46 * w.listening) + .46 * w.unbound,
        .24 - .48 * arrival - .43 * w['needs-you'] + .21 * w.unbound - .17 * Math.tanh(travel.x) + .039 * Math.sin(t * 1.35));
      const cup = .36 * w.listening + .64 * w.unbound + .21 * arrival;
      port.rotation.set(-.10 * w.listening, cup, .16 + .07 * Math.sin(t * 1.45));
      starboard.rotation.set(-.10 * w.listening, -cup, -.07 * Math.sin(t * 1.45));
      suspension.rotation.z = -.70 * airframe.rotation.z + w.thinking * (.35 * beat + .035) * Math.sin(t * 5.4);
      suspension.rotation.x = -.10 + .29 * phrasing - .12 * w.listening + .12 * Math.tanh(travel.z);
      dial.rotation.set(-.16 + .40 * phrasing + .20 * w['needs-you'], look.yaw * .37, 0);
      counterweight.rotation.z = .17 + w.thinking * (.68 * beat + .06) * Math.cos(t * 5.4);
      needle.rotation.z = -.63 + w.thinking * (.82 + .57 * beat * Math.sin(t * 7.)) + .37 * w['needs-you'] - .68 * w.approved;

      end.set(.19 - .41 * w['needs-you'] + .12 * look.yaw + .075 * phrasing * Math.sin(t * 4), .010,
        .19 + .07 * w['needs-you'] + .045 * phrasing * Math.cos(t * 4));
      root.worldToLocal(lens.getWorldPosition(start));
      direction.subVectors(start, end);
      beam.position.copy(end).lerp(start, .5);
      beam.scale.y = direction.length();
      beam.quaternion.setFromUnitVectors(UP, direction.normalize());

      const level = presence * (1 - w.unbound);
      beam.visible = pool.visible = lens.visible = level > .02;
      beamMaterial.opacity = level * (.52 + .31 * night);
      beamMaterial.color.setHex(TONE.light).lerp(amber, w['needs-you']).lerp(mint, w.approved);
      glow.color.copy(beamMaterial.color);
      water.uniforms.tint.value.copy(beamMaterial.color);
      water.uniforms.target.value.copy(end);
      water.uniforms.time.value = t;
      water.uniforms.level.value = level * (.89 + night * .33);
      water.uniforms.pulse.value = approved ? (reduced ? .38 : approvalAge) : .05;
      silk.uniforms.time.value = t;
      silk.uniforms.night.value = night;
    },
  };
}
