import type { NeedsState, PetAction } from '../core/types';
import type { JumpPhase } from '../physics/JumpPhysics';
import { clamp, damp, rand } from '../core/math';

export interface PoseOutput {
  mouthOpen: number;
  mouthSmile: number;
  mouthRound: number;
  chewPhase: number;
  lidUpper: number;
  lidLower: number;
  winkSide: -1 | 0 | 1;
  browLift: number;
  browAngle: number;
  pupilScale: number;
  cryAmount: number;
  bopY: number;
  crouch: number;
  leanX: number;
  leanZ: number;
  twistY: number;
  headNod: number;
  headTiltZ: number;
  handTargetL: [number, number, number];
  handTargetR: [number, number, number];
  handCurlL: number;
  handCurlR: number;
  handScalePeek: number;
  footLiftL: number;
  footLiftR: number;
  footSpreadExtra: number;
  footReachExtra: number;
  breathAmp: number;
  breathRate: number;
}

export interface EvalPoseContext {
  action: PetAction;
  time: number;
  elapsed: number;
  duration: number;
  walking: boolean;
  running: boolean;
  airborne: boolean;
  holding: boolean;
  carrying: boolean;
  talking: boolean;
  windup: boolean;
  jumpPhase?: JumpPhase;
  jumpProgress?: number;
  verticalVel?: number;
  peekBehind?: 'none' | 'top' | 'left' | 'right';
  grabState?: 'none' | 'hang' | 'climb' | 'swing' | 'sideUpLeft' | 'sideUpRight' | 'sideDownLeft' | 'sideDownRight';
  swingAngle?: number;
  fallMood?: 'none' | 'fall' | 'afterFall' | 'fear';
  afterFallProgress?: number;
  needs: NeedsState;
  dt: number;
}

function defaultTarget(): PoseOutput {
  return {
    mouthOpen: 0.72,
    mouthSmile: 0.95,
    mouthRound: 0,
    chewPhase: 0,
    lidUpper: 0.04,
    lidLower: 0.02,
    winkSide: 0,
    browLift: 0.08,
    browAngle: 0.04,
    pupilScale: 1.0,
    cryAmount: 0,
    bopY: 0,
    crouch: 0,
    leanX: 0,
    leanZ: 0,
    twistY: 0,
    headNod: 0,
    headTiltZ: 0,
    handTargetL: [-0.98, -0.74, 0.48],
    handTargetR: [0.98, -0.74, 0.48],
    handCurlL: 0.88,
    handCurlR: 0.88,
    handScalePeek: 1,
    footLiftL: 0,
    footLiftR: 0,
    footSpreadExtra: 0,
    footReachExtra: 0,
    breathAmp: 0.015,
    breathRate: 2.5,
  };
}

/**
 * Smoothly blended procedural Animation State Machine for Mossy.
 * Handles cross-fades across idle, walk, run, jump, dance, sleep, eat,
 * surprised, laugh, giggle, wave, clap, stretch, sit, peekaboo, scratch,
 * yawn, sneeze, wink, sing, beg, angry, dizzy, curious, cuddle, and no.
 */
export class AnimationStateMachine {
  private current: PoseOutput = defaultTarget();
  private blinkAt = 2.4;
  private blinkEnd = 0;

  public evaluate(ctx: EvalPoseContext): PoseOutput {
    const { action: a, time: T, elapsed: k, duration, dt } = ctx;
    const target = defaultTarget();

    // Resting big chubby fists clearly framed at oval belly sides
    target.handTargetL = [-0.98 - Math.sin(T * 1.9) * 0.015, -0.74 + Math.sin(T * 2.5) * 0.015, 0.48];
    target.handTargetR = [0.98 + Math.sin(T * 1.9 + 1.4) * 0.015, -0.74 + Math.sin(T * 2.5 + 0.9) * 0.015, 0.48];
    target.handCurlL = 0.90;
    target.handCurlR = 0.90;
    // Keep Mossy exclusively cheerful (Happy / Excited) at rest — never frowny from hunger/love decay!
    target.headTiltZ = Math.sin(T * 0.85) * 0.04;
    target.headNod = Math.sin(T * 1.2) * 0.025;

    // Locomotion layering (calm, natural toddler-like waddle synced 1:1 contralateral to real forward footstep stride)
    if (ctx.walking || ctx.running) {
      const freq = ctx.running ? 11.2 : 6.0;
      const s = Math.sin(T * freq);
      const c = Math.cos(T * freq);
      const bob = Math.abs(s);
      target.bopY = bob * (ctx.running ? 0.20 : 0.09);
      target.leanZ = s * (ctx.running ? 0.10 : 0.065);
      target.leanX = ctx.running ? 0.19 : 0.08;
      target.twistY = -c * (ctx.running ? 0.14 : 0.07);
      target.handTargetL = [-1.24, -0.70 + Math.abs(s) * 0.06, 0.28 + c * (ctx.running ? 0.52 : 0.26)];
      target.handTargetR = [1.24, -0.70 + Math.abs(s) * 0.06, 0.28 - c * (ctx.running ? 0.52 : 0.26)];
      target.handCurlL = ctx.running ? 0.72 : 0.48;
      target.handCurlR = ctx.running ? 0.72 : 0.48;
      if (ctx.running) {
        target.mouthOpen = 0.68;
        target.browLift = 0.2;
      }
    }

    // Primary expressive action overrides
    switch (a) {
      case 'dance': {
        const beat = Math.sin(T * 7.8);
        const beat2 = Math.sin(T * 3.9);
        const bop = Math.abs(beat);
        target.bopY = bop * 0.27;
        target.leanZ = beat2 * 0.18;
        target.twistY = Math.sin(T * 3.9 + 0.4) * 0.36;
        target.headTiltZ = -beat2 * 0.16;
        target.handTargetL = [-1.34 + beat * 0.12, -0.18 + beat * 0.62, 0.56];
        target.handTargetR = [1.34 + beat * 0.12, -0.18 - beat * 0.62, 0.56];
        target.handCurlL = 0.08;
        target.handCurlR = 0.08;
        target.footLiftL = Math.max(0, Math.sin(T * 7.8)) * 0.24;
        target.footLiftR = Math.max(0, Math.sin(T * 7.8 + Math.PI)) * 0.24;
        target.mouthOpen = 0.72 + Math.abs(beat) * 0.18;
        target.mouthSmile = 1.0;
        target.lidLower = 0.32;
        target.browLift = 0.26 + bop * 0.14;
        target.pupilScale = 1.12;
        break;
      }
      case 'wave': {
        target.handTargetR = [1.46 + Math.sin(T * 13) * 0.28, 0.52 + Math.sin(T * 6.5) * 0.08, 0.44];
        target.handCurlR = 0.0;
        target.headTiltZ = -0.11;
        target.mouthOpen = 0.66;
        target.mouthSmile = 1.0;
        target.lidLower = 0.22;
        target.browLift = 0.22;
        break;
      }
      case 'clap': {
        const q = Math.abs(Math.sin(T * 10.5));
        const sep = 0.22 + q * 0.52;
        target.handTargetL = [-sep, -0.35, 1.18];
        target.handTargetR = [sep, -0.35, 1.18];
        target.handCurlL = 0.05;
        target.handCurlR = 0.05;
        target.bopY = q * 0.1;
        target.mouthOpen = 0.75;
        target.lidLower = 0.35;
        target.browLift = 0.25;
        break;
      }
      case 'giggle': {
        target.leanZ = Math.sin(T * 21) * 0.055;
        target.bopY = Math.abs(Math.sin(T * 16)) * 0.08;
        target.lidUpper = 0.38;
        target.lidLower = 0.62;
        target.mouthOpen = 0.72;
        target.mouthSmile = 1.0;
        target.browLift = 0.22;
        target.handTargetL = [-1.18, -0.58 + Math.sin(T * 18) * 0.06, 0.62];
        target.handTargetR = [1.18, -0.58 - Math.sin(T * 18) * 0.06, 0.62];
        break;
      }
      case 'laugh': {
        const sh = Math.sin(T * 24);
        target.bopY = Math.abs(sh) * 0.12;
        target.headNod = -0.14 + sh * 0.08;
        target.leanZ = Math.sin(T * 12) * 0.09;
        target.lidUpper = 0.68;
        target.lidLower = 0.78;
        target.mouthOpen = 0.92;
        target.mouthSmile = 1.0;
        target.browLift = 0.32;
        target.handTargetL = [-0.88, -0.45 + sh * 0.08, 0.96];
        target.handTargetR = [0.88, -0.45 - sh * 0.08, 0.96];
        target.handCurlL = 0.45;
        target.handCurlR = 0.45;
        break;
      }
      case 'surprised': {
        target.mouthOpen = 0.85;
        target.mouthSmile = -0.25;
        target.mouthRound = 0.95;
        target.lidUpper = -0.18;
        target.lidLower = 0;
        target.browLift = 0.56;
        target.browAngle = 0.12;
        target.pupilScale = 0.72;
        target.leanX = -0.14;
        target.handTargetL = [-1.42, 0.12, 0.45];
        target.handTargetR = [1.42, 0.12, 0.45];
        target.handCurlL = 0;
        target.handCurlR = 0;
        break;
      }
      case 'eat': {
        const p = clamp(k / Math.max(0.6, duration), 0, 1);
        if (p < 0.28) {
          // Anticipation & wide open catch pose as cookie arcs toward Mossy's hands
          const reach = clamp(p / 0.25, 0, 1);
          target.mouthOpen = 0.72 + reach * 0.26;
          target.mouthRound = 0.30;
          target.mouthSmile = 0.80;
          target.browLift = 0.24 + reach * 0.16;
          target.pupilScale = 1.18;
          target.handTargetL = [-0.88 + reach * 0.38, -0.62 + reach * 0.34, 0.72 + reach * 0.44];
          target.handTargetR = [0.88 - reach * 0.38, -0.62 + reach * 0.34, 0.72 + reach * 0.44];
          target.handCurlL = 0.35;
          target.handCurlR = 0.35;
          target.leanX = -0.06 * reach;
        } else if (p < 0.78) {
          // Holding cookie at mouth with 3 rhythmic bite/chew cycles
          const chewT = (p - 0.28) * Math.PI * 12;
          const chew = Math.abs(Math.sin(chewT));
          target.mouthOpen = 0.18 + chew * 0.48;
          target.mouthSmile = 0.85;
          target.chewPhase = Math.sin(chewT);
          target.lidUpper = 0.24 + (1 - chew) * 0.18;
          target.lidLower = 0.42;
          target.headNod = Math.sin(chewT) * 0.06;
          target.bopY = Math.abs(Math.sin(chewT * 0.5)) * 0.04;
          target.handTargetL = [-0.50, -0.26 + Math.sin(chewT) * 0.03, 1.14];
          target.handTargetR = [0.50, -0.26 + Math.sin(chewT) * 0.03, 1.14];
          target.handCurlL = 0.52;
          target.handCurlR = 0.52;
        } else {
          // Happy swallow, belly bounce & contented grin!
          const sw = clamp((p - 0.78) / 0.22, 0, 1);
          target.mouthOpen = Math.sin(sw * Math.PI) * 0.12 + 0.52 * sw;
          target.mouthSmile = 1.0;
          target.lidLower = 0.52;
          target.headNod = 0.12 * (1 - sw);
          target.browLift = 0.24;
          target.bopY = Math.sin(sw * Math.PI) * 0.08;
        }
        break;
      }
      case 'stretch': {
        const q = Math.sin(Math.PI * clamp(k / Math.max(0.6, duration), 0, 1));
        target.crouch = -0.11 * q;
        target.handTargetL = [-1.42, -0.1 + q * 0.82, 0.22];
        target.handTargetR = [1.42, -0.1 + q * 0.82, 0.22];
        target.handCurlL = 0;
        target.handCurlR = 0;
        target.headNod = -0.15 * q;
        target.lidUpper = 0.55 * q;
        target.mouthOpen = 0.58 * q;
        target.mouthRound = 0.4 * q;
        break;
      }
      case 'yawn': {
        const q = Math.sin(Math.PI * clamp(k / Math.max(0.6, duration), 0, 1));
        target.mouthOpen = 0.95 * q;
        target.mouthRound = 0.8 * q;
        target.mouthSmile = -0.1;
        target.lidUpper = 0.82 * q;
        target.lidLower = 0.35 * q;
        target.headNod = -0.22 * q;
        target.browLift = 0.18 * q;
        target.handTargetR = [0.58, -0.34, 1.05];
        break;
      }
      case 'sit': {
        target.crouch = 0.30;
        target.footSpreadExtra = 0.16;
        target.footReachExtra = 0.34;
        target.handTargetL = [-0.95, -0.78, 0.72];
        target.handTargetR = [0.95, -0.78, 0.72];
        target.mouthOpen = 0.62;
        target.mouthSmile = 0.94;
        break;
      }
      case 'sleep': {
        target.crouch = 0.32;
        target.footSpreadExtra = 0.18;
        target.footReachExtra = 0.38;
        target.lidUpper = 1.0;
        target.lidLower = 0.22;
        target.mouthOpen = 0.08 + Math.sin(T * 1.45) * 0.04;
        target.mouthSmile = 0.48;
        target.headNod = 0.16 + Math.sin(T * 1.45) * 0.03;
        target.headTiltZ = 0.12;
        target.browLift = -0.08;
        target.handTargetL = [-0.92, -0.82, 0.72];
        target.handTargetR = [0.92, -0.82, 0.72];
        target.handCurlL = 0.45;
        target.handCurlR = 0.45;
        target.breathAmp = 0.032;
        target.breathRate = 1.45;
        break;
      }
      case 'peekaboo': {
        if (k < 1.8) {
          target.handTargetL = [-0.52, 0.24, 1.18];
          target.handTargetR = [0.52, 0.24, 1.18];
          target.handCurlL = 0;
          target.handCurlR = 0;
          target.handScalePeek = 1.45;
          target.mouthOpen = 0.18;
          target.crouch = 0.08;
        } else {
          target.handTargetL = [-1.45, 0.36, 0.48];
          target.handTargetR = [1.45, 0.36, 0.48];
          target.handCurlL = 0;
          target.handCurlR = 0;
          target.mouthOpen = 0.92;
          target.mouthSmile = 1.0;
          target.browLift = 0.45;
          target.pupilScale = 1.15;
          target.bopY = 0.18;
        }
        break;
      }
      case 'scratch': {
        target.handTargetR = [0.92 + Math.sin(T * 17) * 0.06, 0.88 + Math.cos(T * 15) * 0.05, 0.32];
        target.handCurlR = 0.85;
        target.headTiltZ = -0.18;
        target.lidUpper = 0.24;
        target.mouthSmile = 0.92;
        target.mouthOpen = 0.62;
        break;
      }
      case 'sneeze': {
        if (k < 0.68) {
          const u = k / 0.68;
          target.headNod = -0.26 * u;
          target.mouthOpen = 0.3 + u * 0.55;
          target.mouthRound = 0.6 * u;
          target.lidUpper = 0.55 * u;
          target.browLift = 0.38 * u;
        } else {
          target.headNod = 0.36;
          target.mouthOpen = 0.06;
          target.lidUpper = 0.95;
          target.lidLower = 0.3;
          target.crouch = 0.16;
        }
        break;
      }
      case 'sing': {
        target.mouthOpen = 0.32 + Math.abs(Math.sin(T * 6.5)) * 0.56;
        target.mouthRound = 0.55;
        target.leanZ = Math.sin(T * 3.1) * 0.11;
        target.headTiltZ = Math.sin(T * 2.5) * 0.1;
        target.lidUpper = 0.45;
        target.handTargetR = [1.32, -0.15 + Math.sin(T * 3.1) * 0.2, 0.68];
        target.handTargetL = [-1.18, -0.5, 0.72];
        break;
      }
      case 'beg': {
        target.browLift = 0.32;
        target.browAngle = 0.14;
        target.pupilScale = 1.18;
        target.mouthOpen = 0.68;
        target.mouthSmile = 0.92;
        target.bopY = Math.abs(Math.sin(T * 6)) * 0.06;
        target.handTargetL = [-0.46, -0.52 + Math.sin(T * 6) * 0.05, 1.12];
        target.handTargetR = [0.46, -0.52 + Math.sin(T * 6 + 0.5) * 0.05, 1.12];
        target.handCurlL = 0.5;
        target.handCurlR = 0.5;
        break;
      }
      case 'cry':
      case 'angry': {
        // Rare adorable tearing-up reaction triggered ONLY by repeated poking
        const sob = Math.sin(T * 18);
        target.cryAmount = 1.0;
        target.browLift = 0.24;
        target.browAngle = 0.44;
        target.pupilScale = 1.22;
        target.lidUpper = 0.46 + sob * 0.08;
        target.lidLower = 0.46;
        target.mouthSmile = -0.62;
        target.mouthOpen = 0.52 + Math.abs(Math.sin(T * 14)) * 0.10;
        target.mouthRound = 0.66;
        target.leanZ = Math.sin(T * 12) * 0.065;
        target.headNod = 0.09 + sob * 0.035;
        target.handTargetL = [-0.88, -0.26 + Math.sin(T * 16) * 0.04, 0.88];
        target.handTargetR = [0.88, -0.26 - Math.sin(T * 16) * 0.04, 0.88];
        target.handCurlL = 0.85;
        target.handCurlR = 0.85;
        break;
      }
      case 'dizzy': {
        target.leanZ = Math.sin(k * 6.5) * 0.2;
        target.headTiltZ = Math.cos(k * 5.2) * 0.18;
        target.mouthOpen = 0.58;
        target.mouthSmile = 0.35;
        target.mouthRound = 0.58;
        target.browAngle = 0.22;
        target.pupilScale = 0.90;
        break;
      }
      case 'curious': {
        target.headTiltZ = 0.24 + Math.sin(T * 1.6) * 0.06;
        target.leanX = 0.14;
        target.browLift = 0.24;
        target.pupilScale = 1.15;
        target.mouthOpen = 0.62;
        target.mouthSmile = 0.94;
        break;
      }
      case 'wink': {
        target.winkSide = 1;
        target.mouthSmile = 1.0;
        target.mouthOpen = 0.64;
        target.headTiltZ = -0.1;
        break;
      }
      case 'cuddle': {
        target.lidUpper = 0.52;
        target.lidLower = 0.48;
        target.mouthOpen = 0.64;
        target.mouthSmile = 0.98;
        target.leanZ = Math.sin(T * 2.6) * 0.09;
        target.handTargetL = [-0.62, -0.45, 1.08];
        target.handTargetR = [0.62, -0.45, 1.08];
        target.handCurlL = 0.5;
        target.handCurlR = 0.5;
        break;
      }
      case 'spin': {
        // Joyful 720-degree pirouette twirl with outstretched arms & smooth ease-in-out
        const p = clamp(k / Math.max(0.8, duration), 0, 1);
        const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        target.twistY = eased * Math.PI * 4;
        target.bopY = Math.sin(p * Math.PI) * 0.24;
        target.handTargetL = [-1.46, 0.08 + Math.sin(T * 10) * 0.12, 0.16];
        target.handTargetR = [1.46, 0.08 + Math.cos(T * 10) * 0.12, 0.16];
        target.handCurlL = 0;
        target.handCurlR = 0;
        target.mouthOpen = 0.84;
        target.mouthSmile = 1.0;
        target.browLift = 0.34;
        target.pupilScale = 1.14;
        target.lidLower = 0.34;
        break;
      }
      case 'bubbles': {
        // Excited bubble-chasing pose with gentle clapping swats and wide curious gaze
        const bop = Math.abs(Math.sin(T * 6.8));
        target.bopY = bop * 0.12;
        target.headTiltZ = Math.sin(T * 2.4) * 0.12;
        target.handTargetL = [-1.06 + Math.sin(T * 8.5) * 0.26, -0.02 + Math.cos(T * 6.2) * 0.28, 0.92];
        target.handTargetR = [1.06 - Math.cos(T * 8.0) * 0.26, 0.06 + Math.sin(T * 5.8) * 0.28, 0.92];
        target.handCurlL = 0.05;
        target.handCurlR = 0.05;
        target.mouthOpen = 0.72 + bop * 0.14;
        target.mouthSmile = 1.0;
        target.browLift = 0.30;
        target.pupilScale = 1.22;
        break;
      }
      case 'party': {
        // High-energy confetti celebration jump-dance with arms raised high
        const beat = Math.sin(T * 9.5);
        const hop = Math.abs(beat);
        target.bopY = hop * 0.32;
        target.leanZ = Math.sin(T * 4.75) * 0.18;
        target.twistY = Math.sin(T * 4.75 + 0.5) * 0.34;
        target.handTargetL = [-1.36 + beat * 0.10, 0.56 + hop * 0.22, 0.42];
        target.handTargetR = [1.36 - beat * 0.10, 0.56 + hop * 0.22, 0.42];
        target.handCurlL = 0;
        target.handCurlR = 0;
        target.footLiftL = Math.max(0, Math.sin(T * 9.5)) * 0.26;
        target.footLiftR = Math.max(0, Math.sin(T * 9.5 + Math.PI)) * 0.26;
        target.mouthOpen = 0.92;
        target.mouthSmile = 1.0;
        target.browLift = 0.38;
        target.lidLower = 0.42;
        target.pupilScale = 1.18;
        break;
      }
      case 'no': {
        target.twistY = Math.sin(T * 14) * 0.30;
        target.mouthSmile = 0.85;
        target.mouthOpen = 0.52;
        target.browAngle = 0.06;
        break;
      }
      case 'jump': {
        // Fine-grained jump pose is driven by jumpPhase below; keep baseline joyful expression here
        target.mouthOpen = 0.78;
        target.mouthSmile = 1.0;
        target.browLift = 0.28;
        target.pupilScale = 1.12;
        break;
      }
      default:
        break;
    }

    if (ctx.holding && a !== 'sleep') {
      target.lidUpper = 0.50;
      target.lidLower = 0.48;
      target.mouthOpen = 0.64;
      target.mouthSmile = 1.0;
      target.leanZ = Math.sin(T * 2.5) * 0.08;
    }

    const jumpPhase = ctx.jumpPhase ?? (ctx.windup ? 'anticipation' : 'idle');
    const jp = clamp(ctx.jumpProgress ?? 0, 0, 1);

    if (ctx.carrying) {
      // Picked up by pointer: startled waving arms & surprised O-mouth
      target.handTargetL = [-1.42, 0.22 + Math.sin(T * 15) * 0.28, 0.35];
      target.handTargetR = [1.42, 0.22 + Math.sin(T * 15 + Math.PI) * 0.28, 0.35];
      target.handCurlL = 0;
      target.handCurlR = 0;
      target.mouthOpen = 0.85;
      target.mouthRound = 0.65;
      target.browLift = 0.36;
      target.lidUpper = -0.12;
      target.pupilScale = 1.1;
    } else if (jumpPhase === 'anticipation') {
      // Deep coiled spring crouch before launch: knees bent wide, chest leaned forward, arms pulled back
      const coil = jp * jp;
      target.crouch = 0.14 + 0.16 * coil;
      target.leanX = 0.14 + 0.14 * coil;
      target.headNod = -0.10 * coil;
      target.footSpreadExtra = 0.14;
      target.handTargetL = [-1.24, -0.88 - coil * 0.14, -0.18 - coil * 0.16];
      target.handTargetR = [1.24, -0.88 - coil * 0.14, -0.18 - coil * 0.16];
      target.handCurlL = 0.72;
      target.handCurlR = 0.72;
      target.browLift = -0.06;
      target.browAngle = 0.14;
      target.mouthOpen = 0.42;
      target.mouthSmile = 0.92;
      target.lidUpper = 0.14;
    } else if (jumpPhase === 'rise') {
      // Explosive upward drive: arms pump skyward in joyful V, head tracks upward
      target.crouch = 0;
      target.leanX = -0.10;
      target.headNod = -0.16;
      target.handTargetL = [-1.28, 0.64 + Math.sin(T * 8) * 0.06, 0.40];
      target.handTargetR = [1.28, 0.64 + Math.sin(T * 8) * 0.06, 0.40];
      target.handCurlL = 0.10;
      target.handCurlR = 0.10;
      target.mouthOpen = 0.84;
      target.mouthSmile = 1.0;
      target.mouthRound = 0;
      target.browLift = 0.34;
      target.lidUpper = -0.06;
      target.pupilScale = 1.14;
    } else if (jumpPhase === 'apex') {
      // Weightless hang-time joy: arms spread wide, cheerful open grin
      target.leanX = 0.02;
      target.headTiltZ = 0.08;
      target.handTargetL = [-1.48, 0.38 + Math.sin(T * 7) * 0.08, 0.24];
      target.handTargetR = [1.48, 0.38 - Math.sin(T * 7) * 0.08, 0.24];
      target.handCurlL = 0.0;
      target.handCurlR = 0.0;
      target.mouthOpen = 0.88;
      target.mouthSmile = 1.0;
      target.mouthRound = 0;
      target.browLift = 0.38;
      target.lidLower = 0.26;
      target.pupilScale = 1.18;
    } else if (jumpPhase === 'fall') {
      // Descending air drag pulls arms upward; chest leans slightly forward spotting the landing
      const fallFlutter = clamp(Math.abs(ctx.verticalVel ?? 3) * 0.025, 0.04, 0.16);
      target.leanX = 0.14;
      target.headNod = 0.14;
      target.handTargetL = [-1.34, 0.56 + Math.sin(T * 14) * fallFlutter, 0.18];
      target.handTargetR = [1.34, 0.56 - Math.sin(T * 14) * fallFlutter, 0.18];
      target.handCurlL = 0.0;
      target.handCurlR = 0.0;
      target.mouthOpen = 0.72;
      target.mouthSmile = 0.94;
      target.browLift = 0.30;
      target.lidUpper = 0.06;
      target.pupilScale = 1.08;
    } else if (jumpPhase === 'recover') {
      // Plush impact absorption: knee-bend dip & arms fling out for balance, decaying smoothly upright
      const impactEnv = Math.sin(Math.PI * Math.min(1, jp * 1.18)) * (1 - jp * 0.35);
      target.crouch = 0.28 * impactEnv;
      target.leanX = 0.22 * impactEnv;
      target.headNod = 0.12 * impactEnv;
      target.footSpreadExtra = 0.16 * impactEnv;
      target.handTargetL = [-1.38, -0.58 - impactEnv * 0.22, 0.42];
      target.handTargetR = [1.38, -0.58 - impactEnv * 0.22, 0.42];
      target.handCurlL = 0.35;
      target.handCurlR = 0.35;
      target.lidLower = 0.32 * impactEnv;
      target.lidUpper = 0.22 * impactEnv;
      target.mouthOpen = 0.54 + (1 - impactEnv) * 0.18;
      target.mouthSmile = 1.0;
    } else if (ctx.airborne) {
      // Fallback for high drops from mouse release without jumpPhysics phase
      target.handTargetL = [-1.38, 0.46 + Math.sin(T * 13) * 0.16, 0.24];
      target.handTargetR = [1.38, 0.46 - Math.sin(T * 13) * 0.16, 0.24];
      target.handCurlL = 0;
      target.handCurlR = 0;
      target.mouthOpen = 0.80;
      target.mouthSmile = 0.96;
      target.browLift = 0.30;
    }

    if (ctx.talking && a !== 'sleep') {
      target.mouthOpen = Math.max(target.mouthOpen * 0.4, 0.2 + Math.abs(Math.sin(T * 15)) * 0.55);
    }

    // Adorable hide-and-peek pose: hands gripping the card edge, wide curious eyes & upper head peeking out!
    const peek = ctx.peekBehind ?? 'none';
    if (peek === 'top') {
      target.crouch = 0.04;
      target.leanX = 0.06;
      target.headNod = 0.04;
      target.headTiltZ = Math.sin(T * 1.45) * 0.07;
      target.browLift = 0.28 + Math.sin(T * 2.1) * 0.04;
      target.browAngle = 0.08;
      target.pupilScale = 1.20;
      target.lidUpper = -0.06;
      target.lidLower = 0.08;
      target.mouthOpen = 0.18;
      target.mouthSmile = 0.85;
      // Both chubby hands visibly gripping right along the top edge below Mossy's eyes & nose tip!
      target.handTargetL = [-0.74, 0.08 + Math.sin(T * 2.2) * 0.015, 1.05];
      target.handTargetR = [0.74, 0.08 + Math.sin(T * 2.2 + 0.8) * 0.015, 1.05];
      target.handCurlL = 0.62;
      target.handCurlR = 0.62;
    } else if (peek === 'left' || peek === 'right') {
      // Three.js right-handed +Z faces viewer: +rotation.z tilts head LEFT (-X), -rotation.z tilts head RIGHT (+X)!
      const s = peek === 'left' ? 1 : -1;
      target.crouch = 0.02;
      target.leanZ = s * 0.22;
      target.headTiltZ = s * 0.34 + Math.sin(T * 1.65) * 0.04;
      target.twistY = -s * 0.14;
      target.browLift = 0.30 + Math.sin(T * 2.3) * 0.04;
      target.browAngle = 0.06;
      target.pupilScale = 1.22;
      target.lidUpper = -0.06;
      target.lidLower = 0.06;
      target.mouthOpen = 0.14;
      target.mouthSmile = 0.94;
      // Inner hand grips the vertical card border cleanly; outer free hand tucks neatly behind belly (zero floating hand!)
      if (peek === 'left') {
        target.handTargetR = [0.64, 0.26 + Math.sin(T * 2.0) * 0.015, 0.98];
        target.handCurlR = 0.62;
        target.handTargetL = [-0.28, -0.78, -0.22];
        target.handCurlL = 0.92;
      } else {
        target.handTargetL = [-0.64, 0.26 + Math.sin(T * 2.0) * 0.015, 0.98];
        target.handCurlL = 0.62;
        target.handTargetR = [0.28, -0.78, -0.22];
        target.handCurlR = 0.92;
      }
    }

    // Grab, hang & hand-over-hand climb poses (turned around facing the text/card during climb!)
    const grab = ctx.grabState ?? 'none';
    if (grab === 'hang') {
      const sway = Math.sin(T * 5.2);
      target.crouch = 0;
      target.leanX = 0.12;
      target.leanZ = sway * 0.10;
      target.headTiltZ = sway * 0.06;
      target.headNod = -0.22;
      target.handTargetL = [-0.78, 1.24, 0.14];
      target.handTargetR = [0.78, 1.24, 0.14];
      target.handCurlL = 0.88;
      target.handCurlR = 0.88;
      target.browLift = 0.22;
      target.browAngle = -0.18;
      target.pupilScale = 1.12;
      target.mouthOpen = 0.36;
      target.mouthRound = 0.32;
      target.mouthSmile = 0.55;
    } else if (grab === 'climb') {
      const alt = Math.sin(T * 9.8);
      target.crouch = 0.03;
      target.leanX = 0.22;
      target.leanZ = alt * 0.11;
      target.twistY = alt * 0.14;
      target.headNod = -0.20;
      // Alternating overhead pulls (when turned away, hands reach UP into the text ledge ahead!)
      target.handTargetL = [-0.66, 0.64 + Math.max(0, alt) * 0.42, 0.80];
      target.handTargetR = [0.66, 0.64 + Math.max(0, -alt) * 0.42, 0.80];
      target.handCurlL = 0.82;
      target.handCurlR = 0.82;
      target.footLiftL = Math.max(0, -alt) * 0.28;
      target.footLiftR = Math.max(0, alt) * 0.28;
      target.browLift = 0.06;
      target.browAngle = -0.24;
      target.pupilScale = 1.05;
      target.mouthOpen = 0.28;
      target.mouthSmile = 0.65;
    } else if (grab === 'swing') {
      // Front-facing joyful pendulum swing beneath a card's bottom edge with raised arms gripping overhead!
      const swing = ctx.swingAngle ?? Math.sin(T * 4.4) * 0.34;
      const kick = Math.sin(T * 8.4);
      target.crouch = 0;
      target.leanX = -0.04;
      target.leanZ = swing;
      target.headTiltZ = swing * 0.45;
      target.headNod = -0.14;
      target.handTargetL = [-0.74, 1.38, 0.22];
      target.handTargetR = [0.74, 1.38, 0.22];
      target.handCurlL = 0.86;
      target.handCurlR = 0.86;
      target.footLiftL = Math.max(0, kick) * 0.16;
      target.footLiftR = Math.max(0, -kick) * 0.16;
      target.browLift = 0.26;
      target.browAngle = 0.04;
      target.pupilScale = 1.12;
      target.lidUpper = -0.04;
      target.lidLower = 0.08;
      target.mouthOpen = 0.48 + Math.abs(swing) * 0.42;
      target.mouthRound = 0.08;
      target.mouthSmile = 0.92;
    } else if (
      grab === 'sideUpLeft' ||
      grab === 'sideUpRight' ||
      grab === 'sideDownLeft' ||
      grab === 'sideDownRight'
    ) {
      // Real sideways card-edge climb/step-down facing ~79° INTO the vertical border (+Z faces the wall!)
      const isDown = grab === 'sideDownLeft' || grab === 'sideDownRight';
      const dir = isDown ? -1 : 1;
      const alt = Math.sin(T * 8.2 * dir);
      const liftL = Math.max(0, alt);
      const liftR = Math.max(0, -alt);
      const baseHandY = isDown ? 0.36 : 0.22;
      const handSpanY = isDown ? 0.56 : 0.72;
      target.crouch = isDown ? 0.04 : 0.02;
      target.leanX = isDown ? 0.14 : 0.24;
      target.leanZ = alt * (isDown ? 0.06 : 0.09);
      target.twistY = alt * 0.12;
      target.headNod = isDown ? 0.36 : -0.26;
      target.handTargetL = [-0.40, baseHandY + liftL * handSpanY, 0.72];
      target.handTargetR = [0.40, baseHandY + liftR * handSpanY, 0.72];
      target.handCurlL = 0.88;
      target.handCurlR = 0.88;
      target.footLiftL = liftR * 0.32;
      target.footLiftR = liftL * 0.32;
      target.browLift = isDown ? 0.22 : 0.10;
      target.browAngle = isDown ? 0.14 : -0.22;
      target.pupilScale = isDown ? 1.12 : 1.04;
      target.mouthOpen = isDown ? 0.30 : 0.32;
      target.mouthRound = isDown ? 0.36 : 0.06;
      target.mouthSmile = isDown ? 0.32 : 0.72;
    }

    // Rich falling & post-fall recovery facial expressions (shared by big 3D pet AND small roamer!)
    const fallMood = ctx.fallMood ?? 'none';
    if (fallMood === 'fall' && !ctx.carrying) {
      target.lidUpper = -0.22;
      target.lidLower = 0.0;
      target.browLift = 0.46;
      target.browAngle = 0.26;
      target.pupilScale = 0.82;
      target.mouthOpen = 0.80;
      target.mouthRound = 0.78;
      target.mouthSmile = -0.18;
      target.leanX = 0.12;
      target.handTargetL = [-1.42, 0.68 + Math.sin(T * 18) * 0.14, 0.22];
      target.handTargetR = [1.42, 0.68 - Math.sin(T * 18) * 0.14, 0.22];
      target.handCurlL = 0;
      target.handCurlR = 0;
    } else if (fallMood === 'afterFall') {
      const af = clamp(ctx.afterFallProgress ?? 0, 0, 1);
      if (af < 0.36) {
        // Impact wince: squeezed eyes shut, startled frown-grin, deep cushion crouch!
        target.crouch = 0.24;
        target.lidUpper = 0.92;
        target.lidLower = 0.56;
        target.browLift = -0.04;
        target.browAngle = 0.32;
        target.mouthOpen = 0.38;
        target.mouthSmile = 0.12;
        target.headNod = 0.18;
      } else {
        // Relieved dazed shake -> cute sheepish grin!
        const rec = (af - 0.36) / 0.64;
        target.crouch = 0.14 * (1 - rec);
        target.lidUpper = 0.22 * (1 - rec);
        target.lidLower = 0.28;
        target.browLift = 0.20;
        target.browAngle = 0.16 * (1 - rec);
        target.headTiltZ = Math.sin(rec * Math.PI * 3) * 0.16 * (1 - rec);
        target.mouthOpen = 0.58;
        target.mouthSmile = 0.72 + 0.28 * rec;
      }
    } else if (fallMood === 'fear' && !ctx.carrying) {
      // Startled fear/worry: wide eyes, shrunk pupils, pinched high brows, shivering tremor & raised fists!
      target.crouch = 0.08;
      target.lidUpper = -0.28;
      target.lidLower = 0.0;
      target.browLift = 0.44;
      target.browAngle = 0.42;
      target.pupilScale = 0.72;
      target.mouthOpen = 0.56;
      target.mouthRound = 0.72;
      target.mouthSmile = -0.35;
      target.leanZ = Math.sin(T * 34) * 0.045;
      target.headTiltZ = Math.cos(T * 28) * 0.04;
      target.handTargetL = [-0.62, 0.24 + Math.sin(T * 24) * 0.025, 0.96];
      target.handTargetR = [0.62, 0.24 - Math.sin(T * 24) * 0.025, 0.96];
      target.handCurlL = 0.78;
      target.handCurlR = 0.78;
    }

    // Autonomous blinking
    if (T > this.blinkAt) {
      this.blinkEnd = T + 0.14;
      this.blinkAt = T + rand(2.2, 5.4);
    }
    if (T < this.blinkEnd && a !== 'sleep' && a !== 'surprised') {
      target.lidUpper = 1.0;
      target.lidLower = 0.28;
    }

    // Exponential damping cross-fade for buttery transitions between states
    const c = this.current;
    const spFast = 18;
    const spMed = 11;
    const spSlow = 7;

    c.mouthOpen = damp(c.mouthOpen, target.mouthOpen, spFast, dt);
    c.mouthSmile = damp(c.mouthSmile, target.mouthSmile, spMed, dt);
    c.mouthRound = damp(c.mouthRound, target.mouthRound, spFast, dt);
    c.chewPhase = target.chewPhase;
    c.lidUpper = damp(c.lidUpper, target.lidUpper, T < this.blinkEnd ? 34 : 20, dt);
    c.lidLower = damp(c.lidLower, target.lidLower, 22, dt);
    c.winkSide = target.winkSide;
    c.browLift = damp(c.browLift, target.browLift, spMed, dt);
    c.browAngle = damp(c.browAngle, target.browAngle, spMed, dt);
    c.pupilScale = damp(c.pupilScale, target.pupilScale, spFast, dt);
    c.cryAmount = damp(c.cryAmount, target.cryAmount, spMed, dt);
    c.bopY = damp(c.bopY, target.bopY, spFast, dt);
    c.crouch = damp(c.crouch, target.crouch, spMed, dt);
    c.leanX = damp(c.leanX, target.leanX, spSlow, dt);
    c.leanZ = damp(c.leanZ, target.leanZ, spMed, dt);
    c.twistY = damp(c.twistY, target.twistY, spMed, dt);
    c.headNod = damp(c.headNod, target.headNod, spMed, dt);
    c.headTiltZ = damp(c.headTiltZ, target.headTiltZ, spSlow, dt);

    for (let i = 0; i < 3; i++) {
      c.handTargetL[i] = damp(c.handTargetL[i]!, target.handTargetL[i]!, spMed, dt);
      c.handTargetR[i] = damp(c.handTargetR[i]!, target.handTargetR[i]!, spMed, dt);
    }
    c.handCurlL = damp(c.handCurlL, target.handCurlL, spMed, dt);
    c.handCurlR = damp(c.handCurlR, target.handCurlR, spMed, dt);
    c.handScalePeek = damp(c.handScalePeek, target.handScalePeek, spMed, dt);
    c.footLiftL = damp(c.footLiftL, target.footLiftL, spFast, dt);
    c.footLiftR = damp(c.footLiftR, target.footLiftR, spFast, dt);
    c.footSpreadExtra = damp(c.footSpreadExtra, target.footSpreadExtra, spSlow, dt);
    c.footReachExtra = damp(c.footReachExtra, target.footReachExtra, spSlow, dt);
    c.breathAmp = damp(c.breathAmp, target.breathAmp, 4, dt);
    c.breathRate = damp(c.breathRate, target.breathRate, 4, dt);

    return c;
  }
}
