import * as THREE from 'three';
import type { ColorPalette } from '../core/types';
import { clamp } from '../core/math';
import { MOSSY_METRICS, sculptedFaceZ } from '../physics/CollisionWorld';
import type { FurEngine } from './FurEngine';
import type { PoseOutput } from '../animation/AnimationStateMachine';
import type { PbrMapSet } from './PbrTextures';

export interface EyeUnit {
  side: -1 | 1;
  root: THREE.Group;
  lookGroup: THREE.Group;
  irisMesh: THREE.Mesh;
  pupilMesh: THREE.Mesh;
  upperLid: THREE.Mesh;
  lowerLid: THREE.Mesh;
  upperRim: THREE.Mesh;
  lowerRim: THREE.Mesh;
  browGroup: THREE.Group;
}

/**
 * Procedural 512px turquoise iris matching the reference:
 * clean vibrant teal-turquoise ring, delicate radial stroma fibers,
 * crisp dark limbal rim, and luminous aqua lower inner glow.
 */
function createIrisTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const cx = S / 2;
  const cy = S / 2;
  const rMax = S * 0.49;

  // Base turquoise-teal radial gradient with subtle bottom bounce glow
  const grad = ctx.createRadialGradient(cx, cy + 44, S * 0.08, cx, cy, rMax);
  grad.addColorStop(0.0, '#72fff0');
  grad.addColorStop(0.32, '#1bd4c7');
  grad.addColorStop(0.66, '#0a9c99');
  grad.addColorStop(0.88, '#05575b');
  grad.addColorStop(1.0, '#022c30');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, rMax, 0, Math.PI * 2);
  ctx.fill();

  // Delicate radiating iris fibers (soft, painterly Pixar finish)
  for (let i = 0; i < 200; i++) {
    const a = (i / 200) * Math.PI * 2 + (Math.random() - 0.5) * 0.02;
    const r0 = rMax * (0.36 + Math.random() * 0.14);
    const r1 = rMax * (0.76 + Math.random() * 0.16);
    ctx.strokeStyle =
      i % 2 === 0
        ? `rgba(195, 255, 248, ${0.14 + Math.random() * 0.18})`
        : `rgba(4, 66, 70, ${0.15 + Math.random() * 0.18})`;
    ctx.lineWidth = 1.0 + Math.random() * 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Soft crisp dark limbal outer ring
  ctx.strokeStyle = 'rgba(2, 36, 40, 0.88)';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.arc(cx, cy, rMax - 7, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Soft organic pore bump map for eyelids, lips, nose, and plump paw skin. */
export function createSkinBumpTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 0.8 + Math.random() * 2.2;
    const v = Math.random() < 0.5 ? 68 : 188;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.48)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createMouthCavernTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  // Deep overhanging upper-lip shadow at v=0 fading to rich warm crimson-mahogany throat behind the tongue
  const vGrad = ctx.createLinearGradient(0, 0, 0, S);
  vGrad.addColorStop(0.0, '#0a0102');
  vGrad.addColorStop(0.32, '#1f0405');
  vGrad.addColorStop(0.68, '#461010');
  vGrad.addColorStop(1.0, '#2a0708');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, S, S);
  // Darken side walls smoothly for genuine curved cavern depth
  const hGrad = ctx.createRadialGradient(S * 0.5, S * 0.62, S * 0.10, S * 0.5, S * 0.5, S * 0.56);
  hGrad.addColorStop(0.0, 'rgba(98, 26, 22, 0.36)');
  hGrad.addColorStop(0.65, 'rgba(18, 2, 3, 0.25)');
  hGrad.addColorStop(1.0, 'rgba(5, 0, 1, 0.85)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds a UV-mapped spherical cap disc where every vertex sits at exact distance sphereR from (0,0,0). */
function makeSphericalDisc(
  discR: number,
  sphereR: number,
  offsetX = 0,
  offsetY = 0,
  scaleX = 1,
  scaleY = 1,
  rotZ = 0,
  segs = 48,
  rings = 8,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const cr = Math.cos(rotZ);
  const sr = Math.sin(rotZ);

  const pushPt = (lx: number, ly: number, u: number, v: number): void => {
    const rx = (lx * cr - ly * sr) * scaleX + offsetX;
    const ry = (lx * sr + ly * cr) * scaleY + offsetY;
    const z2 = Math.max(0.0001, sphereR * sphereR - rx * rx - ry * ry);
    positions.push(rx, ry, Math.sqrt(z2));
    uvs.push(u, v);
  };

  pushPt(0, 0, 0.5, 0.5);
  for (let ri = 1; ri <= rings; ri++) {
    const rr = (ri / rings) * discR;
    for (let si = 0; si <= segs; si++) {
      const a = (si / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      pushPt(ca * rr, sa * rr, 0.5 + (ca * ri) / (2 * rings), 0.5 + (sa * ri) / (2 * rings));
    }
  }
  const stride = segs + 1;
  // Center fan (ring 1)
  for (let si = 0; si < segs; si++) {
    indices.push(0, 1 + si, 1 + si + 1);
  }
  // Outer concentric quad rings
  for (let ri = 1; ri < rings; ri++) {
    const r0 = 1 + (ri - 1) * stride;
    const r1 = 1 + ri * stride;
    for (let si = 0; si < segs; si++) {
      indices.push(r0 + si, r1 + si, r0 + si + 1, r0 + si + 1, r1 + si, r1 + si + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const MOUTH_NX = 42;
const MOUTH_NY = 14;
const LIP_SEG_U = 40;
const LIP_SEG_R = 14;

export class FaceRig {
  public readonly eyes: [EyeUnit, EyeUnit];
  public readonly noseGroup: THREE.Group;
  public readonly mouthInside: THREE.Mesh;
  public readonly tongueMesh: THREE.Mesh;
  public readonly upLip: THREE.Mesh;
  public readonly loLip: THREE.Mesh;
  private readonly loLipShadow: THREE.Mesh;
  public readonly teeth: THREE.Mesh[];
  public readonly dimples: [THREE.Mesh, THREE.Mesh];
  private readonly cheekFolds: [THREE.Mesh, THREE.Mesh];
  public readonly skinMat: THREE.MeshPhysicalMaterial;
  public readonly lipMat: THREE.MeshPhysicalMaterial;
  public readonly socketMat: THREE.MeshPhysicalMaterial;
  public readonly creaseMat: THREE.MeshStandardMaterial;
  public readonly browBaseMat: THREE.MeshStandardMaterial;
  private noseMat: THREE.MeshPhysicalMaterial;
  private mouthInMat: THREE.MeshStandardMaterial;
  private tongueMat: THREE.MeshPhysicalMaterial;
  private toothMat: THREE.MeshPhysicalMaterial;
  private tearMat: THREE.MeshPhysicalMaterial;
  private tears: Array<{ side: -1 | 1; pool: THREE.Mesh; drop: THREE.Mesh; phase: number }> = [];
  private tearTime = 0;
  private irisTex: THREE.CanvasTexture;
  private cavernTex: THREE.CanvasTexture;
  private readonly tongueBasePos: Float32Array;
  private nosePulse = 0;

  constructor(
    rigParent: THREE.Object3D,
    furEngine: FurEngine,
    skinPbr: PbrMapSet,
    initialPalette: ColorPalette,
  ) {
    this.irisTex = createIrisTexture();
    this.cavernTex = createMouthCavernTexture();

    // Smooth polymer-clay velvet skin (dialed down pore normal noise for buttery clay smoothness)
    this.skinMat = new THREE.MeshPhysicalMaterial({
      color: initialPalette.skin,
      normalMap: skinPbr.normalMap,
      normalScale: new THREE.Vector2(0.06, 0.06),
      roughnessMap: skinPbr.roughnessMap,
      roughness: 0.66,
      metalness: 0.0,
      sheen: 0.14,
      sheenRoughness: 0.80,
      sheenColor: new THREE.Color(initialPalette.cream),
      envMapIntensity: 0.20,
    });
    this.socketMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(initialPalette.skin).multiplyScalar(0.92),
      normalMap: skinPbr.normalMap,
      normalScale: new THREE.Vector2(0.06, 0.06),
      roughnessMap: skinPbr.roughnessMap,
      roughness: 0.72,
      metalness: 0.0,
      sheen: 0.12,
      sheenRoughness: 0.84,
      sheenColor: new THREE.Color(initialPalette.cream),
      envMapIntensity: 0.18,
    });
    this.lipMat = this.skinMat.clone();
    this.lipMat.roughness = 0.62;
    this.lipMat.side = THREE.FrontSide;

    this.creaseMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialPalette.skin).multiplyScalar(0.38),
      roughness: 0.86,
      envMapIntensity: 0.05,
    });
    const creaseMat = this.creaseMat;
    const scleraMat = new THREE.MeshPhysicalMaterial({
      color: 0xfbfdf9,
      roughness: 0.08,
      metalness: 0.0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.04,
      envMapIntensity: 0.55,
    });
    const corneaMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.02,
      metalness: 0.0,
      transparent: true,
      opacity: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      reflectivity: 1.0,
      ior: 1.42,
      envMapIntensity: 1.35,
      depthWrite: false,
    });
    const irisMat = new THREE.MeshStandardMaterial({
      map: this.irisTex,
      roughness: 0.14,
      metalness: 0.0,
      envMapIntensity: 0.35,
      transparent: true,
    });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x050e0a });

    this.browBaseMat = new THREE.MeshStandardMaterial({
      color: 0x9b3e11,
      roughness: 0.85,
      envMapIntensity: 0.1,
    });

    // Two HUGE closely-set expressive eyes nestled inside soft fleshy green orbital rings.
    // All spherical eye layers live inside `eyeBall` (scaled uniformly in eyeball space -> stretched 1, 1.07, 0.84)
    // so concentric radii CANNOT ever intersect or clip under ANY gaze rotation or blink angle!
    const buildEye = (side: -1 | 1): EyeUnit => {
      const R = MOSSY_METRICS.EYE_RADIUS;
      const root = new THREE.Group();
      root.name = `Eye_${side < 0 ? 'L' : 'R'}`;
      root.position.set(MOSSY_METRICS.EYE_X * side, MOSSY_METRICS.EYE_Y, MOSSY_METRICS.EYE_Z);
      rigParent.add(root);

      const socketRing = new THREE.Mesh(
        new THREE.TorusGeometry(R * 0.985, 0.044, 18, 64),
        this.socketMat,
      );
      socketRing.position.set(0, 0, 0.025);
      socketRing.scale.set(1.0, 1.07, 1.65);
      socketRing.castShadow = true;
      socketRing.receiveShadow = true;
      root.add(socketRing);

      // Shared oval transform container: everything inside operates in exact spherical coordinates!
      const eyeBall = new THREE.Group();
      eyeBall.name = `EyeBall_${side < 0 ? 'L' : 'R'}`;
      eyeBall.scale.set(1.0, 1.07, 0.84);
      root.add(eyeBall);

      const sclera = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 36), scleraMat);
      eyeBall.add(sclera);

      const lookGroup = new THREE.Group();
      eyeBall.add(lookGroup);

      // Concentric spherical caps strictly ordered outside R so zero sclera clipping can EVER occur
      const irisMesh = new THREE.Mesh(makeSphericalDisc(0.172, R + 0.0035, 0, 0, 1, 1, 0, 64, 10), irisMat);
      lookGroup.add(irisMesh);

      const pupilMesh = new THREE.Mesh(makeSphericalDisc(0.086, R + 0.006, 0, 0, 1, 1, 0, 40, 6), pupilMat);
      lookGroup.add(pupilMesh);

      const glint1 = new THREE.Mesh(
        makeSphericalDisc(0.036, R + 0.0085, -0.044, 0.054, 1.12, 0.88, -0.35, 24, 4),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.98 }),
      );
      lookGroup.add(glint1);

      const glint2 = new THREE.Mesh(
        makeSphericalDisc(0.013, R + 0.0085, 0.046, -0.046, 1, 1, 0, 16, 3),
        new THREE.MeshBasicMaterial({ color: 0xd8fffb, transparent: true, opacity: 0.76 }),
      );
      lookGroup.add(glint2);

      // Outer clearcoat cornea dome wrapping cleanly over iris, pupil (even at max pupilScale 1.32), and glints
      const cornea = new THREE.Mesh(new THREE.SphereGeometry(R * 1.050, 36, 24), corneaMat);
      eyeBall.add(cornea);

      // Thick sculpted clay eyelids at R * 1.084 (inner lip edge > cornea at ALL rotations!)
      const lidRadius = R * 1.084;
      const lidGeo = new THREE.SphereGeometry(lidRadius, 48, 28, 0, Math.PI * 2, 0, Math.PI / 2);
      const clayLidEdgeGeo = new THREE.TorusGeometry(lidRadius + 0.004, 0.012, 14, 56);
      const upperLid = new THREE.Mesh(lidGeo, this.skinMat);
      const upperClayEdge = new THREE.Mesh(clayLidEdgeGeo, this.skinMat);
      upperClayEdge.rotation.x = Math.PI / 2;
      upperLid.add(upperClayEdge);
      const rimGeo = new THREE.TorusGeometry(lidRadius + 0.012, 0.0055, 10, 56);
      const upperRim = new THREE.Mesh(rimGeo, creaseMat);
      upperRim.rotation.x = Math.PI / 2;
      upperRim.visible = false;
      upperLid.add(upperRim);
      eyeBall.add(upperLid);

      const lowerLid = new THREE.Mesh(lidGeo, this.skinMat);
      const lowerClayEdge = new THREE.Mesh(clayLidEdgeGeo, this.skinMat);
      lowerClayEdge.rotation.x = Math.PI / 2;
      lowerLid.add(lowerClayEdge);
      const lowerRim = new THREE.Mesh(rimGeo, this.socketMat);
      lowerRim.rotation.x = Math.PI / 2;
      lowerRim.visible = false;
      lowerLid.add(lowerRim);
      eyeBall.add(lowerLid);

      // Bold arched orange-brown eyebrow with sculpted velvet core ribbon — clear above upper eyelids & flush on forehead fur in profile!
      const browGroup = new THREE.Group();
      browGroup.name = `Brow_${side < 0 ? 'L' : 'R'}`;
      browGroup.position.set(side * 0.015, 0.436, 0.028);
      browGroup.rotation.set(-0.26, side * 0.28, 0);
      root.add(browGroup);

      const browCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * -0.19, 0.014, -0.008),
        new THREE.Vector3(side * -0.02, 0.048, 0.004),
        new THREE.Vector3(side * 0.12, 0.040, -0.006),
        new THREE.Vector3(side * 0.24, 0.008, -0.030),
      ]);
      const browCore = new THREE.Mesh(new THREE.TubeGeometry(browCurve, 20, 0.024, 10, false), this.browBaseMat);
      browCore.castShadow = true;
      browGroup.add(browCore);

      furEngine.populateEyebrowFur(browGroup, side);

      return { side, root, lookGroup, irisMesh, pupilMesh, upperLid, lowerLid, upperRim, lowerRim, browGroup };
    };

    this.eyes = [buildEye(-1), buildEye(1)];

    // Glossy 3D translucent aqua teardrops (hidden unless Mossy cries from repeated poking)
    this.tearMat = new THREE.MeshPhysicalMaterial({
      color: 0xb4f3ff,
      roughness: 0.04,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.90,
      ior: 1.33,
      envMapIntensity: 1.25,
    });
    const tearGeo = new THREE.SphereGeometry(0.036, 18, 14);
    for (const side of [-1, 1] as const) {
      const pool = new THREE.Mesh(tearGeo, this.tearMat);
      pool.scale.set(1.45, 0.72, 0.68);
      pool.visible = false;
      rigParent.add(pool);

      const drop = new THREE.Mesh(tearGeo, this.tearMat);
      drop.scale.set(0.76, 1.38, 0.76);
      drop.visible = false;
      rigParent.add(drop);

      this.tears.push({ side, pool, drop, phase: side < 0 ? 0 : 0.45 });
    }

    // Sculpted soft-matte claymorph peach nose with carved center cut (cleft) & recessed side nostril lobes!
    this.noseGroup = new THREE.Group();
    this.noseGroup.name = 'Mossy_Nose';
    this.noseGroup.position.set(0, MOSSY_METRICS.NOSE_Y, sculptedFaceZ(0, MOSSY_METRICS.NOSE_Y, 0.016));
    rigParent.add(this.noseGroup);

    this.noseMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      normalMap: skinPbr.normalMap,
      normalScale: new THREE.Vector2(0.08, 0.08),
      roughnessMap: skinPbr.roughnessMap,
      roughness: 0.68,
      metalness: 0.0,
      clearcoat: 0.05,
      clearcoatRoughness: 0.45,
      sheen: 0.24,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(0xffbfa0),
      envMapIntensity: 0.22,
    });
    const noseGeo = new THREE.SphereGeometry(1, 56, 40);
    const nPos = noseGeo.attributes['position'] as THREE.BufferAttribute;
    const nCols = new Float32Array(nPos.count * 3);
    const cNoseTop = new THREE.Color('#ee8c62');
    const cNoseMid = new THREE.Color('#df6b44');
    const cNoseCut = new THREE.Color('#5a1e12');
    const cNoseTmp = new THREE.Color();

    for (let i = 0; i < nPos.count; i++) {
      const nx = nPos.getX(i);
      const ny = nPos.getY(i);
      const nz = nPos.getZ(i);

      // Soft wide mushroom-bean clay shape with gently puffed lower nostril wings
      const wingSwell = Math.exp(-Math.pow((Math.abs(nx) - 0.56) / 0.34, 2)) * clamp(-ny + 0.15, 0, 1);
      let x = nx * (0.160 + 0.014 * wingSwell);
      let y = ny * 0.082 - 0.010 * wingSwell;
      let z = nz * 0.108 + 0.010 * Math.max(0, nz) * (1 - Math.abs(nx) * 0.4);

      // Distinct carved vertical center cut (cleft notch) splitting the lower rim into two plump lobes
      const cleftX = Math.exp(-Math.pow(nx / 0.145, 2));
      const cleftY = clamp((0.20 - ny) / 0.78, 0, 1);
      const cleftZ = clamp((nz + 0.20) / 0.90, 0, 1);
      const cleft = cleftX * cleftY * cleftY * cleftZ;
      y += cleft * 0.042;
      z -= cleft * 0.048;

      // Subtle sculpted nostril hollows flanking the center cleft on underside
      const nostL = Math.exp(-Math.pow(Math.hypot((nx + 0.48) / 0.21, (ny + 0.58) / 0.24), 2)) * clamp(nz + 0.25, 0, 1);
      const nostR = Math.exp(-Math.pow(Math.hypot((nx - 0.48) / 0.21, (ny + 0.58) / 0.24), 2)) * clamp(nz + 0.25, 0, 1);
      const nost = Math.min(1, nostL + nostR);
      y += nost * 0.016;
      z -= nost * 0.022;

      nPos.setXYZ(i, x, y, z);

      // Baked clay AO shading inside the center cut & nostril hollows + warm peach top crown
      const topW = clamp((ny + 0.3) / 1.2, 0, 1);
      cNoseTmp.copy(cNoseMid).lerp(cNoseTop, topW);
      const aoCut = clamp(cleft * 1.15 + nost * 0.95, 0, 1);
      cNoseTmp.lerp(cNoseCut, Math.pow(aoCut, 0.72));
      nCols[i * 3] = cNoseTmp.r;
      nCols[i * 3 + 1] = cNoseTmp.g;
      nCols[i * 3 + 2] = cNoseTmp.b;
    }
    noseGeo.setAttribute('color', new THREE.BufferAttribute(nCols, 3));
    noseGeo.computeVertexNormals();
    const noseBody = new THREE.Mesh(noseGeo, this.noseMat);
    noseBody.castShadow = true;
    noseBody.receiveShadow = true;
    this.noseGroup.add(noseBody);

    // Articulated big joyful U-shaped clay grin layers (static pink blush stickers removed completely!)
    const createSheet = (mat: THREE.Material, name: string): THREE.Mesh => {
      const geo = new THREE.BufferGeometry();
      const idx: number[] = [];
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((MOUTH_NX + 1) * (MOUTH_NY + 1) * 3), 3));
      const uvs = new Float32Array((MOUTH_NX + 1) * (MOUTH_NY + 1) * 2);
      for (let j = 0; j <= MOUTH_NY; j++) {
        for (let i = 0; i <= MOUTH_NX; i++) {
          const k = (j * (MOUTH_NX + 1) + i) * 2;
          uvs[k] = i / MOUTH_NX;
          uvs[k + 1] = 1 - j / MOUTH_NY;
        }
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      for (let j = 0; j < MOUTH_NY; j++) {
        for (let i = 0; i < MOUTH_NX; i++) {
          const a = j * (MOUTH_NX + 1) + i;
          const b = a + MOUTH_NX + 1;
          idx.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
      geo.setIndex(idx);
      const m = new THREE.Mesh(geo, mat);
      m.name = name;
      m.frustumCulled = false;
      rigParent.add(m);
      return m;
    };

    const createLipTube = (mat: THREE.Material, name: string): THREE.Mesh => {
      const geo = new THREE.BufferGeometry();
      const vertCount = (LIP_SEG_U + 1) * (LIP_SEG_R + 1);
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
      const idx: number[] = [];
      for (let i = 0; i < LIP_SEG_U; i++) {
        for (let j = 0; j < LIP_SEG_R; j++) {
          const a = i * (LIP_SEG_R + 1) + j;
          const b = a + LIP_SEG_R + 1;
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
      geo.setIndex(idx);
      const m = new THREE.Mesh(geo, mat);
      m.name = name;
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      rigParent.add(m);
      return m;
    };

    this.mouthInMat = new THREE.MeshStandardMaterial({
      map: this.cavernTex,
      roughness: 0.95,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.02,
    });
    this.mouthInside = createSheet(this.mouthInMat, 'Mossy_MouthInside');
    this.mouthInside.renderOrder = 1;

    // Real 3D smooth clay pillow tongue dome with warm coral top shading into deep crimson underneath
    const tongueGeo = new THREE.SphereGeometry(0.32, 36, 22);
    const tPos = tongueGeo.attributes['position'] as THREE.BufferAttribute;
    this.tongueBasePos = new Float32Array(tPos.array as Float32Array);
    const tCols = new Float32Array(tPos.count * 3);
    const cTop = new THREE.Color('#df685c');
    const cBot = new THREE.Color('#5a1816');
    const cTmp = new THREE.Color();
    for (let i = 0; i < tPos.count; i++) {
      const ty = tPos.getY(i);
      const tz = tPos.getZ(i);
      // Softly brighten top dome, deepen back & bottom rim inside mouth cavern
      const topMix = clamp((ty + 0.14) / 0.36, 0, 1) * clamp((tz + 0.18) / 0.42, 0.35, 1);
      cTmp.copy(cBot).lerp(cTop, topMix);
      tCols[i * 3] = cTmp.r;
      tCols[i * 3 + 1] = cTmp.g;
      tCols[i * 3 + 2] = cTmp.b;
    }
    tongueGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
    this.tongueMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.46,
      metalness: 0.0,
      clearcoat: 0.14,
      clearcoatRoughness: 0.38,
      sheen: 0.16,
      sheenColor: new THREE.Color('#ffb3a2'),
      envMapIntensity: 0.18,
    });
    this.tongueMesh = new THREE.Mesh(tongueGeo, this.tongueMat);
    this.tongueMesh.name = 'Mossy_Tongue';
    this.tongueMesh.renderOrder = 2;
    this.tongueMesh.castShadow = true;
    this.tongueMesh.receiveShadow = true;
    rigParent.add(this.tongueMesh);

    // Volumetric rounded polymer-clay lips + recessed under-lip shadow fold
    this.upLip = createLipTube(this.lipMat, 'Mossy_UpperLip');
    this.upLip.renderOrder = 4;
    this.loLip = createLipTube(this.lipMat, 'Mossy_LowerLip');
    this.loLip.renderOrder = 4;
    this.loLipShadow = createLipTube(this.creaseMat, 'Mossy_LowerLipShadow');
    this.loLipShadow.renderOrder = 3;

    // Real-time sculpted cheek-fold pillows + recessed corner crease pockets (flush with cheek skin!)
    const buildDimple = (side: -1 | 1): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.0085, 10, 20, Math.PI * 0.48), creaseMat);
      m.rotation.z = side < 0 ? Math.PI * 0.88 : -Math.PI * 0.36;
      rigParent.add(m);
      return m;
    };
    this.dimples = [buildDimple(-1), buildDimple(1)];

    const buildCheekFold = (): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.072, 18, 14), this.skinMat);
      m.scale.set(0.88, 1.18, 0.38);
      m.castShadow = true;
      m.receiveShadow = true;
      rigParent.add(m);
      return m;
    };
    this.cheekFolds = [buildCheekFold(), buildCheekFold()];

    // Signature 3 perfectly rounded, kiss-close porcelain-clay baby teeth (smooth hemisphere pillows!)
    this.toothMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f5f0,
      roughness: 0.26,
      clearcoat: 0.24,
      clearcoatRoughness: 0.28,
      envMapIntensity: 0.26,
    });
    const makeRoundedTooth = (rx: number, h: number, depthHalf: number): THREE.SphereGeometry => {
      const g = new THREE.SphereGeometry(1, 36, 26);
      const pos = g.attributes['position'] as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        // Exact pure semicircular U-arc below y=0; flat capped root at y=0 so NOTHING ever pokes above the upper lip!
        const y = vy <= 0 ? vy * h : 0;
        pos.setXYZ(i, vx * rx, y, vz * depthHalf);
      }
      g.computeVertexNormals();
      return g;
    };
    this.teeth = [
      new THREE.Mesh(makeRoundedTooth(0.118, 0.146, 0.024), this.toothMat),
      new THREE.Mesh(makeRoundedTooth(0.072, 0.102, 0.022), this.toothMat),
      new THREE.Mesh(makeRoundedTooth(0.104, 0.128, 0.023), this.toothMat),
    ];
    this.teeth.forEach((t, idx) => {
      t.name = `Mossy_Tooth_${idx}`;
      t.renderOrder = 3;
      rigParent.add(t);
    });
  }

  public setPalette(palette: ColorPalette, skinOverrideHex?: string): void {
    const skinHex = skinOverrideHex && skinOverrideHex.length > 0 ? skinOverrideHex : palette.skin;
    this.skinMat.color.set(skinHex);
    this.skinMat.sheenColor.set(palette.cream);
    this.lipMat.color.set(skinHex);
    this.lipMat.sheenColor.set(palette.cream);
    this.socketMat.color.set(skinHex).multiplyScalar(0.94);
    this.socketMat.sheenColor.set(palette.cream);
    this.creaseMat.color.set(skinHex).multiplyScalar(0.42);
  }

  public pulseNose(): void {
    this.nosePulse = 1.0;
  }

  private fillSheet(
    m: THREE.Mesh,
    fa: (u: number) => number,
    fb: (u: number) => number,
    zOffA: number,
    halfWidth: number,
    zOffB = zOffA,
  ): void {
    const pos = m.geometry.attributes['position'] as THREE.BufferAttribute;
    for (let j = 0; j <= MOUTH_NY; j++) {
      const v = j / MOUTH_NY;
      const zOff = zOffA + (zOffB - zOffA) * v;
      for (let i = 0; i <= MOUTH_NX; i++) {
        const u = (i / MOUTH_NX) * 2 - 1;
        const a = fa(u);
        const y = a + (fb(u) - a) * v;
        const x = u * halfWidth;
        pos.setXYZ(j * (MOUTH_NX + 1) + i, x, y, sculptedFaceZ(x, y, zOff));
      }
    }
    pos.needsUpdate = true;
    m.geometry.computeVertexNormals();
  }

  private fillLipTube(
    m: THREE.Mesh,
    curveFn: (u: number) => number,
    halfWidth: number,
    baseRadius: number,
    zCenterOff: number,
    zScale: number,
    yShift = 0,
  ): void {
    const pos = m.geometry.attributes['position'] as THREE.BufferAttribute;
    for (let i = 0; i <= LIP_SEG_U; i++) {
      const u = (i / LIP_SEG_U) * 2 - 1;
      const x = u * halfWidth;
      const y = curveFn(u) + yShift;
      const eps = 0.025;
      const dx = 2 * eps * halfWidth;
      const dy = curveFn(Math.min(1, u + eps)) - curveFn(Math.max(-1, u - eps));
      const dLen = Math.hypot(dx, dy) || 1;
      const nx = -dy / dLen;
      const ny = dx / dLen;

      const taper = Math.pow(Math.max(0.01, 1 - u * u * 0.995), 0.46);
      const r = baseRadius * taper;
      const zC = sculptedFaceZ(x, y, zCenterOff);

      for (let j = 0; j <= LIP_SEG_R; j++) {
        const ang = (j / LIP_SEG_R) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const idx = i * (LIP_SEG_R + 1) + j;
        pos.setXYZ(idx, x + nx * ca * r, y + ny * ca * r, zC + sa * r * zScale);
      }
    }
    pos.needsUpdate = true;
    m.geometry.computeVertexNormals();
  }

  public update(pose: PoseOutput, gazeX: number, gazeY: number, dt: number): void {
    // Nose tap wiggle
    if (this.nosePulse > 0) {
      this.nosePulse = Math.max(0, this.nosePulse - dt * 4.5);
      const w = Math.sin(this.nosePulse * Math.PI * 5) * this.nosePulse;
      this.noseGroup.position.y = MOSSY_METRICS.NOSE_Y + w * 0.032;
      this.noseGroup.scale.set(1 + w * 0.14, 1 - w * 0.1, 1 + w * 0.08);
    } else {
      this.noseGroup.position.y = MOSSY_METRICS.NOSE_Y;
      this.noseGroup.scale.set(1, 1, 1);
    }

    // Update eyes, dilating pupils, eyelids, and soft arched eyebrows
    for (const eye of this.eyes) {
      const isWink = pose.winkSide === eye.side;
      const up = clamp(isWink ? 1.0 : pose.lidUpper, -0.22, 1.0);
      const lo = clamp(pose.lidLower, 0.0, 0.9);

      eye.lookGroup.rotation.y += (gazeX * 0.30 - eye.side * 0.03 - eye.lookGroup.rotation.y) * Math.min(1, dt * 14);
      eye.lookGroup.rotation.x += (-gazeY * 0.25 - eye.lookGroup.rotation.x) * Math.min(1, dt * 14);

      const ps = clamp(pose.pupilScale, 0.65, 1.32);
      eye.pupilMesh.scale.set(ps, ps, 1);

      // Tuck open eyelids cleanly behind fleshy orbital rings so ZERO rim/lash crosses open eyeballs.
      // When up=1 (sleep/blink/giggle), lid seals shut at midline and reveals the subtle closed crease.
      eye.upperLid.rotation.x = -1.16 + up * 2.72;
      eye.lowerLid.rotation.x = Math.PI + 1.14 - lo * 1.22;
      eye.upperRim.visible = up > 0.88;
      eye.lowerRim.visible = false;

      eye.browGroup.rotation.z = -eye.side * (pose.browAngle * 0.42 + 0.05);
      eye.browGroup.position.y = 0.436 + Math.max(-0.28, pose.browLift) * 0.065;
    }

    // Animated glossy teardrops sliding gently down curved cheeks during rare poke crying
    const cry = clamp(pose.cryAmount, 0, 1);
    if (cry > 0.08) {
      this.tearTime += dt;
      for (const tr of this.tears) {
        const px = tr.side * (MOSSY_METRICS.EYE_X + 0.14);
        const py = MOSSY_METRICS.EYE_Y - 0.25;
        tr.pool.visible = true;
        tr.pool.position.set(px, py, sculptedFaceZ(px, py, 0.028));
        tr.pool.scale.set(1.45 * cry, 0.72 * cry, 0.68 * cry);

        const prog = (this.tearTime * 1.15 + tr.phase) % 1;
        const dx = tr.side * (MOSSY_METRICS.EYE_X + 0.18 + prog * 0.08);
        const dy = MOSSY_METRICS.EYE_Y - 0.27 - prog * 0.40;
        tr.drop.visible = true;
        tr.drop.position.set(dx, dy, sculptedFaceZ(dx, dy, 0.032));
        const pop = Math.sin(Math.min(1, prog * 1.12) * Math.PI) * cry;
        tr.drop.scale.set(0.74 * (0.4 + 0.6 * pop), 1.38 * (0.4 + 0.6 * pop), 0.74 * (0.4 + 0.6 * pop));
      }
    } else {
      for (const tr of this.tears) {
        tr.pool.visible = false;
        tr.drop.visible = false;
      }
    }

    // Compact adorable U-shaped clay smile: narrows & thins gracefully when closed so it NEVER looks like giant frog lips!
    const open = clamp(pose.mouthOpen, 0, 1);
    const smile = clamp(pose.mouthSmile, -1, 1);
    const widthScale = Math.min(1.02, 0.60 + 0.40 * Math.pow(open, 0.55) + Math.max(0, smile) * 0.08);
    const halfW = (0.49 - pose.mouthRound * 0.16) * widthScale;
    const lipScale = 0.28 + 0.72 * Math.pow(open, 0.65);
    const chew = pose.chewPhase * 0.016;

    const top = (u: number): number => -0.165 + smile * 0.165 * Math.pow(Math.abs(u), 2.05) + chew;
    const bot = (u: number): number =>
      top(u) - (0.012 + open * 0.42) * Math.pow(Math.max(0, 1 - u * u), pose.mouthRound > 0.4 ? 0.52 : 0.56);

    // Real-time deep cavern mouth interior cleanly in front of recessed mouth body skin (-0.022)
    this.fillSheet(this.mouthInside, top, bot, 0.009, halfW * 1.0);
    this.mouthInside.visible = open > 0.04;

    // Real-time 3D smooth clay pillow tongue dome clamped STRICTLY inside the curved lower clay lip bowl
    this.tongueMesh.visible = open > 0.16;
    if (this.tongueMesh.visible) {
      const tAttr = this.tongueMesh.geometry.attributes['position'] as THREE.BufferAttribute;
      const sx = (halfW * 0.56) / 0.32;
      const sy = clamp(0.16 + open * 0.13, 0.16, 0.29);
      const sz = 0.088;
      const centerBot = bot(0);
      const archH = 0.048 * clamp(open * 1.15, 0.45, 1.0);
      for (let i = 0; i < tAttr.count; i++) {
        const bx = this.tongueBasePos[i * 3]! * sx;
        const byRaw = this.tongueBasePos[i * 3 + 1]! * sy;
        const bzRaw = this.tongueBasePos[i * 3 + 2]! * sz;
        const uAt = clamp(bx / Math.max(0.18, halfW), -0.96, 0.96);
        const lipFloor = bot(uAt) + 0.004;
        const lipCeil = top(uAt) - 0.024;
        const wy = clamp(centerBot + archH + byRaw, lipFloor, Math.max(lipFloor, lipCeil));
        const wz = sculptedFaceZ(bx, wy, 0.013 + bzRaw);
        tAttr.setXYZ(i, bx, wy, wz);
      }
      tAttr.needsUpdate = true;
      this.tongueMesh.geometry.computeVertexNormals();
      this.tongueMesh.position.set(0, 0, 0);
      this.tongueMesh.scale.set(1, 1, 1);
      this.tongueMesh.rotation.set(0, 0, 0);
    }

    // Volumetric polymer-clay lips deeply embedded INTO cheek/jaw skin (zScale=1.65 -> back reaches -0.037/-0.050 = ZERO 90° side gap!)
    this.fillLipTube(this.upLip, top, halfW * 1.02, 0.028 * lipScale, 0.009, 1.65, 0.003 + 0.005 * lipScale);
    this.fillLipTube(this.loLip, bot, halfW * 1.02, 0.036 * lipScale, 0.009, 1.65, -0.004 - 0.006 * lipScale);
    // Soft recessed under-lip shadow crease grounding the lower clay cushion
    this.fillLipTube(this.loLipShadow, bot, halfW * 0.88, 0.012 * lipScale, 0.004, 0.95, -0.016 - 0.030 * lipScale);

    // Hide hard dark corner hooks & protruding cheek-fold spheres so smooth sculpted cheek skin frames the grin cleanly
    this.dimples.forEach((dim) => {
      dim.visible = false;
    });
    this.cheekFolds.forEach((fold) => {
      fold.visible = false;
    });

    // 3 perfectly rounded porcelain-clay teeth (right tooth slightly smaller than left, slight clean gaps between all 3)
    const toothScaleX = clamp(halfW / 0.49, 0.68, 1.04);
    const toothGap = 0.022;
    const leftOffsetX = (0.072 + 0.118 + toothGap) * toothScaleX;
    const rightOffsetX = (0.072 + 0.104 + toothGap) * toothScaleX;
    const xList = [-leftOffsetX, 0, rightOffsetX];
    const fullHList = [0.146, 0.102, 0.128];
    this.teeth.forEach((tooth, idx) => {
      const x = xList[idx]!;
      const u = clamp(x / Math.max(0.18, halfW), -0.92, 0.92);
      const lipTopY = top(u);
      const lipBotY = bot(u);
      const aperture = lipTopY - lipBotY;
      const show = open > 0.14 && pose.mouthRound < 0.72 && aperture > 0.046;
      tooth.visible = show;
      if (!show) return;

      const y = lipTopY - 0.001;
      const slope = (2.05 * smile * 0.165 * Math.sign(u) * Math.pow(Math.abs(u), 1.05)) / Math.max(0.18, halfW);
      const maxToothH = Math.max(0.01, aperture - 0.018);
      const scaleY = Math.min(1.0, maxToothH / fullHList[idx]!);

      tooth.position.set(x, y, sculptedFaceZ(x, y, 0.014));
      tooth.scale.set(toothScaleX, scaleY, 1.0);
      tooth.rotation.set(0.05, u * 0.22, Math.atan(slope));
    });
  }

  public dispose(): void {
    this.irisTex.dispose();
    this.cavernTex.dispose();
    this.skinMat.dispose();
    this.lipMat.dispose();
    this.socketMat.dispose();
    this.creaseMat.dispose();
    this.browBaseMat.dispose();
    this.noseMat.dispose();
    this.mouthInMat.dispose();
    this.tongueMat.dispose();
    this.toothMat.dispose();
    this.tearMat.dispose();
  }
}
