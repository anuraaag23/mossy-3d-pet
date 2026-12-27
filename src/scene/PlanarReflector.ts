import * as THREE from 'three';

export interface AdaptiveReflectorOptions {
  radius: number;
  floorY: number;
  clipBias?: number;
  resolutionScale?: number;
  strength?: number;
  blurRadius?: number;
}

/**
 * Custom Adaptive Fresnel Planar Reflection Floor for studio cyclorama rendering.
 * Renders an oblique near-plane mirrored scene into an offscreen HalfFloat WebGLRenderTarget
 * with:
 *   - Dynamic resolution scaling (eco=off, balanced=0.5x, high=0.75x, ultra=1.0x capped)
 *   - Frame-time budget governor (automatically drops to half-rate updates if frame > 16.5 ms)
 *   - 9-tap Gaussian/Poisson roughness blur (satin studio floor sheen, never a harsh mirror)
 *   - True Schlick Fresnel falloff + radial distance fade so reflections melt into the horizon
 */
export class AdaptivePlanarReflector {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.CircleGeometry;
  private readonly material: THREE.ShaderMaterial;
  private renderTarget: THREE.WebGLRenderTarget;
  private readonly virtualCamera = new THREE.PerspectiveCamera();
  private readonly textureMatrix = new THREE.Matrix4();
  private readonly reflectorPlane = new THREE.Plane();
  private readonly normal = new THREE.Vector3();
  private readonly reflectorWorldPos = new THREE.Vector3();
  private readonly cameraWorldPos = new THREE.Vector3();
  private readonly rotMat = new THREE.Matrix4();
  private readonly lookAtPos = new THREE.Vector3();
  private readonly clipPlane = new THREE.Vector4();
  private readonly viewVec = new THREE.Vector3();
  private readonly targetVec = new THREE.Vector3();
  private readonly qVec = new THREE.Vector4();

  private enabled = true;
  private resolutionScale: number;
  private readonly clipBias: number;
  private frameCounter = 0;
  private baseStrength: number;
  private isDark = false;
  public activeWidth = 0;
  public activeHeight = 0;
  public effectiveRate: 'off' | 'full' | 'half' = 'full';

  constructor(options: AdaptiveReflectorOptions) {
    this.clipBias = options.clipBias ?? 0.003;
    this.resolutionScale = options.resolutionScale ?? 0.75;
    this.baseStrength = options.strength ?? 0.42;

    this.geometry = new THREE.CircleGeometry(options.radius, 72);
    this.renderTarget = new THREE.WebGLRenderTarget(512, 512, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });

    this.material = new THREE.ShaderMaterial({
      name: 'AdaptivePlanarReflection',
      transparent: true,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.renderTarget.texture },
        textureMatrix: { value: this.textureMatrix },
        uTexelSize: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uBlurRadius: { value: options.blurRadius ?? 2.4 },
        uStrength: { value: this.baseStrength },
        uFresnelF0: { value: 0.055 },
        uTint: { value: new THREE.Color(0xf4f9ee) },
        uMaxRadius: { value: 7.2 },
        uFloorCenter: { value: new THREE.Vector3(0, options.floorY, 0) },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vUv;
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPosition.xyz;
          vUv = textureMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexelSize;
        uniform float uBlurRadius;
        uniform float uStrength;
        uniform float uFresnelF0;
        uniform vec3 uTint;
        uniform float uMaxRadius;
        uniform vec3 uFloorCenter;

        varying vec4 vUv;
        varying vec3 vWorldPos;

        void main() {
          vec2 proj = vUv.xy / max(0.0001, vUv.w);
          vec2 stepPx = uTexelSize * uBlurRadius;

          // 9-tap satin-roughness Gaussian/Poisson blur for soft studio floor reflection
          vec3 col = texture2D(tDiffuse, proj).rgb * 0.24;
          col += texture2D(tDiffuse, proj + vec2( stepPx.x,  0.0)).rgb * 0.12;
          col += texture2D(tDiffuse, proj + vec2(-stepPx.x,  0.0)).rgb * 0.12;
          col += texture2D(tDiffuse, proj + vec2( 0.0,  stepPx.y)).rgb * 0.12;
          col += texture2D(tDiffuse, proj + vec2( 0.0, -stepPx.y)).rgb * 0.12;
          col += texture2D(tDiffuse, proj + vec2( stepPx.x,  stepPx.y) * 0.72).rgb * 0.07;
          col += texture2D(tDiffuse, proj + vec2(-stepPx.x,  stepPx.y) * 0.72).rgb * 0.07;
          col += texture2D(tDiffuse, proj + vec2( stepPx.x, -stepPx.y) * 0.72).rgb * 0.07;
          col += texture2D(tDiffuse, proj + vec2(-stepPx.x, -stepPx.y) * 0.72).rgb * 0.07;

          // True Schlick Fresnel reflection (crisp at glancing angles, restrained overhead)
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = clamp(V.y, 0.0, 1.0);
          float fresnel = uFresnelF0 + (1.0 - uFresnelF0) * pow(1.0 - ndotv, 3.2);

          // Soft distance falloff fading into studio cyclorama
          float dist = length(vWorldPos.xz - uFloorCenter.xz);
          float radialFade = 1.0 - smoothstep(1.2, uMaxRadius, dist);

          float alpha = clamp((0.36 + fresnel * 1.15) * uStrength * radialFade, 0.0, 0.62);
          // Slight studio floor tint + distance fade (matched to ACES tone mapping + sRGB!)
          vec3 finalCol = col * uTint;
          gl_FragColor = vec4(finalCol, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'AdaptivePlanarReflectorFloor';
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = options.floorY + 0.001;
    this.mesh.renderOrder = 1;
  }

  public setTheme(isDark: boolean): void {
    this.isDark = isDark;
    if (isDark) {
      this.material.uniforms['uTint']!.value.set(0xdde8d6);
      this.material.uniforms['uStrength']!.value = this.baseStrength * 1.18;
    } else {
      this.material.uniforms['uTint']!.value.set(0xf5faf0);
      this.material.uniforms['uStrength']!.value = this.baseStrength * 0.88;
    }
  }

  public configure(enabled: boolean, resolutionScale: number, strength: number, viewportW: number, viewportH: number): void {
    this.enabled = enabled && resolutionScale > 0.05;
    this.resolutionScale = resolutionScale;
    this.baseStrength = strength;
    this.mesh.visible = this.enabled;
    this.setTheme(this.isDark);
    if (!this.enabled) {
      this.effectiveRate = 'off';
      this.activeWidth = 0;
      this.activeHeight = 0;
      return;
    }
    this.resize(viewportW, viewportH);
  }

  public resize(viewportW: number, viewportH: number): void {
    if (!this.enabled || viewportW <= 0 || viewportH <= 0) return;
    const maxDim = 1024;
    let w = Math.max(128, Math.round(viewportW * this.resolutionScale));
    let h = Math.max(128, Math.round(viewportH * this.resolutionScale));
    if (Math.max(w, h) > maxDim) {
      const k = maxDim / Math.max(w, h);
      w = Math.round(w * k);
      h = Math.round(h * k);
    }
    if (w !== this.activeWidth || h !== this.activeHeight) {
      this.activeWidth = w;
      this.activeHeight = h;
      this.renderTarget.setSize(w, h);
      this.material.uniforms['uTexelSize']!.value.set(1 / w, 1 / h);
    }
  }

  /**
   * Renders the mirrored scene into the offscreen reflection render target.
   * Adapts cadence dynamically if frame times exceed target budget.
   */
  public renderReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    hiddenObjects: THREE.Object3D[],
    frameTimeMs: number,
    preferHalfRate: boolean,
  ): void {
    if (!this.enabled || !this.mesh.visible) {
      this.effectiveRate = 'off';
      return;
    }

    this.frameCounter++;
    const useHalfRate = preferHalfRate || frameTimeMs > 16.5;
    this.effectiveRate = useHalfRate ? 'half' : 'full';
    if (useHalfRate && this.frameCounter % 2 !== 0 && this.frameCounter > 2) {
      return;
    }

    this.mesh.updateMatrixWorld(true);
    this.reflectorWorldPos.setFromMatrixPosition(this.mesh.matrixWorld);
    this.cameraWorldPos.setFromMatrixPosition(camera.matrixWorld);
    this.rotMat.extractRotation(this.mesh.matrixWorld);
    this.normal.set(0, 0, 1).applyMatrix4(this.rotMat);

    this.viewVec.subVectors(this.reflectorWorldPos, this.cameraWorldPos);
    if (this.viewVec.dot(this.normal) > 0) return;

    this.viewVec.reflect(this.normal).negate().add(this.reflectorWorldPos);
    this.rotMat.extractRotation(camera.matrixWorld);
    this.lookAtPos.set(0, 0, -1).applyMatrix4(this.rotMat).add(this.cameraWorldPos);

    this.targetVec.subVectors(this.reflectorWorldPos, this.lookAtPos);
    this.targetVec.reflect(this.normal).negate().add(this.reflectorWorldPos);

    this.virtualCamera.position.copy(this.viewVec);
    this.virtualCamera.up.set(0, 1, 0).applyMatrix4(this.rotMat).reflect(this.normal);
    this.virtualCamera.lookAt(this.targetVec);
    this.virtualCamera.far = camera.far;
    this.virtualCamera.near = camera.near;
    this.virtualCamera.updateMatrixWorld();
    this.virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

    // Build projective lookup matrix
    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    );
    this.textureMatrix.multiply(this.virtualCamera.projectionMatrix);
    this.textureMatrix.multiply(this.virtualCamera.matrixWorldInverse);
    this.textureMatrix.multiply(this.mesh.matrixWorld);

    // Oblique near-plane clipping (prevents geometry under the floor appearing in reflection)
    this.reflectorPlane.setFromNormalAndCoplanarPoint(this.normal, this.reflectorWorldPos);
    this.reflectorPlane.applyMatrix4(this.virtualCamera.matrixWorldInverse);
    this.clipPlane.set(
      this.reflectorPlane.normal.x,
      this.reflectorPlane.normal.y,
      this.reflectorPlane.normal.z,
      this.reflectorPlane.constant,
    );
    const proj = this.virtualCamera.projectionMatrix;
    this.qVec.x = (Math.sign(this.clipPlane.x) + proj.elements[8]!) / proj.elements[0]!;
    this.qVec.y = (Math.sign(this.clipPlane.y) + proj.elements[9]!) / proj.elements[5]!;
    this.qVec.z = -1.0;
    this.qVec.w = (1.0 + proj.elements[10]!) / proj.elements[14]!;
    this.clipPlane.multiplyScalar(2.0 / this.clipPlane.dot(this.qVec));
    proj.elements[2] = this.clipPlane.x;
    proj.elements[6] = this.clipPlane.y;
    proj.elements[10] = this.clipPlane.z + 1.0 - this.clipBias;
    proj.elements[14] = this.clipPlane.w;

    // Hide reflector + floor shadow overlays during mirrored pass
    const prevVisibility = hiddenObjects.map((o) => o.visible);
    hiddenObjects.forEach((o) => {
      o.visible = false;
    });
    const prevSelf = this.mesh.visible;
    this.mesh.visible = false;

    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.renderTarget);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, this.virtualCamera);

    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    this.mesh.visible = prevSelf;
    hiddenObjects.forEach((o, i) => {
      o.visible = prevVisibility[i]!;
    });
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.renderTarget.dispose();
  }
}
