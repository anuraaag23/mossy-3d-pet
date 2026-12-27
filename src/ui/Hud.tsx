import React from 'react';
import { Camera, RotateCw, Settings, Sparkles } from 'lucide-react';
import type { FloatingFx, HudSnapshot } from '../core/types';

interface HudProps {
  hud: HudSnapshot;
  fxList: FloatingFx[];
  settingsOpen: boolean;
  actionsOpen: boolean;
  onToggleSpin: () => void;
  onResetCamera: () => void;
  onToggleActions: () => void;
  onToggleSettings: () => void;
}

export const Hud: React.FC<HudProps> = ({
  hud,
  fxList,
  settingsOpen,
  actionsOpen,
  onToggleSpin,
  onResetCamera,
  onToggleActions,
  onToggleSettings,
}) => {
  const needsBars = [
    { label: 'Full', value: 1 - hud.needs.hunger, color: hud.needs.hunger > 0.6 ? '#f97316' : '#65c420' },
    { label: 'Energy', value: hud.needs.energy, color: hud.needs.energy < 0.3 ? '#60a5fa' : '#34d399' },
    { label: 'Happy', value: hud.needs.fun, color: hud.needs.fun < 0.35 ? '#a78bfa' : '#f59e0b' },
    { label: 'Love', value: hud.needs.love, color: hud.needs.love < 0.35 ? '#f472b6' : '#fb7185' },
  ];

  const isCompactWidget = hud.isWidget && window.innerWidth <= 200;
  const clampedX = hud.isWidget
    ? Math.max(82, Math.min(window.innerWidth - 82, hud.speechScreenX))
    : Math.max(132, Math.min(window.innerWidth - 132, hud.speechScreenX));
  const clampedY = hud.isWidget
    ? Math.max(52, Math.min(window.innerHeight - 28, hud.speechScreenY))
    : Math.max(108, Math.min(window.innerHeight - 140, hud.speechScreenY));

  return (
    <>
      {!hud.isWidget && (
        <header className="mossy-hud-top">
          <div className="mossy-mood-card" aria-live="polite">
            <div className="mossy-mood-header">
              <span className="mossy-mood-dot" aria-hidden="true" />
              <span className="mossy-mood-title">{hud.mood}</span>
              <span className="mossy-mood-sub">{hud.action === 'idle' ? 'Mossy' : hud.action}</span>
            </div>
            <div className="mossy-needs-grid">
              {needsBars.map((b) => (
                <div className="mossy-need-item" key={b.label}>
                  <div className="mossy-need-track" role="progressbar" aria-label={b.label} aria-valuenow={Math.round(b.value * 100)} aria-valuemin={0} aria-valuemax={100}>
                    <div
                      className="mossy-need-fill"
                      style={{ width: `${Math.max(6, Math.round(b.value * 100))}%`, backgroundColor: b.color }}
                    />
                  </div>
                  <span className="mossy-need-label">{b.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mossy-top-actions">
            <button
              type="button"
              className="lg-icon-btn"
              title="Activities (A)"
              aria-label="Open activities"
              aria-pressed={actionsOpen}
              onClick={onToggleActions}
            >
              <Sparkles size={18} />
            </button>
            <button
              type="button"
              className="lg-icon-btn"
              title="Toggle 360° orbit spin"
              aria-label="Toggle 360 degree spin"
              aria-pressed={hud.spin}
              onClick={onToggleSpin}
            >
              <RotateCw size={18} />
            </button>
            <button
              type="button"
              className="lg-icon-btn"
              title="Reset camera framing"
              aria-label="Reset camera"
              onClick={onResetCamera}
            >
              <Camera size={18} />
            </button>
            <button
              type="button"
              className="lg-icon-btn"
              title="Settings"
              aria-label="Open settings"
              aria-pressed={settingsOpen}
              onClick={onToggleSettings}
            >
              <Settings size={18} />
            </button>
          </div>
        </header>
      )}

      {hud.speech && !hud.isHostBubble && (
        <div
          className={isCompactWidget ? 'mossy-bubble mossy-bubble--compact' : 'mossy-bubble'}
          role="status"
          style={
            isCompactWidget
              ? {
                  top: `${Math.max(4, Math.min(window.innerHeight - 36, hud.speechScreenY))}px`,
                  transform: `rotate(${(hud.speechTiltDeg ?? 0).toFixed(1)}deg) scale(${(hud.speechScale ?? 1).toFixed(2)})`,
                }
              : {
                  left: `${clampedX}px`,
                  top: `${clampedY}px`,
                  transform: `translate(-50%, -100%) rotate(${(hud.speechTiltDeg ?? 0).toFixed(1)}deg) scale(${(hud.speechScale ?? 1).toFixed(2)})`,
                }
          }
        >
          {hud.speech}
        </div>
      )}

      {fxList.map((fx) => (
        <span
          key={fx.id}
          className="mossy-fx"
          aria-hidden="true"
          style={{
            left: `${fx.x}px`,
            top: `${fx.y}px`,
            color: fx.color,
            ['--fx-dx' as string]: `${fx.dx}px`,
          }}
        >
          {fx.symbol}
        </span>
      ))}
    </>
  );
};
