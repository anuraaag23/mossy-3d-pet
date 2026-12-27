import * as THREE from 'three';
import type { Vec3Like } from '../core/types';
import type { CollisionWorld } from './CollisionWorld';

interface CapConstraint {
  i: number;
  j: number;
  restLen: number;
  compliance: number;
  lambda: number;
}

interface CapPin {
  index: number;
  localOffset: THREE.Vector3;
}

/**
 * Full-volume 3D velvet Santa cap driven by real Extended Position-Based Dynamics (XPBD).
 * - Ring 0 is pinned cleanly inside the plush woolly white faux-fur cuff on Mossy's crown.
 * - Rings 1..9 + weighted apex tip form a plump closed cloth cone with hoop, stretch,
 *   shear, diameter-inflation, and graded bending constraints so the velvet tail drapes,
 *   lags behind jumps/backflips/spins, catches wind, and collides against head/body/floor.
 * - The fluffy white pom-pom tracks the live simulated cloth apex every frame.
 */
export class SantaCapCloth {
  public readonly rings = 10;
  public readonly segs = 18;
  public readonly tipIndex: number;
  public readonly count: number;
  public readonly pos: Float32Array;
  public readonly prevPos: Float32Array;
  public readonly invMass: Float32Array;
  public readonly restLocal: THREE.Vector3[] = [];
  public readonly constraints: CapConstraint[] = [];
  public readonly pins: CapPin[] = [];

  public readonly clothMesh: THREE.Mesh;
  public readonly pomMesh: THREE.Mesh;
  public readonly cuffGroup: THREE.Group;
  public readonly geometry: THREE.BufferGeometry;

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpRest = new THREE.Vector3();
  private readonly tmpCol = new THREE.Vector3();
  private initialized = false;
  private visible = false;
  private readonly thickness = 0.036;

  constructor(fabricNormal: THREE.Texture, fabricRoughness: THREE.Texture) {
    this.tipIndex = this.rings * this.segs;
    this.count = this.tipIndex + 1;

    this.pos = new Float32Array(this.count * 3);
    this.prevPos = new Float32Array(this.count * 3);
    this.invMass = new Float32Array(this.count);

    // Base crown rim seated cleanly ABOVE Mossy's bushy orange eyebrows (zero eyebrow clipping!)
    const basePitch = -0.18;
    const baseCenter = new THREE.Vector3(0, 0.80, -0.07);
    const cosP = Math.cos(basePitch);
    const sinP = Math.sin(basePitch);

    // Spine curve: plump arch upward from crown, draping outward to RIGHT (+X) slightly forward so pom-pom is clearly framed!
    const spine = (t: number): THREE.Vector3 => {
      const x = Math.pow(t, 1.32) * 1.28;
      const arch = Math.sin(t * Math.PI * 0.76) * 0.72;
      const droop = Math.pow(Math.max(0, t - 0.34) / 0.66, 1.75) * 0.66;
      const y = baseCenter.y + arch - droop + t * 0.20;
      const z = baseCenter.z + Math.sin(t * Math.PI * 0.85) * 0.14 - Math.pow(t, 2.0) * 0.08;
      return new THREE.Vector3(x, y, z);
    };

    const ringRadii = (t: number): [number, number] => {
      // Full plush velvet bell taper seated strictly inside the snowy white cuff
      const k = Math.pow(1 - t, 1.12) * (1 + Math.sin(t * Math.PI) * 0.08);
      return [0.68 * k + 0.032 * (1 - t), 0.65 * k + 0.032 * (1 - t)];
    };

    const uvs = new Float32Array(this.count * 2);
    for (let r = 0; r < this.rings; r++) {
      const t = r / this.rings;
      const center = spine(t);
      const tNext = Math.min(1, t + 0.02);
      const tPrev = Math.max(0, t - 0.02);
      const tangent = spine(tNext).sub(spine(tPrev)).normalize();
      if (r === 0) {
        tangent.set(0, cosP, sinP).normalize();
      }
      // Orthonormal frame along the curved cloth spine
      const refZ = Math.abs(tangent.z) < 0.88 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
      const side = new THREE.Vector3().crossVectors(tangent, refZ).normalize();
      const fwd = new THREE.Vector3().crossVectors(side, tangent).normalize();
      const [rx, rz] = ringRadii(t);

      for (let s = 0; s < this.segs; s++) {
        const idx = r * this.segs + s;
        const ang = (s / this.segs) * Math.PI * 2;
        const p =
          r === 0
            ? new THREE.Vector3(
                baseCenter.x + Math.cos(ang) * 0.68,
                baseCenter.y - Math.sin(ang) * 0.65 * sinP,
                baseCenter.z + Math.sin(ang) * 0.65 * cosP,
              )
            : center
                .clone()
                .addScaledVector(side, Math.cos(ang) * rx)
                .addScaledVector(fwd, Math.sin(ang) * rz);

        this.restLocal[idx] = p.clone();
        this.pos[idx * 3] = p.x;
        this.pos[idx * 3 + 1] = p.y;
        this.pos[idx * 3 + 2] = p.z;
        this.prevPos[idx * 3] = p.x;
        this.prevPos[idx * 3 + 1] = p.y;
        this.prevPos[idx * 3 + 2] = p.z;
        uvs[idx * 2] = s / this.segs;
        uvs[idx * 2 + 1] = t;

        if (r === 0) {
          this.invMass[idx] = 0;
          this.pins.push({ index: idx, localOffset: p.clone() });
        } else {
          // Lighter velvet body, gently tapering toward flexible tail
          this.invMass[idx] = 1 / (0.048 - t * 0.014);
        }
      }
    }

    // Weighted apex tip carrying the fluffy pom-pom ball (gives lush pendulum swing & jump lag!)
    const tipLocal = spine(1.0);
    this.restLocal[this.tipIndex] = tipLocal.clone();
    this.pos[this.tipIndex * 3] = tipLocal.x;
    this.pos[this.tipIndex * 3 + 1] = tipLocal.y;
    this.pos[this.tipIndex * 3 + 2] = tipLocal.z;
    this.prevPos[this.tipIndex * 3] = tipLocal.x;
    this.prevPos[this.tipIndex * 3 + 1] = tipLocal.y;
    this.prevPos[this.tipIndex * 3 + 2] = tipLocal.z;
    uvs[this.tipIndex * 2] = 0.5;
    uvs[this.tipIndex * 2 + 1] = 1.0;
    this.invMass[this.tipIndex] = 1 / 0.14;

    const addConstraint = (i: number, j: number, compliance: number): void => {
      const a = this.restLocal[i]!;
      const b = this.restLocal[j]!;
      this.constraints.push({ i, j, restLen: a.distanceTo(b), compliance, lambda: 0 });
    };

    const halfSeg = Math.floor(this.segs / 2);
    for (let r = 0; r < this.rings; r++) {
      const t = r / this.rings;
      const bendComp = 0.006 + t * 0.020;
      for (let s = 0; s < this.segs; s++) {
        const idx = r * this.segs + s;
        const nextS = r * this.segs + ((s + 1) % this.segs);
        // Hoop stretch keeps tube circular
        if (r > 0) addConstraint(idx, nextS, 0.00022);
        // Opposite-side diameter strut prevents flat paper collapse during flips/spins/gusts
        if (r > 0 && s < halfSeg && r < this.rings - 1) {
          addConstraint(idx, r * this.segs + s + halfSeg, 0.0014);
        }
        // Axial stretch + diagonal shear
        if (r + 1 < this.rings) {
          const down = (r + 1) * this.segs + s;
          const downNext = (r + 1) * this.segs + ((s + 1) % this.segs);
          addConstraint(idx, down, 0.00025);
          addConstraint(idx, downNext, 0.0009);
          addConstraint(nextS, down, 0.0009);
        } else {
          // Last ring closes cleanly onto the weighted pom-pom apex vertex
          addConstraint(idx, this.tipIndex, 0.0003);
        }
        // Graded axial bend stiffness for lush velvet drape
        if (r + 2 < this.rings) {
          addConstraint(idx, (r + 2) * this.segs + s, bendComp);
        } else if (r === this.rings - 2) {
          addConstraint(idx, this.tipIndex, bendComp * 1.15);
        }
      }
    }

    const indices: number[] = [];
    for (let r = 0; r < this.rings - 1; r++) {
      for (let s = 0; s < this.segs; s++) {
        const s2 = (s + 1) % this.segs;
        const a = r * this.segs + s;
        const b = r * this.segs + s2;
        const c = (r + 1) * this.segs + s;
        const d = (r + 1) * this.segs + s2;
        indices.push(a, c, b, b, c, d);
      }
    }
    const lastBase = (this.rings - 1) * this.segs;
    for (let s = 0; s < this.segs; s++) {
      const s2 = (s + 1) % this.segs;
      indices.push(lastBase + s, this.tipIndex, lastBase + s2);
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);
    this.geometry.computeVertexNormals();

    // Rich deep festive crimson velvet PBR material (subtle velvety micro-nap, NO washed-out pink sheen!)
    const velvetMat = new THREE.MeshPhysicalMaterial({
      color: 0xa60c1a,
      normalMap: fabricNormal,
      normalScale: new THREE.Vector2(0.14, 0.14),
      roughnessMap: fabricRoughness,
      roughness: 0.92,
      metalness: 0.0,
      sheen: 0.36,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color(0xd92638),
      envMapIntensity: 0.18,
      side: THREE.DoubleSide,
    });
    this.clothMesh = new THREE.Mesh(this.geometry, velvetMat);
    this.clothMesh.name = 'SantaCap_VelvetCloth';
    this.clothMesh.castShadow = true;
    this.clothMesh.receiveShadow = true;
    this.clothMesh.frustumCulled = false;

    // Plush woolly white faux-fur cuff wrapping Ring 0 cleanly above brows
    this.cuffGroup = new THREE.Group();
    this.cuffGroup.name = 'SantaCap_Cuff';
    const fluffMat = new THREE.MeshPhysicalMaterial({
      color: 0xfaf7f2,
      roughness: 0.96,
      metalness: 0.0,
      sheen: 0.68,
      sheenRoughness: 0.80,
      sheenColor: new THREE.Color(0xffffff),
      envMapIntensity: 0.22,
    });
    const cuffGeo = new THREE.TorusGeometry(0.72, 0.145, 24, 60);
    const cp = cuffGeo.attributes['position'] as THREE.BufferAttribute;
    for (let i = 0; i < cp.count; i++) {
      const vx = cp.getX(i);
      const vy = cp.getY(i);
      const vz = cp.getZ(i);
      const ang = Math.atan2(vy, vx);
      const bump =
        1 +
        Math.sin(ang * 12 + vz * 14) * 0.020 +
        Math.cos(ang * 20 - vz * 18) * 0.012;
      cp.setXYZ(i, vx * bump, vy * bump, vz * (bump + 0.012));
    }
    cuffGeo.computeVertexNormals();
    const cuffMesh = new THREE.Mesh(cuffGeo, fluffMat);
    cuffMesh.rotation.x = Math.PI / 2 + basePitch;
    cuffMesh.position.copy(baseCenter);
    cuffMesh.scale.set(1.0, 0.96, 1.0);
    cuffMesh.castShadow = true;
    cuffMesh.receiveShadow = true;
    this.cuffGroup.add(cuffMesh);

    // Smooth pillowy outer woolly lobes along the cuff silhouette for plush snowy trim
    const lobeGeo = new THREE.SphereGeometry(0.118, 16, 12);
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const lobe = new THREE.Mesh(lobeGeo, fluffMat);
      const jitter = Math.sin(i * 3.7) * 0.015;
      lobe.position.set(
        baseCenter.x + Math.cos(a) * (0.74 + jitter),
        baseCenter.y - Math.sin(a) * 0.71 * sinP + Math.cos(i * 2.3) * 0.016,
        baseCenter.z + Math.sin(a) * (0.71 + jitter) * cosP,
      );
      lobe.scale.setScalar(0.90 + (i % 3) * 0.12);
      lobe.castShadow = true;
      this.cuffGroup.add(lobe);
    }

    // Cloud-soft smooth woolly pom-pom ball attached live to the XPBD cloth apex tip!
    const pomGeo = new THREE.SphereGeometry(0.195, 28, 22);
    const pp = pomGeo.attributes['position'] as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) {
      const vx = pp.getX(i);
      const vy = pp.getY(i);
      const vz = pp.getZ(i);
      const n =
        1 +
        Math.sin(vx * 22 + vy * 18) * 0.032 +
        Math.cos(vz * 20 - vx * 15) * 0.026;
      pp.setXYZ(i, vx * n, vy * n, vz * n);
    }
    pomGeo.computeVertexNormals();
    this.pomMesh = new THREE.Mesh(pomGeo, fluffMat);
    this.pomMesh.name = 'SantaCap_PomPom';
    this.pomMesh.castShadow = true;
    this.pomMesh.receiveShadow = true;

    this.setVisible(false);
  }

  public setVisible(v: boolean): void {
    this.visible = v;
    this.clothMesh.visible = v;
    this.pomMesh.visible = v;
    this.cuffGroup.visible = v;
    if (!v) this.initialized = false;
  }

  public step(
    dt: number,
    rigMatrix: THREE.Matrix4,
    invRigMatrix: THREE.Matrix4,
    collision: CollisionWorld,
    options: { substeps: number; wind: Vec3Like; time: number; enabled: boolean },
  ): void {
    if (!this.visible) return;

    if (!this.initialized) {
      for (let i = 0; i < this.count; i++) {
        this.tmpVec.copy(this.restLocal[i]!).applyMatrix4(rigMatrix);
        const i3 = i * 3;
        this.pos[i3] = this.tmpVec.x;
        this.pos[i3 + 1] = this.tmpVec.y;
        this.pos[i3 + 2] = this.tmpVec.z;
        this.prevPos[i3] = this.tmpVec.x;
        this.prevPos[i3 + 1] = this.tmpVec.y;
        this.prevPos[i3 + 2] = this.tmpVec.z;
      }
      this.initialized = true;
    }

    if (!options.enabled) {
      for (let i = 0; i < this.count; i++) {
        this.tmpVec.copy(this.restLocal[i]!).applyMatrix4(rigMatrix);
        const i3 = i * 3;
        this.pos[i3] = this.tmpVec.x;
        this.pos[i3 + 1] = this.tmpVec.y;
        this.pos[i3 + 2] = this.tmpVec.z;
      }
      this.syncMeshes();
      return;
    }

    const safeDt = Math.min(dt, 0.033);
    const substeps = Math.max(2, options.substeps);
    const h = safeDt / substeps;
    const h2 = h * h;
    const dampMul = Math.pow(0.952, 60 * h);

    for (let sub = 0; sub < substeps; sub++) {
      // 1. Update pinned base rim welded inside fluffy cuff
      for (const pin of this.pins) {
        this.tmpVec.copy(pin.localOffset).applyMatrix4(rigMatrix);
        const i3 = pin.index * 3;
        this.pos[i3] = this.tmpVec.x;
        this.pos[i3 + 1] = this.tmpVec.y;
        this.pos[i3 + 2] = this.tmpVec.z;
        this.prevPos[i3] = this.tmpVec.x;
        this.prevPos[i3 + 1] = this.tmpVec.y;
        this.prevPos[i3 + 2] = this.tmpVec.z;
      }

      // 2. Semi-implicit Verlet prediction: gravity + breezy wind + soft velvet crown arch memory
      for (let i = 0; i < this.count; i++) {
        const w = this.invMass[i]!;
        if (w === 0) continue;
        const i3 = i * 3;
        const px = this.pos[i3]!;
        const py = this.pos[i3 + 1]!;
        const pz = this.pos[i3 + 2]!;
        const vx = Math.max(-0.24, Math.min(0.24, (px - this.prevPos[i3]!) * dampMul));
        const vy = Math.max(-0.24, Math.min(0.24, (py - this.prevPos[i3 + 1]!) * dampMul));
        const vz = Math.max(-0.24, Math.min(0.24, (pz - this.prevPos[i3 + 2]!) * dampMul));

        const ringNorm = i === this.tipIndex ? 1.0 : Math.floor(i / this.segs) / this.rings;
        // Soft internal fleece stiffness near the rim fades away rapidly so the drooping tail swings freely
        const restK = 18.0 * Math.pow(1 - ringNorm, 1.85);
        this.tmpRest.copy(this.restLocal[i]!).applyMatrix4(rigMatrix);

        const breeze = 0.55 + Math.sin(options.time * 3.1 + ringNorm * 4.2) * 0.45;
        const tailWind = 0.45 + ringNorm * ringNorm * 1.4;
        const fx = (this.tmpRest.x - px) * restK + options.wind.x * tailWind * breeze;
        const fy = (this.tmpRest.y - py) * restK - 6.8 + options.wind.y * 0.35 * tailWind;
        const fz =
          (this.tmpRest.z - pz) * restK +
          options.wind.z * tailWind * (0.6 + Math.cos(options.time * 2.7 + ringNorm * 3.4) * 0.4);

        this.prevPos[i3] = px;
        this.prevPos[i3 + 1] = py;
        this.prevPos[i3 + 2] = pz;

        this.pos[i3] = px + vx + fx * h2;
        this.pos[i3 + 1] = py + vy + fy * h2;
        this.pos[i3 + 2] = pz + vz + fz * h2;
      }

      // 3. Reset & solve XPBD distance constraints (hoop + axial + shear + inflation + bend)
      for (let c = 0; c < this.constraints.length; c++) {
        this.constraints[c]!.lambda = 0;
      }
      for (let c = 0; c < this.constraints.length; c++) {
        const con = this.constraints[c]!;
        const wi = this.invMass[con.i]!;
        const wj = this.invMass[con.j]!;
        const wSum = wi + wj;
        if (wSum === 0) continue;

        const i3 = con.i * 3;
        const j3 = con.j * 3;
        const dx = this.pos[j3]! - this.pos[i3]!;
        const dy = this.pos[j3 + 1]! - this.pos[i3 + 1]!;
        const dz = this.pos[j3 + 2]! - this.pos[i3 + 2]!;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1e-6) continue;

        const C = dist - con.restLen;
        const alpha = con.compliance / h2;
        const dLambda = (-C - alpha * con.lambda) / (wSum + alpha);
        con.lambda += dLambda;
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;

        if (wi > 0) {
          this.pos[i3] = this.pos[i3]! - nx * wi * dLambda;
          this.pos[i3 + 1] = this.pos[i3 + 1]! - ny * wi * dLambda;
          this.pos[i3 + 2] = this.pos[i3 + 2]! - nz * wi * dLambda;
        }
        if (wj > 0) {
          this.pos[j3] = this.pos[j3]! + nx * wj * dLambda;
          this.pos[j3 + 1] = this.pos[j3 + 1]! + ny * wj * dLambda;
          this.pos[j3 + 2] = this.pos[j3 + 2]! + nz * wj * dLambda;
        }
      }

      // 4. Body, limb & floor collision (keeps drooping velvet & pom-pom cleanly outside head/face/arms!)
      for (let i = this.segs; i < this.count; i++) {
        const i3 = i * 3;
        const pad = i === this.tipIndex ? 0.175 : this.thickness + 0.055;
        const res = collision.resolveWorldParticle(
          { x: this.pos[i3]!, y: this.pos[i3 + 1]!, z: this.pos[i3 + 2]! },
          invRigMatrix,
          rigMatrix,
          pad,
          this.tmpCol,
        );
        if (res.collided) {
          this.pos[i3] = res.position.x;
          this.pos[i3 + 1] = res.position.y;
          this.pos[i3 + 2] = res.position.z;
          // Soft fabric friction
          this.prevPos[i3] = this.prevPos[i3]! * 0.82 + res.position.x * 0.18;
          this.prevPos[i3 + 1] = this.prevPos[i3 + 1]! * 0.82 + res.position.y * 0.18;
          this.prevPos[i3 + 2] = this.prevPos[i3 + 2]! * 0.82 + res.position.z * 0.18;
        }
      }
    }

    this.syncMeshes();
  }

  private syncMeshes(): void {
    const attr = this.geometry.attributes['position'] as THREE.BufferAttribute;
    attr.needsUpdate = true;
    this.geometry.computeVertexNormals();
    const t3 = this.tipIndex * 3;
    this.pomMesh.position.set(this.pos[t3]!, this.pos[t3 + 1]!, this.pos[t3 + 2]!);
  }

  public dispose(): void {
    this.geometry.dispose();
    (this.clothMesh.material as THREE.Material).dispose();
    this.pomMesh.geometry.dispose();
    (this.pomMesh.material as THREE.Material).dispose();
    this.cuffGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
  }
}
