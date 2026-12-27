import * as THREE from 'three';
import { clamp, damp } from '../core/math';

export class CameraRig {
  public yaw = 0;
  public pitch = 0.08;
  public zoom = 1.0;
  public spin = false;

  private targetYaw = 0;
  private targetPitch = 0.08;
  private targetZoom = 1.0;
  private baseDist = 8.4;
  private lookY = -0.14;
  private breathT = 0;
  public walkLimitX = 1.8;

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
    this.targetYaw -= dx * 0.0075;
    this.targetPitch = clamp(this.targetPitch + dy * 0.0055, -0.12, 0.85);
  }

  public setInitialZoom(zoom: number): void {
    const z = clamp(zoom, 0.62, 2.65);
    this.zoom = z;
    this.targetZoom = z;
  }

  public adjustZoom(factor: number): void {
    this.targetZoom = clamp(this.targetZoom * factor, 0.62, 2.65);
  }

  public focusPreset(preset: 'full' | 'face' | 'reset', faceYaw = 0): void {
    this.spin = false;
    if (preset === 'face') {
      this.targetYaw = faceYaw;
      this.targetPitch = 0.05;
      this.targetZoom = 0.62;
      this.lookY = 0.18;
    } else {
      this.targetYaw = 0;
      this.targetPitch = 0.08;
      this.targetZoom = 1.0;
      this.lookY = -0.18;
    }
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, reducedMotion: boolean): void {
    this.breathT += dt;
    if (this.spin) {
      this.targetYaw += dt * 0.85;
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
