import * as THREE from 'three';
import { clamp } from '../core/math';
import { MOSSY_METRICS } from './CollisionWorld';

export interface ToyBallState {
  active: boolean;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  radius: number;
  cooldown: number;
  spinAxis: THREE.Vector3;
}

/**
 * Rigid-body physics simulation for Mossy's interactive beach ball.
 * Handles gravity, floor restitution, lateral boundary walls, rolling friction,
 * and elastic bounce collision with Mossy's torso sphere.
 */
export class ToyPhysics {
  public readonly ball: ToyBallState;

  constructor(radius = 0.28) {
    this.ball = {
      active: false,
      position: new THREE.Vector3(1.4, MOSSY_METRICS.FLOOR_Y + radius + 1.2, 0.7),
      velocity: new THREE.Vector3(0, 0, 0),
      radius,
      cooldown: 0,
      spinAxis: new THREE.Vector3(0, 0, 1),
    };
  }

  public spawn(x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): void {
    this.ball.active = true;
    this.ball.position.set(x, y, z);
    this.ball.velocity.set(vx, vy, vz);
  }

  public step(
    dt: number,
    floorY: number,
    limitX: number,
    petCenter: THREE.Vector3,
    petRadius: number,
    onBounce?: (speed: number) => void,
    onHitPet?: (normal: THREE.Vector3, impactSpeed: number) => void,
  ): { hitPet: boolean; hitFloor: boolean } {
    const b = this.ball;
    if (!b.active) return { hitPet: false, hitFloor: false };

    const safeDt = Math.min(dt, 0.033);
    let hitFloor = false;
    let hitPet = false;

    b.velocity.y -= 13.5 * safeDt;
    b.position.addScaledVector(b.velocity, safeDt);

    // Floor bounce & friction
    if (b.position.y < floorY + b.radius) {
      b.position.y = floorY + b.radius;
      const downSpeed = -b.velocity.y;
      if (downSpeed > 1.1) {
        b.velocity.y = downSpeed * 0.74;
        hitFloor = true;
        onBounce?.(downSpeed);
      } else {
        b.velocity.y = 0;
      }
      const drag = Math.exp(-0.9 * safeDt);
      b.velocity.x *= drag;
      b.velocity.z *= drag;
    }

    // Play bounds
    const maxX = limitX + 1.15;
    if (Math.abs(b.position.x) > maxX) {
      b.position.x = clamp(b.position.x, -maxX, maxX);
      b.velocity.x *= -0.78;
    }
    if (b.position.z > 2.2 || b.position.z < -2.1) {
      b.position.z = clamp(b.position.z, -2.1, 2.2);
      b.velocity.z *= -0.78;
    }

    // Body collision
    const away = new THREE.Vector3().subVectors(b.position, petCenter);
    const dist = away.length();
    const minD = petRadius + b.radius;
    if (dist < minD && dist > 1e-5) {
      away.multiplyScalar(1 / dist);
      b.position.copy(petCenter).addScaledVector(away, minD);
      const vn = b.velocity.dot(away);
      if (vn < 0) {
        b.velocity.addScaledVector(away, -1.72 * vn);
        hitPet = true;
        onHitPet?.(away, -vn);
      }
    }

    return { hitPet, hitFloor };
  }
}
