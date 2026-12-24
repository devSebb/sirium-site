import { ShaderChunk, Vector3, type MeshStandardMaterial, type Texture } from 'three';

/**
 * Surfaces whose light was worked out ahead of time.
 *
 * A material made here takes its light from the lightmap and its reflections
 * from a picture of the room it stands in, placed as that room's walls are
 * placed, so a floor reflects the board that really is above it. The scene's
 * live lamps do not reach it: their work is already in the lightmap.
 */
const MARK = 'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );';
if (import.meta.env.DEV && !ShaderChunk.envmap_physical_pars_fragment.includes(MARK)) {
  console.warn('baked.ts: three.js changed its reflection code; reflections will not be fitted to the room.');
}

const REFLECTION = ShaderChunk.envmap_physical_pars_fragment.replace(MARK, `${MARK}\n\t\t\treflectVec = bakedRoom( reflectVec );`);

const DECLARE = /* glsl */ `
uniform vec3 uBakedMin;
uniform vec3 uBakedMax;
uniform vec3 uBakedProbe;
uniform float uBakedShade;
varying vec3 vBakedWorld;

// Where a reflected ray meets the room's walls, as seen from where the room's picture was taken.
vec3 bakedRoom( vec3 dir ) {
	vec3 p = clamp( vBakedWorld, uBakedMin + 0.02, uBakedMax - 0.02 );
	vec3 reach = ( mix( uBakedMin, uBakedMax, step( 0.0, dir ) ) - p ) / dir;
	return normalize( p + dir * min( min( reach.x, reach.y ), reach.z ) - uBakedProbe );
}
`;

const MAPS = /* glsl */ `
#ifdef USE_LIGHTMAP
	vec3 lightMapIrradiance = texture2D( lightMap, vLightMapUv ).rgb * lightMapIntensity;
	irradiance += lightMapIrradiance;
	// A place the light barely reaches does not mirror a bright room either.
	float bakedShade = clamp( dot( lightMapIrradiance, vec3( 0.2126, 0.7152, 0.0722 ) ) * uBakedShade, 0.0, 1.0 );
#else
	float bakedShade = 1.0;
#endif
#ifdef USE_ENVMAP
	radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * bakedShade;
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * bakedShade;
	#endif
#endif
`;

export class BakedLook {
  readonly uniforms = {
    uBakedMin: { value: new Vector3() },
    uBakedMax: { value: new Vector3() },
    uBakedProbe: { value: new Vector3() },
    /** How quickly reflections return as the baked light rises: 1 / the light at which they are full. */
    uBakedShade: { value: 2.5 },
  };
  private readonly materials: MeshStandardMaterial[] = [];

  constructor(private readonly lightmap: Texture) {}

  /** Makes a material one of the room's. `lit` false is for glass that only reflects and glows. */
  add<T extends MeshStandardMaterial>(material: T, lit = true): T {
    if (lit) material.lightMap = this.lightmap;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBakedWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvBakedWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${DECLARE}`)
        .replace('#include <envmap_physical_pars_fragment>', REFLECTION)
        // No live lamp reaches these surfaces, nor the sky's fill: both are in the bake.
        .replace('#include <lights_fragment_begin>', '#undef RE_Direct\n#include <lights_fragment_begin>\nirradiance = vec3( 0.0 );\nradiance = vec3( 0.0 );\nclearcoatRadiance = vec3( 0.0 );')
        .replace('#include <lights_fragment_maps>', MAPS);
    };
    material.customProgramCacheKey = () => (lit ? 'baked-lit' : 'baked-glass');
    this.materials.push(material);
    return material;
  }

  /** The room's own picture, for reflections. */
  setEnvironment(texture: Texture | null): void {
    for (const material of this.materials) {
      if ((material.envMap === null) !== (texture === null)) material.needsUpdate = true;
      material.envMap = texture;
    }
  }

  setReflections(amount: number): void {
    for (const material of this.materials) material.envMapIntensity = amount;
  }
}
