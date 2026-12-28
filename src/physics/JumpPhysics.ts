import { clamp } from '../core/math';

export type JumpPhase = 'idle' | 'anticipation' | 'rise' | 'apex' | 'fall' | 'recover';

export interface JumpStepInput {
  dt: number;
  posY: number;
  velY: number;
  carrying: boolean;
}

export interface JumpStepOutput {
  posY: number;
  velY: number;
  launched: boolean;
  landed: boolean;
  impactSpeed: number;
  flipCompleted: boolean;
  flipping: boolean;
  phase: JumpPhase;
  progress: number;
}

/**
 * Ballistic Jump & Landing Physics Solver modeled on Pixar/Illumination timing:
 *   1. Anticipation crouch (elastic spring coil before takeoff).
 *   2. Snappy upward launch + vertical stretch impulse.
 *   3. Asymmetric gravity: softer at apex for juicy hang-time, heavier on descent with subtle drag.
 *   4. Cushioned plush landing: zero fake rubber-ball bounce on normal jumps, deep knee-bend recovery.
 *   5. Analytical normalized flight progress so backflips always complete an exact 360° upright landing.
 */
export class JumpPhysics {
  public static readonly GRAVITY_RISE = 20.5;
  public static readonly GRAVITY_APEX = 14.5;
  public static readonly GRAVITY_FALL = 24.5;
  public static readonly APEX_VEL_BAND = 1.85;
  public static readonly AIR_DRAG_QUAD = 0.032;
  public static readonly BOUNCE_THRESHOLD = 9.8; // Only high user drag-drops micro-bounce

  public phase: JumpPhase = 'idle';
  public flipRequested = false;
  public flipActive = false;

  private pendingVy = 0;
  private phaseTimer = 0;
  private phaseDuration = 0.2;
  private flightElapsed = 0;
  private estFlightDuration = 0.85;
  private launchVy = 7.65;
  private externalPhase: JumpPhase | null = null;
  private externalTimer = 0;
  private externalDuration = 0.22;

  public get isAnticipating(): boolean {
    return this.phase === 'anticipation' || this.externalPhase === 'anticipation';
  }

  public get isFlipping(): boolean {
    return this.flipActive && this.phase !== 'idle' && this.phase !== 'anticipation' && this.phase !== 'recover';
  }

  public get activePhase(): JumpPhase {
    return this.externalPhase ?? this.phase;
  }

  public get phaseProgress(): number {
    if (this.externalPhase) {
      return clamp(this.externalTimer / Math.max(0.05, this.externalDuration), 0, 1);
    }
    if (this.phase === 'anticipation' || this.phase === 'recover') {
      return clamp(this.phaseTimer / Math.max(0.05, this.phaseDuration), 0, 1);
    }
    if (this.phase === 'rise' || this.phase === 'apex' || this.phase === 'fall') {
      return clamp(this.flightElapsed / Math.max(0.15, this.estFlightDuration), 0, 1);
    }
    return 0;
  }

  /** Initiates a coiled anticipation crouch followed by ballistic launch at `vy`. */
  public requestJump(vy: number, flip = false, currentPosY = 0): boolean {
    if (currentPosY > 0.08 || this.phase === 'anticipation') return false;
    this.pendingVy = vy;
    this.launchVy = vy;
    this.flipRequested = flip;
    this.flipActive = false;
    this.phase = 'anticipation';
    this.phaseTimer = 0;
    this.phaseDuration = flip ? 0.24 : 0.20;
    this.flightElapsed = 0;
    this.estFlightDuration = this.estimateFlightDuration(vy);
    return true;
  }

  /** Allows external host choreography (e.g. mossy-roamer.js) to mirror ballistic jump phases in-place. */
  public setExternalPhase(phase: JumpPhase | 'land', duration = 0.22, flip = false): void {
    if (phase === 'idle') {
      this.externalPhase = null;
      this.externalTimer = 0;
      this.flipActive = false;
      return;
    }
    this.externalPhase = phase === 'land' ? 'recover' : phase;
    this.externalTimer = 0;
    this.externalDuration = duration;
    if (flip && (phase === 'rise' || phase === 'apex' || phase === 'fall')) {
      this.flipActive = true;
    } else if (phase === 'land' || phase === 'anticipation') {
      this.flipActive = false;
    }
  }

  /** Estimates total air time under asymmetric gravity so backflips finish exactly at touchdown. */
  public estimateFlightDuration(vy0: number): number {
    let y = 0.02;
    let v = vy0;
    let t = 0;
    const h = 1 / 120;
    while (y >= 0 && t < 3.0) {
      const g = this.gravityForVel(v);
      v -= (g + Math.abs(v) * v * JumpPhysics.AIR_DRAG_QUAD) * h;
      y += v * h;
      t += h;
    }
    return Math.max(0.35, t);
  }

  /** Gravity curve: crisp takeoff, lighter float at apex, weighty snappy fall. */
  public gravityForVel(vy: number): number {
    const absV = Math.abs(vy);
    if (absV <= JumpPhysics.APEX_VEL_BAND) {
      const u = absV / JumpPhysics.APEX_VEL_BAND;
      const bandG = vy >= 0 ? JumpPhysics.GRAVITY_RISE : JumpPhysics.GRAVITY_FALL;
      return JumpPhysics.GRAVITY_APEX + (bandG - JumpPhysics.GRAVITY_APEX) * (u * u);
    }
    return vy > 0 ? JumpPhysics.GRAVITY_RISE : JumpPhysics.GRAVITY_FALL;
  }

  /** Smoothly eased 360° flip angle guaranteeing upright spot-and-land alignment. */
  public flipAngle(direction: 1 | -1): number {
    if (!this.flipActive) return 0;
    const rawP = this.externalPhase
      ? this.externalPhase === 'rise'
        ? 0.28 * this.phaseProgress
        : this.externalPhase === 'apex'
          ? 0.28 + 0.44 * this.phaseProgress
          : this.externalPhase === 'fall'
            ? 0.72 + 0.28 * this.phaseProgress
            : 1
      : this.flightElapsed / Math.max(0.25, this.estFlightDuration);
    const p = clamp(rawP, 0, 1);
    // Slightly slow takeoff/land (clear silhouette) + fast mid-air tucked whip spin
    const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    return eased * Math.PI * 2 * direction;
  }

  /** Steps anticipation, asymmetric ballistic flight, landing detection, and recovery timer. */
  public step(input: JumpStepInput): JumpStepOutput {
    const dt = Math.min(Math.max(input.dt, 0), 0.05);
    let posY = input.posY;
    let velY = input.velY;
    let launched = false;
    let landed = false;
    let impactSpeed = 0;
    let flipCompleted = false;

    if (this.externalPhase) {
      this.externalTimer += dt;
      if (this.externalPhase === 'recover' && this.externalTimer >= this.externalDuration) {
        this.externalPhase = null;
        this.flipActive = false;
      }
    }

    if (input.carrying) {
      this.phase = 'idle';
      this.flipActive = false;
      this.flipRequested = false;
      this.flightElapsed = 0;
      return {
        posY,
        velY,
        launched: false,
        landed: false,
        impactSpeed: 0,
        flipCompleted: false,
        flipping: false,
        phase: this.activePhase,
        progress: this.phaseProgress,
      };
    }

    if (this.phase === 'anticipation') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= this.phaseDuration) {
        velY = this.pendingVy;
        posY = Math.max(posY, 0.03);
        launched = true;
        this.flightElapsed = 0;
        this.estFlightDuration = this.estimateFlightDuration(this.pendingVy);
        this.flipActive = this.flipRequested;
        this.flipRequested = false;
        this.phase = 'rise';
      }
    } else if (this.phase === 'recover') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= this.phaseDuration) {
        this.phase = 'idle';
        this.phaseTimer = 0;
      }
    }

    // Apply asymmetric ballistic gravity whenever airborne or moving vertically
    if (posY > 0 || velY > 0) {
      const g = this.gravityForVel(velY);
      const drag = Math.abs(velY) * velY * JumpPhysics.AIR_DRAG_QUAD;
      velY -= (g + drag) * dt;
      posY += velY * dt;
      this.flightElapsed += dt;

      if (this.phase !== 'anticipation') {
        if (velY > JumpPhysics.APEX_VEL_BAND * 0.85) this.phase = 'rise';
        else if (velY < -JumpPhysics.APEX_VEL_BAND * 0.85) this.phase = 'fall';
        else this.phase = 'apex';
      }

      if (posY <= 0) {
        posY = 0;
        impactSpeed = Math.max(0, -velY);
        landed = true;
        if (this.flipActive) {
          flipCompleted = true;
          this.flipActive = false;
        }
        if (impactSpeed > JumpPhysics.BOUNCE_THRESHOLD) {
          // Only extreme drag-drops get a small cushioned micro-hop
          velY = impactSpeed * 0.16;
          this.phase = 'rise';
          this.flightElapsed = 0;
          this.estFlightDuration = this.estimateFlightDuration(velY);
        } else {
          velY = 0;
          this.phase = impactSpeed > 1.2 ? 'recover' : 'idle';
          this.phaseTimer = 0;
          this.phaseDuration = clamp(0.24 + impactSpeed * 0.022, 0.24, 0.44);
        }
        this.launchVy = 7.65;
      }
    } else {
      posY = 0;
      velY = 0;
      if (this.phase !== 'anticipation' && this.phase !== 'recover') {
        this.phase = 'idle';
      }
    }

    return {
      posY,
      velY,
      launched,
      landed,
      impactSpeed,
      flipCompleted,
      flipping: this.isFlipping,
      phase: this.activePhase,
      progress: this.phaseProgress,
    };
  }

  public get lastLaunchVy(): number {
    return this.launchVy;
  }

  public reset(): void {
    this.phase = 'idle';
    this.flipRequested = false;
    this.flipActive = false;
    this.externalPhase = null;
    this.phaseTimer = 0;
    this.flightElapsed = 0;
  }
}
