import * as THREE from 'three';
import { clamp, rand } from '../core/math';
import { MOSSY_METRICS } from '../physics/CollisionWorld';

interface ConfettiPiece {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  phase: number;
  scale: number;
  life: number;
  maxLife: number;
  settled: boolean;
}

const MAX_CONFETTI = 140;
const GRAVITY = 5.4;
const PALETTE = [0x8be026, 0x35b8e8, 0xff5ca8, 0xfbbf24, 0xa78bfa, 0xfb7185, 0x34d399];

/**
 * Reusable GPU-instanced 3D confetti celebration system with flutter drag,
 * per-piece vibrant colors, tumbling spin, floor settling, and zero idle draw calls.
 */
export class ConfettiParticleSystem {
  public readonly floorY: number;
  private readonly geo: THREE.PlaneGeometry;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly mesh: THREE.InstancedMesh;
  private readonly pieces: ConfettiPiece[] = [];

  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyScale = new THREE.Vector3();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyMat = new THREE.Matrix4();

  public activeCount = 0;

  constructor(scene: THREE.Object3D, floorY = MOSSY_METRICS.FLOOR_Y) {
    this.floorY = floorY;
    this.geo = new THREE.PlaneGeometry(0.095, 0.052);
    // Use white base color so instanceColor renders vividly without darkening
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.14,
      side: THREE.DoubleSide,
      envMapIntensity: 0.65,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, MAX_CONFETTI);
    this.mesh.name = 'Mossy_Confetti';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;

    const c = new THREE.Color();
    for (let i = 0; i < MAX_CONFETTI; i++) {
      c.setHex(PALETTE[i % PALETTE.length] ?? 0x8be026);
      this.mesh.setColorAt(i, c);
      this.pieces.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        spin: new THREE.Vector3(),
        phase: 0,
        scale: 1,
        life: 0,
        maxLife: 3.6,
        settled: false,
      });
    }
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
    scene.add(this.mesh);
  }

  /** Fires a celebratory fountain burst of tumbling confetti around Mossy. */
  public emitBurst(origin: THREE.Vector3, count = 88, power = 1.0): void {
    let spawned = 0;
    for (const p of this.pieces) {
      if (p.active) continue;
      p.active = true;
      p.settled = false;
      p.life = 0;
      p.maxLife = rand(2.6, 4.4);
      p.scale = rand(0.75, 1.28);
      p.phase = rand(0, Math.PI * 2);

      const angle = rand(0, Math.PI * 2);
      const radial = rand(0.6, 3.35) * power;
      p.pos.set(
        origin.x + Math.cos(angle) * rand(0.05, 0.35),
        origin.y + rand(0.35, 0.95),
        origin.z + Math.sin(angle) * rand(0.05, 0.35),
      );
      p.vel.set(
        Math.cos(angle) * radial,
        rand(2.8, 6.2) * power,
        Math.sin(angle) * radial,
      );
      p.rot.set(rand(0, 6.28), rand(0, 6.28), rand(0, 6.28));
      p.spin.set(rand(-10, 10), rand(-10, 10), rand(-10, 10));
      spawned++;
      if (spawned >= count) break;
    }
  }

  /** Advances confetti physics, air flutter, floor rest, and scale fade. */
  public update(dt: number, time: number): void {
    if (this.activeCount === 0 && !this.pieces.some((p) => p.active)) {
      return;
    }

    let live = 0;
    const floorRestY = this.floorY + 0.015;
    for (const p of this.pieces) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }

      if (!p.settled) {
        p.vel.y -= GRAVITY * dt;
        // Paper-like terminal velocity & sinusoidal flutter drift
        p.vel.y = Math.max(p.vel.y, -1.65);
        const drag = Math.exp(-1.55 * dt);
        p.vel.x *= drag;
        p.vel.z *= drag;
        p.pos.x += (p.vel.x + Math.sin(time * 4.8 + p.phase) * 0.65) * dt;
        p.pos.z += (p.vel.z + Math.cos(time * 3.9 + p.phase * 1.2) * 0.65) * dt;
        p.pos.y += p.vel.y * dt;

        p.rot.x += p.spin.x * dt;
        p.rot.y += p.spin.y * dt;
        p.rot.z += p.spin.z * dt;

        if (p.pos.y <= floorRestY) {
          p.pos.y = floorRestY;
          p.settled = true;
          p.vel.set(0, 0, 0);
          p.rot.x = -Math.PI / 2;
          p.rot.y = 0;
        }
      }

      const lifeT = p.life / p.maxLife;
      const fade = lifeT > 0.72 ? clamp(1 - (lifeT - 0.72) / 0.28, 0.01, 1) : 1;
      this.dummyPos.copy(p.pos);
      this.dummyQuat.setFromEuler(p.rot);
      this.dummyScale.setScalar(p.scale * fade);
      this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
      this.mesh.setMatrixAt(live++, this.dummyMat);
    }

    this.activeCount = live;
    this.mesh.count = live;
    this.mesh.visible = live > 0;
    if (live > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
