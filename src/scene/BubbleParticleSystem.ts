import * as THREE from 'three';
import { clamp, rand } from '../core/math';
import { MOSSY_METRICS } from '../physics/CollisionWorld';

interface SoapBubble {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshPhysicalMaterial;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  wobblePhase: number;
  wobbleAmp: number;
  life: number;
  maxLife: number;
  popAt: number;
}

const MAX_BUBBLES = 28;

/**
 * Reusable zero-allocation iridescent soap bubble particle pool.
 * Bubbles drift upward with sinusoidal breeze sway, clearcoat sheen, and gentle pop scaling.
 */
export class BubbleParticleSystem {
  public readonly floorY: number;
  private readonly geo: THREE.SphereGeometry;
  private readonly bubbles: SoapBubble[] = [];
  private readonly hues = [0xd6f6ff, 0xffe4f5, 0xe2ffec, 0xf2e4ff, 0xfff8d6];
  private readonly tmpTarget = new THREE.Vector3();

  public activeCount = 0;

  constructor(scene: THREE.Object3D, floorY = MOSSY_METRICS.FLOOR_Y) {
    this.floorY = floorY;
    this.geo = new THREE.SphereGeometry(1, 20, 16);

    for (let i = 0; i < MAX_BUBBLES; i++) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: this.hues[i % this.hues.length] ?? 0xd6f6ff,
        emissive: this.hues[i % this.hues.length] ?? 0x8be9ff,
        emissiveIntensity: 0.22,
        roughness: 0.03,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        iridescence: 1.0,
        iridescenceIOR: 1.38,
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
        envMapIntensity: 1.5,
      });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.name = `Mossy_SoapBubble_${i}`;
      mesh.visible = false;
      mesh.renderOrder = 6;
      scene.add(mesh);

      this.bubbles.push({
        active: false,
        mesh,
        mat,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        radius: 0.14,
        wobblePhase: 0,
        wobbleAmp: 0.18,
        life: 0,
        maxLife: 4.5,
        popAt: 4.2,
      });
    }
  }

  /** Spawns a buoyant wave of iridescent bubbles in front of and around Mossy. */
  public emitWave(origin: THREE.Vector3, faceYaw: number, count = 14): void {
    const fwX = Math.sin(faceYaw);
    const fwZ = Math.cos(faceYaw);
    const rtX = Math.cos(faceYaw);
    const rtZ = -Math.sin(faceYaw);
    let spawned = 0;

    for (const b of this.bubbles) {
      if (b.active) continue;
      b.active = true;
      b.life = 0;
      b.maxLife = rand(3.0, 5.2);
      b.popAt = b.maxLife * rand(0.84, 0.96);
      b.radius = rand(0.085, 0.21);
      b.wobblePhase = rand(0, Math.PI * 2);
      b.wobbleAmp = rand(0.28, 0.62);

      const sideSign = Math.random() < 0.5 ? -1 : 1;
      const side = sideSign * rand(0.75, 1.55);
      const fwd = rand(-0.25, 0.95);
      b.pos.set(
        origin.x + rtX * side + fwX * fwd,
        Math.max(this.floorY + 0.55, origin.y + rand(-0.35, 0.32)),
        origin.z + rtZ * side + fwZ * fwd,
      );
      b.vel.set(
        rtX * rand(-0.95, 0.95) + fwX * rand(0.45, 1.35),
        rand(0.42, 1.12),
        rtZ * rand(-0.95, 0.95) + fwZ * rand(0.45, 1.35),
      );

      b.mesh.position.copy(b.pos);
      b.mesh.scale.setScalar(0.02);
      b.mat.opacity = 0.36;
      b.mesh.visible = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  /** Returns the world position of the nearest active bubble for live eye gaze tracking. */
  public getTrackTarget(origin: THREE.Vector3): THREE.Vector3 | null {
    let best: SoapBubble | null = null;
    let bestDistSq = Infinity;
    for (const b of this.bubbles) {
      if (!b.active || b.life > b.popAt) continue;
      const d = b.pos.distanceToSquared(origin);
      if (d < bestDistSq) {
        bestDistSq = d;
        best = b;
      }
    }
    return best ? this.tmpTarget.copy(best.pos) : null;
  }

  /** Advances drifting bubbles; returns count of bubbles that popped this frame (for audio). */
  public update(dt: number, time: number): number {
    if (this.activeCount === 0 && !this.bubbles.some((b) => b.active)) {
      return 0;
    }
    let live = 0;
    let popped = 0;

    for (const b of this.bubbles) {
      if (!b.active) continue;
      b.life += dt;
      if (b.life >= b.maxLife) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }

      const prevLife = b.life - dt;
      if (prevLife < b.popAt && b.life >= b.popAt) {
        popped++;
      }

      // Gentle buoyant float + organic sinusoidal drift
      b.vel.x *= Math.exp(-0.9 * dt);
      b.vel.z *= Math.exp(-0.9 * dt);
      b.vel.y = b.vel.y * Math.exp(-0.25 * dt) + 0.22 * dt;

      const wobbleX = Math.sin(time * 2.2 + b.wobblePhase) * b.wobbleAmp * dt;
      const wobbleZ = Math.cos(time * 1.9 + b.wobblePhase * 1.3) * b.wobbleAmp * dt;
      b.pos.x += b.vel.x * dt + wobbleX;
      b.pos.y += b.vel.y * dt;
      b.pos.z += b.vel.z * dt + wobbleZ;

      const grow = clamp(b.life / 0.22, 0.1, 1.0);
      const squash = Math.sin(time * 5.2 + b.wobblePhase) * 0.06;

      if (b.life >= b.popAt) {
        const pt = clamp((b.life - b.popAt) / Math.max(0.05, b.maxLife - b.popAt), 0, 1);
        const s = b.radius * (1 + pt * 0.42);
        b.mesh.scale.set(s, s, s);
        b.mat.opacity = 0.36 * (1 - pt);
      } else {
        b.mesh.scale.set(
          b.radius * grow * (1 + squash),
          b.radius * grow * (1 - squash),
          b.radius * grow * (1 + squash),
        );
        b.mat.opacity = 0.36 * grow;
      }
      b.mesh.position.copy(b.pos);
      live++;
    }

    this.activeCount = live;
    return popped;
  }

  public dispose(): void {
    this.geo.dispose();
    for (const b of this.bubbles) {
      b.mat.dispose();
    }
  }
}
