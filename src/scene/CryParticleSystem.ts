import * as THREE from 'three';
import { clamp, rand } from '../core/math';
import { MOSSY_METRICS } from '../physics/CollisionWorld';

interface TearDroplet {
  active: boolean;
  isSplash: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  life: number;
  maxLife: number;
  bounced: boolean;
}

interface RippleRing {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxRadius: number;
}

interface TearSpark {
  active: boolean;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseScale: number;
  life: number;
  maxLife: number;
}

const MAX_DROPLETS = 72;
const MAX_RIPPLES = 22;
const MAX_SPARKS = 20;
const GRAVITY = 10.8;
const UP_AXIS = new THREE.Vector3(0, 1, 0);

/** Sculpted glossy teardrop profile (rounded bulb bottom, pinched raindrop tip at +Y). */
function createTeardropGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.036, 12, 10);
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Elongate top hemisphere into a crisp falling teardrop taper
    const ny = y / 0.036;
    if (ny > 0) {
      const pinch = Math.pow(1 - ny * 0.86, 1.35);
      pos.setXYZ(i, x * pinch, y * 1.85, z * pinch);
    } else {
      pos.setXYZ(i, x * 1.05, y * 0.96, z * 1.05);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function createSparkTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const cx = S / 2;
  const g = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx);
  g.addColorStop(0.0, 'rgba(235, 253, 255, 1.0)');
  g.addColorStop(0.28, 'rgba(130, 236, 255, 0.78)');
  g.addColorStop(0.65, 'rgba(90, 210, 250, 0.20)');
  g.addColorStop(1.0, 'rgba(90, 210, 250, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Reusable, zero-allocation 3D cry particle system:
 *  - Glossy instanced teardrops arcing off both lower eye corners with velocity stretch
 *  - Secondary floor splash micro-droplets on impact
 *  - Expanding translucent aqua floor ripple rings
 *  - Soft glistening eye-corner sob mist / sparkle sprites
 * Automatically idles at zero draw calls when no particles are active.
 */
export class CryParticleSystem {
  public readonly floorY: number;
  private readonly dropGeo: THREE.BufferGeometry;
  private readonly dropMat: THREE.MeshPhysicalMaterial;
  private readonly dropMesh: THREE.InstancedMesh;
  private readonly droplets: TearDroplet[] = [];

  private readonly rippleGeo: THREE.RingGeometry;
  private readonly ripples: RippleRing[] = [];
  public readonly floorOverlays: THREE.Object3D[] = [];

  private readonly sparkTex: THREE.CanvasTexture | null;
  private readonly sparks: TearSpark[] = [];

  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyVelDir = new THREE.Vector3();
  private readonly dummyScale = new THREE.Vector3();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyMat = new THREE.Matrix4();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();

  private emitAccum = 0;
  private burstCooldown = 0;
  private prevCry = 0;

  public activeDropletCount = 0;
  public activeRippleCount = 0;
  public activeSparkCount = 0;

  constructor(scene: THREE.Object3D, floorY = MOSSY_METRICS.FLOOR_Y) {
    this.floorY = floorY;

    // 1. Instanced glossy aqua teardrops (primary arcing tears + floor splash micro-drops)
    this.dropGeo = createTeardropGeometry();
    this.dropMat = new THREE.MeshPhysicalMaterial({
      color: 0x9ef0ff,
      emissive: 0x165e73,
      emissiveIntensity: 0.24,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.88,
      ior: 1.33,
      envMapIntensity: 1.35,
      depthWrite: false,
    });
    this.dropMesh = new THREE.InstancedMesh(this.dropGeo, this.dropMat, MAX_DROPLETS);
    this.dropMesh.name = 'Mossy_CryDroplets';
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dropMesh.frustumCulled = false;
    this.dropMesh.renderOrder = 6;
    this.dropMesh.count = 0;
    this.dropMesh.visible = false;
    scene.add(this.dropMesh);

    for (let i = 0; i < MAX_DROPLETS; i++) {
      this.droplets.push({
        active: false,
        isSplash: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
        life: 0,
        maxLife: 1,
        bounced: false,
      });
    }

    // 2. Pooled floor splash ripple rings (true per-ring alpha fade, hidden when inactive)
    this.rippleGeo = new THREE.RingGeometry(0.68, 1.0, 28);
    this.rippleGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xc2f6ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.rippleGeo, mat);
      mesh.name = `Mossy_CryRipple_${i}`;
      mesh.visible = false;
      mesh.renderOrder = 5;
      scene.add(mesh);
      this.floorOverlays.push(mesh);
      this.ripples.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 0.55,
        maxRadius: 0.24,
      });
    }

    // 3. Soft radial cyan mist / shimmer sprites bursting off lower eye corners
    this.sparkTex = createSparkTexture();
    for (let i = 0; i < MAX_SPARKS; i++) {
      const matParams: THREE.SpriteMaterialParameters = {
        color: 0xd8faff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      };
      if (this.sparkTex) matParams.map = this.sparkTex;
      const mat = new THREE.SpriteMaterial(matParams);
      const sprite = new THREE.Sprite(mat);
      sprite.name = `Mossy_CrySpark_${i}`;
      sprite.visible = false;
      sprite.renderOrder = 7;
      scene.add(sprite);
      this.sparks.push({
        active: false,
        sprite,
        mat,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        baseScale: 0.22,
        life: 0,
        maxLife: 0.5,
      });
    }
  }

  private spawnDroplet(
    origin: THREE.Vector3,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
    maxLife: number,
    isSplash: boolean,
  ): void {
    for (const d of this.droplets) {
      if (d.active) continue;
      d.active = true;
      d.isSplash = isSplash;
      d.pos.copy(origin);
      d.vel.set(vx, vy, vz);
      d.scale = scale;
      d.life = 0;
      d.maxLife = maxLife;
      d.bounced = false;
      return;
    }
  }

  private spawnRipple(x: number, z: number, maxRadius: number): void {
    for (const r of this.ripples) {
      if (r.active) continue;
      r.active = true;
      r.life = 0;
      r.maxLife = rand(0.42, 0.68);
      r.maxRadius = maxRadius;
      r.mesh.position.set(x, this.floorY + 0.012, z);
      r.mesh.scale.setScalar(0.03);
      r.mat.opacity = 0.68;
      r.mesh.visible = true;
      return;
    }
  }

  private spawnSpark(origin: THREE.Vector3, vx: number, vy: number, vz: number, baseScale: number): void {
    for (const s of this.sparks) {
      if (s.active) continue;
      s.active = true;
      s.pos.copy(origin);
      s.vel.set(vx, vy, vz);
      s.baseScale = baseScale;
      s.life = 0;
      s.maxLife = rand(0.32, 0.54);
      s.sprite.position.copy(origin);
      s.sprite.scale.setScalar(baseScale * 0.4);
      s.mat.opacity = 0.72;
      s.sprite.visible = true;
      return;
    }
  }

  /** Emits an expressive bilateral tear burst from both eye corners in facing-local directions. */
  public emitBurst(
    leftEyeWorld: THREE.Vector3,
    rightEyeWorld: THREE.Vector3,
    faceYaw: number,
    perEyeDrops = 5,
    intensity = 1.0,
  ): void {
    this.tmpFwd.set(Math.sin(faceYaw), 0, Math.cos(faceYaw));
    this.tmpRight.set(Math.cos(faceYaw), 0, -Math.sin(faceYaw));

    for (const side of [-1, 1] as const) {
      const anchor = side < 0 ? leftEyeWorld : rightEyeWorld;
      for (let i = 0; i < perEyeDrops; i++) {
        this.tmpOrigin
          .copy(anchor)
          .addScaledVector(this.tmpRight, side * rand(0.14, 0.24))
          .addScaledVector(this.tmpFwd, rand(0.24, 0.34));
        this.tmpOrigin.y += rand(-0.20, -0.06);

        const lat = side * rand(1.05, 2.35) * intensity;
        const fwd = rand(0.55, 1.45) * intensity;
        const up = rand(0.65, 1.95) * intensity;
        this.spawnDroplet(
          this.tmpOrigin,
          this.tmpRight.x * lat + this.tmpFwd.x * fwd,
          up,
          this.tmpRight.z * lat + this.tmpFwd.z * fwd,
          rand(0.72, 1.38) * (0.85 + 0.25 * intensity),
          rand(0.85, 1.45),
          false,
        );
      }

      // Soft translucent glistening sob mist puff right at the outer lower eyelid
      this.tmpOrigin
        .copy(anchor)
        .addScaledVector(this.tmpRight, side * 0.22)
        .addScaledVector(this.tmpFwd, 0.30);
      this.tmpOrigin.y -= 0.14;
      const sLat = side * rand(0.45, 0.95);
      const sFwd = rand(0.25, 0.65);
      this.spawnSpark(
        this.tmpOrigin,
        this.tmpRight.x * sLat + this.tmpFwd.x * sFwd,
        rand(0.25, 0.72),
        this.tmpRight.z * sLat + this.tmpFwd.z * sFwd,
        rand(0.20, 0.34),
      );
    }
  }

  /**
   * Advances emission, gravity arcs, floor bounce splashes, ripple expansion, and mist puffs.
   * Safe to call every frame; exits immediately at zero cost when idle and empty.
   */
  public update(
    dt: number,
    cryAmount: number,
    time: number,
    leftEyeWorld: THREE.Vector3,
    rightEyeWorld: THREE.Vector3,
    faceYaw: number,
  ): void {
    const cry = clamp(cryAmount, 0, 1);

    // Emit initial expressive burst right when Mossy starts tearing up
    if (cry > 0.22 && this.prevCry <= 0.22) {
      this.emitBurst(leftEyeWorld, rightEyeWorld, faceYaw, 5, 1.0);
      this.burstCooldown = 0.42;
    }
    this.prevCry = cry;

    // Ongoing sob bursts + steady arcing tear stream while crying
    if (cry > 0.12) {
      this.burstCooldown -= dt;
      const sobWave = 0.5 + 0.5 * Math.sin(time * 14.0);
      this.emitAccum += dt * (8.5 + sobWave * 7.5) * cry;
      while (this.emitAccum >= 1) {
        this.emitAccum -= 1;
        this.tmpFwd.set(Math.sin(faceYaw), 0, Math.cos(faceYaw));
        this.tmpRight.set(Math.cos(faceYaw), 0, -Math.sin(faceYaw));
        const side: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
        const anchor = side < 0 ? leftEyeWorld : rightEyeWorld;
        this.tmpOrigin
          .copy(anchor)
          .addScaledVector(this.tmpRight, side * rand(0.15, 0.25))
          .addScaledVector(this.tmpFwd, rand(0.24, 0.34));
        this.tmpOrigin.y += rand(-0.22, -0.08);
        const lat = side * rand(0.95, 2.25);
        const fwd = rand(0.45, 1.35);
        const up = rand(0.40, 1.65);
        this.spawnDroplet(
          this.tmpOrigin,
          this.tmpRight.x * lat + this.tmpFwd.x * fwd,
          up,
          this.tmpRight.z * lat + this.tmpFwd.z * fwd,
          rand(0.68, 1.25),
          rand(0.85, 1.40),
          false,
        );
      }

      if (this.burstCooldown <= 0) {
        this.burstCooldown = rand(0.42, 0.68);
        this.emitBurst(leftEyeWorld, rightEyeWorld, faceYaw, 2, 0.85 + 0.25 * cry);
      }
    } else {
      this.emitAccum = 0;
    }

    // Fast idle exit
    if (
      cry <= 0.12 &&
      this.activeDropletCount === 0 &&
      this.activeRippleCount === 0 &&
      this.activeSparkCount === 0
    ) {
      return;
    }

    // 1. Step instanced teardrops & build GPU matrix buffer
    let liveDrops = 0;
    const floorImpactY = this.floorY + 0.024;
    for (const d of this.droplets) {
      if (!d.active) continue;
      d.life += dt;
      if (d.life >= d.maxLife) {
        d.active = false;
        continue;
      }

      d.vel.y -= GRAVITY * dt;
      const drag = Math.exp(-(d.isSplash ? 1.8 : 0.45) * dt);
      d.vel.x *= drag;
      d.vel.z *= drag;
      d.pos.addScaledVector(d.vel, dt);

      if (d.pos.y <= floorImpactY) {
        d.pos.y = floorImpactY;
        if (!d.isSplash && !d.bounced) {
          d.bounced = true;
          this.spawnRipple(d.pos.x, d.pos.z, rand(0.18, 0.32) * d.scale);
          // Spawn 2 tiny splash droplets popping back upward off the studio floor
          for (let s = 0; s < 2; s++) {
            const ang = rand(0, Math.PI * 2);
            const spd = rand(0.45, 1.15);
            this.spawnDroplet(
              d.pos,
              Math.cos(ang) * spd,
              rand(0.95, 1.95),
              Math.sin(ang) * spd,
              d.scale * rand(0.32, 0.50),
              rand(0.24, 0.42),
              true,
            );
          }
        }
        d.active = false;
        continue;
      }

      const lifeT = d.life / d.maxLife;
      const fadeScale = lifeT > 0.72 ? Math.max(0.01, 1 - (lifeT - 0.72) / 0.28) : Math.min(1, d.life * 10);
      const speed = d.vel.length();
      if (speed > 0.05) {
        // Point pinched teardrop tail (-vel direction => +Y axis) behind travel vector
        this.dummyVelDir.copy(d.vel).multiplyScalar(-1 / speed);
        this.dummyQuat.setFromUnitVectors(UP_AXIS, this.dummyVelDir);
      } else {
        this.dummyQuat.identity();
      }
      const stretch = clamp(1 + speed * 0.14, 1.0, 1.85);
      const r = d.scale * fadeScale;
      this.dummyPos.copy(d.pos);
      this.dummyScale.set(r * 0.92, r * stretch, r * 0.92);
      this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
      this.dropMesh.setMatrixAt(liveDrops++, this.dummyMat);
    }
    this.activeDropletCount = liveDrops;
    this.dropMesh.count = liveDrops;
    this.dropMesh.visible = liveDrops > 0;
    if (liveDrops > 0) {
      this.dropMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Step expanding floor splash ripple rings
    let liveRipples = 0;
    for (const r of this.ripples) {
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.life / r.maxLife;
      const easeOut = 1 - Math.pow(1 - t, 2.2);
      r.mesh.scale.setScalar(0.04 + r.maxRadius * easeOut);
      r.mat.opacity = 0.68 * Math.pow(1 - t, 1.5);
      liveRipples++;
    }
    this.activeRippleCount = liveRipples;

    // 3. Step soft translucent glistening eye-corner mist puffs
    let liveSparks = 0;
    for (const s of this.sparks) {
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        s.sprite.visible = false;
        continue;
      }
      s.vel.multiplyScalar(Math.exp(-3.4 * dt));
      s.vel.y -= 1.2 * dt;
      s.pos.addScaledVector(s.vel, dt);
      s.sprite.position.copy(s.pos);
      const t = s.life / s.maxLife;
      s.sprite.scale.setScalar(s.baseScale * (0.45 + 0.95 * t));
      s.mat.opacity = Math.sin(t * Math.PI) * 0.68;
      liveSparks++;
    }
    this.activeSparkCount = liveSparks;
  }

  public dispose(): void {
    this.dropGeo.dispose();
    this.dropMat.dispose();
    this.rippleGeo.dispose();
    for (const r of this.ripples) {
      r.mat.dispose();
    }
    this.sparkTex?.dispose();
    for (const s of this.sparks) {
      s.mat.dispose();
    }
  }
}
