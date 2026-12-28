import * as THREE from 'three';
import type { ColorPalette } from '../core/types';
import { createSeededRandom, smoothstep } from '../core/math';
import { MOSSY_METRICS, torsoSurfaceRadiusFactor } from '../physics/CollisionWorld';
import { SoftBodySim } from '../physics/SoftBody';

export interface GroomGuide {
  p: [number, number, number];
  n: [number, number, number];
  d: [number, number, number];
  l: number;
}

export interface GroomGuideData {
  version: number;
  source: string;
  bodyGuides: GroomGuide[];
  tuftGuides: Array<{ p: [number, number, number]; d: [number, number, number]; l: number }>;
}

/** Shared GPU uniforms controlling all fur layers simultaneously. */
export interface FurSharedUniforms {
  uTime: { value: number };
  uSway: { value: THREE.Vector3 };
  uWind: { value: THREE.Vector3 };
  uGravityDir: { value: THREE.Vector3 };
  uKeyDir: { value: THREE.Vector3 };
  uRimDir: { value: THREE.Vector3 };
  uBaseCol: { value: THREE.Color };
  uDeepCol: { value: THREE.Color };
  uMidCol: { value: THREE.Color };
  uCreamCol: { value: THREE.Color };
  uBellyCol: { value: THREE.Color };
  uTouchPos: { value: THREE.Vector3 };
  uTouchDir: { value: THREE.Vector3 };
  uTouchStrength: { value: number };
  uFurTrimHat: { value: number };
  uFurTrimScarf: { value: number };
  uFurTrimTorso: { value: number };
  uDeformPos: { value: THREE.Vector3[] };
  uDeformDir: { value: THREE.Vector3[] };
  uDeformParams: { value: THREE.Vector4[] };
  uBrightness: { value: number };
  [uniform: string]: THREE.IUniform<unknown>;
}

function buildBladeGeometry(segments: number): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    pos.push(-0.5, t, 0, 0.5, t, 0);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

const FUR_VERTEX_SHADER = /* glsl */ `
attribute vec3 aRoot;
attribute vec3 aNor;
attribute vec3 aDir;
attribute vec3 aColWeight; // x=deepFactor, y=creamFactor, z=bellyFactor
attribute float aLen;
attribute float aW;
attribute float aR;
attribute float aLayer; // 0.0=body coat, 0.5=body guard, 1.0=limb fur, 2.0=tuft/brow fixed orange-brown
attribute vec3 aFixedCol;

uniform float uTime;
uniform vec3 uSway;
uniform vec3 uWind;
uniform vec3 uGravityDir;
uniform vec3 uBaseCol;
uniform vec3 uDeepCol;
uniform vec3 uMidCol;
uniform vec3 uCreamCol;
uniform vec3 uBellyCol;
uniform vec3 uTouchPos;
uniform vec3 uTouchDir;
uniform float uTouchStrength;
uniform float uFurTrimHat;
uniform float uFurTrimScarf;
uniform float uFurTrimTorso;

${SoftBodySim.glslDeformFunction()}

varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vTangent;
varying vec3 vViewDir;
varying float vHeight;
varying float vRand;
varying float vLayer;

void main() {
  float t = position.y;
  float tipCurve = t * t;

  // Apply shared soft-body dimple/squeeze deformation to root so fur rides with skin
  vec3 rootDeformed = applySoftBody(aRoot);

  // Dynamic wind + inertia sway + gentle organic breathing shimmer
  float phase = aR * 47.0 + rootDeformed.y * 3.8 + rootDeformed.x * 2.1;
  vec3 breeze = uWind * (0.45 + 0.55 * sin(uTime * 2.1 + phase));
  vec3 flutter = vec3(
    sin(uTime * 1.9 + phase),
    cos(uTime * 1.35 + phase * 0.7) * 0.4,
    cos(uTime * 1.6 + phase * 1.1)
  ) * (0.042 + 0.025 * aLayer);

  // World-space gravity transformed into rig-local space for body fur so strands droop downward during flips & swings!
  vec3 gravDir = aLayer < 0.75 ? uGravityDir : vec3(0.0, -1.0, 0.0);
  vec3 grav = gravDir * (0.78 * (1.0 - 0.65 * step(1.5, aLayer)));
  // Gently loft upper-crown & shoulder fur outward so Mossy forms a plush rounded apple/barrel dome (not a cone)
  if (aLayer < 0.75) {
    float upperLoft = smoothstep(-0.08, 0.72, rootDeformed.y) * (1.0 - smoothstep(0.72, 1.05, rootDeformed.y) * 0.45);
    grav.y *= mix(1.0, 0.42, upperLoft);
    grav += normalize(vec3(aNor.x, max(0.12, aNor.y * 0.45), aNor.z) + vec3(0.0, 0.001, 0.0)) * (upperLoft * 0.34);
  }
  vec3 curl = vec3(
    sin(aR * 73.0 + t * 4.4),
    cos(aR * 53.0 + t * 3.8),
    sin(aR * 37.0 + t * 5.0)
  ) * (0.082 * t * (aLayer > 1.5 ? 0.42 : 1.0));

  vec3 swayVec = grav + uSway * (0.72 + 0.38 * aLayer) + breeze + flutter;

  // Silky velvet cursor/finger brush ripple (reacts live to hover slide & drag without exposing bald skin!)
  if (uTouchStrength > 0.005) {
    vec3 delta = rootDeformed - uTouchPos;
    float d = length(delta);
    float falloff = smoothstep(0.56, 0.05, d) * uTouchStrength;
    if (falloff > 0.001) {
      vec3 away = d > 0.01 ? normalize(delta) : vec3(0.0, 1.0, 0.0);
      vec3 push = normalize(uTouchDir * 0.92 + away * 0.18 + aNor * 0.34 + vec3(0.0, 0.001, 0.0));
      swayVec = mix(swayVec, push * 1.12, falloff * 0.72);
    }
  }

  vec3 worldDir = aDir * t + curl + swayVec * tipCurve * 0.58;

  // Clothing-aware fur compression masks (prevents green strands poking through hats, scarves, shirts, hoodies)
  float lenScale = 1.0;
  if (aLayer < 0.75) {
    if (uFurTrimHat > 0.01) {
      float hatMask = smoothstep(0.56, 0.74, rootDeformed.y);
      lenScale *= mix(1.0, 0.04, hatMask * uFurTrimHat);
    }
    if (uFurTrimScarf > 0.01) {
      float scarfBand = (1.0 - smoothstep(0.18, 0.30, abs(rootDeformed.y + 0.56)));
      lenScale *= mix(1.0, 0.05, scarfBand * uFurTrimScarf);
    }
    if (uFurTrimTorso > 0.01) {
      float torsoMask = 1.0 - smoothstep(-0.36, -0.20, rootDeformed.y);
      lenScale *= mix(1.0, 0.04, torsoMask * uFurTrimTorso);
    }
  }

  vec3 p = rootDeformed + worldDir * (aLen * lenScale);

  // Soft analytical torso SDF pushout ONLY for rig-local body fur (aLayer < 0.75),
  // NEVER for limb fur (aLayer == 1.0, which is in limb-local space!) or tuft/brow (aLayer == 2.0).
  if (aLayer < 0.75) {
    vec3 rScale = vec3(0.995, 1.07, 0.96);
    vec3 nP = p / rScale;
    float q = length(nP);
    if (q < 1.015 && q > 0.001) {
      p = (nP / q) * 1.015 * rScale;
    }
  }

  vec3 tangent = normalize(aDir + swayVec * t * 1.12 + curl);
  vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
  vec3 mvTan = normalize(mat3(modelViewMatrix) * tangent);
  vec3 viewDir = normalize(-mvPos.xyz);
  vec3 side = normalize(cross(mvTan, viewDir));

  // Ultra-soft feathery downy taper — tips feather smoothly to wispy silk instead of blunt blades
  float widthProfile = pow(max(0.0, 1.0 - t * 0.985), 0.92) * (1.0 + 0.16 * sin(t * 3.14159));
  float scaleFactor = length(modelViewMatrix[0].xyz);
  mvPos.xyz += side * position.x * aW * widthProfile * scaleFactor;

  vec3 coatCol = uBaseCol;
  coatCol = mix(coatCol, uDeepCol, aColWeight.x);
  coatCol = mix(coatCol, uMidCol, clamp(aColWeight.z * 0.42, 0.0, 1.0));
  coatCol = mix(coatCol, uCreamCol, aColWeight.y);
  coatCol = mix(coatCol, uBellyCol, aColWeight.z * 0.32);

  vec3 finalCol = aLayer > 1.5 ? aFixedCol : coatCol;
  finalCol *= (0.91 + 0.17 * aR);

  vColor = finalCol;
  vHeight = t;
  vRand = aR;
  vLayer = aLayer;
  vNormal = normalize(mat3(modelViewMatrix) * aNor);
  vTangent = mvTan;
  vViewDir = -mvPos.xyz;

  gl_Position = projectionMatrix * mvPos;
}
`;

/**
 * Kajiya-Kay / Marschner-inspired real-time fur shader:
 *   - Wrapped diffuse illumination + deep plush root self-shadowing (ambient occlusion)
 *   - Dual shifted anisotropic cuticle highlights (primary white-warm + secondary colored sheen)
 *   - Lush backlit rim subsurface translucency creating soft glowing movie-fur silhouette
 */
const FUR_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uKeyDir;
uniform vec3 uRimDir;
uniform float uBrightness;

varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vTangent;
varying vec3 vViewDir;
varying float vHeight;
varying float vRand;
varying float vLayer;

void main() {
  vec3 N = normalize(vNormal);
  vec3 T = normalize(vTangent);
  vec3 V = normalize(vViewDir);
  vec3 L = normalize(uKeyDir);
  vec3 Rl = normalize(uRimDir);

  // Cloud-soft plush velvet wrapped diffuse (eliminates harsh dark grass-blade striping)
  float wrap = clamp((dot(N, L) + 0.92) / 1.92, 0.0, 1.0);
  float fill = clamp((dot(N, normalize(vec3(-0.65, 0.48, 0.58))) + 0.78) / 1.78, 0.0, 1.0);

  // Silky Marschner dual-lobe sheen tuned broad & airy for ultra-soft downy plush fur
  vec3 H1 = normalize(L + V);
  float tH1 = dot(normalize(T + N * 0.12), H1);
  float sinTH1 = sqrt(max(0.0, 1.0 - tH1 * tH1));
  float specPrimary = pow(sinTH1, 14.0);

  vec3 H2 = normalize(L + V + N * 0.45);
  float tH2 = dot(normalize(T - N * 0.18), H2);
  float sinTH2 = sqrt(max(0.0, 1.0 - tH2 * tH2));
  float specSecondary = pow(sinTH2, 6.0);

  // Luminous soft plush root-to-tip ambient occlusion
  float ao = mix(0.68, 1.08, pow(vHeight, 0.55));
  float guardBoost = vLayer > 0.25 && vLayer < 0.75 ? 1.05 : 1.0;

  // Dreamy backlit downy halo rim scatter
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 1.8);
  float backLight = pow(clamp(dot(V, -Rl), 0.0, 1.0), 1.7) * 0.45 + fresnel * 0.72;
  float tipMask = smoothstep(0.08, 0.90, vHeight);

  vec3 base = vColor * ao * (0.52 + 0.48 * wrap + 0.22 * fill) * guardBoost;
  // Soft warm internal fiber scatter
  base += vColor * specSecondary * 0.26 * tipMask * wrap;
  // Delicate silky highlight
  vec3 specTint = vLayer > 1.5 ? vec3(1.0, 0.80, 0.58) : vec3(0.92, 1.0, 0.72);
  base += specTint * specPrimary * 0.10 * tipMask * wrap;
  // Plush sunlit chartreuse/auburn rim halo
  vec3 sssTint = vLayer > 1.5 ? vec3(1.0, 0.62, 0.28) : mix(vColor, vec3(0.88, 1.0, 0.50), 0.52);
  base += sssTint * backLight * tipMask * 0.44;

  base *= uBrightness;
  gl_FragColor = vec4(base, 1.0);
}
`;

export function bodySurfacePointThree(ux: number, uy: number, uz: number, offset = 0): THREE.Vector3 {
  const y = uy * MOSSY_METRICS.BODY_RY;
  const rf = torsoSurfaceRadiusFactor(y);
  const x = ux * MOSSY_METRICS.BODY_RX * rf;
  const z = uz * MOSSY_METRICS.BODY_RZ * rf;
  const p = new THREE.Vector3(x, y, z);

  // Match Blender sculpted eye sockets, smile recess, and cheek fullness
  if (z > 0.1) {
    for (const side of [-1, 1]) {
      const de = Math.hypot(x - side * MOSSY_METRICS.EYE_X, y - MOSSY_METRICS.EYE_Y);
      if (de < 0.42) {
        p.z -= Math.exp(-((de / 0.25) ** 2)) * 0.095;
      }
      const dc = Math.hypot(x - side * 0.58, y + 0.04);
      if (dc < 0.42) {
        p.z += Math.exp(-((dc / 0.26) ** 2)) * 0.042;
        p.x += side * Math.exp(-((dc / 0.26) ** 2)) * 0.024;
      }
    }
    const dm = Math.hypot(x / 0.52, (y + 0.24) / 0.25);
    if (dm < 1.25) {
      p.z -= Math.exp(-((dm / 0.72) ** 2)) * 0.058;
    }
  }
  if (offset !== 0) {
    const n = new THREE.Vector3(ux / MOSSY_METRICS.BODY_RX, uy / MOSSY_METRICS.BODY_RY, uz / MOSSY_METRICS.BODY_RZ).normalize();
    p.addScaledVector(n, offset);
  }
  return p;
}

export class FurEngine {
  public readonly uniforms: FurSharedUniforms;
  public readonly material: THREE.ShaderMaterial;
  private bladeGeo: THREE.InstancedBufferGeometry;
  private meshes: THREE.Mesh[] = [];
  public totalStrands = 0;

  constructor(softBody: SoftBodySim, initialPalette: ColorPalette, segments = 5) {
    this.uniforms = {
      uTime: { value: 0 },
      uSway: { value: new THREE.Vector3(0, 0, 0) },
      uWind: { value: new THREE.Vector3(0.08, 0, 0.03) },
      uGravityDir: { value: new THREE.Vector3(0, -1, 0) },
      uKeyDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
      uRimDir: { value: new THREE.Vector3(-0.38, 0.55, -0.74).normalize() },
      uBaseCol: { value: new THREE.Color(initialPalette.base) },
      uDeepCol: { value: new THREE.Color(initialPalette.deep) },
      uMidCol: { value: new THREE.Color(initialPalette.mid) },
      uCreamCol: { value: new THREE.Color(initialPalette.cream) },
      uBellyCol: { value: new THREE.Color(initialPalette.bellyTint) },
      uTouchPos: { value: new THREE.Vector3(0, 0, 0) },
      uTouchDir: { value: new THREE.Vector3(0, 0, 0) },
      uTouchStrength: { value: 0 },
      uFurTrimHat: { value: 0 },
      uFurTrimScarf: { value: 0 },
      uFurTrimTorso: { value: 0 },
      uDeformPos: { value: softBody.uDeformPos },
      uDeformDir: { value: softBody.uDeformDir },
      uDeformParams: { value: softBody.uDeformParams },
      uBrightness: { value: 1.0 },
    };

    this.material = new THREE.ShaderMaterial({
      vertexShader: FUR_VERTEX_SHADER,
      fragmentShader: FUR_FRAGMENT_SHADER,
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
    });

    this.bladeGeo = buildBladeGeometry(segments);
  }

  public setPalette(p: ColorPalette): void {
    this.uniforms.uBaseCol.value.set(p.base);
    this.uniforms.uDeepCol.value.set(p.deep);
    this.uniforms.uMidCol.value.set(p.mid);
    this.uniforms.uCreamCol.value.set(p.cream);
    this.uniforms.uBellyCol.value.set(p.bellyTint);
  }

  public setSegments(segments: number): void {
    this.bladeGeo.dispose();
    this.bladeGeo = buildBladeGeometry(segments);
    for (const m of this.meshes) {
      const g = m.geometry as THREE.InstancedBufferGeometry;
      g.setAttribute('position', this.bladeGeo.getAttribute('position'));
      g.setIndex(this.bladeGeo.getIndex());
    }
  }

  private createStrandBatch(
    parent: THREE.Object3D,
    name: string,
    roots: number[],
    normals: number[],
    dirs: number[],
    colWeights: number[],
    lens: number[],
    widths: number[],
    rands: number[],
    layers: number[],
    fixedCols: number[],
  ): THREE.Mesh {
    const count = lens.length;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', this.bladeGeo.getAttribute('position'));
    geo.setIndex(this.bladeGeo.getIndex());
    geo.setAttribute('aRoot', new THREE.InstancedBufferAttribute(new Float32Array(roots), 3));
    geo.setAttribute('aNor', new THREE.InstancedBufferAttribute(new Float32Array(normals), 3));
    geo.setAttribute('aDir', new THREE.InstancedBufferAttribute(new Float32Array(dirs), 3));
    geo.setAttribute('aColWeight', new THREE.InstancedBufferAttribute(new Float32Array(colWeights), 3));
    geo.setAttribute('aLen', new THREE.InstancedBufferAttribute(new Float32Array(lens), 1));
    geo.setAttribute('aW', new THREE.InstancedBufferAttribute(new Float32Array(widths), 1));
    geo.setAttribute('aR', new THREE.InstancedBufferAttribute(new Float32Array(rands), 1));
    geo.setAttribute('aLayer', new THREE.InstancedBufferAttribute(new Float32Array(layers), 1));
    geo.setAttribute('aFixedCol', new THREE.InstancedBufferAttribute(new Float32Array(fixedCols), 3));
    geo.instanceCount = count;

    const mesh = new THREE.Mesh(geo, this.material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    this.meshes.push(mesh);
    this.totalStrands += count;
    return mesh;
  }

  /**
   * Builds dense multi-layer body coat (undercoat + clumped midcoat + wispy guard hairs)
   * guided by Blender-exported groom guides (if provided).
   */
  public populateBodyFur(
    parent: THREE.Object3D,
    totalCount: number,
    clumpCount: number,
    guides: GroomGuideData | null,
  ): THREE.Mesh {
    const rng = createSeededRandom(1337);
    const randRange = (a: number, b: number): number => a + rng() * (b - a);
    const unit = (): THREE.Vector3 => {
      const z = randRange(-1, 1);
      const a = randRange(0, Math.PI * 2);
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), z);
    };

    const roots: number[] = [];
    const normals: number[] = [];
    const dirs: number[] = [];
    const colWeights: number[] = [];
    const lens: number[] = [];
    const widths: number[] = [];
    const rands: number[] = [];
    const layers: number[] = [];
    const fixedCols: number[] = [];

    const guideList = guides?.bodyGuides ?? [];
    const perClump = Math.max(4, Math.floor(totalCount / Math.max(1, clumpCount)));
    let activeP = new THREE.Vector3();
    let activeN = new THREE.Vector3(0, 1, 0);
    let activeD = new THREE.Vector3(0, 1, 0);
    let activeLen = 0.22;

    const pushStrand = (
      p: THREE.Vector3,
      n: THREE.Vector3,
      d: THREE.Vector3,
      len: number,
      w: number,
      layer: number,
    ): void => {
      roots.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      dirs.push(d.x, d.y, d.z);

      const deepW = smoothstep(0.25, -0.88, p.z) * 0.72 + (layer < 0.1 ? 0.12 : 0);
      const creamW = smoothstep(0.50, 1.08, p.y) * 0.56 + (layer > 0.5 ? 0.12 : 0);
      let bellyW = 0;
      if (p.z > 0) {
        const belly = Math.hypot(p.x / 0.85, (p.y + 0.65) / 0.55);
        bellyW = smoothstep(1.15, 0.55, belly) * 0.85;
      }
      colWeights.push(Math.min(1, deepW), Math.min(1, creamW), Math.min(1, bellyW));
      lens.push(len);
      widths.push(w);
      rands.push(rng());
      layers.push(layer);
      fixedCols.push(1, 1, 1);
    };

    const countTarget = totalCount;
    for (let i = 0; i < countTarget; i++) {
      if (i % perClump === 0) {
        if (guideList.length > 0 && rng() < 0.48) {
          const g = guideList[Math.floor(rng() * guideList.length)]!;
          activeP = new THREE.Vector3(
            g.p[0] * (MOSSY_METRICS.BODY_RX / 1.06),
            g.p[1] * (MOSSY_METRICS.BODY_RY / 1.12),
            g.p[2],
          );
          activeN = new THREE.Vector3(...g.n).normalize();
          const gDir = new THREE.Vector3(...g.d).normalize();
          const gLoft = smoothstep(-0.05, 0.68, activeP.y) * 0.36;
          activeD = gDir.lerp(activeN, gLoft).normalize();
          activeLen = g.l * randRange(0.96, 1.22);
        } else {
          const u = unit();
          activeP = bodySurfacePointThree(u.x, u.y, u.z);
          activeN = new THREE.Vector3(
            u.x / MOSSY_METRICS.BODY_RX,
            u.y / MOSSY_METRICS.BODY_RY,
            u.z / MOSSY_METRICS.BODY_RZ,
          ).normalize();
          const flow = new THREE.Vector3(
            activeP.x * (activeP.z > 0 ? 0.52 : 0.22),
            -0.92,
            activeP.z > 0 ? -0.18 : 0.12,
          );
          flow.addScaledVector(activeN, -flow.dot(activeN));
          if (flow.lengthSq() > 1e-5) flow.normalize();
          // Plushly rounded apple/dome outward loft on upper sides, silky downward flow on belly
          const loft = smoothstep(-0.05, 0.68, activeP.y);
          activeD = activeN
            .clone()
            .multiplyScalar(0.26 + loft * 0.38)
            .addScaledVector(flow, 0.94 - loft * 0.34)
            .addScaledVector(unit(), 0.18)
            .normalize();
          activeLen = randRange(0.20, 0.31) * (1.0 + loft * 0.10);
        }
      }

      // Soft feathered clump jitter projected cleanly onto organic body surface (blends crown locks seamlessly)
      const p = activeP.clone().addScaledVector(unit(), randRange(0.0, 0.132));
      const u = p.clone().normalize();
      const surfP = bodySurfacePointThree(u.x, u.y, u.z);
      const n = new THREE.Vector3(
        u.x / MOSSY_METRICS.BODY_RX,
        u.y / MOSSY_METRICS.BODY_RY,
        u.z / MOSSY_METRICS.BODY_RZ,
      ).normalize();

      // Tight orbital + nose-bridge + cheek-smile clearing so plush lime fur grows around, between, under, and above BOTH orange eyebrows!
      let faceTrim = 1.0;
      let faceFringeBoost = 0.0;
      const faceOut = new THREE.Vector3(0, 0, 0);
      if (surfP.z > 0.16) {
        const dEyeL = Math.hypot((surfP.x + 0.278) / 0.40, (surfP.y - 0.34) / 0.415);
        const dEyeR = Math.hypot((surfP.x - 0.278) / 0.40, (surfP.y - 0.34) / 0.415);
        const dBridge = Math.hypot(surfP.x / 0.19, (surfP.y - 0.18) / 0.25);
        const dJaw = Math.hypot(surfP.x / 0.62, (surfP.y + 0.15) / 0.44);
        const dMask = Math.min(Math.min(dEyeL, dEyeR), Math.min(dBridge, dJaw));
        if (dMask < 0.96) continue;
        faceTrim = 0.50 + 0.50 * smoothstep(0.96, 1.30, dMask);
        // Keep green fur slightly shorter right behind the orange eyebrow arches so plush fur supports them underneath without swallowing them
        const dBrowBandL = Math.hypot((surfP.x + 0.278) / 0.28, (surfP.y - 0.81) / 0.10);
        const dBrowBandR = Math.hypot((surfP.x - 0.278) / 0.28, (surfP.y - 0.81) / 0.10);
        const browTrim = 0.52 + 0.48 * smoothstep(0.85, 1.35, Math.min(dBrowBandL, dBrowBandR));
        faceTrim = Math.min(faceTrim, browTrim);
        faceFringeBoost = 1.0 - smoothstep(0.96, 1.30, dMask);
        // Comb fringe decisively OUTWARD/UPWARD away from eyes & smile (never crossing eyeballs or burying orange brows!)
        const outY = surfP.y > 0.56 ? 1.05 : surfP.y * 0.28;
        faceOut.set(surfP.x * 1.45, outY, -0.35).normalize();
      }

      const roll = rng();
      const isGuard = roll > 0.86 && faceTrim > 0.68;
      const layer = isGuard ? 0.5 : 0.0;
      const tip = activeP.clone().addScaledVector(activeD, activeLen);
      const d = tip
        .sub(surfP)
        .normalize()
        .lerp(activeD, 0.64)
        .addScaledVector(n, -0.04)
        .addScaledVector(unit(), isGuard ? 0.12 : 0.08);
      if (faceFringeBoost > 0.01) {
        d.lerp(faceOut, faceFringeBoost * 0.88);
      }
      d.normalize();

      const len =
        activeLen *
        faceTrim *
        (1.0 + smoothstep(0.55, 1.05, surfP.y) * 0.14) *
        (isGuard ? randRange(1.08, 1.24) : randRange(0.78, 1.08));
      // Plush denser strands — zero thin root gaps anywhere across body, temples, or belly
      const w = isGuard ? randRange(0.0090, 0.0128) : randRange(0.0114, 0.0172);

      pushStrand(surfP, n, d, len, w, layer);
    }

    return this.createStrandBatch(
      parent,
      'Mossy_BodyFur',
      roots,
      normals,
      dirs,
      colWeights,
      lens,
      widths,
      rands,
      layers,
      fixedCols,
    );
  }

  /** Spiky orange-brown hair tuft perched cleanly on Mossy's crown. */
  public populateHeadTuft(parent: THREE.Object3D, guides: GroomGuideData | null): THREE.Mesh {
    const rng = createSeededRandom(2026);
    const rr = (a: number, b: number): number => a + rng() * (b - a);
    const roots: number[] = [];
    const normals: number[] = [];
    const dirs: number[] = [];
    const colWeights: number[] = [];
    const lens: number[] = [];
    const widths: number[] = [];
    const rands: number[] = [];
    const layers: number[] = [];
    const fixedCols: number[] = [];

    const colWarm = new THREE.Color('#d86c25');
    const colRich = new THREE.Color('#86300c');
    const colGold = new THREE.Color('#ea9647');
    const tuftGuides = guides?.tuftGuides ?? [];

    const count = 3400;
    for (let i = 0; i < count; i++) {
      // Feathered outward-fanned chestnut-auburn crown tuft crest (matches reference!)
      const side = rng() < 0.5 ? -1 : 1;
      const fan = Math.pow(rng(), 0.68);
      const a = rr(0, Math.PI * 2);
      const rad = rr(0, 0.155);
      const p = new THREE.Vector3(Math.cos(a) * rad * 0.88, rr(-0.02, 0.04), Math.sin(a) * rad * 0.68);
      const d = new THREE.Vector3(
        side * (0.08 + fan * 0.86) + rr(-0.10, 0.10),
        0.96 - fan * 0.42 + rr(-0.06, 0.12),
        Math.sin(a) * 0.24 + rr(-0.10, 0.10),
      ).normalize();
      const baseLen = rr(0.28, 0.50) * (1.0 - fan * 0.14);
      void tuftGuides;

      const c = colWarm.clone().lerp(colRich, Math.pow(rng(), 1.20));
      if (rng() > 0.66) c.lerp(colGold, 0.40);

      roots.push(p.x, p.y, p.z);
      normals.push(d.x, d.y, d.z);
      dirs.push(d.x, d.y, d.z);
      colWeights.push(0, 0, 0);
      lens.push(baseLen);
      widths.push(rr(0.0082, 0.0126));
      rands.push(rng());
      layers.push(2.0);
      fixedCols.push(c.r, c.g, c.b);
    }

    return this.createStrandBatch(
      parent,
      'Mossy_HeadTuft',
      roots,
      normals,
      dirs,
      colWeights,
      lens,
      widths,
      rands,
      layers,
      fixedCols,
    );
  }

  /** Thick furry orange-brown eyebrows attached to each animated brow group. */
  public populateEyebrowFur(parent: THREE.Object3D, side: -1 | 1): THREE.Mesh {
    const rng = createSeededRandom(side < 0 ? 771 : 772);
    const rr = (a: number, b: number): number => a + rng() * (b - a);
    const roots: number[] = [];
    const normals: number[] = [];
    const dirs: number[] = [];
    const colWeights: number[] = [];
    const lens: number[] = [];
    const widths: number[] = [];
    const rands: number[] = [];
    const layers: number[] = [];
    const fixedCols: number[] = [];

    const cLight = new THREE.Color('#ea6a1e');
    const cDark = new THREE.Color('#96340a');

    // Compact, plush, softly arched Pixar orange-brown eyebrows matching browCore (always clear above eyelids!)
    const count = 3800;
    for (let i = 0; i < count; i++) {
      const u = rr(-1, 1); // -1 inner brow, +1 outer brow
      const xLocal = side * (u * 0.215 + 0.025);
      const archY = (1 - u * u) * 0.046 + (1 - u) * 0.003 + rr(-0.022, 0.022);
      const pz = rr(-0.012, 0.030) - Math.pow(Math.max(0, u), 1.6) * 0.032;
      const d = new THREE.Vector3(
        side * (0.68 + u * 0.16) + rr(-0.14, 0.14),
        0.18 - u * 0.24 + rr(-0.12, 0.12),
        0.30 + rr(-0.08, 0.08),
      ).normalize();
      const c = cLight.clone().lerp(cDark, rng() * 0.82);

      roots.push(xLocal, archY, pz);
      normals.push(0, 0.35, 0.94);
      dirs.push(d.x, d.y, d.z);
      colWeights.push(0, 0, 0);
      lens.push(rr(0.062, 0.108) * (1.0 - Math.abs(u) * 0.18));
      widths.push(rr(0.0092, 0.0138));
      rands.push(rng());
      layers.push(2.0);
      fixedCols.push(c.r, c.g, c.b);
    }

    return this.createStrandBatch(
      parent,
      `Mossy_BrowFur_${side < 0 ? 'L' : 'R'}`,
      roots,
      normals,
      dirs,
      colWeights,
      lens,
      widths,
      rands,
      layers,
      fixedCols,
    );
  }

  /**
   * Lush 360° limb sleeve + full spherical joint-cap fur wrapping arms and legs seamlessly.
   * Covers proximal shoulder/elbow/hip/knee domes completely, wraps cylinder sleeves densely,
   * and finishes with either a full distal joint dome (upper/thigh) or plush wrist/ankle cuff (fore/shin)
   * so the inner core can NEVER peek out from any viewing angle or bend.
   */
  public populateLimbFur(
    parent: THREE.Object3D,
    r0: number,
    r1: number,
    length: number,
    count: number,
    seed: number,
    maxT = 0.96,
  ): THREE.Mesh {
    const rng = createSeededRandom(seed);
    const rr = (a: number, b: number): number => a + rng() * (b - a);
    const unit = (): THREE.Vector3 => {
      const z = rr(-1, 1);
      const a = rr(0, Math.PI * 2);
      const rad = Math.sqrt(Math.max(0, 1 - z * z));
      return new THREE.Vector3(rad * Math.cos(a), rad * Math.sin(a), z);
    };

    const roots: number[] = [];
    const normals: number[] = [];
    const dirs: number[] = [];
    const colWeights: number[] = [];
    const lens: number[] = [];
    const widths: number[] = [];
    const rands: number[] = [];
    const layers: number[] = [];
    const fixedCols: number[] = [];

    const push = (
      px: number,
      py: number,
      pz: number,
      n: THREE.Vector3,
      d: THREE.Vector3,
      deepW: number,
      creamW: number,
      len: number,
      w: number,
    ): void => {
      roots.push(px, py, pz);
      normals.push(n.x, n.y, n.z);
      dirs.push(d.x, d.y, d.z);
      colWeights.push(deepW, creamW, 0);
      lens.push(len);
      widths.push(w);
      rands.push(rng());
      layers.push(1.0); // Limb fur: palette-colored, NO torso SDF pushout!
      fixedCols.push(1, 1, 1);
    };

    const isUpper = maxT >= 0.95;
    const isShin = maxT < 0.78;
    const proxCount = Math.round(count * (isUpper ? 0.34 : 0.28));
    const distCount = Math.round(count * (isUpper ? 0.20 : 0.26));
    const sleeveCount = Math.max(0, count - proxCount - distCount);

    // 1. Full 360° proximal joint dome covering shoulder/elbow/hip/knee spheres (eliminates bald elbow/hip balls!)
    const proxR = r0 * 0.68;
    for (let i = 0; i < proxCount; i++) {
      const n = unit();
      // Bias slightly upward so the rounded back/top of bent joints gets extra thick plush coverage
      if (n.y < -0.55) n.y = -n.y;
      n.normalize();
      const d = n
        .clone()
        .multiplyScalar(0.84)
        .add(new THREE.Vector3(rr(-0.22, 0.22), rr(-0.22, 0.14), rr(-0.22, 0.22)))
        .normalize();
      push(
        n.x * proxR,
        n.y * proxR,
        n.z * proxR,
        n,
        d,
        rng() * 0.28,
        0.18 + Math.max(0, n.y) * 0.12,
        rr(0.14, 0.23),
        rr(0.0115, 0.017),
      );
    }

    // 2. Dense cylindrical limb sleeve covering the hidden inner core thoroughly
    for (let i = 0; i < sleeveCount; i++) {
      const t = rr(0, maxT);
      const a = rr(0, Math.PI * 2);
      const r = (r0 + (r1 - r0) * t) * 0.72;
      const n = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const droopY = isShin && t > 0.45 ? -0.14 : -0.44;
      const d = n
        .clone()
        .multiplyScalar(isShin && t > 0.45 ? 0.92 : 0.76)
        .add(new THREE.Vector3(rr(-0.20, 0.20), droopY, rr(-0.20, 0.20)))
        .normalize();
      push(
        n.x * r,
        -t * length,
        n.z * r,
        n,
        d,
        rng() * 0.30,
        (1 - t) * 0.24,
        isShin && t > 0.45 ? rr(0.095, 0.145) : rr(0.14, 0.22),
        rr(0.0115, 0.0168),
      );
    }

    // 3. Distal joint dome (upper/thigh) OR lush outward-hugging wrist/ankle fur cuff (fore/shin)
    const distR = r1 * 0.68;
    for (let i = 0; i < distCount; i++) {
      if (isUpper) {
        const n = unit();
        if (n.y > 0.35) n.y = -n.y;
        n.normalize();
        const d = n
          .clone()
          .multiplyScalar(0.82)
          .add(new THREE.Vector3(rr(-0.2, 0.2), -0.22, rr(-0.2, 0.2)))
          .normalize();
        push(
          n.x * distR,
          -length + n.y * distR,
          n.z * distR,
          n,
          d,
          rng() * 0.32,
          0.08,
          rr(0.13, 0.21),
          rr(0.011, 0.0165),
        );
      } else {
        const t = rr(maxT - 0.16, maxT);
        const a = rr(0, Math.PI * 2);
        const r = (r0 + (r1 - r0) * t) * 0.72;
        const n = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        // Flare ankle cuff outward horizontally so strands NEVER pierce through the toes or below the floor
        const d = n
          .clone()
          .multiplyScalar(isShin ? 0.96 : 0.86)
          .add(new THREE.Vector3(rr(-0.16, 0.16), isShin ? -0.06 : -0.34, rr(-0.16, 0.16)))
          .normalize();
        push(
          n.x * r,
          -t * length,
          n.z * r,
          n,
          d,
          rng() * 0.22,
          0.14,
          isShin ? rr(0.082, 0.125) : rr(0.105, 0.155),
          rr(0.0110, 0.0158),
        );
      }
    }

    return this.createStrandBatch(
      parent,
      'Mossy_LimbFur',
      roots,
      normals,
      dirs,
      colWeights,
      lens,
      widths,
      rands,
      layers,
      fixedCols,
    );
  }

  public removeMesh(mesh: THREE.Mesh): void {
    const idx = this.meshes.indexOf(mesh);
    if (idx >= 0) this.meshes.splice(idx, 1);
    const geo = mesh.geometry as THREE.InstancedBufferGeometry;
    this.totalStrands -= geo.instanceCount ?? 0;
    geo.dispose();
  }

  public dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
    }
    this.bladeGeo.dispose();
    this.material.dispose();
    this.meshes = [];
  }
}
