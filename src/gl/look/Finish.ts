import {
  AdditiveBlending,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  NoBlending,
  SRGBColorSpace,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * The film finish: what a camera adds to a room.
 *
 * Things close to the lens go soft, lights glow past their own edges, the
 * corners of the frame fall away a little, and the picture has grain. The frame
 * is first drawn exactly as the page would show it without a finish, so the
 * finish can be eased in and out, and at nothing it costs nothing: the page
 * draws straight to the screen as before.
 */
const LEVELS = 6;
const TAPS = 28;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

const COLOUR = /* glsl */ `
vec3 toLinear( vec3 c ) {
  return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, c ) );
}
vec3 toScreen( vec3 c ) {
  return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) );
}`;

/** Thirteen taps round a point: a downsample that does not shimmer when a small light moves. */
const DOWN = /* glsl */ `
vec3 down( sampler2D map, vec2 uv, vec2 t ) {
  vec3 e = texture2D( map, uv ).rgb;
  vec3 far = texture2D( map, uv + t * vec2( -2.0, -2.0 ) ).rgb + texture2D( map, uv + t * vec2( 2.0, -2.0 ) ).rgb
    + texture2D( map, uv + t * vec2( -2.0, 2.0 ) ).rgb + texture2D( map, uv + t * vec2( 2.0, 2.0 ) ).rgb;
  vec3 edge = texture2D( map, uv + t * vec2( 0.0, -2.0 ) ).rgb + texture2D( map, uv + t * vec2( -2.0, 0.0 ) ).rgb
    + texture2D( map, uv + t * vec2( 2.0, 0.0 ) ).rgb + texture2D( map, uv + t * vec2( 0.0, 2.0 ) ).rgb;
  vec3 near = texture2D( map, uv + t * vec2( -1.0, -1.0 ) ).rgb + texture2D( map, uv + t * vec2( 1.0, -1.0 ) ).rgb
    + texture2D( map, uv + t * vec2( -1.0, 1.0 ) ).rgb + texture2D( map, uv + t * vec2( 1.0, 1.0 ) ).rgb;
  return e * 0.125 + far * 0.03125 + edge * 0.0625 + near * 0.125;
}`;

/** Nine taps: an upsample as soft as a tent. */
const UP = /* glsl */ `
vec3 up( sampler2D map, vec2 uv, vec2 t ) {
  vec3 sum = texture2D( map, uv ).rgb * 4.0;
  sum += ( texture2D( map, uv + vec2( -t.x, 0.0 ) ).rgb + texture2D( map, uv + vec2( t.x, 0.0 ) ).rgb
    + texture2D( map, uv + vec2( 0.0, -t.y ) ).rgb + texture2D( map, uv + vec2( 0.0, t.y ) ).rgb ) * 2.0;
  sum += texture2D( map, uv + vec2( -t.x, -t.y ) ).rgb + texture2D( map, uv + vec2( t.x, -t.y ) ).rgb
    + texture2D( map, uv + vec2( -t.x, t.y ) ).rgb + texture2D( map, uv + vec2( t.x, t.y ) ).rgb;
  return sum / 16.0;
}`;

const pass = (fragmentShader: string, uniforms: Record<string, { value: unknown }>, additive = false): ShaderMaterial =>
  new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: additive ? AdditiveBlending : NoBlending,
    transparent: additive,
  });

export class Finish {
  /** False where the browser cannot hold the in-between pictures; the page then draws without a finish. */
  readonly supported: boolean;

  /** How far from the lens things begin to go soft, and where they are fully soft; the same for the far distance. Metres. */
  readonly focus = new Vector4(3.4, 1.3, 16, 60);
  /** The widest blur, as a share of the frame's height. */
  softness = 0.0052;
  /** How much the lights glow. */
  glow = 0.85;
  /** How much the corners fall away. */
  vignette = 0.3;
  /** How much grain. */
  grain = 0.02;

  private readonly frame: WebGLRenderTarget;
  private readonly sharp: WebGLRenderTarget;
  private readonly mips: WebGLRenderTarget[] = [];
  private readonly quad = new FullScreenQuad();
  private readonly lens: ShaderMaterial;
  private readonly bright: ShaderMaterial;
  private readonly shrink: ShaderMaterial;
  private readonly grow: ShaderMaterial;
  private readonly print: ShaderMaterial;
  private readonly size = new Vector2();
  private readonly wanted = new Vector2();
  private tick = 0;

  constructor(renderer: WebGLRenderer) {
    this.supported = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');

    // The frame as the screen would have it: toned and encoded per material, with smooth edges and its depths kept.
    this.frame = new WebGLRenderTarget(1, 1, {
      samples: 4,
      colorSpace: SRGBColorSpace,
      internalFormat: 'RGBA8',
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: false,
      depthTexture: new DepthTexture(1, 1, UnsignedIntType),
    });
    this.frame.depthTexture!.minFilter = this.frame.depthTexture!.magFilter = NearestFilter;
    // three.js tones and encodes only what is bound for a screen. This says the frame is.
    (this.frame as WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;

    const float = { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false } as const;
    this.sharp = new WebGLRenderTarget(1, 1, float);
    for (let i = 0; i < LEVELS; i++) this.mips.push(new WebGLRenderTarget(1, 1, float));

    // Through the lens: what is near the glass, or very far, spreads over its neighbours.
    this.lens = pass(
      /* glsl */ `
      uniform sampler2D tFrame;
      uniform sampler2D tDepth;
      uniform vec2 uTexel;
      uniform vec2 uRange;
      uniform vec4 uFocus;
      uniform float uRadius;
      varying vec2 vUv;
      ${COLOUR}
      float distanceAt( vec2 uv ) {
        float z = texture2D( tDepth, uv ).x * 2.0 - 1.0;
        return 2.0 * uRange.x * uRange.y / ( uRange.y + uRange.x - z * ( uRange.y - uRange.x ) );
      }
      float spread( float d ) {
        return max( 1.0 - smoothstep( uFocus.y, uFocus.x, d ), smoothstep( uFocus.z, uFocus.w, d ) ) * uRadius;
      }
      void main() {
        float here = distanceAt( vUv );
        float size = spread( here );
        vec3 colour = toLinear( texture2D( tFrame, vUv ).rgb );
        // Most of a frame is in focus with nothing soft near it. Ten looks round about settle that, and the rest is skipped.
        float most = size;
        for ( int i = 0; i < 10; i ++ ) {
          float angle = float( i ) * 2.39996323;
          float radius = i < 6 ? uRadius : uRadius * 0.45;
          most = max( most, spread( distanceAt( vUv + vec2( cos( angle ), sin( angle ) ) * uTexel * radius ) ) );
        }
        if ( most < 0.05 ) {
          gl_FragColor = vec4( colour, 1.0 );
          return;
        }
        float total = 1.0;
        float grow = ( uRadius * uRadius - 1.0 ) / ${TAPS}.0;
        for ( int i = 1; i <= ${TAPS}; i ++ ) {
          float radius = sqrt( 1.0 + float( i ) * grow );
          float angle = float( i ) * 2.39996323;
          vec2 at = vUv + vec2( cos( angle ), sin( angle ) ) * uTexel * radius;
          float there = distanceAt( at );
          float reach = spread( there );
          // What lies behind a sharp thing must not leak over it.
          if ( there > here ) reach = min( reach, size * 2.0 );
          float share = smoothstep( radius - 0.5, radius + 0.5, reach );
          colour += mix( colour / total, toLinear( texture2D( tFrame, at ).rgb ), share );
          total += 1.0;
        }
        gl_FragColor = vec4( colour / total, 1.0 );
      }`,
      {
        tFrame: { value: this.frame.texture },
        tDepth: { value: this.frame.depthTexture },
        uTexel: { value: new Vector2() },
        uRange: { value: new Vector2() },
        uFocus: { value: this.focus },
        uRadius: { value: 1 },
      },
    );

    // Only what is bright glows. A light that fills its pixels to white counts for more than white.
    this.bright = pass(
      /* glsl */ `
      uniform sampler2D tMap;
      uniform vec2 uTexel;
      varying vec2 vUv;
      ${DOWN}
      void main() {
        vec3 c = down( tMap, vUv, uTexel );
        float peak = max( c.r, max( c.g, c.b ) );
        float over = smoothstep( 0.62, 0.98, peak );
        gl_FragColor = vec4( c * over * over * ( 1.0 + 2.5 * over ), 1.0 );
      }`,
      { tMap: { value: this.sharp.texture }, uTexel: { value: new Vector2() } },
    );
    this.shrink = pass(
      /* glsl */ `
      uniform sampler2D tMap;
      uniform vec2 uTexel;
      varying vec2 vUv;
      ${DOWN}
      void main() {
        gl_FragColor = vec4( down( tMap, vUv, uTexel ), 1.0 );
      }`,
      { tMap: { value: null }, uTexel: { value: new Vector2() } },
    );
    this.grow = pass(
      /* glsl */ `
      uniform sampler2D tMap;
      uniform vec2 uTexel;
      uniform float uShare;
      varying vec2 vUv;
      ${UP}
      void main() {
        gl_FragColor = vec4( up( tMap, vUv, uTexel ) * uShare, 1.0 );
      }`,
      { tMap: { value: null }, uTexel: { value: new Vector2() }, uShare: { value: 1 } },
      true,
    );

    // The print: glow laid over the picture, a little grade, the corners, the grain.
    this.print = pass(
      /* glsl */ `
      uniform sampler2D tFrame;
      uniform sampler2D tSharp;
      uniform sampler2D tGlow;
      uniform vec2 uGlowTexel;
      uniform float uAmount;
      uniform float uGlow;
      uniform float uVignette;
      uniform float uGrain;
      uniform float uAspect;
      uniform float uTick;
      varying vec2 vUv;
      ${COLOUR}
      ${UP}
      float hash( vec2 p ) {
        vec3 q = fract( vec3( p.xyx ) * 0.1031 );
        q += dot( q, q.yzx + 33.33 );
        return fract( ( q.x + q.y ) * q.z );
      }
      void main() {
        vec4 plain = texture2D( tFrame, vUv );
        vec3 c = clamp( texture2D( tSharp, vUv ).rgb, 0.0, 1.0 );
        // Glow is laid over as light on film is: it brightens, and never past white.
        vec3 glow = clamp( up( tGlow, vUv, uGlowTexel ) * uGlow, 0.0, 1.0 );
        c = 1.0 - ( 1.0 - c ) * ( 1.0 - glow );
        // The grade: a touch more colour, shadows a little cooler and deeper, lights a little warmer.
        float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
        c = mix( vec3( l ), c, 1.06 );
        c = pow( max( c, 0.0 ), vec3( 1.05 ) );
        c *= mix( vec3( 0.965, 1.0, 1.045 ), vec3( 1.03, 1.0, 0.965 ), smoothstep( 0.015, 0.45, l ) );
        // The corners.
        vec2 q = ( vUv - 0.5 ) * vec2( min( uAspect, 1.8 ), 1.0 );
        float edge = smoothstep( 0.32, 1.02, length( q ) );
        c *= 1.0 - uVignette * edge;
        c = toScreen( clamp( c, 0.0, 1.0 ) );
        // Grain, finer in the lights than the shadows, and different in every frame that is drawn.
        float n = hash( gl_FragCoord.xy + uTick * 17.13 ) + hash( gl_FragCoord.yx + uTick * 31.7 + 11.0 ) - 1.0;
        c += n * uGrain * ( 1.0 - 0.55 * l );
        gl_FragColor = vec4( mix( plain.rgb, c, uAmount ), 1.0 );
      }`,
      {
        tFrame: { value: this.frame.texture },
        tSharp: { value: this.sharp.texture },
        tGlow: { value: this.mips[0].texture },
        uGlowTexel: { value: new Vector2() },
        uAmount: { value: 1 },
        uGlow: { value: 1 },
        uVignette: { value: 0 },
        uGrain: { value: 0 },
        uAspect: { value: 1 },
        uTick: { value: 0 },
      },
    );
  }

  /** Draws the scene with the finish at `amount`, 0 to 1. */
  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, amount: number): void {
    renderer.getDrawingBufferSize(this.wanted);
    if (!this.wanted.equals(this.size)) this.resize(this.wanted.x, this.wanted.y);
    const { x: width, y: height } = this.size;

    renderer.setRenderTarget(this.frame);
    renderer.render(scene, camera);

    const quad = this.quad;
    const draw = (material: ShaderMaterial, target: WebGLRenderTarget | null): void => {
      quad.material = material;
      renderer.setRenderTarget(target);
      quad.render(renderer);
    };
    // The passes lay their pictures down whole, or add to what is there; nothing is to be wiped first.
    const clears = renderer.autoClear;
    renderer.autoClear = false;

    const lens = this.lens.uniforms;
    (lens.uTexel.value as Vector2).set(1 / width, 1 / height);
    (lens.uRange.value as Vector2).set(camera.near, camera.far);
    lens.uRadius.value = Math.max(1.5, this.softness * height);
    draw(this.lens, this.sharp);

    (this.bright.uniforms.uTexel.value as Vector2).set(1 / width, 1 / height);
    draw(this.bright, this.mips[0]);
    for (let i = 1; i < LEVELS; i++) {
      const from = this.mips[i - 1];
      this.shrink.uniforms.tMap.value = from.texture;
      (this.shrink.uniforms.uTexel.value as Vector2).set(1 / from.width, 1 / from.height);
      draw(this.shrink, this.mips[i]);
    }
    // Back up the chain, each wider glow added to the tighter one above it.
    for (let i = LEVELS - 2; i >= 0; i--) {
      const from = this.mips[i + 1];
      this.grow.uniforms.tMap.value = from.texture;
      (this.grow.uniforms.uTexel.value as Vector2).set(1 / from.width, 1 / from.height);
      this.grow.uniforms.uShare.value = 0.92;
      draw(this.grow, this.mips[i]);
    }

    const print = this.print.uniforms;
    (print.uGlowTexel.value as Vector2).set(1 / this.mips[0].width, 1 / this.mips[0].height);
    print.uAmount.value = amount;
    // The chain adds up to several times the light that went in.
    print.uGlow.value = this.glow / 4.2;
    print.uVignette.value = this.vignette;
    print.uGrain.value = this.grain;
    print.uAspect.value = width / height;
    print.uTick.value = this.tick = (this.tick + 1) % 1024;
    draw(this.print, null);
    renderer.autoClear = clears;
  }

  private resize(width: number, height: number): void {
    this.size.set(width, height);
    this.frame.setSize(width, height);
    this.sharp.setSize(width, height);
    let w = width;
    let h = height;
    for (const mip of this.mips) {
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
      mip.setSize(w, h);
    }
  }
}
