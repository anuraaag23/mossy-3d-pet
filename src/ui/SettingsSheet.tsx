import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { AppSettings, QualityTier, ThemeMode } from '../core/types';

interface LiquidToggleProps {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

/**
 * Dual-mode iOS 27 Liquid Glass toggle switch: solid crisp ceramic pill at rest,
 * melts into swollen translucent lens during spring transit (sub-stepped Euler).
 */
const LiquidToggle: React.FC<LiquidToggleProps> = ({ label, checked, onChange }) => {
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const stateRef = useRef({ x: checked ? 24 : 0, v: 0, target: checked ? 24 : 0, held: 0 });

  useEffect(() => {
    stateRef.current.target = checked ? 24 : 0;
  }, [checked]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const s = stateRef.current;
      const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / sub;
      for (let i = 0; i < sub; i++) {
        s.v += (1800 * (s.target - s.x) - 85 * s.v) * h;
        s.x += s.v * h;
      }
      const moving = Math.min(1, Math.abs(s.v) / 260);
      const melt = Math.max(s.held, moving);
      const scale = 1 + melt * 0.22;
      const whiteOp = 1 - melt * 0.72;
      if (thumbRef.current) {
        thumbRef.current.style.transform = `translate3d(${Math.max(0, Math.min(24, s.x))}px, 0, 0) scale(${scale})`;
        thumbRef.current.style.background = `rgba(255,255,255,${whiteOp.toFixed(2)})`;
        thumbRef.current.style.backdropFilter = melt > 0.15 ? 'url(#lg-lens-refract) blur(1px)' : 'none';
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="mossy-setting-row">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        className="lg-toggle"
        aria-label={label}
        aria-checked={checked}
        onPointerDown={() => {
          stateRef.current.held = 1;
        }}
        onPointerUp={() => {
          stateRef.current.held = 0;
        }}
        onPointerLeave={() => {
          stateRef.current.held = 0;
        }}
        onClick={() => onChange(!checked)}
      >
        <span ref={thumbRef} className="lg-toggle-thumb" />
      </button>
    </div>
  );
};

interface SettingsSheetProps {
  open: boolean;
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onResetPet: () => void;
  onFocusFace: () => void;
  onTrigger: (action: 'jump' | 'run' | 'laugh' | 'surprised' | 'stretch' | 'peekaboo') => void;
  onClose: () => void;
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  open,
  settings,
  onChange,
  onResetPet,
  onFocusFace,
  onTrigger,
  onClose,
}) => {
  if (!open) return null;

  const setAudio = (patch: Partial<AppSettings['audio']>): void => {
    onChange({ ...settings, audio: { ...settings.audio, ...patch } });
  };
  const setPhysics = (patch: Partial<AppSettings['physics']>): void => {
    onChange({ ...settings, physics: { ...settings.physics, ...patch } });
  };
  const setRendering = (patch: Partial<AppSettings['rendering']>): void => {
    onChange({ ...settings, rendering: { ...settings.rendering, ...patch } });
  };

  return (
    <aside className="mossy-sheet" role="dialog" aria-label="Settings">
      <div className="mossy-sheet-head">
        <h2 className="mossy-sheet-title">Settings</h2>
        <button type="button" className="lg-icon-btn" style={{ width: 32, height: 32 }} onClick={onClose} aria-label="Close settings">
          <X size={16} />
        </button>
      </div>

      <div className="mossy-section-label">Quick Actions</div>
      <div className="mossy-outfit-grid">
        {(
          [
            ['jump', 'Jump'],
            ['run', 'Run'],
            ['laugh', 'Laugh'],
            ['surprised', 'Surprise'],
            ['stretch', 'Stretch'],
            ['peekaboo', 'Peekaboo'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" className="mossy-outfit-btn" onClick={() => onTrigger(id)}>
            {label}
          </button>
        ))}
      </div>
      <button type="button" className="mossy-action-btn" onClick={onFocusFace}>
        Close-Up Face View
      </button>

      <div className="mossy-section-label">Rendering Quality</div>
      <div className="mossy-seg">
        {(['eco', 'balanced', 'high', 'ultra'] as QualityTier[]).map((q) => (
          <button
            key={q}
            type="button"
            aria-pressed={settings.quality === q}
            onClick={() => onChange({ ...settings, quality: q })}
          >
            {q[0]!.toUpperCase() + q.slice(1)}
          </button>
        ))}
      </div>

      <div className="mossy-slider-row">
        <div className="mossy-slider-head">
          <span>Fur Density</span>
          <span>{Math.round(settings.furDensityScale * 100)}%</span>
        </div>
        <input
          type="range"
          className="mossy-range"
          min={0.45}
          max={1.25}
          step={0.05}
          value={settings.furDensityScale}
          onChange={(e) => onChange({ ...settings, furDensityScale: Number(e.target.value) })}
        />
      </div>

      <div className="mossy-section-label">HDRI, PBR &amp; Reflections</div>
      <LiquidToggle
        label="Adaptive Planar Reflection"
        checked={settings.rendering.planarReflections}
        onChange={(v) => setRendering({ planarReflections: v })}
      />
      <LiquidToggle
        label="Soft PCF Shadows"
        checked={settings.rendering.softShadows}
        onChange={(v) => setRendering({ softShadows: v })}
      />
      <div className="mossy-slider-row">
        <div className="mossy-slider-head">
          <span>Floor Reflectivity</span>
          <span>{Math.round(settings.rendering.reflectionStrength * 100)}%</span>
        </div>
        <input
          type="range"
          className="mossy-range"
          min={0.05}
          max={0.85}
          step={0.05}
          value={settings.rendering.reflectionStrength}
          onChange={(e) => setRendering({ reflectionStrength: Number(e.target.value) })}
        />
      </div>
      <div className="mossy-slider-row">
        <div className="mossy-slider-head">
          <span>HDRI Lighting</span>
          <span>{Math.round(settings.rendering.hdriIntensity * 100)}%</span>
        </div>
        <input
          type="range"
          className="mossy-range"
          min={0.4}
          max={1.8}
          step={0.05}
          value={settings.rendering.hdriIntensity}
          onChange={(e) => setRendering({ hdriIntensity: Number(e.target.value) })}
        />
      </div>

      <div className="mossy-section-label">Studio Theme</div>
      <div className="mossy-seg mossy-seg-3">
        {(['auto', 'light', 'dark'] as ThemeMode[]).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={settings.theme === t}
            onClick={() => onChange({ ...settings, theme: t })}
          >
            {t[0]!.toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      <div className="mossy-section-label">Audio Controls</div>
      <LiquidToggle label="Sound Enabled" checked={!settings.audio.muted} onChange={(v) => setAudio({ muted: !v })} />
      <div className="mossy-slider-row">
        <div className="mossy-slider-head">
          <span>Master Volume</span>
          <span>{Math.round(settings.audio.masterVolume * 100)}%</span>
        </div>
        <input
          type="range"
          className="mossy-range"
          min={0}
          max={1}
          step={0.05}
          value={settings.audio.masterVolume}
          onChange={(e) => setAudio({ masterVolume: Number(e.target.value) })}
        />
      </div>
      <div className="mossy-slider-row">
        <div className="mossy-slider-head">
          <span>Voice Volume</span>
          <span>{Math.round(settings.audio.voiceVolume * 100)}%</span>
        </div>
        <input
          type="range"
          className="mossy-range"
          min={0}
          max={1}
          step={0.05}
          value={settings.audio.voiceVolume}
          onChange={(e) => setAudio({ voiceVolume: Number(e.target.value) })}
        />
      </div>
      <div className="mossy-slider-row">
        <div className="mossy-slider-head">
          <span>SFX &amp; Foley</span>
          <span>{Math.round(settings.audio.sfxVolume * 100)}%</span>
        </div>
        <input
          type="range"
          className="mossy-range"
          min={0}
          max={1}
          step={0.05}
          value={settings.audio.sfxVolume}
          onChange={(e) => setAudio({ sfxVolume: Number(e.target.value) })}
        />
      </div>

      <div className="mossy-section-label">Physics &amp; AI</div>
      <LiquidToggle label="Soft-Body Squash" checked={settings.physics.softBody} onChange={(v) => setPhysics({ softBody: v })} />
      <LiquidToggle label="XPBD Cloth Physics" checked={settings.physics.clothSim} onChange={(v) => setPhysics({ clothSim: v })} />
      <LiquidToggle label="Fur Dynamics" checked={settings.physics.furDynamics} onChange={(v) => setPhysics({ furDynamics: v })} />
      <LiquidToggle label="Autonomous AI" checked={settings.autoBehavior} onChange={(v) => onChange({ ...settings, autoBehavior: v })} />
      <LiquidToggle label="Show Collision Proxies" checked={settings.physics.collisionDebug} onChange={(v) => setPhysics({ collisionDebug: v })} />
      <LiquidToggle label="Diagnostics Overlay" checked={settings.showDiagnostics} onChange={(v) => onChange({ ...settings, showDiagnostics: v })} />
      <div className="mossy-slider-row">
        <div className="mossy-slider-head">
          <span>Studio Breeze</span>
          <span>{Math.round(settings.physics.windStrength * 100)}%</span>
        </div>
        <input
          type="range"
          className="mossy-range"
          min={0}
          max={0.8}
          step={0.04}
          value={settings.physics.windStrength}
          onChange={(e) => setPhysics({ windStrength: Number(e.target.value) })}
        />
      </div>

      <button type="button" className="mossy-action-btn mossy-btn-danger" onClick={onResetPet}>
        Reset Mossy Needs &amp; Outfit
      </button>
    </aside>
  );
};
