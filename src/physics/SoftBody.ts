import * as THREE from 'three';
import type { Vec3Like } from '../core/types';
import { clamp, stepSpring1D, type Spring1D } from '../core/math';

export const MAX_SOFTBODY_IMPULSES = 6;

export interface SoftBodyImpulse {
  active: boolean;
  localPos: THREE.Vector3;
  localDir: THREE.Vector3;
  radius: number;
  amount: number;
  velocity: number;
  target: number;
  stiffness: number;
  damping: number;
  holdTimer: number;
}

/**
 * Real-time GPU-uniform-backed soft-body deformation solver.
 * Combines:
 *   1. Global volume-preserving squash & stretch oscillator (landing bounce, breath, wiggle).
 *   2. Up to 6 simultaneous local radial spring-mass compression dimples (poke, squeeze, belly tickle, head pat).
 * Outputs uniform arrays shared identically by skin/undercoat, fur strands, and fitted clothing
 * so every surface deforms together with zero separation or clipping.
 */
export class SoftBodySim {
  public readonly squash: Spring1D = { value: 0, velocity: 0 };
  public readonly tiltX: Spring1D = { value: 0, velocity: 0 };
  public readonly tiltZ: Spring1D = { value: 0, velocity: 0 };
  public readonly jigglePhase = { value: 0 };

  public readonly impulses: SoftBodyImpulse[];
  public readonly uDeformPos: THREE.Vector3[];
  public readonly uDeformDir: THREE.Vector3[];
  public readonly uDeformParams: THREE.Vector4[]; // x=radius, y=signedAmount, z=bulge, w=active

  constructor() {
    this.impulses = Array.from({ length: MAX_SOFTBODY_IMPULSES }, () => ({
      active: false,
      localPos: new THREE.Vector3(),
      localDir: new THREE.Vector3(0, 0, -1),
      radius: 0.45,
      amount: 0,
      velocity: 0,
      target: 0,
      stiffness: 185,
      damping: 10.5,
      holdTimer: 0,
    }));

    this.uDeformPos = Array.from({ length: MAX_SOFTBODY_IMPULSES }, () => new THREE.Vector3());
    this.uDeformDir = Array.from({ length: MAX_SOFTBODY_IMPULSES }, () => new THREE.Vector3(0, 0, -1));
    this.uDeformParams = Array.from({ length: MAX_SOFTBODY_IMPULSES }, () => new THREE.Vector4(0.45, 0, 0, 0));
  }

  /** Applies a velocity kick to global squash/stretch (negative = compress, positive = stretch). */
  public addSquashVelocity(dv: number): void {
    this.squash.velocity = clamp(this.squash.velocity + dv, -14, 14);
  }

  /** Adds a local poke/squeeze impulse at a rig-local point pushing along inward/outward normal. */
  public addLocalImpulse(
    localPos: Vec3Like,
    inwardDir: Vec3Like,
    strength = 0.24,
    radius = 0.48,
    holdSec = 0,
  ): void {
    // Reuse closest active slot to keep continuous squeezing smooth
    let slot = this.impulses.find(
      (imp) =>
        imp.active &&
        Math.hypot(imp.localPos.x - localPos.x, imp.localPos.y - localPos.y, imp.localPos.z - localPos.z) < 0.28,
    );
    if (!slot) {
      slot = this.impulses.find((imp) => !imp.active);
    }
    if (!slot) {
      slot = this.impulses.reduce((weakest, cur) =>
        Math.abs(cur.amount) + Math.abs(cur.velocity) * 0.05 <
        Math.abs(weakest.amount) + Math.abs(weakest.velocity) * 0.05
          ? cur
          : weakest,
      );
    }
    slot.active = true;
    slot.localPos.set(localPos.x, localPos.y, localPos.z);
    slot.localDir.set(inwardDir.x, inwardDir.y, inwardDir.z).normalize();
    slot.radius = clamp(radius, 0.22, 0.9);
    if (holdSec > 0) {
      slot.target = clamp(strength, -0.35, 0.35);
      slot.holdTimer = holdSec;
    } else {
      slot.target = 0;
      slot.velocity = clamp(slot.velocity + strength * 16, -6.5, 6.5);
      slot.holdTimer = 0;
    }
    slot.stiffness = 190;
    slot.damping = 9.2;
  }

  /** Updates a held squeeze point (e.g., while user presses and drags gently on belly). */
  public sustainSqueeze(localPos: Vec3Like, inwardDir: Vec3Like, strength = 0.16, radius = 0.52): void {
    this.addLocalImpulse(localPos, inwardDir, strength, radius, 0.12);
  }

  /** Advances global and local soft-body spring oscillators by dt seconds. */
  public step(dt: number, enabled: boolean, breathOffset = 0, targetTiltZ = 0, targetTiltX = 0): void {
    const safeDt = Math.min(dt, 0.05);
    this.jigglePhase.value += safeDt;

    if (!enabled) {
      this.squash.value = breathOffset;
      this.squash.velocity = 0;
      for (let i = 0; i < MAX_SOFTBODY_IMPULSES; i++) {
        const imp = this.impulses[i]!;
        imp.active = false;
        imp.amount = 0;
        imp.velocity = 0;
        imp.target = 0;
        this.uDeformParams[i]!.set(imp.radius, 0, 0, 0);
      }
      return;
    }

    stepSpring1D(this.squash, breathOffset, 185, 8.8, safeDt, -0.28, 0.30);
    stepSpring1D(this.tiltZ, targetTiltZ, 95, 7.2, safeDt, -0.52, 0.52);
    stepSpring1D(this.tiltX, targetTiltX, 95, 7.6, safeDt, -0.45, 0.45);

    for (let i = 0; i < MAX_SOFTBODY_IMPULSES; i++) {
      const imp = this.impulses[i]!;
      if (!imp.active) {
        this.uDeformParams[i]!.w = 0;
        continue;
      }
      if (imp.holdTimer > 0) {
        imp.holdTimer -= safeDt;
        if (imp.holdTimer <= 0) imp.target = 0;
      }

      const steps = Math.max(1, Math.ceil(safeDt / (1 / 120)));
      const h = safeDt / steps;
      for (let s = 0; s < steps; s++) {
        const accel = imp.stiffness * (imp.target - imp.amount) - imp.damping * imp.velocity;
        imp.velocity += accel * h;
        imp.amount = clamp(imp.amount + imp.velocity * h, -0.30, 0.32);
      }

      if (Math.abs(imp.amount) < 0.0012 && Math.abs(imp.velocity) < 0.005 && imp.target === 0) {
        imp.active = false;
        imp.amount = 0;
        imp.velocity = 0;
        this.uDeformParams[i]!.set(imp.radius, 0, 0, 0);
      } else {
        this.uDeformPos[i]!.copy(imp.localPos);
        this.uDeformDir[i]!.copy(imp.localDir);
        // Volume preservation bulge multiplier around dimple rim
        this.uDeformParams[i]!.set(imp.radius, imp.amount, imp.amount * 0.38, 1);
      }
    }
  }

  /** Evaluates the exact same local radial deformation on CPU (used for raycast/zone offset & tests). */
  public evaluateOffsetLocal(localPos: Vec3Like): Vec3Like {
    let ox = 0;
    let oy = 0;
    let oz = 0;
    for (let i = 0; i < MAX_SOFTBODY_IMPULSES; i++) {
      const imp = this.impulses[i]!;
      if (!imp.active) continue;
      const dx = localPos.x - imp.localPos.x;
      const dy = localPos.y - imp.localPos.y;
      const dz = localPos.z - imp.localPos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < imp.radius * 1.45) {
        const u = d / imp.radius;
        const dent = Math.exp(-u * u * 2.2);
        const rim = Math.exp(-Math.pow((u - 0.92) / 0.35, 2)) * 0.36;
        const disp = (dent - rim) * imp.amount;
        ox += imp.localDir.x * disp;
        oy += imp.localDir.y * disp;
        oz += imp.localDir.z * disp;
      }
    }
    return { x: ox, y: oy, z: oz };
  }

  /** GLSL snippet injected into skin, fur, and tight-fitting clothing vertex shaders. */
  public static glslDeformFunction(): string {
    return /* glsl */ `
uniform vec3 uDeformPos[${MAX_SOFTBODY_IMPULSES}];
uniform vec3 uDeformDir[${MAX_SOFTBODY_IMPULSES}];
uniform vec4 uDeformParams[${MAX_SOFTBODY_IMPULSES}];

vec3 applySoftBody(vec3 localPos) {
  vec3 outPos = localPos;
  for (int i = 0; i < ${MAX_SOFTBODY_IMPULSES}; i++) {
    vec4 prm = uDeformParams[i];
    if (prm.w < 0.5) continue;
    float r = max(prm.x, 0.05);
    float d = length(localPos - uDeformPos[i]);
    if (d < r * 1.45) {
      float u = d / r;
      float dent = exp(-u * u * 2.2);
      float rim = exp(-pow((u - 0.92) / 0.35, 2.0)) * 0.36;
      outPos += uDeformDir[i] * ((dent - rim) * prm.y);
    }
  }
  return outPos;
}
`;
  }
}
