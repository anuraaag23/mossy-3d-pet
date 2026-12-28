import * as THREE from 'three';
import type { Vec3Like } from '../core/types';
import { clamp, closestPointOnSegment } from '../core/math';

export interface EllipsoidProxy {
  name: string;
  center: Vec3Like;
  radii: Vec3Like;
}

export interface CapsuleProxy {
  name: string;
  a: Vec3Like;
  b: Vec3Like;
  radius: number;
}

/**
 * Character metric constants (meters-scaled studio space).
 * Shared across Blender builder, FurEngine, CollisionWorld, IK, and Wardrobe.
 */
export const MOSSY_METRICS = {
  /** Floor Y in world space */
  FLOOR_Y: -1.62,
  /** Torso/head compact rounded apple-oval radii (shorter forehead matching reference!) */
  BODY_RX: 0.995,
  BODY_RY: 1.07,
  BODY_RZ: 0.96,
  /** Shoulder socket in rig-local space */
  SHOULDER_X: 0.86,
  SHOULDER_Y: -0.10,
  SHOULDER_Z: 0.08,
  /** Arm bone lengths */
  ARM_UPPER_LEN: 0.44,
  ARM_FORE_LEN: 0.42,
  /** Hip socket in pet-local space */
  HIP_X: 0.42,
  HIP_Y: -0.76,
  HIP_Z: 0.02,
  /** Leg bone lengths */
  LEG_UPPER_LEN: 0.42,
  LEG_LOWER_LEN: 0.40,
  /** Grounded ankle height above floor */
  ANKLE_HEIGHT: 0.16,
  /** Eye positions in rig-local space — closely-set adorable Pixar placement */
  EYE_X: 0.278,
  EYE_Y: 0.34,
  EYE_Z: 0.675,
  EYE_RADIUS: 0.338,
  /** Nose position nestled snugly right beneath inner eye rims */
  NOSE_Y: 0.055,
  /** Mouth center Y */
  MOUTH_Y: -0.22,
} as const;

/**
 * Computes exact pear-shaped organic torso SDF value in rig-local space.
 * Matches the Blender-sculpted silhouette: fuller soft belly, gentler tapered crown.
 */
export function torsoSurfaceRadiusFactor(localY: number): number {
  const ny = clamp(localY / MOSSY_METRICS.BODY_RY, -1, 1);
  // Subtle pear fullness around belly (ny ~ -0.35) and gentle taper at crown (ny > 0.35)
  const bellyBoost = 0.085 * Math.exp(-Math.pow((ny + 0.34) / 0.56, 2));
  const crownTaper = ny > 0.1 ? -0.095 * Math.pow((ny - 0.1) / 0.9, 1.5) : 0;
  // Slight cheek fullness around eye/mouth height
  const cheek = 0.025 * Math.exp(-Math.pow((ny - 0.08) / 0.32, 2));
  return 1 + bellyBoost + crownTaper + cheek;
}

export function torsoSurfaceZ(localX: number, localY: number, offset = 0): number {
  const rScale = torsoSurfaceRadiusFactor(localY);
  const rx = MOSSY_METRICS.BODY_RX * rScale;
  const rz = MOSSY_METRICS.BODY_RZ * rScale;
  const inside = Math.max(0, 1 - (localX / rx) ** 2 - (localY / MOSSY_METRICS.BODY_RY) ** 2);
  return rz * Math.sqrt(inside) + offset;
}

/**
 * Exact front-surface Z matching blender/build_mossy.py (public/models/mossy.glb),
 * including torso_radius_factor, eye socket indents, mouth recess, and cheek fullness.
 */
export function sculptedFaceZ(localX: number, localY: number, offset = 0): number {
  const uz = clamp(localY / MOSSY_METRICS.BODY_RY, -1, 1);
  const rf = torsoSurfaceRadiusFactor(localY);
  const rx = MOSSY_METRICS.BODY_RX * rf;
  const rz = MOSSY_METRICS.BODY_RZ * rf;
  const ux = clamp(localX / rx, -1, 1);
  const inside = Math.max(0, 1 - ux * ux - uz * uz);
  let z = Math.sqrt(inside) * rz;

  if (z > 0.1) {
    for (const sx of [-1, 1]) {
      const dEye = Math.hypot(localX - sx * MOSSY_METRICS.EYE_X, localY - MOSSY_METRICS.EYE_Y);
      if (dEye < 0.42) {
        z -= Math.exp(-((dEye / 0.25) ** 2)) * 0.105;
      }
    }
    const dM = Math.hypot(localX / 0.52, (localY + 0.24) / 0.25);
    if (dM < 1.25) {
      z -= Math.exp(-((dM / 0.72) ** 2)) * 0.065;
    }
    for (const sx of [-1, 1]) {
      const dC = Math.hypot(localX - sx * 0.58, localY + 0.04);
      if (dC < 0.42) {
        z += Math.exp(-((dC / 0.26) ** 2)) * 0.045;
      }
    }
  }
  return z + offset;
}

export interface CollisionResolution {
  position: Vec3Like;
  collided: boolean;
  normal: Vec3Like;
  penetration: number;
}

/**
 * Analytical SDF collision world keeping hands, arms, clothing, fur, and props
 * strictly outside Mossy's body proxies and above the studio floor.
 */
export class CollisionWorld {
  public readonly floorY: number;
  public readonly bodyEllipsoids: EllipsoidProxy[];
  public readonly armCapsules: CapsuleProxy[] = [];
  public readonly legCapsules: CapsuleProxy[] = [];

  constructor(floorY = MOSSY_METRICS.FLOOR_Y) {
    this.floorY = floorY;
    // Overlapping multi-ellipsoid approximation of the compact apple-oval silhouette
    this.bodyEllipsoids = [
      { name: 'belly', center: { x: 0, y: -0.29, z: 0.04 }, radii: { x: 1.05, y: 0.77, z: 1.02 } },
      { name: 'chest', center: { x: 0, y: 0.14, z: 0.0 }, radii: { x: 0.98, y: 0.75, z: 0.95 } },
      { name: 'crown', center: { x: 0, y: 0.50, z: -0.02 }, radii: { x: 0.81, y: 0.53, z: 0.82 } },
    ];
  }

  /**
   * Resolves a point in rig-local space outside Mossy's pear-shaped torso ellipsoid
   * plus optional safety margin. Returns outward normal if penetration occurred.
   */
  public resolveTorsoLocal(point: Vec3Like, margin = 0.04): CollisionResolution {
    let bestPen = -Infinity;
    let bestPos: Vec3Like = { x: point.x, y: point.y, z: point.z };
    let bestNormal: Vec3Like = { x: 0, y: 1, z: 0 };
    let hit = false;

    for (const el of this.bodyEllipsoids) {
      const rx = el.radii.x + margin;
      const ry = el.radii.y + margin;
      const rz = el.radii.z + margin;
      const dx = point.x - el.center.x;
      const dy = point.y - el.center.y;
      const dz = point.z - el.center.z;

      const nx = dx / rx;
      const ny = dy / ry;
      const nz = dz / rz;
      const q = Math.hypot(nx, ny, nz);

      if (q < 1) {
        hit = true;
        const safeQ = Math.max(q, 1e-5);
        const surfX = el.center.x + (nx / safeQ) * rx;
        const surfY = el.center.y + (ny / safeQ) * ry;
        const surfZ = el.center.z + (nz / safeQ) * rz;

        // Approximate outward normal of ellipsoid gradient
        const gx = dx / (rx * rx);
        const gy = dy / (ry * ry);
        const gz = dz / (rz * rz);
        const gl = Math.hypot(gx, gy, gz) || 1;
        const pen = Math.hypot(surfX - point.x, surfY - point.y, surfZ - point.z);

        if (pen > bestPen) {
          bestPen = pen;
          bestPos = { x: surfX, y: surfY, z: surfZ };
          bestNormal = { x: gx / gl, y: gy / gl, z: gz / gl };
        }
      }
    }

    if (!hit) {
      return {
        position: { x: point.x, y: point.y, z: point.z },
        collided: false,
        normal: { x: 0, y: 1, z: 0 },
        penetration: 0,
      };
    }

    // One iterative polish pass in case pushing out of belly entered chest
    for (const el of this.bodyEllipsoids) {
      const rx = el.radii.x + margin;
      const ry = el.radii.y + margin;
      const rz = el.radii.z + margin;
      const dx = bestPos.x - el.center.x;
      const dy = bestPos.y - el.center.y;
      const dz = bestPos.z - el.center.z;
      const q = Math.hypot(dx / rx, dy / ry, dz / rz);
      if (q < 1 && q > 1e-5) {
        bestPos.x = el.center.x + (dx / q);
        bestPos.y = el.center.y + (dy / q);
        bestPos.z = el.center.z + (dz / q);
      }
    }

    return { position: bestPos, collided: true, normal: bestNormal, penetration: Math.max(0, bestPen) };
  }

  /**
   * Prevents hands from penetrating Mossy's stomach, chest, or face,
   * and respects maximum shoulder-to-wrist reach.
   */
  public resolveHandTargetLocal(
    target: Vec3Like,
    shoulder: Vec3Like,
    handRadius = 0.16,
    maxReach = MOSSY_METRICS.ARM_UPPER_LEN + MOSSY_METRICS.ARM_FORE_LEN - 0.02,
  ): Vec3Like {
    const col = this.resolveTorsoLocal(target, handRadius);
    let px = col.position.x;
    let py = col.position.y;
    let pz = col.position.z;

    // Also keep hands slightly clear of protruding front eyes when near face
    for (const side of [-1, 1]) {
      const ex = MOSSY_METRICS.EYE_X * side;
      const ey = MOSSY_METRICS.EYE_Y;
      const ez = MOSSY_METRICS.EYE_Z;
      const dx = px - ex;
      const dy = py - ey;
      const dz = pz - ez;
      const d = Math.hypot(dx, dy, dz);
      const minD = MOSSY_METRICS.EYE_RADIUS + handRadius * 0.5;
      if (d < minD && d > 1e-5) {
        px = ex + (dx / d) * minD;
        py = ey + (dy / d) * minD;
        pz = ez + (dz / d) * minD;
      }
    }

    // Clamp to max arm reach from shoulder
    const rx = px - shoulder.x;
    const ry = py - shoulder.y;
    const rz = pz - shoulder.z;
    const dist = Math.hypot(rx, ry, rz);
    if (dist > maxReach && dist > 1e-5) {
      const k = maxReach / dist;
      px = shoulder.x + rx * k;
      py = shoulder.y + ry * k;
      pz = shoulder.z + rz * k;
    }

    return { x: px, y: py, z: pz };
  }

  /** Resolves a point against a capsule segment proxy. */
  public resolveCapsule(point: Vec3Like, capsule: CapsuleProxy, margin = 0): CollisionResolution {
    const { closest, dist } = closestPointOnSegment(point, capsule.a, capsule.b);
    const minDist = capsule.radius + margin;
    if (dist >= minDist) {
      return { position: point, collided: false, normal: { x: 0, y: 1, z: 0 }, penetration: 0 };
    }
    const safeD = Math.max(dist, 1e-5);
    const nx = (point.x - closest.x) / safeD;
    const ny = (point.y - closest.y) / safeD;
    const nz = (point.z - closest.z) / safeD;
    return {
      position: {
        x: closest.x + nx * minDist,
        y: closest.y + ny * minDist,
        z: closest.z + nz * minDist,
      },
      collided: true,
      normal: { x: nx, y: ny, z: nz },
      penetration: minDist - dist,
    };
  }

  /** Updates arm/leg capsule proxies in world space for cloth collision. */
  public setLimbCapsules(arms: CapsuleProxy[], legs: CapsuleProxy[]): void {
    this.armCapsules.length = 0;
    this.armCapsules.push(...arms);
    this.legCapsules.length = 0;
    this.legCapsules.push(...legs);
  }

  /**
   * Resolves a world-space particle (e.g., XPBD cloth vertex) against torso,
   * limb capsules, and studio floor using inverse rig matrix for body SDF.
   */
  public resolveWorldParticle(
    worldPos: Vec3Like,
    invRigMatrix: THREE.Matrix4,
    rigMatrix: THREE.Matrix4,
    margin = 0.045,
    tmpA = new THREE.Vector3(),
  ): CollisionResolution {
    let collided = false;
    let normal: Vec3Like = { x: 0, y: 1, z: 0 };
    let penetration = 0;

    tmpA.set(worldPos.x, worldPos.y, worldPos.z).applyMatrix4(invRigMatrix);
    const bodyRes = this.resolveTorsoLocal({ x: tmpA.x, y: tmpA.y, z: tmpA.z }, margin);
    let wx = worldPos.x;
    let wy = worldPos.y;
    let wz = worldPos.z;

    if (bodyRes.collided) {
      collided = true;
      penetration = Math.max(penetration, bodyRes.penetration);
      tmpA.set(bodyRes.position.x, bodyRes.position.y, bodyRes.position.z).applyMatrix4(rigMatrix);
      wx = tmpA.x;
      wy = tmpA.y;
      wz = tmpA.z;
      normal = bodyRes.normal;
    }

    // Keep cloth/tassels/Santa cap strictly outside protruding eyes and pink clay nose
    tmpA.set(wx, wy, wz).applyMatrix4(invRigMatrix);
    let lx = tmpA.x;
    let ly = tmpA.y;
    let lz = tmpA.z;
    let faceHit = false;
    for (const side of [-1, 1]) {
      const ex = MOSSY_METRICS.EYE_X * side;
      const ey = MOSSY_METRICS.EYE_Y;
      const ez = MOSSY_METRICS.EYE_Z;
      const dx = lx - ex;
      const dy = ly - ey;
      const dz = lz - ez;
      const d = Math.hypot(dx, dy, dz);
      const minD = MOSSY_METRICS.EYE_RADIUS + margin * 0.55;
      if (d < minD && d > 1e-5) {
        lx = ex + (dx / d) * minD;
        ly = ey + (dy / d) * minD;
        lz = ez + (dz / d) * minD;
        faceHit = true;
        penetration = Math.max(penetration, minD - d);
        normal = { x: dx / d, y: dy / d, z: dz / d };
      }
    }
    const ndx = lx;
    const ndy = ly - MOSSY_METRICS.NOSE_Y;
    const ndz = lz - 0.90;
    const nd = Math.hypot(ndx, ndy, ndz);
    const nMin = 0.145 + margin * 0.5;
    if (nd < nMin && nd > 1e-5) {
      lx = (ndx / nd) * nMin;
      ly = MOSSY_METRICS.NOSE_Y + (ndy / nd) * nMin;
      lz = 0.90 + (ndz / nd) * nMin;
      faceHit = true;
      penetration = Math.max(penetration, nMin - nd);
      normal = { x: ndx / nd, y: ndy / nd, z: ndz / nd };
    }
    if (faceHit) {
      collided = true;
      tmpA.set(lx, ly, lz).applyMatrix4(rigMatrix);
      wx = tmpA.x;
      wy = tmpA.y;
      wz = tmpA.z;
    }

    for (const cap of this.armCapsules) {
      const res = this.resolveCapsule({ x: wx, y: wy, z: wz }, cap, margin * 0.65);
      if (res.collided) {
        collided = true;
        wx = res.position.x;
        wy = res.position.y;
        wz = res.position.z;
        penetration = Math.max(penetration, res.penetration);
        normal = res.normal;
      }
    }

    for (const cap of this.legCapsules) {
      const res = this.resolveCapsule({ x: wx, y: wy, z: wz }, cap, margin * 0.55);
      if (res.collided) {
        collided = true;
        wx = res.position.x;
        wy = res.position.y;
        wz = res.position.z;
        penetration = Math.max(penetration, res.penetration);
        normal = res.normal;
      }
    }

    if (wy < this.floorY + 0.02) {
      collided = true;
      penetration = Math.max(penetration, this.floorY + 0.02 - wy);
      wy = this.floorY + 0.02;
      normal = { x: 0, y: 1, z: 0 };
    }

    // Second torso + eye/nose re-projection pass so pushing out of an arm/leg capsule never shoves cloth back inside body/face
    if (this.armCapsules.length > 0 || this.legCapsules.length > 0) {
      tmpA.set(wx, wy, wz).applyMatrix4(invRigMatrix);
      const reBody = this.resolveTorsoLocal({ x: tmpA.x, y: tmpA.y, z: tmpA.z }, margin);
      if (reBody.collided) {
        collided = true;
        penetration = Math.max(penetration, reBody.penetration);
        tmpA.set(reBody.position.x, reBody.position.y, reBody.position.z).applyMatrix4(rigMatrix);
        wx = tmpA.x;
        wy = tmpA.y;
        wz = tmpA.z;
        normal = reBody.normal;
      }
      tmpA.set(wx, wy, wz).applyMatrix4(invRigMatrix);
      let rlx = tmpA.x;
      let rly = tmpA.y;
      let rlz = tmpA.z;
      let reFaceHit = false;
      for (const side of [-1, 1]) {
        const ex = MOSSY_METRICS.EYE_X * side;
        const ey = MOSSY_METRICS.EYE_Y;
        const ez = MOSSY_METRICS.EYE_Z;
        const dx = rlx - ex;
        const dy = rly - ey;
        const dz = rlz - ez;
        const d = Math.hypot(dx, dy, dz);
        const minD = MOSSY_METRICS.EYE_RADIUS + margin * 0.55;
        if (d < minD && d > 1e-5) {
          rlx = ex + (dx / d) * minD;
          rly = ey + (dy / d) * minD;
          rlz = ez + (dz / d) * minD;
          reFaceHit = true;
        }
      }
      const rndx = rlx;
      const rndy = rly - MOSSY_METRICS.NOSE_Y;
      const rndz = rlz - 0.90;
      const rnd = Math.hypot(rndx, rndy, rndz);
      const rnMin = 0.145 + margin * 0.5;
      if (rnd < rnMin && rnd > 1e-5) {
        rlx = (rndx / rnd) * rnMin;
        rly = MOSSY_METRICS.NOSE_Y + (rndy / rnd) * rnMin;
        rlz = 0.90 + (rndz / rnd) * rnMin;
        reFaceHit = true;
      }
      if (reFaceHit) {
        collided = true;
        tmpA.set(rlx, rly, rlz).applyMatrix4(rigMatrix);
        wx = tmpA.x;
        wy = tmpA.y;
        wz = tmpA.z;
      }
      if (wy < this.floorY + 0.02) wy = this.floorY + 0.02;
    }

    return { position: { x: wx, y: wy, z: wz }, collided, normal, penetration };
  }

  /** Creates a wireframe visualization group attached inside Mossy's rig for Settings -> Collision Debug. */
  public createRigDebugOverlay(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'CollisionDebugOverlay';
    const mat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      wireframe: true,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    for (const el of this.bodyEllipsoids) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mat);
      m.position.set(el.center.x, el.center.y, el.center.z);
      m.scale.set(el.radii.x, el.radii.y, el.radii.z);
      group.add(m);
    }
    group.visible = false;
    return group;
  }
}
