import React from 'react';
import { X } from 'lucide-react';
import {
  FUR_PALETTES,
  OUTFITS,
  SKIN_TONES,
  type FurColorName,
  type OutfitId,
  type SkinToneName,
} from '../core/types';

interface WardrobeSheetProps {
  open: boolean;
  outfit: OutfitId;
  furColor: FurColorName;
  skinTone: SkinToneName;
  onSelectOutfit: (id: OutfitId) => void;
  onSelectColor: (name: FurColorName) => void;
  onSelectSkinTone: (name: SkinToneName) => void;
  onClose: () => void;
}

export const WardrobeSheet: React.FC<WardrobeSheetProps> = ({
  open,
  outfit,
  furColor,
  skinTone,
  onSelectOutfit,
  onSelectColor,
  onSelectSkinTone,
  onClose,
}) => {
  if (!open) return null;

  const colors = Object.values(FUR_PALETTES);
  const skins = Object.values(SKIN_TONES);

  return (
    <aside className="mossy-sheet" role="dialog" aria-label="Wardrobe, Fur Coat, and Skin Tone">
      <div className="mossy-sheet-head">
        <h2 className="mossy-sheet-title">Wardrobe</h2>
        <button type="button" className="lg-icon-btn" style={{ width: 32, height: 32 }} onClick={onClose} aria-label="Close wardrobe">
          <X size={16} />
        </button>
      </div>

      <div className="mossy-section-label">Outfits &amp; Accessories</div>
      <div className="mossy-outfit-grid">
        {OUTFITS.map((o) => (
          <button
            key={o.id}
            type="button"
            className="mossy-outfit-btn"
            aria-pressed={outfit === o.id}
            title={o.description}
            onClick={() => onSelectOutfit(o.id)}
          >
            <span className="mossy-outfit-dot" style={{ background: o.accent }} />
            <span>{o.label}</span>
          </button>
        ))}
      </div>

      <div className="mossy-section-label">Fur Coat Shade</div>
      <div className="mossy-swatch-row">
        {colors.map((c) => (
          <button
            key={c.name}
            type="button"
            className="mossy-swatch-btn"
            aria-label={`${c.name} fur`}
            aria-pressed={furColor === c.name}
            title={c.name}
            style={{ background: c.swatch }}
            onClick={() => onSelectColor(c.name)}
          />
        ))}
      </div>

      <div className="mossy-section-label">Face &amp; Paw Skin Tone</div>
      <div className="mossy-swatch-row">
        {skins.map((s) => (
          <button
            key={s.name}
            type="button"
            className="mossy-swatch-btn"
            aria-label={`${s.name} skin tone`}
            aria-pressed={skinTone === s.name}
            title={s.name === 'Match' ? 'Match Fur Coat' : s.name}
            style={{ background: s.swatch }}
            onClick={() => onSelectSkinTone(s.name)}
          />
        ))}
      </div>
    </aside>
  );
};
