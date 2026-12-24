import {
  Color,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  NoColorSpace,
  ShaderMaterial,
  TextureLoader,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * A room's baked light.
 *
 * The bake keeps each group of lights apart: the coffers, the slits, the screens,
 * the daylight through the arch. Here they are added together in whatever
 * strengths and colours the hour calls for, so day, dusk and night are three
 * mixes of one bake, and the change between them eases like everything else.
 */
interface Manifest {
  signature: string;
  width: number;
  height: number;
  groups: { name: string; file: string; scale: number }[];
}

const MAX = 4;

export class Lightmap {
  ready = false;
  private readonly target: WebGLRenderTarget;
  private readonly quad: FullScreenQuad;
  private readonly material: ShaderMaterial;
  private scales: number[] = [];

  constructor(
    private readonly name: string,
    readonly groups: readonly string[],
    width: number,
    height: number,
  ) {
    if (groups.length > MAX) throw new Error(`A lightmap mixes at most ${MAX} groups of lights.`);
    this.target = new WebGLRenderTarget(width, height, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    // The lightmap rides on a mesh's second set of texture coordinates.
    this.target.texture.channel = 1;
    this.material = new ShaderMaterial({
      uniforms: {
        uMaps: { value: [null, null, null, null] as (Texture | null)[] },
        uWeights: { value: [new Color(0), new Color(0), new Color(0), new Color(0)] },
        uPlain: { value: new Color(0) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4( position.xy, 0.0, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMaps[ ${MAX} ];
        uniform vec3 uWeights[ ${MAX} ];
        uniform vec3 uPlain;
        varying vec2 vUv;
        void main() {
          vec3 sum = uPlain;
          // Each map holds the square root of its light, to keep the dark end fine.
          vec3 a = texture2D( uMaps[ 0 ], vUv ).rgb; sum += a * a * uWeights[ 0 ];
          vec3 b = texture2D( uMaps[ 1 ], vUv ).rgb; sum += b * b * uWeights[ 1 ];
          vec3 c = texture2D( uMaps[ 2 ], vUv ).rgb; sum += c * c * uWeights[ 2 ];
          vec3 d = texture2D( uMaps[ 3 ], vUv ).rgb; sum += d * d * uWeights[ 3 ];
          gl_FragColor = vec4( sum, 1.0 );
        }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  get texture(): Texture {
    return this.target.texture;
  }

  /** Fetches the bake. Returns false, and the room stays evenly lit, if there is none for this layout. */
  async load(signature: string): Promise<boolean> {
    const base = `${import.meta.env.BASE_URL}baked/`;
    let manifest: Manifest;
    try {
      const response = await fetch(`${base}${this.name}.json`);
      if (!response.ok) return false;
      manifest = (await response.json()) as Manifest;
    } catch {
      return false;
    }
    if (manifest.signature !== signature) {
      if (import.meta.env.DEV) console.warn(`The ${this.name} bake was made for another layout (${manifest.signature}, now ${signature}). Bake it again.`);
      return false;
    }
    const loader = new TextureLoader();
    const maps = await Promise.all(
      this.groups.map(async (group) => {
        const entry = manifest.groups.find((g) => g.name === group);
        if (!entry) return null;
        const texture = await loader.loadAsync(`${base}${entry.file}`);
        texture.colorSpace = NoColorSpace;
        texture.minFilter = texture.magFilter = NearestFilter;
        texture.generateMipmaps = false;
        return { texture, scale: entry.scale };
      }),
    );
    this.material.uniforms.uMaps.value = [0, 1, 2, 3].map((i) => maps[i]?.texture ?? null);
    this.scales = [0, 1, 2, 3].map((i) => maps[i]?.scale ?? 0);
    this.ready = true;
    return true;
  }

  /** Adds the groups up, each in its colour and strength. Until the bake is loaded the room is lit evenly. */
  mix(renderer: WebGLRenderer, weights: Color[], plain: Color): void {
    const target = this.material.uniforms.uWeights.value as Color[];
    for (let i = 0; i < MAX; i++) {
      if (this.ready && weights[i]) target[i].copy(weights[i]).multiplyScalar(this.scales[i]);
      else target[i].setScalar(0);
    }
    (this.material.uniforms.uPlain.value as Color).copy(plain).multiplyScalar(this.ready ? 0 : 1);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
  }
}
