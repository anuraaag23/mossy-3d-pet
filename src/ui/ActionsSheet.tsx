import React from 'react';
import {
  ArrowUp,
  Armchair,
  CircleDot,
  CloudRain,
  EyeOff,
  FastForward,
  Hand,
  HeartHandshake,
  Laugh,
  Mic2,
  PartyPopper,
  RefreshCw,
  RotateCcw,
  Smile,
  Sparkles,
  StretchHorizontal,
  Wind,
  X,
  Zap,
} from 'lucide-react';

export type ActivityTriggerId =
  | 'bubbles'
  | 'party'
  | 'backflip'
  | 'spin'
  | 'dance'
  | 'sing'
  | 'wave'
  | 'clap'
  | 'wink'
  | 'peekaboo'
  | 'laugh'
  | 'cry'
  | 'jump'
  | 'run'
  | 'stretch'
  | 'sit'
  | 'sneeze'
  | 'cuddle';

interface ActivityItem {
  id: ActivityTriggerId;
  label: string;
  keyHint?: string;
  Icon: React.FC<{ size?: number }>;
}

const GROUPS: Array<{ title: string; items: ActivityItem[] }> = [
  {
    title: 'Showtime',
    items: [
      { id: 'bubbles', label: 'Bubbles', keyHint: 'B', Icon: CircleDot },
      { id: 'party', label: 'Party', keyHint: 'T', Icon: PartyPopper },
      { id: 'backflip', label: 'Backflip', keyHint: 'R', Icon: RotateCcw },
      { id: 'spin', label: 'Twirl', keyHint: 'G', Icon: RefreshCw },
      { id: 'dance', label: 'Dance', keyHint: 'D', Icon: Sparkles },
      { id: 'sing', label: 'Sing', keyHint: 'S', Icon: Mic2 },
    ],
  },
  {
    title: 'Expressions',
    items: [
      { id: 'wave', label: 'Wave', keyHint: 'W', Icon: Hand },
      { id: 'clap', label: 'Clap', Icon: Zap },
      { id: 'wink', label: 'Wink', Icon: Smile },
      { id: 'peekaboo', label: 'Peekaboo', Icon: EyeOff },
      { id: 'laugh', label: 'Laugh', keyHint: 'L', Icon: Laugh },
      { id: 'cry', label: 'Cry', keyHint: 'C', Icon: CloudRain },
    ],
  },
  {
    title: 'Tricks & Chill',
    items: [
      { id: 'jump', label: 'Jump', keyHint: 'Space', Icon: ArrowUp },
      { id: 'run', label: 'Zoomies', Icon: FastForward },
      { id: 'stretch', label: 'Stretch', Icon: StretchHorizontal },
      { id: 'sit', label: 'Sit', Icon: Armchair },
      { id: 'sneeze', label: 'Sneeze', Icon: Wind },
      { id: 'cuddle', label: 'Cuddle', Icon: HeartHandshake },
    ],
  },
];

interface ActionsSheetProps {
  open: boolean;
  activeAction: string;
  onTrigger: (id: ActivityTriggerId) => void;
  onClose: () => void;
}

export const ActionsSheet: React.FC<ActionsSheetProps> = ({ open, activeAction, onTrigger, onClose }) => {
  if (!open) return null;

  return (
    <aside className="mossy-sheet mossy-sheet-compact" role="dialog" aria-label="Activities">
      <div className="mossy-sheet-head">
        <h2 className="mossy-sheet-title">Activities</h2>
        <button
          type="button"
          className="lg-icon-btn"
          style={{ width: 32, height: 32 }}
          onClick={onClose}
          aria-label="Close activities"
        >
          <X size={16} />
        </button>
      </div>

      {GROUPS.map((group) => (
        <React.Fragment key={group.title}>
          <div className="mossy-section-label">{group.title}</div>
          <div className="mossy-outfit-grid">
            {group.items.map(({ id, label, keyHint, Icon }) => {
              const isActive = activeAction === id;
              return (
                <button
                  key={id}
                  type="button"
                  className="mossy-outfit-btn"
                  aria-pressed={isActive}
                  title={keyHint ? `${label} (${keyHint})` : label}
                  onClick={() => onTrigger(id)}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                  {keyHint && <span className="mossy-key-hint">{keyHint}</span>}
                </button>
              );
            })}
          </div>
        </React.Fragment>
      ))}
    </aside>
  );
};
