import * as THREE from 'three';
import { clamp, damp } from '../core/math';

export class CameraRig {
  public yaw = 0;
  public pitch = 0.08;
  public zoom = 1.0;
  public spin = false;

  private readonly defaultPitch = 0.08;
  private readonly autoResetDelay = 3.8; // Returns smoothly to front after 3.8s of idle camera
  private targetYaw = 0;
  private targetPitch = 0.08;
  private targetZoom = 1.0;
  private autoResetTimer = 0;
  private returningToFront = false;
  private baseDist = 8.4;
  private lookY = -0.14;
  private breathT = 0;
  public walkLimitX = 1.8;

  public get isReturningToFront(): boolean {
    return this.returningToFront;
  }

  public get resetTimerRemaining(): number {
    return this.autoResetTimer;
  }

  public resize(width: number, height: number, camera: THREE.PerspectiveCamera): void {
    if (!width || !height) return;
    const aspect = width / height;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    this.baseDist = Math.max(9.5, 7.6 / Math.max(0.55, aspect));
    this.walkLimitX = clamp(Math.tan((14 * Math.PI) / 180) * this.baseDist * aspect - 1.35, 0.5, 2.4);
  }

  public orbit(dx: number, dy: number): void {
    this.spin = false;
    this.returningToFront = false;
    this.autoResetTimer = this.autoResetDelay;
    this.targetYaw -= dx * 0.0075;
    this.targetPitch = clamp(this.targetPitch + dy * 0.0055, -0.12, 0.85);
  }

  public setInitialZoom(zoom: number): void {
    const z = clamp(zoom, 0.62, 4.4);
    this.zoom = z;
    this.targetZoom = z;
  }

  public adjustZoom(factor: number): void {
    this.targetZoom = clamp(this.targetZoom * factor, 0.62, 4.4);
  }

  public focusPreset(preset: 'full' | 'face' | 'reset', faceYaw = 0): void {
    this.spin = false;
    this.returningToFront = false;
    this.autoResetTimer = 0;
    if (preset === 'face') {
      this.targetYaw = faceYaw;
      this.targetPitch = 0.05;
      this.targetZoom = 0.62;
      this.lookY = 0.18;
      this.autoResetTimer = this.autoResetDelay;
    } else {
      this.targetYaw = 0;
      this.targetPitch = this.defaultPitch;
      this.targetZoom = 1.0;
      this.lookY = -0.18;
    }
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, reducedMotion: boolean, isOrbiting = false): void {
    this.breathT += dt;
    if (this.spin) {
      this.autoResetTimer = 0;
      this.returningToFront = false;
      this.targetYaw += dt * 0.85;
    } else if (!isOrbiting) {
      if (this.autoResetTimer > 0) {
        this.autoResetTimer = Math.max(0, this.autoResetTimer - dt);
        if (this.autoResetTimer === 0) {
          const wrappedYaw = Math.atan2(Math.sin(this.targetYaw), Math.cos(this.targetYaw));
          if (Math.abs(wrappedYaw) > 0.015 || Math.abs(this.targetPitch - this.defaultPitch) > 0.015) {
            // Normalize both angles onto the shortest path back to front (0, defaultPitch)
            this.yaw -= this.targetYaw - wrappedYaw;
            this.targetYaw = wrappedYaw;
            this.returningToFront = true;
          }
        }
      }
      if (this.returningToFront) {
        this.targetYaw = damp(this.targetYaw, 0, 4.4, dt);
        this.targetPitch = damp(this.targetPitch, this.defaultPitch, 4.4, dt);
        if (Math.abs(this.targetYaw) < 0.002 && Math.abs(this.targetPitch - this.defaultPitch) < 0.002) {
          this.targetYaw = 0;
          this.targetPitch = this.defaultPitch;
          this.returningToFront = false;
        }
      }
    }
    this.yaw = damp(this.yaw, this.targetYaw, 12, dt);
    this.pitch = damp(this.pitch, this.targetPitch, 12, dt);
    this.zoom = damp(this.zoom, this.targetZoom, 10, dt);

    const d = this.baseDist * this.zoom;
    const swayX = reducedMotion ? 0 : Math.sin(this.breathT * 0.45) * 0.06;
    const swayY = reducedMotion ? 0 : Math.cos(this.breathT * 0.37) * 0.04;
    const targetLookY = this.targetZoom < 0.78 ? 0.16 : -0.14;
    this.lookY = damp(this.lookY, targetLookY, 8, dt);

    camera.position.set(
      Math.sin(this.yaw) * Math.cos(this.pitch) * d + swayX,
      this.lookY + Math.sin(this.pitch) * d + swayY,
      Math.cos(this.yaw) * Math.cos(this.pitch) * d,
    );
    camera.lookAt(0, this.lookY, 0);
  }
}
