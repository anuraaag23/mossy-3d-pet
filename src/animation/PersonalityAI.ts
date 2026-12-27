import type { MoodLabel, NeedsState, PersonalityTraits, PetAction } from '../core/types';
import { pick } from '../core/math';
import { BehaviorBrain, getTimeBand, type BondStats } from './BehaviorBrain';

export interface AiDecision {
  action: PetAction;
  duration: number;
  line?: string | undefined;
  targetX?: number | undefined;
  targetZ?: number | undefined;
  run?: boolean | undefined;
  spawnBall?: boolean | undefined;
}

/** Computes Mossy's mood label: strictly Happy or Excited, plus Sleeping and rare poke Crying. */
export function computeMoodLabel(
  action: PetAction,
  _needs: NeedsState,
): MoodLabel {
  void _needs;
  if (action === 'cry') return 'Crying';
  if (action === 'sleep') return 'Sleeping';
  if (
    action === 'dance' ||
    action === 'clap' ||
    action === 'jump' ||
    action === 'run' ||
    action === 'play' ||
    action === 'laugh' ||
    action === 'giggle' ||
    action === 'spin' ||
    action === 'bubbles' ||
    action === 'party' ||
    action === 'sing'
  ) {
    return 'Excited';
  }
  return 'Happy';
}

/**
 * Utility-based autonomous personality AI.
 * Balances persistent needs (hunger, energy, fun, love) with unique character traits
 * and controlled randomness so Mossy feels alive without becoming predictable.
 */
export class PersonalityAI {
  private lastAction: PetAction = 'idle';
  private readonly brain: BehaviorBrain;

  constructor(brain: BehaviorBrain = new BehaviorBrain()) {
    this.brain = brain;
  }

  public chooseNext(
    needs: NeedsState,
    traits: PersonalityTraits,
    walkLimitX: number,
    rng: () => number = Math.random,
  ): AiDecision {
    const candidates: Array<{ weight: number; make: () => AiDecision }> = [
      {
        weight: 0.55,
        make: () => ({
          action: 'walk',
          duration: 4.5 + rng() * 2.5,
          targetX: (rng() * 2 - 1) * Math.max(0.8, walkLimitX),
          targetZ: (rng() * 1.4 - 0.7),
          line: rng() < 0.32 ? pick(['Exploring!', 'Ooh, what is over here?', 'Strolling around...']) : undefined,
        }),
      },
      {
        weight: 0.25 * traits.playful,
        make: () => ({
          action: 'run',
          duration: 3.2,
          run: true,
          targetX: (rng() * 2 - 1) * Math.max(0.8, walkLimitX),
          targetZ: rng() * 1.0 - 0.3,
          line: rng() < 0.5 ? 'Zoomies!' : undefined,
        }),
      },
      {
        weight: 0.38 * traits.curious,
        make: () => ({
          action: 'curious',
          duration: 3.6,
          line: rng() < 0.5 ? pick(['What are you up to?', 'I see you!', 'Hmm?']) : undefined,
        }),
      },
      {
        weight: 0.22 * traits.affectionate,
        make: () => ({
          action: 'wave',
          duration: 2.3,
          line: rng() < 0.55 ? pick(['Hey friend!', 'Hi hi!']) : undefined,
        }),
      },
      {
        weight: 0.22 * traits.lazy,
        make: () => ({
          action: 'sit',
          duration: 5.5,
          line: rng() < 0.35 ? 'Cozy little rest.' : undefined,
        }),
      },
      {
        weight: 0.20,
        make: () => ({
          action: 'stretch',
          duration: 2.8,
          line: rng() < 0.4 ? 'Biiig stretch!' : undefined,
        }),
      },
      {
        weight: 0.16,
        make: () => ({
          action: 'scratch',
          duration: 2.8,
          line: rng() < 0.35 ? 'Fluffy itch!' : undefined,
        }),
      },
      {
        weight: 0.28 * traits.playful,
        make: () => ({
          action: 'wink',
          duration: 1.5,
          line: rng() < 0.5 ? pick(['Boop!', 'Play with me!', 'Hehe!']) : undefined,
        }),
      },
      {
        weight: 0.24 * traits.playful,
        make: () => ({
          action: 'giggle',
          duration: 1.8,
          line: rng() < 0.45 ? pick(['Teehee!', 'I feel silly!']) : undefined,
        }),
      },
      {
        weight: 0.18 * traits.playful,
        make: () => ({
          action: 'peekaboo',
          duration: 3.0,
          line: 'Peekaboo!',
        }),
      },
      {
        weight: 0.16 * traits.playful,
        make: () => ({
          action: 'clap',
          duration: 2.1,
          line: 'Yay!',
        }),
      },
      {
        weight: 0.18 * traits.playful * (needs.energy > 0.3 ? 1 : 0.15),
        make: () => ({
          action: 'play',
          duration: 12,
          spawnBall: true,
          line: 'Ball time!',
        }),
      },
      {
        weight: needs.fun > 0.55 ? 0.20 : 0.04,
        make: () => ({
          action: 'sing',
          duration: 3.2,
          line: 'La la laa ♪',
        }),
      },
      {
        weight: needs.energy < 0.55 ? 0.28 : 0.08,
        make: () => ({
          action: 'yawn',
          duration: 2.4,
          line: rng() < 0.5 ? '*yawn*' : undefined,
        }),
      },
      // Need-driven high priority urges
      {
        weight: needs.hunger > 0.55 ? needs.hunger * 3.0 : 0,
        make: () => ({
          action: 'beg',
          duration: 4.0,
          line: pick(['Tummy rumble... cookie?', 'Snack time maybe?']),
        }),
      },
      {
        weight: needs.energy < 0.28 ? (1 - needs.energy) * 3.2 : 0,
        make: () => ({
          action: 'sleep',
          duration: 18 + (1 - needs.energy) * 28,
          line: 'Getting sleepy... Zzz',
        }),
      },
      {
        weight: needs.love < 0.38 ? 1.8 : 0,
        make: () => ({
          action: 'beg',
          duration: 3.8,
          line: 'Pet me? I miss you!',
        }),
      },
      {
        weight: needs.fun < 0.4 && needs.energy > 0.25 ? 1.4 : 0,
        make: () => ({
          action: 'play',
          duration: 11,
          spawnBall: true,
          line: 'Wanna play?',
        }),
      },
    ];

    // Penalize immediate repetition to keep behavior natural
    const weighted = candidates.map((c) => {
      const sample = c.make();
      const mult = sample.action === this.lastAction ? 0.2 : 1.0;
      return { w: c.weight * mult, d: sample };
    });

    const total = weighted.reduce((acc, item) => acc + item.w, 0);
    if (total <= 0) {
      this.lastAction = 'look';
      return { action: 'look', duration: 2.2 };
    }

    let r = rng() * total;
    for (const item of weighted) {
      r -= item.w;
      if (r <= 0 && item.w > 0) {
        this.lastAction = item.d.action;
        return item.d;
      }
    }
    const fallback = weighted[0]!.d;
    this.lastAction = fallback.action;
    return fallback;
  }

  /** Time-of-day, bond & anti-repetition aware pick across all 32 trained behaviors. */
  public chooseTrained(
    needs: NeedsState,
    bond: BondStats,
    walkLimitX: number,
    rng: () => number = Math.random,
  ): AiDecision {
    const { behavior, line } = this.brain.chooseTrainedBehavior(needs, bond, getTimeBand(), rng);
    this.lastAction = behavior.action;
    const isMove = behavior.action === 'walk' || behavior.action === 'run';
    return {
      action: behavior.action,
      duration: behavior.duration,
      line,
      targetX: isMove ? (rng() * 2 - 1) * Math.max(0.8, walkLimitX) : undefined,
      targetZ: isMove ? rng() * 1.2 - 0.6 : undefined,
      run: behavior.action === 'run',
      spawnBall: behavior.action === 'play',
    };
  }

  /** Computes welcome-back line when user returns after being away. */
  public welcomeBackLine(hoursAway: number, bond?: BondStats): string | null {
    if (hoursAway < 0.25) return null;
    if (bond) {
      return this.brain.welcomeLine(hoursAway, bond);
    }
    if (hoursAway > 4) return 'You came back! I missed you so much!';
    return 'Welcome back, friend! Ready to hang out?';
  }
}
