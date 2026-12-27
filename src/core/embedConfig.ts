import {
  FUR_PALETTES,
  OUTFITS,
  SKIN_TONES,
  type FurColorName,
  type OutfitId,
  type QualityTier,
  type SkinToneName,
  type ThemeMode,
} from './types';
import { clamp } from './math';

export interface EmbedConfig {
  isWidget: boolean;
  hostBubble?: boolean;
  color?: FurColorName;
  skin?: SkinToneName;
  outfit?: OutfitId;
  quality?: QualityTier;
  density?: number;
  theme?: ThemeMode;
  autoBehavior?: boolean;
  spin?: boolean;
  zoom?: number;
  greet?: string | null;
}

const VALID_QUALITIES: readonly QualityTier[] = ['eco', 'balanced', 'high', 'ultra'];
const VALID_THEMES: readonly ThemeMode[] = ['auto', 'light', 'dark'];
const VALID_OUTFITS = new Set<string>(OUTFITS.map((o) => o.id));

function matchKeyCaseInsensitive<T extends string>(raw: string | null, keys: readonly string[]): T | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  const hit = keys.find((k) => k.toLowerCase() === lower);
  return hit as T | undefined;
}

/**
 * Parses URL search & hash parameters for customizing Mossy on embed/websites.
 * Examples:
 *   /#widget
 *   /?widget=1&color=Sky&skin=Cream&outfit=hoodie&quality=eco&density=0.7&greet=Welcome!
 *   /?widget=1&color=Berry&greet=0&auto=1&spin=1
 */
export function parseEmbedConfig(search: string, hash: string): EmbedConfig {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashClean = hash.trim().toLowerCase();
  const isWidget = hashClean === '#widget' || params.get('widget') === '1' || params.get('widget') === 'true';

  const cfg: EmbedConfig = { isWidget };

  const color = matchKeyCaseInsensitive<FurColorName>(params.get('color'), Object.keys(FUR_PALETTES));
  if (color) cfg.color = color;

  const skin = matchKeyCaseInsensitive<SkinToneName>(params.get('skin'), Object.keys(SKIN_TONES));
  if (skin) cfg.skin = skin;

  const rawOutfit = params.get('outfit')?.trim().toLowerCase();
  if (rawOutfit && VALID_OUTFITS.has(rawOutfit)) cfg.outfit = rawOutfit as OutfitId;

  const rawQuality = params.get('quality')?.trim().toLowerCase();
  if (rawQuality && (VALID_QUALITIES as readonly string[]).includes(rawQuality)) {
    cfg.quality = rawQuality as QualityTier;
  }

  const rawDensity = params.get('density');
  if (rawDensity !== null && rawDensity.trim() !== '') {
    const parsed = Number(rawDensity);
    if (Number.isFinite(parsed)) cfg.density = clamp(parsed, 0.45, 1.25);
  }

  const rawTheme = params.get('theme')?.trim().toLowerCase();
  if (rawTheme && (VALID_THEMES as readonly string[]).includes(rawTheme)) {
    cfg.theme = rawTheme as ThemeMode;
  }

  const rawAuto = params.get('auto')?.trim().toLowerCase();
  if (rawAuto === '0' || rawAuto === 'false') cfg.autoBehavior = false;
  else if (rawAuto === '1' || rawAuto === 'true') cfg.autoBehavior = true;

  const rawSpin = params.get('spin')?.trim().toLowerCase();
  if (rawSpin === '1' || rawSpin === 'true') cfg.spin = true;

  const rawZoom = params.get('zoom');
  if (rawZoom !== null && rawZoom.trim() !== '') {
    const parsedZoom = Number(rawZoom);
    if (Number.isFinite(parsedZoom)) cfg.zoom = clamp(parsedZoom, 0.65, 2.65);
  }

  const rawHostBubble = params.get('hostBubble')?.trim().toLowerCase();
  if (rawHostBubble === '1' || rawHostBubble === 'true') cfg.hostBubble = true;

  const rawGreet = params.get('greet');
  if (rawGreet !== null) {
    const trimmed = rawGreet.trim();
    if (trimmed === '' || trimmed === '0' || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'false') {
      cfg.greet = null;
    } else {
      cfg.greet = trimmed.slice(0, 120);
    }
  }

  return cfg;
}
