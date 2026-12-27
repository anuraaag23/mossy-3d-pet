import type { NeedsState, PetAction, TouchZone } from '../core/types';

export type TimeBand = 'dawn' | 'morning' | 'midday' | 'afternoon' | 'evening' | 'lateNight';
export type BondTier = 'curious' | 'friendly' | 'pal' | 'bestie';
export type MoodTier = 'sleepy' | 'calm' | 'happy' | 'excited';
export type PokeStage = 'quiet' | 'notice' | 'annoyed' | 'meltdown';

export type SurfaceContext =
  | 'headline'
  | 'card'
  | 'image'
  | 'slide'
  | 'text'
  | 'darkSurface'
  | 'brightSurface'
  | 'warmSurface'
  | 'coolSurface'
  | 'floor';

export interface BondStats {
  interactions: number;
  sessions: number;
  pets: number;
  feeds: number;
  plays: number;
  pokes: number;
  lastSeenAt: number;
}

export interface TrainedBehavior {
  id: string;
  action: PetAction;
  duration: number;
  weight: number;
  tags: readonly string[];
  preferredBands?: readonly TimeBand[];
  minEnergy?: number;
  lines: readonly string[];
}

export interface PokeDecision {
  stage: PokeStage;
  streakCount: number;
  /** True only when a gentle spaced click should play a mild expressive cue (not every single click!). */
  express: boolean;
  /** Optional subtle action override (null = pure physical squish + blink only!). */
  action: PetAction | null;
  duration: number;
  line: string | null;
  shouldCry: boolean;
  shouldEscape: boolean;
}

export interface ChatResponse {
  action: PetAction | null;
  reply: string;
  command?:
    | 'wave'
    | 'dance'
    | 'backflip'
    | 'jump'
    | 'bubbles'
    | 'party'
    | 'spin'
    | 'sing'
    | 'cry'
    | 'clap'
    | 'wink'
    | 'sneeze'
    | 'cuddle'
    | 'stretch'
    | 'sit'
    | 'peekaboo'
    | 'run'
    | 'laugh'
    | 'feed'
    | 'play'
    | 'sleep'
    | 'pet'
    | 'surprised';
}

export function getTimeBand(date: Date = new Date()): TimeBand {
  const h = date.getHours();
  if (h >= 5 && h < 8) return 'dawn';
  if (h >= 8 && h < 12) return 'morning';
  if (h >= 12 && h < 15) return 'midday';
  if (h >= 15 && h < 18) return 'afternoon';
  if (h >= 18 && h < 22) return 'evening';
  return 'lateNight';
}

export function getBondTier(stats: BondStats): BondTier {
  if (stats.interactions >= 150) return 'bestie';
  if (stats.interactions >= 50) return 'pal';
  if (stats.interactions >= 15) return 'friendly';
  return 'curious';
}

export function getMoodTier(needs: NeedsState, band: TimeBand): MoodTier {
  if (needs.energy < 0.28 || (band === 'lateNight' && needs.energy < 0.55)) return 'sleepy';
  if (needs.fun > 0.72 && needs.energy > 0.55) return 'excited';
  if (needs.love > 0.5 && needs.hunger < 0.72) return 'happy';
  return 'calm';
}

/** 32 distinct authored behavioral skills & micro-routines with rich variation pools. */
export const TRAINED_BEHAVIORS: readonly TrainedBehavior[] = [
  {
    id: 'morningStretch',
    action: 'stretch',
    duration: 2.9,
    weight: 1.0,
    tags: ['cozy', 'body'],
    preferredBands: ['dawn', 'morning'],
    lines: ['Biiig stretch!', 'Ooh, my fluff feels loose!', 'Up, up, reach!', 'Morning limber-up!'],
  },
  {
    id: 'curiousLook',
    action: 'look',
    duration: 2.4,
    weight: 1.1,
    tags: ['curious', 'idle'],
    lines: ['Ooh, what is that?', 'Checking the corners...', 'Hmm, interesting!', 'Did something blink?'],
  },
  {
    id: 'headScratch',
    action: 'scratch',
    duration: 2.7,
    weight: 0.9,
    tags: ['idle', 'cozy'],
    lines: ['Fluffy itch!', 'Right behind the tuft!', 'Scritch scritch!', 'Tickly crown hair!'],
  },
  {
    id: 'cozyYawn',
    action: 'yawn',
    duration: 2.5,
    weight: 0.85,
    tags: ['sleepy', 'cozy'],
    preferredBands: ['evening', 'lateNight', 'dawn'],
    lines: ['*yaaawn*', 'Tiny sleepy roar...', 'Cozy eyelids...', 'Just resting my eyes!'],
  },
  {
    id: 'friendlyWave',
    action: 'wave',
    duration: 2.2,
    weight: 1.0,
    tags: ['social', 'happy'],
    lines: ['Hey friend!', 'Hi hi!', 'Over here!', 'Sending fluffy waves!'],
  },
  {
    id: 'doubleWink',
    action: 'wink',
    duration: 1.5,
    weight: 0.95,
    tags: ['playful', 'cheeky'],
    lines: ['Wink wink!', 'Secret signal!', 'Hehe, saw you!', 'Right back atcha!'],
  },
  {
    id: 'giggleBounce',
    action: 'giggle',
    duration: 1.9,
    weight: 0.95,
    tags: ['playful', 'happy'],
    lines: ['Teehee!', 'I feel bouncy!', 'Silly mood unlocked!', 'Giggle wiggle!'],
  },
  {
    id: 'bellyLaugh',
    action: 'laugh',
    duration: 2.2,
    weight: 0.75,
    tags: ['happy', 'excited'],
    minEnergy: 0.35,
    lines: ['Hahaha, too funny!', 'My belly is shaking!', 'Stop, I am giggling!'],
  },
  {
    id: 'proudClap',
    action: 'clap',
    duration: 2.1,
    weight: 0.8,
    tags: ['excited', 'social'],
    lines: ['Yay! Bravo!', 'Clap clap clap!', 'We make a great team!'],
  },
  {
    id: 'twirlSpin',
    action: 'spin',
    duration: 1.7,
    weight: 0.85,
    tags: ['excited', 'trick'],
    minEnergy: 0.4,
    lines: ['Spin cycle!', 'Round and round!', 'Fluff tornado!', 'Dizzy style!'],
  },
  {
    id: 'tinyZoomies',
    action: 'run',
    duration: 3.1,
    weight: 0.8,
    tags: ['excited', 'move'],
    minEnergy: 0.48,
    lines: ['Zoomies!', 'Fast fluff coming through!', 'Catch me if you can!'],
  },
  {
    id: 'happyStroll',
    action: 'walk',
    duration: 4.5,
    weight: 1.25,
    tags: ['move', 'curious'],
    lines: ['Exploring!', 'Tip-toe patrol!', 'Just checking the view.', 'Stroll time!'],
  },
  {
    id: 'grooveDance',
    action: 'dance',
    duration: 3.6,
    weight: 0.75,
    tags: ['excited', 'music'],
    minEnergy: 0.42,
    lines: ['Dance break!', 'Feel that groove!', 'Tiny feet boogie!', 'Watch these moves!'],
  },
  {
    id: 'melodyHum',
    action: 'sing',
    duration: 3.1,
    weight: 0.7,
    tags: ['music', 'happy'],
    lines: ['La la laa ♪', 'Doo-bee-doo ♪', 'My little green song!', 'Hum hum hum ♪'],
  },
  {
    id: 'bubbleChase',
    action: 'bubbles',
    duration: 3.8,
    weight: 0.65,
    tags: ['playful', 'fx'],
    minEnergy: 0.35,
    lines: ['Bubbles!!', 'Pop-pop-pop!', 'Floating rainbows!', 'Shiny orbs!'],
  },
  {
    id: 'confettiCheer',
    action: 'party',
    duration: 3.4,
    weight: 0.55,
    tags: ['excited', 'fx'],
    minEnergy: 0.45,
    lines: ['Confetti time!', 'Mini celebration!', 'Yay for today!'],
  },
  {
    id: 'bunnyHop',
    action: 'jump',
    duration: 1.4,
    weight: 0.9,
    tags: ['trick', 'move'],
    minEnergy: 0.4,
    lines: ['Boing!', 'Hop hop!', 'Airborne fluff!', 'Springy toes!'],
  },
  {
    id: 'peekabooTease',
    action: 'peekaboo',
    duration: 2.8,
    weight: 0.85,
    tags: ['hide', 'playful'],
    lines: ['Peekaboo!', 'Bet you missed me!', 'Now you see me!', 'Surprise fluff!'],
  },
  {
    id: 'cozySit',
    action: 'sit',
    duration: 4.8,
    weight: 0.9,
    tags: ['cozy', 'idle'],
    lines: ['Cozy little rest.', 'Tiny sit break.', 'Comfy spot found!', 'Just vibing here.'],
  },
  {
    id: 'cuteSneeze',
    action: 'sneeze',
    duration: 1.7,
    weight: 0.5,
    tags: ['micro', 'silly'],
    lines: ['*achoo!*', 'Tickly dust!', 'Phew, excuuuse me!', 'Sniffle pop!'],
  },
  {
    id: 'curiousTilt',
    action: 'curious',
    duration: 3.1,
    weight: 1.0,
    tags: ['curious', 'social'],
    lines: ['What are you working on?', 'Need a tiny helper?', 'I am listening!', 'Ooh, intriguing!'],
  },
  {
    id: 'sweetCuddle',
    action: 'cuddle',
    duration: 2.4,
    weight: 0.75,
    tags: ['bond', 'cozy'],
    lines: ['Sending warm squish!', 'Best buddy vibes!', 'Cozy heart puff!'],
  },
  {
    id: 'ballToss',
    action: 'play',
    duration: 10.0,
    weight: 0.65,
    tags: ['playful', 'toy'],
    minEnergy: 0.35,
    lines: ['Ball time!', 'Let us bounce it!', 'Ooh, shiny ball!'],
  },
  {
    id: 'snackCraving',
    action: 'beg',
    duration: 3.6,
    weight: 0.6,
    tags: ['need', 'cute'],
    lines: ['Tummy rumble... cookie?', 'Snack break maybe?', 'Smells like crumbs!'],
  },
  {
    id: 'gaspReaction',
    action: 'surprised',
    duration: 1.4,
    weight: 0.55,
    tags: ['micro', 'expressive'],
    lines: ['Ooh!', 'Did you see that?!', 'Whoa, cool!', 'Blink blink!'],
  },
  {
    id: 'tinyNoShake',
    action: 'no',
    duration: 1.5,
    weight: 0.45,
    tags: ['sassy', 'micro'],
    lines: ['Hmm, nope!', 'Maybe later!', 'Nuh-uh, comfy right here!'],
  },
  {
    id: 'sleepyNap',
    action: 'sleep',
    duration: 18.0,
    weight: 0.35,
    tags: ['sleepy', 'need'],
    preferredBands: ['lateNight'],
    lines: ['Getting sleepy... Zzz', 'Tiny power nap...', 'Dreaming of cookies...'],
  },
  {
    id: 'backflipFlex',
    action: 'jump',
    duration: 1.45,
    weight: 0.5,
    tags: ['trick', 'excited'],
    minEnergy: 0.55,
    lines: ['Backflip check!', 'Watch the toes!', 'Ten out of ten!'],
  },
  {
    id: 'proudStrut',
    action: 'walk',
    duration: 3.8,
    weight: 0.7,
    tags: ['fashion', 'move'],
    lines: ['Looking extra fluffy!', 'Runway waddle!', 'Strut strut!'],
  },
  {
    id: 'cornerPeeker',
    action: 'peekaboo',
    duration: 2.5,
    weight: 0.65,
    tags: ['hide', 'cheeky'],
    lines: ['Corner watch duty!', 'Spy mode on!', 'Shh, secret spot!'],
  },
  {
    id: 'cardSwing',
    action: 'giggle',
    duration: 2.6,
    weight: 0.6,
    tags: ['acrobatic', 'playful'],
    minEnergy: 0.45,
    lines: ['Wheee! Swinging!', 'Hang tight!', 'Card trapeze!'],
  },
  {
    id: 'tinyBow',
    action: 'wave',
    duration: 2.0,
    weight: 0.65,
    tags: ['social', 'cute'],
    lines: ['Thank you, thank you!', 'At your service!', 'Happy to be here!'],
  },
];

const BAND_OPENERS: Record<TimeBand, readonly string[]> = {
  dawn: ['Early bird!', 'Sunrise fluff!', 'Quiet dawn vibes —'],
  morning: ['Good morning!', 'Fresh start!', 'Bright day!'],
  midday: ['Midday check-in!', 'High-energy noon!', 'Sunny break —'],
  afternoon: ['Afternoon vibes!', 'Keep rolling!', 'Cozy stretch time —'],
  evening: ['Evening glow!', 'Winding down!', 'Golden hour!'],
  lateNight: ['Late-night buddy!', 'Shh, quiet hours...', 'Moonlight fluff —'],
};

const BOND_TAGS: Record<BondTier, readonly string[]> = {
  curious: ['nice to hang out!', 'this is cozy.', 'got any snacks?'],
  friendly: ['glad you stopped by!', 'you are fun!', 'buddy check!'],
  pal: ['missed hanging out!', 'favorite human alert!', 'ready for tricks!'],
  bestie: ['bestie forever!', 'my #1 hooman!', 'always cheering for you!'],
};

const SURFACE_QUIPS: Record<SurfaceContext, readonly string[]> = {
  headline: ['Big bold title!', 'Top-shelf view up here!', 'King of the headline!'],
  card: ['Comfy card corner!', 'Prime fluffy real estate!', 'Nice crisp edges here!'],
  image: ['Ooh, pretty colors!', 'Living inside the gallery!', 'Best frame in town!'],
  slide: ['Slide show surfer!', 'Next slide whenever you want!', 'Smooth carousel stage!'],
  text: ['Reading right over your words!', 'Careful, ticklish letters!', 'Story-time perch!'],
  darkSurface: ['Stealth dark mode!', 'Cozy midnight vibes!', 'Camo mode looks slick here!'],
  brightSurface: ['So bright and fresh!', 'Crisp clean air up here!', 'Soft daylight bounce!'],
  warmSurface: ['Toasty sunset glow!', 'Feels like peach sunshine!', 'Warm and cuddly hue!'],
  coolSurface: ['Cool ocean breeze!', 'Refreshing blue tint!', 'Chill vibe unlocked!'],
  floor: ['Grounded and strolling!', 'Scanning for a card to hop!', 'Floor patrol active!'],
};

const ZONE_STAGE_LINES: Record<TouchZone, Record<PokeStage, readonly string[]>> = {
  head: {
    quiet: ['*soft purr*', 'Ooh, cozy.', 'Nice pats.'],
    notice: ['Pat pat?', 'Ooh, my tuft!', 'Again? Hehe!'],
    annoyed: ['Hey, my hair is messy!', 'Whoa, gentle on the head!', 'Careful of the tuft!'],
    meltdown: ['Too many bonks! *sniff*', 'Aww, stop head-poking!'],
  },
  nose: {
    quiet: ['*tiny twitch*', 'Boop.', '*sniff*'],
    notice: ['Boop again?', 'Tickles my nose!', 'Watch out — might sneeze!'],
    annoyed: ['Hey! No nose spam!', 'My snoot needs a break!', 'Quit booping so fast!'],
    meltdown: ['*achoo!* Too many boops! *sniff*', 'Stop poking my nose!'],
  },
  eye: {
    quiet: ['*blink*', 'Ooh!', '*squint*'],
    notice: ['Blink blink!', 'Whoa, close call!', 'Careful of my eyes!'],
    annoyed: ['Hey! Keep fingers off my eyes!', 'Ow, blinking fast here!', 'No eye poking!'],
    meltdown: ['My eyes are watering! Stop!', '*sniff* Too rough!'],
  },
  stomach: {
    quiet: ['*squish*', 'Ooh, soft.', 'Hehe.'],
    notice: ['Ticklish tummy!', 'Poke poke? Wait —', 'Belly radar triggered!'],
    annoyed: ['Whoa, stop belly-poking!', 'Hey, not a button!', 'Tummy timeout please!'],
    meltdown: ['Okay stop! Too much poking! *sniff*', 'Hmph! Hiding my belly!'],
  },
  hand: {
    quiet: ['*squeeze*', 'Tiny fist bump.', 'Hey.'],
    notice: ['High five again?', 'Tag, you are it!', 'Hold on!'],
    annoyed: ['Whoa, let my paw rest!', 'Too many taps on my hand!', 'Easy there!'],
    meltdown: ['Ouch, too rough! *sniff*', 'Hmph, keeping hands tucked!'],
  },
  foot: {
    quiet: ['*toe wiggle*', 'Tickle.', 'Beep.'],
    notice: ['Hey, my toes!', 'Watch the feet!', 'Silly foot tap!'],
    annoyed: ['Stop poking my toes!', 'Careful, I will hop away!', 'Toes off limits!'],
    meltdown: ['Okay, running away! *sniff*', 'Too much toe poking!'],
  },
  body: {
    quiet: ['*boing*', '*squish*', 'Hm?'],
    notice: ['Poke poke?', 'I felt that!', 'Hey, you there?'],
    annoyed: ['Hey! Continuous poking alert!', 'Whoa, slow down!', 'Stop poking so much!'],
    meltdown: ['Too much poking! Going to hide!', '*sniff* Give me a breather!'],
  },
  ball: {
    quiet: ['Boing!', 'Nice tap!', 'Ball!'],
    notice: ['Roll it!', 'Let us bounce!', 'Catch!'],
    annoyed: ['Whoa, fast ball!', 'Easy!', 'Ducking!'],
    meltdown: ['Too wild!', 'Ball timeout!'],
  },
};

/**
 * Deterministic anti-spam poke & click escalation tracker.
 * - Occasional spaced single clicks stay subtle (`quiet`) and do NOT fire loud actions every click.
 * - Continuous rapid poking inside a rolling window escalates smoothly:
 *   quiet (1-2) -> notice (3-4) -> annoyed (5-6) -> meltdown (7+).
 */
export class PokeEscalationTracker {
  private hits: number[] = [];
  private lastLoudAt = -100;
  private lastCasualExpressAt = -100;
  private casualSeq = 0;

  /** Window in seconds over which rapid clicks count as continuous poking. */
  public readonly windowSec: number;

  constructor(windowSec = 3.8) {
    this.windowSec = windowSec;
  }

  public reset(): void {
    this.hits = [];
    this.lastLoudAt = -100;
    this.lastCasualExpressAt = -100;
  }

  public get streak(): number {
    return this.hits.length;
  }

  public registerPoke(nowSec: number, zone: TouchZone, rng: () => number = Math.random): PokeDecision {
    this.hits = this.hits.filter((t) => nowSec - t <= this.windowSec);
    this.hits.push(nowSec);
    const n = this.hits.length;

    let stage: PokeStage = 'quiet';
    if (n >= 7) stage = 'meltdown';
    else if (n >= 5) stage = 'annoyed';
    else if (n >= 3) stage = 'notice';

    const pool = ZONE_STAGE_LINES[zone][stage];
    const lineChoice = pool[Math.floor(rng() * pool.length)] ?? pool[0] ?? 'Boop!';

    if (stage === 'quiet') {
      // Do NOT loudly react or show bubbles on every single click!
      this.casualSeq++;
      const cooledDown = nowSec - this.lastCasualExpressAt >= 4.2;
      const express = cooledDown && (this.casualSeq % 3 === 0 || rng() < 0.28);
      if (!express) {
        return {
          stage,
          streakCount: n,
          express: false,
          action: null,
          duration: 0,
          line: null,
          shouldCry: false,
          shouldEscape: false,
        };
      }
      this.lastCasualExpressAt = nowSec;
      const softAction: PetAction | null =
        zone === 'nose' ? 'surprised' : zone === 'eye' ? 'wink' : zone === 'hand' ? 'wave' : zone === 'head' ? 'cuddle' : null;
      return {
        stage,
        streakCount: n,
        express: true,
        action: softAction,
        duration: softAction ? 1.15 : 0,
        line: lineChoice,
        shouldCry: false,
        shouldEscape: false,
      };
    }

    if (stage === 'notice') {
      const canTalk = nowSec - this.lastLoudAt >= 0.85;
      if (canTalk) this.lastLoudAt = nowSec;
      const action: PetAction =
        zone === 'nose' ? 'sneeze' : zone === 'eye' ? 'wink' : zone === 'foot' ? 'giggle' : 'curious';
      return {
        stage,
        streakCount: n,
        express: true,
        action,
        duration: 1.4,
        line: canTalk ? lineChoice : null,
        shouldCry: false,
        shouldEscape: false,
      };
    }

    if (stage === 'annoyed') {
      this.lastLoudAt = nowSec;
      return {
        stage,
        streakCount: n,
        express: true,
        action: n === 5 ? 'no' : 'angry',
        duration: 1.75,
        line: lineChoice,
        shouldCry: false,
        shouldEscape: false,
      };
    }

    // meltdown (7+ continuous pokes!) -> reset streak cleanly, cry or escape behind a card!
    this.hits = [];
    this.lastLoudAt = nowSec;
    return {
      stage: 'meltdown',
      streakCount: n,
      express: true,
      action: 'cry',
      duration: 3.0,
      line: lineChoice,
      shouldCry: true,
      shouldEscape: true,
    };
  }
}

/** Counts genuinely distinct addressable `(behavior × timeBand × bondTier × line)` outcomes trained in the brain. */
export function countDistinctTrainedBehaviors(): {
  behaviors: number;
  zoneStageReactions: number;
  surfaceQuips: number;
  contextualBehaviorStates: number;
  totalAddressableOutcomes: number;
} {
  const bands = Object.keys(BAND_OPENERS).length; // 6
  const bonds = Object.keys(BOND_TAGS).length; // 4
  const behaviorLines = TRAINED_BEHAVIORS.reduce((acc, b) => acc + b.lines.length, 0);
  const contextualBehaviorStates = behaviorLines * bands * bonds;
  let zoneStageReactions = 0;
  for (const z of Object.values(ZONE_STAGE_LINES)) {
    for (const stagePool of Object.values(z)) {
      zoneStageReactions += stagePool.length * bands;
    }
  }
  const surfaceQuips = Object.values(SURFACE_QUIPS).reduce((a, p) => a + p.length * bonds, 0);
  return {
    behaviors: TRAINED_BEHAVIORS.length,
    zoneStageReactions,
    surfaceQuips,
    contextualBehaviorStates,
    totalAddressableOutcomes: contextualBehaviorStates + zoneStageReactions + surfaceQuips,
  };
}

/** Main behavioral brain: tracks anti-repetition memory, surface reactions, greetings, and rich chat intents. */
export class BehaviorBrain {
  public readonly poke = new PokeEscalationTracker(3.8);
  private recentLines: string[] = [];
  private recentBehaviors: string[] = [];

  private pickFresh(pool: readonly string[], rng: () => number): string {
    const fresh = pool.filter((s) => !this.recentLines.includes(s));
    const source = fresh.length > 0 ? fresh : pool;
    const chosen = source[Math.floor(rng() * source.length)] ?? source[0] ?? '';
    if (chosen) {
      this.recentLines.push(chosen);
      if (this.recentLines.length > 16) this.recentLines.shift();
    }
    return chosen;
  }

  public recordBehavior(id: string): void {
    this.recentBehaviors.push(id);
    if (this.recentBehaviors.length > 6) this.recentBehaviors.shift();
  }

  public chooseTrainedBehavior(
    needs: NeedsState,
    bond: BondStats,
    band: TimeBand = getTimeBand(),
    rng: () => number = Math.random,
  ): { behavior: TrainedBehavior; line: string } {
    const mood = getMoodTier(needs, band);
    const tier = getBondTier(bond);
    const weighted = TRAINED_BEHAVIORS.map((b) => {
      let w = b.weight;
      if (b.minEnergy !== undefined && needs.energy < b.minEnergy) w *= 0.12;
      if (b.preferredBands?.includes(band)) w *= 2.1;
      if (mood === 'sleepy' && b.tags.includes('sleepy')) w *= 2.8;
      if (mood === 'excited' && b.tags.includes('excited')) w *= 1.8;
      if (tier === 'bestie' && b.tags.includes('bond')) w *= 1.7;
      if (needs.hunger > 0.6 && b.id === 'snackCraving') w *= 3.5;
      if (this.recentBehaviors.includes(b.id)) w *= 0.18;
      return { b, w };
    });

    const total = weighted.reduce((acc, item) => acc + item.w, 0);
    let r = rng() * total;
    let picked = weighted[0]!.b;
    for (const item of weighted) {
      r -= item.w;
      if (r <= 0) {
        picked = item.b;
        break;
      }
    }
    this.recordBehavior(picked.id);
    return { behavior: picked, line: this.pickFresh(picked.lines, rng) };
  }

  public surfaceLine(surface: SurfaceContext, rng: () => number = Math.random): string {
    return this.pickFresh(SURFACE_QUIPS[surface], rng);
  }

  public welcomeLine(hoursAway: number, bond: BondStats, band: TimeBand = getTimeBand(), rng: () => number = Math.random): string | null {
    if (hoursAway < 0.25) return null;
    const opener = this.pickFresh(BAND_OPENERS[band], rng);
    const tag = this.pickFresh(BOND_TAGS[getBondTier(bond)], rng);
    if (hoursAway > 4) return `${opener} You came back — ${tag}`;
    return `${opener} Welcome back, ${tag}`;
  }

  public answerChat(
    raw: string,
    needs: NeedsState,
    bond: BondStats,
    band: TimeBand = getTimeBand(),
    rng: () => number = Math.random,
  ): ChatResponse {
    const t = raw.trim().toLowerCase();
    const tier = getBondTier(bond);

    if (/\b(hi|hello|hey|yo|namaste|sup|howdy|good morning|good evening|good night)\b/.test(t)) {
      if (t.includes('good night')) return { action: 'sleep', command: 'sleep', reply: 'Sweet dreams! Tucking my fluff in... Zzz' };
      return { action: 'wave', command: 'wave', reply: `${this.pickFresh(BAND_OPENERS[band], rng)} I am Mossy — ${this.pickFresh(BOND_TAGS[tier], rng)}` };
    }
    if (/\b(sorry|apologize|my bad|forgive)\b/.test(t)) {
      return { action: 'cuddle', command: 'cuddle', reply: 'Aww, all forgiven! Fluffy peace hug!' };
    }
    if (/\b(poke|stop poking|annoying|mean|mad|angry)\b/.test(t)) {
      return { action: 'no', command: 'wink', reply: 'Gentle boops are my favorite — continuous poking makes me shy!' };
    }
    if (t.includes('backflip') || t.includes('flip')) return { action: 'jump', command: 'backflip', reply: 'Watch this backflip!' };
    if (t.includes('dance') || t.includes('boogie') || t.includes('groove')) return { action: 'dance', command: 'dance', reply: 'Watch these fluffy moves!' };
    if (t.includes('jump') || t.includes('hop')) return { action: 'jump', command: 'jump', reply: 'Boing!!' };
    if (t.includes('bubble')) return { action: 'bubbles', command: 'bubbles', reply: 'Floating bubbles everywhere!' };
    if (t.includes('party') || t.includes('confetti') || t.includes('birthday') || t.includes('congrats')) {
      return { action: 'party', command: 'party', reply: 'Woohoo, confetti party time!!' };
    }
    if (t.includes('spin') || t.includes('twirl')) return { action: 'spin', command: 'spin', reply: 'Wheeee, spinning!' };
    if (t.includes('sing') || t.includes('song') || t.includes('music')) return { action: 'sing', command: 'sing', reply: 'La la la, just for you ♪' };
    if (t.includes('cry') || t.includes('sad') || t.includes('tears')) return { action: 'cry', command: 'cry', reply: 'Aww, need a cozy hug... *sniff*' };
    if (t.includes('clap') || t.includes('bravo') || t.includes('yay')) return { action: 'clap', command: 'clap', reply: 'Yay! Clap clap clap!' };
    if (t.includes('wink')) return { action: 'wink', command: 'wink', reply: 'Wink wink!' };
    if (t.includes('sneeze') || t.includes('achoo')) return { action: 'sneeze', command: 'sneeze', reply: 'Excuse me! Achoo!' };
    if (t.includes('cuddle') || t.includes('hug') || t.includes('love') || t.includes('cute') || t.includes('adorable')) {
      return { action: 'cuddle', command: 'cuddle', reply: tier === 'bestie' ? 'Big bestie squish hug!!' : 'Big cozy hug! You are awesome!' };
    }
    if (t.includes('stretch') || t.includes('yoga')) return { action: 'stretch', command: 'stretch', reply: 'Biiig stretch!' };
    if (t.includes('sit') || t.includes('rest') || t.includes('chill')) return { action: 'sit', command: 'sit', reply: 'Taking a comfy seat!' };
    if (t.includes('peek') || t.includes('hide') || t.includes('seek')) return { action: 'peekaboo', command: 'peekaboo', reply: 'Peekaboo! Only hiding behind real cards!' };
    if (t.includes('run') || t.includes('zoom') || t.includes('fast')) return { action: 'run', command: 'run', reply: 'Zoomies incoming!' };
    if (t.includes('laugh') || t.includes('joke') || t.includes('funny')) {
      return {
        action: 'laugh',
        command: 'laugh',
        reply: this.pickFresh([
          'Why did the puffball sit on the card? Great view! Haha!',
          'What do you call a dancing moss ball? Grooovy! Heehee!',
          'Knock knock! Who is there? Peekaboo fluff!',
        ], rng),
      };
    }
    if (/food|eat|cookie|hungry|snack|pizza|cake/.test(t)) return { action: 'eat', command: 'feed', reply: 'Yum, cookie time!' };
    if (t.includes('play') || t.includes('ball') || t.includes('bored') || t.includes('game')) return { action: 'play', command: 'play', reply: 'Yay! Toss the ball!' };
    if (t.includes('sleep') || t.includes('nap') || t.includes('tired')) return { action: 'sleep', command: 'sleep', reply: 'Night night... cozy fluff dreams!' };
    if (t.includes('pet') || t.includes('pat') || t.includes('scratch')) return { action: 'cuddle', command: 'pet', reply: 'Soft purrs unlocked!' };
    if (t.includes('boo') || t.includes('surprise') || t.includes('scare')) return { action: 'surprised', command: 'surprised', reply: 'Eek! You startled me!' };
    if (t.includes('time') || t.includes('morning') || t.includes('night')) {
      return { action: 'look', reply: `Feels like ${band === 'lateNight' ? 'late night' : band} fluff hours to me!` };
    }
    if (t.includes('who are you') || t.includes('your name')) {
      return { action: 'wave', command: 'wave', reply: 'I am Mossy — your tiny green card-hopping, corner-peeking buddy!' };
    }
    if (t.includes('bond') || t.includes('friend') || t.includes('level')) {
      return { action: 'clap', command: 'clap', reply: `We are ${tier} level (${bond.interactions} moments together)!` };
    }
    if (t.includes('how are')) {
      if (needs.hunger > 0.6) return { action: 'beg', reply: 'A little hungry for cookies!' };
      if (needs.energy < 0.3) return { action: 'yawn', reply: 'Pretty sleepy right now...' };
      return { action: 'giggle', reply: `So happy and fluffy! Feeling ${getMoodTier(needs, band)}!` };
    }
    if (t.includes('bye') || t.includes('see ya') || t.includes('later')) {
      return { action: 'wave', command: 'wave', reply: 'Bye for now! I will guard your cards!' };
    }
    if (t.includes('thank')) return { action: 'wink', command: 'wink', reply: 'Anytime, friend!' };
    if (t.includes('story')) {
      return {
        action: 'curious',
        reply: 'Once a tiny lime puff climbed a giant headline, peeked from a sunset card, and swung off the bottom edge!',
      };
    }

    return {
      action: 'curious',
      reply: this.pickFresh([
        'Ooh, tell me more!',
        'Listening with my whole fluff!',
        'Try asking for a dance, joke, story, bubbles, or backflip!',
        `Feeling ${getMoodTier(needs, band)} this ${band === 'lateNight' ? 'night' : band}!`,
      ], rng),
    };
  }
}
