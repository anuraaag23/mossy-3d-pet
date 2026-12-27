export type FurColorName = 'Lime' | 'Sky' | 'Berry' | 'Tangerine' | 'Mint' | 'Lavender' | 'Gold' | 'Coral';

export type SkinToneName = 'Match' | 'Lime' | 'Peach' | 'Mint' | 'Cream' | 'Sky' | 'Lavender' | 'Cocoa';

export type OutfitId =
  | 'none'
  | 'scarf'
  | 'tshirt'
  | 'hoodie'
  | 'partyhat'
  | 'beanie'
  | 'santahat'
  | 'glasses'
  | 'sneakers'
  | 'winter';

export type QualityTier = 'eco' | 'balanced' | 'high' | 'ultra';

export type ThemeMode = 'auto' | 'light' | 'dark';

export type TouchZone =
  | 'head'
  | 'nose'
  | 'eye'
  | 'stomach'
  | 'hand'
  | 'foot'
  | 'body'
  | 'ball';

export type MoodLabel =
  | 'Happy'
  | 'Excited'
  | 'Sleeping'
  | 'Crying';

export type PetAction =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'dance'
  | 'sleep'
  | 'eat'
  | 'surprised'
  | 'laugh'
  | 'giggle'
  | 'wave'
  | 'clap'
  | 'stretch'
  | 'sit'
  | 'peekaboo'
  | 'scratch'
  | 'yawn'
  | 'sneeze'
  | 'wink'
  | 'sing'
  | 'beg'
  | 'cry'
  | 'angry'
  | 'dizzy'
  | 'curious'
  | 'look'
  | 'play'
  | 'cuddle'
  | 'spin'
  | 'bubbles'
  | 'party'
  | 'no';

export interface NeedsState {
  /** 0 = full, 1 = starving (kept matching mossy-pet.html semantics for compatibility) */
  hunger: number;
  /** 0 = exhausted, 1 = fully rested */
  energy: number;
  /** 0 = miserable, 1 = ecstatic */
  fun: number;
  /** 0 = lonely, 1 = deeply loved */
  love: number;
}

export interface PersonalityTraits {
  playful: number;
  curious: number;
  lazy: number;
  affectionate: number;
}

export interface AudioSettings {
  muted: boolean;
  masterVolume: number;
  voiceVolume: number;
  sfxVolume: number;
}

export interface PhysicsSettings {
  softBody: boolean;
  clothSim: boolean;
  furDynamics: boolean;
  collisionDebug: boolean;
  windStrength: number;
}

export interface RenderingSettings {
  planarReflections: boolean;
  reflectionStrength: number;
  hdriIntensity: number;
  softShadows: boolean;
}

export interface AppSettings {
  quality: QualityTier;
  theme: ThemeMode;
  furDensityScale: number;
  reducedMotion: boolean;
  showDiagnostics: boolean;
  autoBehavior: boolean;
  audio: AudioSettings;
  physics: PhysicsSettings;
  rendering: RenderingSettings;
}

export interface ColorPalette {
  name: FurColorName;
  swatch: string;
  base: string;
  deep: string;
  mid: string;
  cream: string;
  bellyTint: string;
  skin: string;
  paw: string;
  undercoat: string;
  accent: string;
}

export interface OutfitMeta {
  id: OutfitId;
  label: string;
  category: 'none' | 'neck' | 'top' | 'hat' | 'eyewear' | 'footwear' | 'bundle';
  description: string;
  hasCloth: boolean;
  accent: string;
}

export interface DiagnosticsSnapshot {
  fps: number;
  frameTimeMs: number;
  strandCount: number;
  clothParticles: number;
  activeAction: PetAction;
  quality: QualityTier;
  modelSource: 'blender-glb' | 'procedural-fallback';
  gpuRenderer: string;
  reflectionStatus: string;
}

export interface HudSnapshot {
  mood: MoodLabel;
  action: PetAction;
  needs: NeedsState;
  speech: string | null;
  speechScreenX: number;
  speechScreenY: number;
  speechTiltDeg?: number;
  speechScale?: number;
  isHostBubble?: boolean;
  furColor: FurColorName;
  skinTone: SkinToneName;
  outfit: OutfitId;
  spin: boolean;
  isSleeping: boolean;
  isWidget: boolean;
  lastZone: TouchZone | null;
  diagnostics: DiagnosticsSnapshot;
}

export interface FloatingFx {
  id: number;
  symbol: string;
  color: string;
  x: number;
  y: number;
  dx: number;
}

export interface MossyCommandApi {
  say: (text: string, sec?: number) => void;
  jump: () => void;
  backflip: () => void;
  spin: () => void;
  bubbles: () => void;
  party: () => void;
  sing: () => void;
  clap: () => void;
  wink: () => void;
  sneeze: () => void;
  cuddle: () => void;
  run: () => void;
  dance: () => void;
  wave: () => void;
  pet: () => void;
  laugh: () => void;
  surprised: () => void;
  cry: () => void;
  feed: () => void;
  play: () => void;
  stretch: () => void;
  sit: () => void;
  peekaboo: () => void;
  sleep: () => void;
  wake: () => void;
  setColor: (name: FurColorName) => void;
  setSkinTone: (name: SkinToneName) => void;
  setOutfit: (id: OutfitId) => void;
  onAsk: (text: string) => Promise<string>;
}

export const FUR_PALETTES: Record<FurColorName, ColorPalette> = {
  Lime: {
    name: 'Lime',
    swatch: '#8be026',
    base: '#84d41d',
    deep: '#336706',
    mid: '#68bc12',
    cream: '#d2f56b',
    bellyTint: '#5aa50c',
    skin: '#6fc81c',
    paw: '#72cb1e',
    undercoat: '#2e5d06',
    accent: '#489f12',
  },
  Sky: {
    name: 'Sky',
    swatch: '#35b8e8',
    base: '#38bce9',
    deep: '#126e9e',
    mid: '#239bd4',
    cream: '#a8edff',
    bellyTint: '#2fc9d6',
    skin: '#2ba5d1',
    paw: '#3eb8e2',
    undercoat: '#135c85',
    accent: '#1896c8',
  },
  Berry: {
    name: 'Berry',
    swatch: '#e8559a',
    base: '#e55498',
    deep: '#8e1f58',
    mid: '#c7387a',
    cream: '#ffb6d8',
    bellyTint: '#ec6eb0',
    skin: '#d4488b',
    paw: '#e2619d',
    undercoat: '#761848',
    accent: '#c92e78',
  },
  Tangerine: {
    name: 'Tangerine',
    swatch: '#f59a23',
    base: '#f29924',
    deep: '#a65008',
    mid: '#de7814',
    cream: '#ffdf91',
    bellyTint: '#f7b239',
    skin: '#dc8218',
    paw: '#ea9428',
    undercoat: '#894007',
    accent: '#d9760c',
  },
  Mint: {
    name: 'Mint',
    swatch: '#34d399',
    base: '#2cd496',
    deep: '#0b6e4d',
    mid: '#1eb37f',
    cream: '#a7f3d0',
    bellyTint: '#5eead4',
    skin: '#2abf88',
    paw: '#3bd098',
    undercoat: '#0a543c',
    accent: '#10b981',
  },
  Lavender: {
    name: 'Lavender',
    swatch: '#a78bfa',
    base: '#9f7aea',
    deep: '#4c1d95',
    mid: '#805ad5',
    cream: '#ddd6fe',
    bellyTint: '#c4b5fd',
    skin: '#916de0',
    paw: '#a282e8',
    undercoat: '#3b1575',
    accent: '#7c3aed',
  },
  Gold: {
    name: 'Gold',
    swatch: '#facc15',
    base: '#f5c518',
    deep: '#9a6800',
    mid: '#e0a800',
    cream: '#fef08a',
    bellyTint: '#fde047',
    skin: '#e2b216',
    paw: '#efc22a',
    undercoat: '#7c5300',
    accent: '#eab308',
  },
  Coral: {
    name: 'Coral',
    swatch: '#fb7185',
    base: '#f86d7d',
    deep: '#9f1239',
    mid: '#e1495c',
    cream: '#fecdd3',
    bellyTint: '#fda4af',
    skin: '#e65e70',
    paw: '#f17282',
    undercoat: '#801030',
    accent: '#f43f5e',
  },
};

export interface SkinTonePreset {
  name: SkinToneName;
  swatch: string;
  skin: string;
  paw: string;
}

export const SKIN_TONES: Record<SkinToneName, SkinTonePreset> = {
  Match: { name: 'Match', swatch: 'conic-gradient(#8be026, #35b8e8, #e8559a, #f59a23, #8be026)', skin: '', paw: '' },
  Lime: { name: 'Lime', swatch: '#72cb1e', skin: '#6fc81c', paw: '#72cb1e' },
  Peach: { name: 'Peach', swatch: '#f2b591', skin: '#eeb08b', paw: '#f2b591' },
  Mint: { name: 'Mint', swatch: '#7ee2b8', skin: '#74d9ae', paw: '#7ee2b8' },
  Cream: { name: 'Cream', swatch: '#f5e4c3', skin: '#eedcb8', paw: '#f5e4c3' },
  Sky: { name: 'Sky', swatch: '#7cd4f5', skin: '#72cbf0', paw: '#7cd4f5' },
  Lavender: { name: 'Lavender', swatch: '#c8a8f0', skin: '#be9ee8', paw: '#c8a8f0' },
  Cocoa: { name: 'Cocoa', swatch: '#b8825a', skin: '#af7850', paw: '#b8825a' },
};

export const OUTFITS: readonly OutfitMeta[] = [
  { id: 'none', label: 'Natural', category: 'none', description: 'Pure fluffy coat', hasCloth: false, accent: '#7ed924' },
  { id: 'scarf', label: 'Scarf', category: 'neck', description: 'Knit scarf with XPBD cloth tails', hasCloth: true, accent: '#d9384f' },
  { id: 'tshirt', label: 'Tee', category: 'top', description: 'Fitted cotton tee with soft hem', hasCloth: true, accent: '#3b82f6' },
  { id: 'hoodie', label: 'Hoodie', category: 'top', description: 'Cozy fleece hoodie & drawstrings', hasCloth: true, accent: '#6366f1' },
  { id: 'partyhat', label: 'Party', category: 'hat', description: 'Celebration cone with tassel', hasCloth: true, accent: '#8b5cf6' },
  { id: 'beanie', label: 'Beanie', category: 'hat', description: 'Ribbed knit beanie & pom', hasCloth: true, accent: '#ef4444' },
  { id: 'santahat', label: 'Santa', category: 'hat', description: 'Velvet Santa cap with live XPBD cloth & pom-pom', hasCloth: true, accent: '#c81628' },
  { id: 'glasses', label: 'Specs', category: 'eyewear', description: 'Round acetate frames with clear glass', hasCloth: false, accent: '#334155' },
  { id: 'sneakers', label: 'Kicks', category: 'footwear', description: 'Chunky fitted mini sneakers', hasCloth: false, accent: '#f97316' },
  { id: 'winter', label: 'Winter', category: 'bundle', description: 'Beanie + Scarf + Sneakers', hasCloth: true, accent: '#0ea5e9' },
] as const;

export const QUALITY_PRESETS: Record<
  QualityTier,
  { bodyStrands: number; clumpCount: number; shadowSize: number; dprCap: number; furSegs: number; clothSubsteps: number; envSize: number }
> = {
  eco: { bodyStrands: 48000, clumpCount: 3600, shadowSize: 1024, dprCap: 1.25, furSegs: 4, clothSubsteps: 3, envSize: 128 },
  balanced: { bodyStrands: 96000, clumpCount: 6200, shadowSize: 2048, dprCap: 1.5, furSegs: 5, clothSubsteps: 4, envSize: 256 },
  high: { bodyStrands: 184000, clumpCount: 10600, shadowSize: 2048, dprCap: 2.0, furSegs: 6, clothSubsteps: 5, envSize: 256 },
  ultra: { bodyStrands: 228000, clumpCount: 13200, shadowSize: 4096, dprCap: 2.0, furSegs: 6, clothSubsteps: 6, envSize: 512 },
};

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}
