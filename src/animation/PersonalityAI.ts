import type { MoodLabel, NeedsState, PersonalityTraits, PetAction } from '../core/types';
import { BehaviorBrain, getTimeBand, type BondStats } from './BehaviorBrain';

function pickWithRng<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.min(items.length - 1, Math.max(0, Math.floor(rng() * items.length)));
  return items[idx] as T;
}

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
    const candidates: Array<{ action: PetAction; weight: number; make: () => AiDecision }> = [
      {
        action: 'walk',
        weight: 0.55,
        make: () => ({
          action: 'walk',
          duration: 4.5 + rng() * 2.5,
          targetX: (rng() * 2 - 1) * Math.max(0.8, walkLimitX),
          targetZ: (rng() * 1.4 - 0.7),
          line: rng() < 0.32 ? pickWithRng(['Exploring!', 'Ooh, what is over here?', 'Strolling around...'], rng) : undefined,
        }),
      },
      {
        action: 'run',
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
        action: 'curious',
        weight: 0.38 * traits.curious,
        make: () => ({
          action: 'curious',
          duration: 3.6,
          line: rng() < 0.5 ? pickWithRng(['What are you up to?', 'I see you!', 'Hmm?'], rng) : undefined,
        }),
      },
      {
        action: 'wave',
        weight: 0.22 * traits.affectionate,
        make: () => ({
          action: 'wave',
          duration: 2.3,
          line: rng() < 0.55 ? pickWithRng(['Hey friend!', 'Hi hi!'], rng) : undefined,
        }),
      },
      {
        action: 'sit',
        weight: 0.22 * traits.lazy,
        make: () => ({
          action: 'sit',
          duration: 5.5,
          line: rng() < 0.35 ? 'Cozy little rest.' : undefined,
        }),
      },
      {
        action: 'stretch',
        weight: 0.20,
        make: () => ({
          action: 'stretch',
          duration: 2.8,
          line: rng() < 0.4 ? 'Biiig stretch!' : undefined,
        }),
      },
      {
        action: 'scratch',
        weight: 0.16,
        make: () => ({
          action: 'scratch',
          duration: 2.8,
          line: rng() < 0.35 ? 'Fluffy itch!' : undefined,
        }),
      },
      {
        action: 'wink',
        weight: 0.28 * traits.playful,
        make: () => ({
          action: 'wink',
          duration: 1.5,
          line: rng() < 0.5 ? pickWithRng(['Boop!', 'Play with me!', 'Hehe!'], rng) : undefined,
        }),
      },
      {
        action: 'giggle',
        weight: 0.24 * traits.playful,
        make: () => ({
          action: 'giggle',
          duration: 1.8,
          line: rng() < 0.45 ? pickWithRng(['Teehee!', 'I feel silly!'], rng) : undefined,
        }),
      },
      {
        action: 'peekaboo',
        weight: 0.18 * traits.playful,
        make: () => ({
          action: 'peekaboo',
          duration: 3.0,
          line: 'Peekaboo!',
        }),
      },
      {
        action: 'clap',
        weight: 0.16 * traits.playful,
        make: () => ({
          action: 'clap',
          duration: 2.1,
          line: 'Yay!',
        }),
      },
      {
        action: 'play',
        weight: 0.18 * traits.playful * (needs.energy > 0.3 ? 1 : 0.15),
        make: () => ({
          action: 'play',
          duration: 12,
          spawnBall: true,
          line: 'Ball time!',
        }),
      },
      {
        action: 'sing',
        weight: needs.fun > 0.55 ? 0.20 : 0.04,
        make: () => ({
          action: 'sing',
          duration: 3.2,
          line: 'La la laa ♪',
        }),
      },
      {
        action: 'yawn',
        weight: needs.energy < 0.55 ? 0.28 : 0.08,
        make: () => ({
          action: 'yawn',
          duration: 2.4,
          line: rng() < 0.5 ? '*yawn*' : undefined,
        }),
      },
      // Need-driven high priority urges
      {
        action: 'beg',
        weight: needs.hunger > 0.55 ? needs.hunger * 3.0 : 0,
        make: () => ({
          action: 'beg',
          duration: 4.0,
          line: pickWithRng(['Tummy rumble... cookie?', 'Snack time maybe?'], rng),
        }),
      },
      {
        action: 'sleep',
        weight: needs.energy < 0.28 ? (1 - needs.energy) * 3.2 : 0,
        make: () => ({
          action: 'sleep',
          duration: 18 + (1 - needs.energy) * 28,
          line: 'Getting sleepy... Zzz',
        }),
      },
      {
        action: 'beg',
        weight: needs.love < 0.38 ? 1.8 : 0,
        make: () => ({
          action: 'beg',
          duration: 3.8,
          line: 'Pet me? I miss you!',
        }),
      },
      {
        action: 'play',
        weight: needs.fun < 0.4 && needs.energy > 0.25 ? 1.4 : 0,
        make: () => ({
          action: 'play',
          duration: 11,
          spawnBall: true,
          line: 'Wanna play?',
        }),
      },
    ];

    // Penalize immediate repetition and evaluate make() ONLY for the chosen candidate (strict seeded RNG!)
    const weighted = candidates.map((c) => ({
      w: c.weight * (c.action === this.lastAction ? 0.2 : 1.0),
      make: c.make,
    }));

    const total = weighted.reduce((acc, item) => acc + item.w, 0);
    if (total <= 0) {
      this.lastAction = 'look';
      return { action: 'look', duration: 2.2 };
    }

    let r = rng() * total;
    for (const item of weighted) {
      r -= item.w;
      if (r <= 0 && item.w > 0) {
        const picked = item.make();
        this.lastAction = picked.action;
        return picked;
      }
    }
    const fallback = weighted[0]!.make();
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
