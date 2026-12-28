import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld, MOSSY_METRICS } from '../src/physics/CollisionWorld';
import { SoftBodySim } from '../src/physics/SoftBody';
import { JumpPhysics } from '../src/physics/JumpPhysics';
import { ClothPatch, resolveCrossClothCollisions } from '../src/physics/ClothSim';
import { SantaCapCloth } from '../src/physics/SantaCapCloth';
import { solveTwoBoneIK } from '../src/physics/TwoBoneIK';
import { ToyPhysics } from '../src/physics/ToyPhysics';
import { CryParticleSystem } from '../src/scene/CryParticleSystem';
import { BubbleParticleSystem } from '../src/scene/BubbleParticleSystem';
import { ConfettiParticleSystem } from '../src/scene/ConfettiParticleSystem';
import { parseEmbedConfig } from '../src/core/embedConfig';
import { CameraRig } from '../src/scene/CameraRig';
import { PersonalityAI, computeMoodLabel } from '../src/animation/PersonalityAI';
import {
  BehaviorBrain,
  PokeEscalationTracker,
  countDistinctTrainedBehaviors,
} from '../src/animation/BehaviorBrain';
import { AnimationStateMachine } from '../src/animation/AnimationStateMachine';
import { applyOfflineDecay, defaultNeeds } from '../src/core/storage';
import { createSeededRandom } from '../src/core/math';

describe('CollisionWorld', () => {
  const cw = new CollisionWorld();

  it('pushes hands trying to enter stomach strictly outside the torso', () => {
    const insideBelly = { x: 0.0, y: -0.35, z: 0.2 };
    const shoulder = { x: 0.92, y: -0.1, z: 0.08 };
    const resolved = cw.resolveHandTargetLocal(insideBelly, shoulder, 0.16, 1.5);
    const check = cw.resolveTorsoLocal(resolved, 0.14);
    expect(check.collided).toBe(false);
    expect(Math.hypot(resolved.x, resolved.z)).toBeGreaterThan(0.8);
  });

  it('keeps points above the floor plane', () => {
    const rig = new THREE.Matrix4();
    const inv = new THREE.Matrix4();
    const res = cw.resolveWorldParticle(
      { x: 0.3, y: MOSSY_METRICS.FLOOR_Y - 0.8, z: 0.4 },
      inv,
      rig,
      0.04,
    );
    expect(res.collided).toBe(true);
    expect(res.position.y).toBeGreaterThanOrEqual(MOSSY_METRICS.FLOOR_Y + 0.02);
  });
});

describe('SoftBodySim', () => {
  it('compresses on local impulse and recovers softly to zero', () => {
    const sb = new SoftBodySim();
    sb.addLocalImpulse({ x: 0, y: -0.25, z: 0.95 }, { x: 0, y: 0, z: -1 }, 0.25, 0.5);
    sb.step(0.05, true);
    const peak = Math.abs(sb.evaluateOffsetLocal({ x: 0, y: -0.25, z: 0.95 }).z);
    expect(peak).toBeGreaterThan(0.01);

    for (let i = 0; i < 120; i++) sb.step(0.033, true);
    const settled = Math.abs(sb.evaluateOffsetLocal({ x: 0, y: -0.25, z: 0.95 }).z);
    expect(settled).toBeLessThan(0.005);
  });
});

describe('CryParticleSystem', () => {
  it('emits droplets on cry onset, spawns floor ripples on impact, and settles idle', () => {
    const scene = new THREE.Scene();
    const cry = new CryParticleSystem(scene, MOSSY_METRICS.FLOOR_Y);
    const eyeL = new THREE.Vector3(-0.28, 0.34, 0.68);
    const eyeR = new THREE.Vector3(0.28, 0.34, 0.68);

    // Idle produces zero active particles
    cry.update(0.016, 0, 0, eyeL, eyeR, 0);
    expect(cry.activeDropletCount).toBe(0);
    expect(cry.activeRippleCount).toBe(0);
    expect(cry.activeSparkCount).toBe(0);

    // Onset of crying triggers bilateral burst + mist sparks
    cry.update(0.016, 1.0, 0.1, eyeL, eyeR, 0);
    expect(cry.activeDropletCount).toBeGreaterThanOrEqual(8);
    expect(cry.activeSparkCount).toBeGreaterThanOrEqual(2);

    // Simulate gravity arc until droplets strike floor and spawn splash ripples
    let sawRipple = false;
    for (let i = 0; i < 65; i++) {
      cry.update(0.02, 0, 0.12 + i * 0.02, eyeL, eyeR, 0);
      if (cry.activeRippleCount > 0) sawRipple = true;
    }
    expect(sawRipple).toBe(true);

    // Advance well past max particle lifetimes and verify clean idle shutdown
    for (let i = 0; i < 80; i++) {
      cry.update(0.033, 0, 2.0 + i * 0.033, eyeL, eyeR, 0);
    }
    expect(cry.activeDropletCount).toBe(0);
    expect(cry.activeRippleCount).toBe(0);
    expect(cry.activeSparkCount).toBe(0);
    cry.dispose();
  });
});

describe('BubbleParticleSystem & ConfettiParticleSystem', () => {
  it('drifts soap bubbles upward, emits pop events, and settles confetti cleanly', () => {
    const scene = new THREE.Scene();
    const bubbles = new BubbleParticleSystem(scene, MOSSY_METRICS.FLOOR_Y);
    const confetti = new ConfettiParticleSystem(scene, MOSSY_METRICS.FLOOR_Y);
    const origin = new THREE.Vector3(0, 0, 0);

    bubbles.emitWave(origin, 0, 12);
    let totalPopped = 0;
    for (let i = 0; i < 200; i++) {
      totalPopped += bubbles.update(0.03, i * 0.03);
    }
    expect(totalPopped).toBe(12);
    expect(bubbles.activeCount).toBe(0);

    confetti.emitBurst(origin, 60, 1.0);
    confetti.update(0.016, 0.016);
    expect(confetti.activeCount).toBe(60);
    for (let i = 0; i < 160; i++) {
      confetti.update(0.033, i * 0.033);
    }
    expect(confetti.activeCount).toBe(0);

    bubbles.dispose();
    confetti.dispose();
  });
});

describe('parseEmbedConfig', () => {
  it('parses transparent #widget mode and URL customization options safely', () => {
    const cfg = parseEmbedConfig(
      '?color=sky&skin=Cream&outfit=hoodie&quality=eco&density=0.6&theme=dark&auto=0&spin=1&zoom=1.35&greet=Hello!',
      '#widget',
    );
    expect(cfg).toEqual({
      isWidget: true,
      color: 'Sky',
      skin: 'Cream',
      outfit: 'hoodie',
      quality: 'eco',
      density: 0.6,
      theme: 'dark',
      autoBehavior: false,
      spin: true,
      zoom: 1.35,
      greet: 'Hello!',
    });

    const clamped = parseEmbedConfig('?widget=1&color=invalid&density=9&greet=0', '');
    expect(clamped.isWidget).toBe(true);
    expect(clamped.color).toBeUndefined();
    expect(clamped.density).toBe(1.25);
    expect(clamped.greet).toBeNull();
  });
});

describe('ClothPatch XPBD', () => {
  it('maintains bounded cloth positions and prevents body penetration', () => {
    const cw = new CollisionWorld();
    const mat = new THREE.MeshBasicMaterial();
    const patch = new ClothPatch({
      name: 'test-scarf',
      cols: 3,
      rows: 6,
      width: 0.24,
      height: 0.72,
      material: mat,
      localOrigin: new THREE.Vector3(0, -0.5, 0.95),
    });

    const rig = new THREE.Matrix4();
    const inv = new THREE.Matrix4();
    for (let i = 0; i < 60; i++) {
      patch.step(1 / 60, rig, inv, cw, {
        substeps: 4,
        gravity: 9.8,
        wind: { x: 0.4, y: 0, z: -1.8 }, // blowing straight toward Mossy's torso!
        time: i / 60,
        damping: 0.03,
        enabled: true,
      });
    }

    for (let i = 3; i < patch.count; i++) {
      const px = patch.pos[i * 3]!;
      const py = patch.pos[i * 3 + 1]!;
      const pz = patch.pos[i * 3 + 2]!;
      expect(Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz)).toBe(true);
      const col = cw.resolveTorsoLocal({ x: px, y: py, z: pz }, patch.thickness);
      expect(col.collided).toBe(false);
    }
    patch.dispose();
    mat.dispose();
  });

  it('simulates full-volume SantaCapCloth with pinned rim, wind sway, collision safety, and live pom-pom tracking', () => {
    const cw = new CollisionWorld();
    const dummyTex = new THREE.Texture();
    const cap = new SantaCapCloth(dummyTex, dummyTex);
    cap.setVisible(true);

    const rig = new THREE.Matrix4();
    const inv = new THREE.Matrix4();
    const initTipY = cap.pos[cap.tipIndex * 3 + 1]!;
    for (let i = 0; i < 60; i++) {
      cap.step(1 / 60, rig, inv, cw, {
        substeps: 4,
        wind: { x: 1.8, y: 0.2, z: -0.6 },
        time: i / 60,
        enabled: true,
      });
    }

    // Ring 0 stays rigidly pinned; tip particle moves smoothly under gravity/wind & pom-pom matches tip exactly
    expect(cap.pos[0]).toBeCloseTo(cap.pins[0]!.localOffset.x, 4);
    expect(cap.pos[1]).toBeCloseTo(cap.pins[0]!.localOffset.y, 4);
    const tipX = cap.pos[cap.tipIndex * 3]!;
    const tipY = cap.pos[cap.tipIndex * 3 + 1]!;
    const tipZ = cap.pos[cap.tipIndex * 3 + 2]!;
    expect(Number.isFinite(tipX) && Number.isFinite(tipY) && Number.isFinite(tipZ)).toBe(true);
    expect(Math.abs(tipY - initTipY)).toBeGreaterThan(0.01);
    expect(cap.pomMesh.position.x).toBeCloseTo(tipX, 4);
    expect(cap.pomMesh.position.y).toBeCloseTo(tipY, 4);
    expect(cap.pomMesh.position.z).toBeCloseTo(tipZ, 4);

    // Every free cloth vertex respects head/body collision proxy, cuff ceiling, diameter volume & LRA tether
    for (let i = cap.segs; i < cap.count; i++) {
      const lx = cap.pos[i * 3]!;
      const ly = cap.pos[i * 3 + 1]!;
      const lz = cap.pos[i * 3 + 2]!;
      const col = cw.resolveTorsoLocal({ x: lx, y: ly, z: lz }, 0.04);
      expect(col.collided).toBe(false);
      if (i < cap.segs * 3) {
        expect(ly).toBeGreaterThanOrEqual(0.829);
      }
    }
    for (const dp of cap.diameterPairs) {
      const dist = Math.hypot(
        cap.pos[dp.b * 3]! - cap.pos[dp.a * 3]!,
        cap.pos[dp.b * 3 + 1]! - cap.pos[dp.a * 3 + 1]!,
        cap.pos[dp.b * 3 + 2]! - cap.pos[dp.a * 3 + 2]!,
      );
      expect(dist).toBeGreaterThanOrEqual(dp.minLen - 0.015);
    }
    for (const te of cap.tethers) {
      const d = Math.hypot(
        cap.pos[te.index * 3]! - cap.pos[te.pinIdx * 3]!,
        cap.pos[te.index * 3 + 1]! - cap.pos[te.pinIdx * 3 + 1]!,
        cap.pos[te.index * 3 + 2]! - cap.pos[te.pinIdx * 3 + 2]!,
      );
      expect(d).toBeLessThanOrEqual(te.maxLen + 0.02);
    }

    cap.dispose();
    dummyTex.dispose();
  });

  it('keeps layered scarf patches separated via resolveCrossClothCollisions without pushing into body', () => {
    const cw = new CollisionWorld();
    const mat = new THREE.MeshBasicMaterial();
    const tailA = new ClothPatch({
      name: 'tailA',
      cols: 3,
      rows: 5,
      width: 0.24,
      height: 0.56,
      material: mat,
      thickness: 0.09,
      bodyClearance: 0.16,
      localOrigin: new THREE.Vector3(0.30, -0.58, 1.12),
    });
    const tailB = new ClothPatch({
      name: 'tailB',
      cols: 3,
      rows: 5,
      width: 0.24,
      height: 0.56,
      material: mat,
      thickness: 0.09,
      bodyClearance: 0.14,
      localOrigin: new THREE.Vector3(0.32, -0.58, 1.13), // intentionally overlapping!
    });

    const rig = new THREE.Matrix4();
    const inv = new THREE.Matrix4();
    let totalHits = 0;
    for (let i = 0; i < 40; i++) {
      tailA.step(1 / 60, rig, inv, cw, { substeps: 4, gravity: 9.8, wind: { x: 0.2, y: 0, z: -1.4 }, time: i / 60, damping: 0.035, enabled: true });
      tailB.step(1 / 60, rig, inv, cw, { substeps: 4, gravity: 9.8, wind: { x: -0.2, y: 0, z: -1.4 }, time: i / 60, damping: 0.035, enabled: true });
      totalHits += resolveCrossClothCollisions([tailA, tailB], 0.055, cw, rig, inv);
    }

    expect(totalHits).toBeGreaterThan(0);
    for (const p of [tailA, tailB]) {
      for (const te of p.tethers) {
        const d = Math.hypot(
          p.pos[te.index * 3]! - p.pos[te.pinIdx * 3]!,
          p.pos[te.index * 3 + 1]! - p.pos[te.pinIdx * 3 + 1]!,
          p.pos[te.index * 3 + 2]! - p.pos[te.pinIdx * 3 + 2]!,
        );
        expect(d).toBeLessThanOrEqual(te.maxLen + 0.08);
      }
      for (let i = 3; i < p.count; i++) {
        const col = cw.resolveTorsoLocal({ x: p.pos[i * 3]!, y: p.pos[i * 3 + 1]!, z: p.pos[i * 3 + 2]! }, 0.08);
        expect(col.collided).toBe(false);
      }
    }

    // Confirm protruding eye sphere collision blocks cloth entering eyes
    const eyeHit = cw.resolveWorldParticle(
      { x: MOSSY_METRICS.EYE_X, y: MOSSY_METRICS.EYE_Y, z: MOSSY_METRICS.EYE_Z + 0.1 },
      inv,
      rig,
      0.08,
    );
    expect(eyeHit.collided).toBe(true);
    const dEye = Math.hypot(
      eyeHit.position.x - MOSSY_METRICS.EYE_X,
      eyeHit.position.y - MOSSY_METRICS.EYE_Y,
      eyeHit.position.z - MOSSY_METRICS.EYE_Z,
    );
    expect(dEye).toBeGreaterThanOrEqual(MOSSY_METRICS.EYE_RADIUS + 0.04);

    tailA.dispose();
    tailB.dispose();
    mat.dispose();
  });
});

describe('solveTwoBoneIK', () => {
  it('preserves bone lengths within reach', () => {
    const root = new THREE.Vector3(0.92, -0.1, 0.08);
    const target = new THREE.Vector3(1.25, -0.68, 0.45);
    const pole = new THREE.Vector3(0.8, -0.2, -0.6);
    const l1 = 0.44;
    const l2 = 0.42;
    const res = solveTwoBoneIK(root, target, l1, l2, pole);
    expect(res.joint.distanceTo(root)).toBeCloseTo(l1, 3);
    expect(res.end.distanceTo(res.joint)).toBeCloseTo(l2, 3);
  });
});

describe('ToyPhysics', () => {
  it('bounces ball off studio floor and away from Mossy body', () => {
    const toy = new ToyPhysics(0.28);
    toy.spawn(0, -1.3, 0, 0, -4, 0);
    const res = toy.step(0.033, MOSSY_METRICS.FLOOR_Y, 2.0, new THREE.Vector3(0, 0, 0), 1.05);
    expect(res.hitFloor).toBe(true);
    expect(toy.ball.position.y).toBeCloseTo(MOSSY_METRICS.FLOOR_Y + 0.28, 3);
    expect(toy.ball.velocity.y).toBeGreaterThan(0);

    toy.spawn(0.5, 0, 0, -5, 0, 0);
    const bodyRes = toy.step(0.016, MOSSY_METRICS.FLOOR_Y, 2.0, new THREE.Vector3(0, 0, 0), 1.05);
    expect(bodyRes.hitPet).toBe(true);
    expect(toy.ball.position.x).toBeGreaterThanOrEqual(1.32);
    expect(toy.ball.velocity.x).toBeGreaterThan(0);
  });
});

describe('JumpPhysics', () => {
  it('coils in anticipation, uses asymmetric apex hang-time, completes 360° flips, and lands cleanly without fake bounce', () => {
    const jp = new JumpPhysics();
    expect(jp.gravityForVel(0)).toBeLessThan(jp.gravityForVel(5));
    expect(jp.gravityForVel(0)).toBeLessThan(jp.gravityForVel(-5));
    expect(jp.gravityForVel(-5)).toBeGreaterThan(jp.gravityForVel(5));

    expect(jp.requestJump(6.45, true, 0)).toBe(true);
    let posY = 0;
    let velY = 0;
    let sawAnticipation = false;
    let sawLaunch = false;
    let sawApex = false;
    let sawFall = false;
    let peakFlip = 0;
    let landedRes: ReturnType<JumpPhysics['step']> | null = null;

    for (let i = 0; i < 120; i++) {
      const r = jp.step({ dt: 1 / 60, posY, velY, carrying: false });
      posY = r.posY;
      velY = r.velY;
      if (r.phase === 'anticipation') sawAnticipation = true;
      if (r.launched) sawLaunch = true;
      if (r.phase === 'apex') sawApex = true;
      if (r.phase === 'fall') sawFall = true;
      if (r.flipping) peakFlip = Math.max(peakFlip, Math.abs(jp.flipAngle(-1)));
      if (r.landed) {
        landedRes = r;
        break;
      }
    }

    expect(sawAnticipation).toBe(true);
    expect(sawLaunch).toBe(true);
    expect(sawApex).toBe(true);
    expect(sawFall).toBe(true);
    expect(peakFlip).toBeGreaterThan(Math.PI * 1.85);
    expect(landedRes).not.toBeNull();
    expect(landedRes!.flipCompleted).toBe(true);
    expect(landedRes!.velY).toBe(0);
    expect(landedRes!.phase).toBe('recover');

    for (let i = 0; i < 40; i++) {
      jp.step({ dt: 1 / 60, posY: 0, velY: 0, carrying: false });
    }
    expect(jp.phase).toBe('idle');
  });

  it('produces distinct crouch, skyward rise, joyful apex, and landing recovery poses', () => {
    const sm = new AnimationStateMachine();
    const needs = defaultNeeds();
    const run = (jumpPhase: 'anticipation' | 'rise' | 'apex' | 'fall' | 'recover', carrying = false) => {
      let pose = sm.evaluate({
        action: 'jump', time: 1, elapsed: 0.2, duration: 1.2,
        walking: false, running: false, airborne: jumpPhase === 'rise' || jumpPhase === 'apex' || jumpPhase === 'fall' || carrying,
        holding: false, carrying, talking: false, windup: jumpPhase === 'anticipation',
        jumpPhase, jumpProgress: 0.55, verticalVel: jumpPhase === 'fall' ? -5 : 4, needs, dt: 0.05,
      });
      for (let i = 0; i < 20; i++) {
        pose = sm.evaluate({
          action: 'jump', time: 1 + i * 0.05, elapsed: 0.2 + i * 0.05, duration: 1.2,
          walking: false, running: false, airborne: jumpPhase === 'rise' || jumpPhase === 'apex' || jumpPhase === 'fall' || carrying,
          holding: false, carrying, talking: false, windup: jumpPhase === 'anticipation',
          jumpPhase, jumpProgress: 0.55, verticalVel: jumpPhase === 'fall' ? -5 : 4, needs, dt: 0.05,
        });
      }
      return {
        ...pose,
        handTargetL: [...pose.handTargetL] as [number, number, number],
        handTargetR: [...pose.handTargetR] as [number, number, number],
      };
    };

    const anti = run('anticipation');
    const rise = run('rise');
    const apex = run('apex');
    const recover = run('recover');
    const carried = run('rise', true);

    expect(anti.crouch).toBeGreaterThan(0.15);
    expect(rise.handTargetL[1]).toBeGreaterThan(0.45);
    expect(apex.mouthRound).toBeLessThan(0.1);
    expect(recover.crouch).toBeGreaterThan(0.15);
    expect(carried.mouthRound).toBeGreaterThan(0.5);
  });

  it('produces expressive fall, afterFall wince, hang, climb, and tilted corner peek poses', () => {
    const sm = new AnimationStateMachine();
    const needs = defaultNeeds();
    const evalMany = (patch: Partial<Parameters<AnimationStateMachine['evaluate']>[0]>) => {
      let pose = sm.evaluate({
        action: 'idle', time: 1, elapsed: 0.2, duration: 1.0,
        walking: false, running: false, airborne: false, holding: false, carrying: false,
        talking: false, windup: false, needs, dt: 0.05, ...patch,
      });
      for (let i = 0; i < 20; i++) {
        pose = sm.evaluate({
          action: 'idle', time: 1 + i * 0.05, elapsed: 0.2 + i * 0.05, duration: 1.0,
          walking: false, running: false, airborne: false, holding: false, carrying: false,
          talking: false, windup: false, needs, dt: 0.05, ...patch,
        });
      }
      return { ...pose, handTargetL: [...pose.handTargetL], handTargetR: [...pose.handTargetR] };
    };

    const fallPose = evalMany({ fallMood: 'fall', airborne: true });
    const wincePose = evalMany({ fallMood: 'afterFall', afterFallProgress: 0.12 });
    const hangPose = evalMany({ grabState: 'hang' });
    const climbPose = evalMany({ grabState: 'climb' });
    const swingLeft = evalMany({ grabState: 'swing', swingAngle: 0.36 });
    const swingRight = evalMany({ grabState: 'swing', swingAngle: -0.36 });
    const peekRight = evalMany({ peekBehind: 'right' });
    const peekLeft = evalMany({ peekBehind: 'left' });
    const fearPose = evalMany({ fallMood: 'fear' });

    expect(fallPose.mouthRound).toBeGreaterThan(0.55);
    expect(fallPose.browLift).toBeGreaterThan(0.35);
    expect(wincePose.lidUpper).toBeGreaterThan(0.75);
    expect(fearPose.pupilScale).toBeLessThan(0.78);
    expect(fearPose.browAngle).toBeGreaterThan(0.35);
    expect(fearPose.mouthSmile).toBeLessThan(-0.2);
    expect(hangPose.handTargetL[1]).toBeGreaterThan(0.7);
    expect(climbPose.browAngle).toBeLessThan(0);
    // Swing keeps overhead two-hand grip, joyful forward smile, and tracks pendulum swingAngle!
    expect(swingLeft.handTargetL[1]).toBeGreaterThan(0.9);
    expect(swingLeft.handTargetR[1]).toBeGreaterThan(0.9);
    expect(swingLeft.mouthSmile).toBeGreaterThan(0.8);
    expect(swingLeft.leanZ).toBeGreaterThan(0.28);
    expect(swingRight.leanZ).toBeLessThan(-0.28);
    expect(swingLeft.headTiltZ).toBeGreaterThan(0.14);
    expect(swingRight.headTiltZ).toBeLessThan(-0.14);
    // Right peek tilts head toward +X (-rotation.z) and grips card edge on left (-X)
    expect(peekRight.headTiltZ).toBeLessThan(-0.22);
    expect(peekRight.handTargetL[1]).toBeGreaterThan(0.15);
    expect(peekRight.handTargetR[1]).toBeLessThan(-0.5);
    // Left peek tilts head toward -X (+rotation.z) and grips card edge on right (+X)
    expect(peekLeft.headTiltZ).toBeGreaterThan(0.22);
    expect(peekLeft.handTargetR[1]).toBeGreaterThan(0.15);
    expect(peekLeft.handTargetL[1]).toBeLessThan(-0.5);
  });
});

describe('PersonalityAI & storage', () => {
  it('prioritizes hunger/sleep urges and computes accurate mood labels', () => {
    const ai = new PersonalityAI();
    const rng = createSeededRandom(42);
    const hungry = { hunger: 0.95, energy: 0.8, fun: 0.8, love: 0.8 };
    const traits = { playful: 1, curious: 1, lazy: 1, affectionate: 1 };
    let begged = 0;
    for (let i = 0; i < 40; i++) {
      if (ai.chooseNext(hungry, traits, 1.5, rng).action === 'beg') begged++;
    }
    expect(begged).toBeGreaterThan(5);
    expect(computeMoodLabel('sleep', hungry)).toBe('Sleeping');
    expect(computeMoodLabel('idle', hungry)).toBe('Happy');
    expect(computeMoodLabel('dance', hungry)).toBe('Excited');
    expect(computeMoodLabel('cry', hungry)).toBe('Crying');

    const sm = new AnimationStateMachine();
    const needy = { hunger: 0.99, energy: 0.1, fun: 0.05, love: 0.05 };
    let pose = sm.evaluate({
      action: 'idle', time: 1, elapsed: 0.5, duration: 2,
      walking: false, running: false, airborne: false, holding: false, carrying: false,
      talking: false, windup: false, needs: needy, dt: 0.05,
    });
    for (let i = 0; i < 40; i++) {
      pose = sm.evaluate({
        action: 'idle', time: 1 + i * 0.05, elapsed: 0.5, duration: 2,
        walking: false, running: false, airborne: false, holding: false, carrying: false,
        talking: false, windup: false, needs: needy, dt: 0.05,
      });
    }
    expect(pose.mouthSmile).toBeGreaterThan(0.8);
    expect(pose.mouthOpen).toBeGreaterThan(0.6);
    expect(pose.cryAmount).toBe(0);

    for (let i = 0; i < 40; i++) {
      pose = sm.evaluate({
        action: 'cry', time: 3 + i * 0.05, elapsed: i * 0.05, duration: 2.6,
        walking: false, running: false, airborne: false, holding: false, carrying: false,
        talking: false, windup: false, needs: needy, dt: 0.05,
      });
    }
    expect(pose.cryAmount).toBeGreaterThan(0.8);
    expect(pose.mouthSmile).toBeLessThan(0);
  });

  it('decays needs accurately over offline elapsed time', () => {
    const start = defaultNeeds();
    const res = applyOfflineDecay({ ...start, at: 1000 }, 1000 + 4 * 3_600_000);
    expect(res.hoursAway).toBeCloseTo(4, 2);
    expect(res.needs.hunger).toBeGreaterThan(start.hunger);
    expect(res.needs.energy).toBeGreaterThan(start.energy);
    expect(res.needs.fun).toBeLessThan(start.fun);
    expect(res.needs.love).toBeLessThan(start.love);
  });
});

describe('CameraRig auto-return to front', () => {
  it('waits 3.8s after user orbits, pauses while holding, then returns smoothly via shortest arc', () => {
    const cam = new THREE.PerspectiveCamera(28, 1.5, 0.1, 80);
    const rig = new CameraRig();
    // Orbit past 2 full turns + slight angle offset
    rig.orbit(1150, 40);
    for (let i = 0; i < 60; i++) rig.update(1 / 60, cam, false, true);
    expect(rig.resetTimerRemaining).toBeCloseTo(3.8, 2);
    expect(Math.abs(rig.yaw)).toBeGreaterThan(2.0);

    // After 2.5s idle, camera must still hold the user's chosen angle
    for (let i = 0; i < 150; i++) rig.update(1 / 60, cam, false, false);
    expect(rig.isReturningToFront).toBe(false);
    expect(Math.abs(rig.yaw)).toBeGreaterThan(2.0);

    // After another 1.5s (4.0s total idle), auto-return kicks in and settles at front (0, 0.08)
    for (let i = 0; i < 240; i++) rig.update(1 / 60, cam, false, false);
    expect(Math.abs(rig.yaw)).toBeLessThan(0.02);
    expect(Math.abs(rig.pitch - 0.08)).toBeLessThan(0.02);
    expect(rig.isReturningToFront).toBe(false);

    // Continuous 360° spin must never trigger auto-reset
    rig.spin = true;
    for (let i = 0; i < 300; i++) rig.update(1 / 60, cam, false, false);
    expect(rig.isReturningToFront).toBe(false);
  });
});

describe('BehaviorBrain & anti-spam poke escalation', () => {
  it('trains 2,000+ distinct addressable contextual behaviors and avoids immediate repetition', () => {
    const counts = countDistinctTrainedBehaviors();
    expect(counts.behaviors).toBeGreaterThanOrEqual(30);
    expect(counts.totalAddressableOutcomes).toBeGreaterThanOrEqual(2000);

    const brain = new BehaviorBrain();
    const needs = defaultNeeds();
    const bond = { interactions: 60, sessions: 5, pets: 20, feeds: 10, plays: 15, pokes: 5, lastSeenAt: 0 };
    const rng = createSeededRandom(7);
    const seenIds = new Set<string>();
    for (let i = 0; i < 40; i++) {
      seenIds.add(brain.chooseTrainedBehavior(needs, bond, 'morning', rng).behavior.id);
    }
    expect(seenIds.size).toBeGreaterThanOrEqual(12);

    expect(brain.answerChat('tell me a story', needs, bond).reply.toLowerCase()).toContain('card');
    expect(brain.answerChat('sorry for poking', needs, bond).action).toBe('cuddle');
    expect(brain.answerChat('what bond level are we', needs, bond).reply).toContain('pal');
    expect(brain.answerChat('hide and seek', needs, bond).command).toBe('peekaboo');
  });

  it('stays quiet on spaced single clicks and escalates cleanly under continuous rapid poking', () => {
    const tracker = new PokeEscalationTracker(3.8);
    const rng = () => 0.99;

    const s1 = tracker.registerPoke(0.0, 'body', rng);
    const s2 = tracker.registerPoke(5.0, 'body', rng);
    const s3 = tracker.registerPoke(10.0, 'body', rng);
    expect(s1.stage).toBe('quiet');
    expect(s1.express).toBe(false);
    expect(s2.stage).toBe('quiet');
    expect(s2.express).toBe(false);
    expect(s3.stage).toBe('quiet');
    expect(s3.shouldCry).toBe(false);
    expect(s3.shouldEscape).toBe(false);

    tracker.reset();
    const stages: string[] = [];
    for (let i = 0; i < 7; i++) {
      stages.push(tracker.registerPoke(20 + i * 0.3, 'stomach', rng).stage);
    }
    expect(stages).toEqual(['quiet', 'quiet', 'notice', 'notice', 'annoyed', 'annoyed', 'meltdown']);
  });
});

describe('AnimationStateMachine sideways card-edge climb poses', () => {
  it('looks up while side-climbing up, looks down while stepping down, and grips forward (+Z)', () => {
    const needs = defaultNeeds();
    const smUp = new AnimationStateMachine();
    let poseUp = smUp.evaluate({
      action: 'idle', time: 0.2, elapsed: 0.2, duration: 1,
      walking: false, running: false, airborne: false, holding: false, carrying: false,
      talking: false, windup: false, grabState: 'sideUpLeft', needs, dt: 0.05,
    });
    for (let i = 0; i < 20; i++) {
      poseUp = smUp.evaluate({
        action: 'idle', time: 0.2 + i * 0.05, elapsed: 0.2, duration: 1,
        walking: false, running: false, airborne: false, holding: false, carrying: false,
        talking: false, windup: false, grabState: 'sideUpLeft', needs, dt: 0.05,
      });
    }
    expect(poseUp.headNod).toBeLessThan(0);
    expect(poseUp.leanX).toBeGreaterThan(0.15);
    expect(poseUp.handTargetL[2]).toBeGreaterThan(0.7);
    expect(poseUp.handTargetR[2]).toBeGreaterThan(0.7);

    const smDown = new AnimationStateMachine();
    let poseDown = smDown.evaluate({
      action: 'idle', time: 0.2, elapsed: 0.2, duration: 1,
      walking: false, running: false, airborne: false, holding: false, carrying: false,
      talking: false, windup: false, grabState: 'sideDownRight', needs, dt: 0.05,
    });
    for (let i = 0; i < 20; i++) {
      poseDown = smDown.evaluate({
        action: 'idle', time: 0.2 + i * 0.05, elapsed: 0.2, duration: 1,
        walking: false, running: false, airborne: false, holding: false, carrying: false,
        talking: false, windup: false, grabState: 'sideDownRight', needs, dt: 0.05,
      });
    }
    expect(poseDown.headNod).toBeGreaterThan(0.15);
    expect(poseDown.handTargetL[2]).toBeGreaterThan(0.7);
    expect(poseDown.handTargetR[2]).toBeGreaterThan(0.7);
    expect(poseDown.mouthRound).toBeGreaterThan(poseUp.mouthRound);
  });
});

describe('PersonalityAI seeded determinism & JumpPhysics flip clamping', () => {
  it('produces identical decisions and lines for identical seeded RNGs', () => {
    const needs = defaultNeeds();
    const traits = { playful: 1, curious: 1, affectionate: 1, lazy: 1, foodie: 1 };
    const ai1 = new PersonalityAI();
    const ai2 = new PersonalityAI();
    const rng1 = createSeededRandom(42);
    const rng2 = createSeededRandom(42);
    const seq1 = Array.from({ length: 25 }, () => ai1.chooseNext(needs, traits, 2, rng1));
    const seq2 = Array.from({ length: 25 }, () => ai2.chooseNext(needs, traits, 2, rng2));
    expect(seq1).toEqual(seq2);
  });

  it('holds upright 2π angle smoothly when external flip phase finishes instead of snapping to 0', () => {
    const jp = new JumpPhysics();
    jp.setExternalPhase('fall', 0.2, true);
    for (let i = 0; i < 30; i++) jp.step({ dt: 0.02, posY: 0.5, velY: -3, carrying: false });
    expect(jp.flipAngle(-1)).toBeCloseTo(-Math.PI * 2, 4);
    jp.setExternalPhase('land', 0.2, false);
    expect(jp.flipAngle(-1)).toBe(0);
  });
});
