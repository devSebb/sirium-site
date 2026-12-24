import { CubeCamera, HalfFloatType, PMREMGenerator, WebGLCubeRenderTarget, type Object3D, type Scene, type Texture, type Vector3, type WebGLRenderer } from 'three';

/**
 * A picture of a room from its middle, in every direction: what its polished
 * surfaces reflect. Taken again whenever the room's light changes.
 */
export class Probe {
  private readonly target = new WebGLCubeRenderTarget(256, { type: HalfFloatType });
  private readonly camera: CubeCamera;
  private pmrem: PMREMGenerator | null = null;
  private blurred: WebGLCubeRenderTarget | null = null;

  constructor(position: Vector3) {
    this.camera = new CubeCamera(0.1, 90, this.target);
    this.camera.position.copy(position);
  }

  /** `hide` is what must not be in the picture: what moves, and the furniture, which would be smeared across the walls. */
  capture(renderer: WebGLRenderer, scene: Scene, hide: Object3D[]): Texture {
    const shown = hide.map((object) => object.visible);
    for (const object of hide) object.visible = false;
    // Six more views of the room need no fresh shadow of the sun each.
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    // Unless there is none yet: the very first picture may be taken before the first frame is drawn.
    if (this.blurred === null) renderer.shadowMap.needsUpdate = true;
    this.camera.update(renderer, scene);
    renderer.shadowMap.autoUpdate = shadows;
    hide.forEach((object, i) => (object.visible = shown[i]));

    this.pmrem ??= new PMREMGenerator(renderer);
    this.blurred = this.pmrem.fromCubemap(this.target.texture, this.blurred);
    return this.blurred.texture;
  }
}
