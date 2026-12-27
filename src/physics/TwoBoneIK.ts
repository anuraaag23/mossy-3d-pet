import * as THREE from 'three';
import { clamp } from '../core/math';

const DOWN = new THREE.Vector3(0, -1, 0);

export interface TwoBoneIKResult {
  joint: THREE.Vector3;
  end: THREE.Vector3;
  upperQuat: THREE.Quaternion;
  lowerQuat: THREE.Quaternion;
}

/**
 * Exact analytical 2-bone Inverse Kinematics solver using the law of cosines.
 * Projects pole vector cleanly onto the plane orthogonal to the target ray
 * and clamps reach to avoid straight-line lock or singularity popping.
 */
export function solveTwoBoneIK(
  root: THREE.Vector3,
  target: THREE.Vector3,
  len1: number,
  len2: number,
  pole: THREE.Vector3,
  outJoint?: THREE.Vector3,
  outEnd?: THREE.Vector3,
  outUpperQuat?: THREE.Quaternion,
  outLowerQuat?: THREE.Quaternion,
): TwoBoneIKResult {
  const dir = new THREE.Vector3().subVectors(target, root);
  const rawDist = dir.length();
  const minDist = Math.abs(len1 - len2) + 0.02;
  const maxDist = len1 + len2 - 0.004;
  const d = clamp(rawDist, minDist, maxDist);

  if (rawDist > 1e-6) {
    dir.multiplyScalar(1 / rawDist);
  } else {
    dir.set(0, -1, 0);
  }

  // Law of cosines
  const x = (len1 * len1 - len2 * len2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, len1 * len1 - x * x));

  // Orthogonalize pole vector against target ray
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-6) {
    perp.set(0, 0, 1).addScaledVector(dir, -dir.z);
  }
  perp.normalize();

  const joint = (outJoint ?? new THREE.Vector3())
    .copy(root)
    .addScaledVector(dir, x)
    .addScaledVector(perp, h);

  const end = (outEnd ?? new THREE.Vector3()).copy(root).addScaledVector(dir, d);

  const uDir = new THREE.Vector3().subVectors(joint, root).normalize();
  const lDir = new THREE.Vector3().subVectors(end, joint).normalize();

  const upperQuat = (outUpperQuat ?? new THREE.Quaternion()).setFromUnitVectors(DOWN, uDir);
  const lowerQuat = (outLowerQuat ?? new THREE.Quaternion()).setFromUnitVectors(DOWN, lDir);

  return { joint, end, upperQuat, lowerQuat };
}
