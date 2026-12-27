import * as THREE from 'three';
import type { Vec3Like } from '../core/types';
import type { CollisionWorld } from './CollisionWorld';

export interface ClothConstraint {
  i: number;
  j: number;
  restLen: number;
  compliance: number;
  lambda: number;
  kind: 'stretch' | 'shear' | 'bend';
}

export interface ClothPin {
  index: number;
  localOffset: THREE.Vector3;
}

/**
 * Extended Position-Based Dynamics (XPBD) cloth solver.
 * Handles stretch, shear, and bend constraints with exact compliance weighting,
 * gravity, turbulent wind, inertia damping, capsule/ellipsoid body collision,
 * and optional self-collision repulsion for scarf tails, hoodie drawstrings,
 * tee hems, beanie pom-poms, and party-hat tassels.
 */
export class ClothPatch {
  public readonly name: string;
  public readonly cols: number;
  public readonly rows: number;
  public readonly count: number;
  public readonly pos: Float32Array;
  public readonly prevPos: Float32Array;
  public readonly invMass: Float32Array;
  public readonly constraints: ClothConstraint[] = [];
  public readonly pins: ClothPin[] = [];
  public readonly thickness: number;
  public readonly enableSelfCollision: boolean;
  public readonly mesh: THREE.Mesh;
  public readonly geometry: THREE.BufferGeometry;

  private anchorMatrix = new THREE.Matrix4();
  private tmpVec = new THREE.Vector3();
  private initialized = false;
  private width: number;
  private height: number;

  constructor(options: {
    name: string;
    cols: number;
    rows: number;
    width: number;
    height: number;
    material: THREE.Material;
    stretchCompliance?: number;
    bendCompliance?: number;
    thickness?: number;
    selfCollision?: boolean;
    pinnedRow0?: boolean;
    localOrigin?: THREE.Vector3;
    localRight?: THREE.Vector3;
    localDown?: THREE.Vector3;
  }) {
    this.name = options.name;
    this.cols = options.cols;
    this.rows = options.rows;
    this.width = options.width;
    this.height = options.height;
    this.count = options.cols * options.rows;
    this.thickness = options.thickness ?? 0.028;
    this.enableSelfCollision = options.selfCollision ?? true;

    this.pos = new Float32Array(this.count * 3);
    this.prevPos = new Float32Array(this.count * 3);
    this.invMass = new Float32Array(this.count);

    const origin = options.localOrigin ?? new THREE.Vector3(0, 0, 0);
    const right = (options.localRight ?? new THREE.Vector3(1, 0, 0)).clone().normalize();
    const down = (options.localDown ?? new THREE.Vector3(0, -1, 0)).clone().normalize();
    const stretchComp = options.stretchCompliance ?? 0.00025;
    const bendComp = options.bendCompliance ?? 0.022;

    const uvs = new Float32Array(this.count * 2);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        const u = this.cols > 1 ? c / (this.cols - 1) : 0.5;
        const v = this.rows > 1 ? r / (this.rows - 1) : 0;
        const p = origin
          .clone()
          .addScaledVector(right, (u - 0.5) * this.width)
          .addScaledVector(down, v * this.height);

        this.pos[idx * 3] = p.x;
        this.pos[idx * 3 + 1] = p.y;
        this.pos[idx * 3 + 2] = p.z;
        this.prevPos[idx * 3] = p.x;
        this.prevPos[idx * 3 + 1] = p.y;
        this.prevPos[idx * 3 + 2] = p.z;
        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = 1 - v;

        const isPinned = (options.pinnedRow0 ?? true) && r === 0;
        this.invMass[idx] = isPinned ? 0 : 1 / (0.04 + 0.015 * (1 - v));
        if (isPinned) {
          this.pins.push({ index: idx, localOffset: p.clone() });
        }
      }
    }

    const addConstraint = (i: number, j: number, compliance: number, kind: ClothConstraint['kind']): void => {
      const dx = this.pos[j * 3]! - this.pos[i * 3]!;
      const dy = this.pos[j * 3 + 1]! - this.pos[i * 3 + 1]!;
      const dz = this.pos[j * 3 + 2]! - this.pos[i * 3 + 2]!;
      this.constraints.push({ i, j, restLen: Math.hypot(dx, dy, dz), compliance, lambda: 0, kind });
    };

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        // Stretch
        if (c + 1 < this.cols) addConstraint(idx, idx + 1, stretchComp, 'stretch');
        if (r + 1 < this.rows) addConstraint(idx, idx + this.cols, stretchComp, 'stretch');
        // Shear
        if (c + 1 < this.cols && r + 1 < this.rows) {
          addConstraint(idx, idx + this.cols + 1, stretchComp * 2.5, 'shear');
          addConstraint(idx + 1, idx + this.cols, stretchComp * 2.5, 'shear');
        }
        // Bending
        if (c + 2 < this.cols) addConstraint(idx, idx + 2, bendComp, 'bend');
        if (r + 2 < this.rows) addConstraint(idx, idx + this.cols * 2, bendComp, 'bend');
      }
    }

    const indices: number[] = [];
    for (let r = 0; r < this.rows - 1; r++) {
      for (let c = 0; c < this.cols - 1; c++) {
        const a = r * this.cols + c;
        const b = a + 1;
        const d = a + this.cols;
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);
    this.geometry.computeVertexNormals();

    this.mesh = new THREE.Mesh(this.geometry, options.material);
    this.mesh.name = options.name;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  public setVisible(v: boolean): void {
    this.mesh.visible = v;
  }

  public resetToAnchor(rigWorldMatrix: THREE.Matrix4): void {
    this.anchorMatrix.copy(rigWorldMatrix);
    for (let i = 0; i < this.count; i++) {
      const lx = this.pos[i * 3]!;
      const ly = this.pos[i * 3 + 1]!;
      const lz = this.pos[i * 3 + 2]!;
      this.tmpVec.set(lx, ly, lz).applyMatrix4(rigMatrixSafe(rigWorldMatrix));
      this.pos[i * 3] = this.tmpVec.x;
      this.pos[i * 3 + 1] = this.tmpVec.y;
      this.pos[i * 3 + 2] = this.tmpVec.z;
      this.prevPos[i * 3] = this.tmpVec.x;
      this.prevPos[i * 3 + 1] = this.tmpVec.y;
      this.prevPos[i * 3 + 2] = this.tmpVec.z;
    }
    this.initialized = true;
  }

  public step(
    dt: number,
    rigMatrix: THREE.Matrix4,
    invRigMatrix: THREE.Matrix4,
    collision: CollisionWorld,
    options: {
      substeps: number;
      gravity: number;
      wind: Vec3Like;
      time: number;
      damping: number;
      enabled: boolean;
    },
  ): void {
    if (!this.mesh.visible) return;

    if (!this.initialized) {
      // Snap entire patch to current anchor world transform on first reveal
      const baseOrigin = new THREE.Vector3();
      const basePos = this.pins[0]?.localOffset ?? baseOrigin;
      for (let i = 0; i < this.count; i++) {
        const lx = this.pos[i * 3]!;
        const ly = this.pos[i * 3 + 1]!;
        const lz = this.pos[i * 3 + 2]!;
        this.tmpVec.set(lx, ly, lz).applyMatrix4(rigMatrix);
        if (!Number.isFinite(this.tmpVec.x)) this.tmpVec.copy(basePos).applyMatrix4(rigMatrix);
        this.pos[i * 3] = this.tmpVec.x;
        this.pos[i * 3 + 1] = this.tmpVec.y;
        this.pos[i * 3 + 2] = this.tmpVec.z;
        this.prevPos[i * 3] = this.tmpVec.x;
        this.prevPos[i * 3 + 1] = this.tmpVec.y;
        this.prevPos[i * 3 + 2] = this.tmpVec.z;
      }
      this.initialized = true;
    }

    if (!options.enabled) {
      // Rigid fallback following pin anchor
      for (const pin of this.pins) {
        this.tmpVec.copy(pin.localOffset).applyMatrix4(rigMatrix);
        const i3 = pin.index * 3;
        this.pos[i3] = this.tmpVec.x;
        this.pos[i3 + 1] = this.tmpVec.y;
        this.pos[i3 + 2] = this.tmpVec.z;
      }
      this.syncGeometry();
      return;
    }

    const safeDt = Math.min(dt, 0.033);
    const substeps = Math.max(1, options.substeps);
    const h = safeDt / substeps;
    const dampMul = Math.pow(1 - options.damping, 60 * h);

    for (let s = 0; s < substeps; s++) {
      // 1. Update pinned world anchors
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

      // 2. Semi-implicit Verlet prediction with gravity + fluttering wind
      for (let i = 0; i < this.count; i++) {
        const w = this.invMass[i]!;
        if (w === 0) continue;
        const i3 = i * 3;
        const px = this.pos[i3]!;
        const py = this.pos[i3 + 1]!;
        const pz = this.pos[i3 + 2]!;
        const ox = this.prevPos[i3]!;
        const oy = this.prevPos[i3 + 1]!;
        const oz = this.prevPos[i3 + 2]!;

        const vx = Math.max(-0.22, Math.min(0.22, (px - ox) * dampMul));
        const vy = Math.max(-0.22, Math.min(0.22, (py - oy) * dampMul));
        const vz = Math.max(-0.22, Math.min(0.22, (pz - oz) * dampMul));

        const flutter = Math.sin(options.time * 4.8 + i * 0.7) * 0.55 + 0.45;
        const fx = options.wind.x * (0.65 + flutter * 0.9);
        const fy = -options.gravity + options.wind.y * 0.4;
        const fz = options.wind.z * (0.65 + Math.cos(options.time * 3.7 + i * 0.9) * 0.55);

        this.prevPos[i3] = px;
        this.prevPos[i3 + 1] = py;
        this.prevPos[i3 + 2] = pz;

        this.pos[i3] = px + vx + fx * h * h;
        this.pos[i3 + 1] = py + vy + fy * h * h;
        this.pos[i3 + 2] = pz + vz + fz * h * h;
      }

      // 3. Reset XPBD Lagrange multipliers per substep
      for (let c = 0; c < this.constraints.length; c++) {
        this.constraints[c]!.lambda = 0;
      }

      // 4. Solve distance constraints (XPBD formulation)
      const h2 = h * h;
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

      // 5. Optional self-collision repulsion (prevents interpenetration of folds)
      if (this.enableSelfCollision && this.count <= 48) {
        const minSep = this.thickness * 1.4;
        for (let i = 0; i < this.count; i++) {
          const wi = this.invMass[i]!;
          if (wi === 0) continue;
          const ri = Math.floor(i / this.cols);
          const ci = i % this.cols;
          for (let j = i + 1; j < this.count; j++) {
            const wj = this.invMass[j]!;
            const rj = Math.floor(j / this.cols);
            const cj = j % this.cols;
            if (Math.abs(ri - rj) <= 1 && Math.abs(ci - cj) <= 1) continue;
            const i3 = i * 3;
            const j3 = j * 3;
            const dx = this.pos[j3]! - this.pos[i3]!;
            const dy = this.pos[j3 + 1]! - this.pos[i3 + 1]!;
            const dz = this.pos[j3 + 2]! - this.pos[i3 + 2]!;
            const d = Math.hypot(dx, dy, dz);
            if (d < minSep && d > 1e-5) {
              const push = ((minSep - d) / d) * 0.35;
              const sum = wi + wj || 1;
              this.pos[i3] = this.pos[i3]! - dx * push * (wi / sum);
              this.pos[i3 + 1] = this.pos[i3 + 1]! - dy * push * (wi / sum);
              this.pos[i3 + 2] = this.pos[i3 + 2]! - dz * push * (wi / sum);
              if (wj > 0) {
                this.pos[j3] = this.pos[j3]! + dx * push * (wj / sum);
                this.pos[j3 + 1] = this.pos[j3 + 1]! + dy * push * (wj / sum);
                this.pos[j3 + 2] = this.pos[j3 + 2]! + dz * push * (wj / sum);
              }
            }
          }
        }
      }

      // 6. Body & limb capsule + floor collision projection
      for (let i = 0; i < this.count; i++) {
        if (this.invMass[i] === 0) continue;
        const i3 = i * 3;
        const res = collision.resolveWorldParticle(
          { x: this.pos[i3]!, y: this.pos[i3 + 1]!, z: this.pos[i3 + 2]! },
          invRigMatrix,
          rigMatrix,
          this.thickness + 0.055,
          this.tmpVec,
        );
        if (res.collided) {
          this.pos[i3] = res.position.x;
          this.pos[i3 + 1] = res.position.y;
          this.pos[i3 + 2] = res.position.z;
          // Damp tangential slip slightly for fabric friction
          this.prevPos[i3] = this.prevPos[i3]! * 0.8 + res.position.x * 0.2;
          this.prevPos[i3 + 1] = this.prevPos[i3 + 1]! * 0.8 + res.position.y * 0.2;
          this.prevPos[i3 + 2] = this.prevPos[i3 + 2]! * 0.8 + res.position.z * 0.2;
        }
      }
    }

    this.syncGeometry();
  }

  private syncGeometry(): void {
    const attr = this.geometry.attributes['position'] as THREE.BufferAttribute;
    attr.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  public dispose(): void {
    this.geometry.dispose();
  }
}

function rigMatrixSafe(m: THREE.Matrix4): THREE.Matrix4 {
  return m;
}
