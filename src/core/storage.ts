import type {
  AppSettings,
  FurColorName,
  NeedsState,
  OutfitId,
  PersonalityTraits,
  SkinToneName,
} from './types';
import { FUR_PALETTES, OUTFITS, SKIN_TONES } from './types';
import { clamp, rand } from './math';

const KEY_NEEDS = 'mossy-needs-v2';
const KEY_TRAITS = 'mossy-traits-v2';
const KEY_OUTFIT = 'mossy-outfit-v2';
const KEY_COLOR = 'mossy-color-v2';
const KEY_SKIN = 'mossy-skin-v2';
const KEY_SETTINGS = 'mossy-settings-v2';
const KEY_BOND = 'mossy-bond-v1';

// Also read legacy keys from mossy-pet.html so existing users migrate cleanly
const LEGACY_NEEDS = 'mossy';
const LEGACY_TRAITS = 'mossy-self';
const LEGACY_OUTFIT = 'mossy-outfit';

export interface StoredNeedsPayload extends NeedsState {
  at: number;
}

export function defaultNeeds(): NeedsState {
  return { hunger: 0.22, energy: 0.88, fun: 0.74, love: 0.68 };
}

export function defaultSettings(): AppSettings {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return {
    quality: 'high',
    theme: 'auto',
    furDensityScale: 1.0,
    reducedMotion: Boolean(prefersReduced),
    showDiagnostics: false,
    autoBehavior: true,
    audio: {
      muted: false,
      masterVolume: 0.75,
      voiceVolume: 0.85,
      sfxVolume: 0.7,
    },
    physics: {
      softBody: true,
      clothSim: true,
      furDynamics: true,
      collisionDebug: false,
      windStrength: 0.22,
    },
    rendering: {
      planarReflections: true,
      reflectionStrength: 0.42,
      hdriIntensity: 1.0,
      softShadows: true,
    },
  };
}

export function applyOfflineDecay(saved: StoredNeedsPayload, nowMs: number): {
  needs: NeedsState;
  hoursAway: number;
} {
  const elapsedMs = Math.max(0, nowMs - (saved.at || nowMs));
  const hoursAway = elapsedMs / 3_600_000;
  const factor = Math.min(1, hoursAway / 8);
  return {
    needs: {
      hunger: clamp(saved.hunger + factor * 0.55, 0, 1),
      energy: clamp(saved.energy + factor * 0.85, 0, 1),
      fun: clamp(saved.fun - factor * 0.38, 0, 1),
      love: clamp(saved.love - factor * 0.28, 0, 1),
    },
    hoursAway,
  };
}

export function loadNeeds(nowMs = Date.now()): { needs: NeedsState; hoursAway: number } {
  try {
    const raw = localStorage.getItem(KEY_NEEDS) ?? localStorage.getItem(LEGACY_NEEDS);
    if (!raw) return { needs: defaultNeeds(), hoursAway: 0 };
    const parsed = JSON.parse(raw) as Partial<StoredNeedsPayload>;
    if (
      typeof parsed.hunger === 'number' &&
      typeof parsed.energy === 'number' &&
      typeof parsed.fun === 'number' &&
      typeof parsed.love === 'number'
    ) {
      return applyOfflineDecay(
        {
          hunger: clamp(parsed.hunger, 0, 1),
          energy: clamp(parsed.energy, 0, 1),
          fun: clamp(parsed.fun, 0, 1),
          love: clamp(parsed.love, 0, 1),
          at: typeof parsed.at === 'number' ? parsed.at : nowMs,
        },
        nowMs,
      );
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return { needs: defaultNeeds(), hoursAway: 0 };
}

export function saveNeeds(needs: NeedsState, nowMs = Date.now()): void {
  try {
    const payload: StoredNeedsPayload = { ...needs, at: nowMs };
    localStorage.setItem(KEY_NEEDS, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTraits(): PersonalityTraits {
  try {
    const raw = localStorage.getItem(KEY_TRAITS) ?? localStorage.getItem(LEGACY_TRAITS);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersonalityTraits>;
      if (typeof parsed.playful === 'number' && typeof parsed.curious === 'number') {
        return {
          playful: clamp(parsed.playful, 0.5, 1.6),
          curious: clamp(parsed.curious, 0.5, 1.6),
          lazy: clamp(typeof parsed.lazy === 'number' ? parsed.lazy : 1.0, 0.5, 1.6),
          affectionate: clamp(
            typeof parsed.affectionate === 'number' ? parsed.affectionate : 1.15,
            0.5,
            1.6,
          ),
        };
      }
    }
  } catch {
    // Ignore
  }
  const fresh: PersonalityTraits = {
    playful: rand(0.85, 1.45),
    curious: rand(0.85, 1.45),
    lazy: rand(0.55, 1.25),
    affectionate: rand(0.95, 1.5),
  };
  try {
    localStorage.setItem(KEY_TRAITS, JSON.stringify(fresh));
  } catch {
    // Ignore
  }
  return fresh;
}

export function loadOutfit(): OutfitId {
  try {
    const raw = localStorage.getItem(KEY_OUTFIT);
    if (raw && OUTFITS.some((o) => o.id === raw)) {
      return raw as OutfitId;
    }
    const legacy = localStorage.getItem(LEGACY_OUTFIT);
    if (legacy) {
      const idx = Number(legacy);
      const map: OutfitId[] = ['none', 'scarf', 'partyhat', 'glasses'];
      const chosen = map[idx];
      if (chosen) return chosen;
    }
  } catch {
    // Ignore
  }
  return 'none';
}

export function saveOutfit(id: OutfitId): void {
  try {
    localStorage.setItem(KEY_OUTFIT, id);
  } catch {
    // Ignore
  }
}

export function loadColor(): FurColorName {
  try {
    const raw = localStorage.getItem(KEY_COLOR);
    if (raw && raw in FUR_PALETTES) return raw as FurColorName;
  } catch {
    // Ignore
  }
  return 'Lime';
}

export function saveColor(name: FurColorName): void {
  try {
    localStorage.setItem(KEY_COLOR, name);
  } catch {
    // Ignore
  }
}

export function loadSkinTone(): SkinToneName {
  try {
    const raw = localStorage.getItem(KEY_SKIN);
    if (raw && raw in SKIN_TONES) return raw as SkinToneName;
  } catch {
    // Ignore
  }
  return 'Match';
}

export function saveSkinTone(name: SkinToneName): void {
  try {
    localStorage.setItem(KEY_SKIN, name);
  } catch {
    // Ignore
  }
}

export function loadSettings(): AppSettings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY_SETTINGS);
    if (!raw) return base;
    const p = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...base,
      ...p,
      audio: { ...base.audio, ...(p.audio ?? {}) },
      physics: { ...base.physics, ...(p.physics ?? {}) },
      rendering: { ...base.rendering, ...(p.rendering ?? {}) },
    };
  } catch {
    return base;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(KEY_SETTINGS, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export interface StoredBondStats {
  interactions: number;
  sessions: number;
  pets: number;
  feeds: number;
  plays: number;
  pokes: number;
  lastSeenAt: number;
}

export function defaultBondStats(nowMs = Date.now()): StoredBondStats {
  return { interactions: 0, sessions: 1, pets: 0, feeds: 0, plays: 0, pokes: 0, lastSeenAt: nowMs };
}

export function loadBondStats(nowMs = Date.now()): StoredBondStats {
  try {
    const raw = localStorage.getItem(KEY_BOND);
    if (!raw) return defaultBondStats(nowMs);
    const p = JSON.parse(raw) as Partial<StoredBondStats>;
    return {
      interactions: Math.max(0, Math.floor(Number(p.interactions) || 0)),
      sessions: Math.max(1, Math.floor((Number(p.sessions) || 0) + 1)),
      pets: Math.max(0, Math.floor(Number(p.pets) || 0)),
      feeds: Math.max(0, Math.floor(Number(p.feeds) || 0)),
      plays: Math.max(0, Math.floor(Number(p.plays) || 0)),
      pokes: Math.max(0, Math.floor(Number(p.pokes) || 0)),
      lastSeenAt: typeof p.lastSeenAt === 'number' ? p.lastSeenAt : nowMs,
    };
  } catch {
    return defaultBondStats(nowMs);
  }
}

export function saveBondStats(stats: StoredBondStats, nowMs = Date.now()): void {
  try {
    localStorage.setItem(KEY_BOND, JSON.stringify({ ...stats, lastSeenAt: nowMs }));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearPetStorage(): void {
  try {
    [KEY_NEEDS, KEY_TRAITS, KEY_OUTFIT, KEY_COLOR, KEY_SKIN, KEY_SETTINGS, KEY_BOND].forEach((k) =>
      localStorage.removeItem(k),
    );
  } catch {
    // Ignore
  }
}
