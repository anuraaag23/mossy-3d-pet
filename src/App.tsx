import React, { useEffect, useRef, useState } from 'react';
import type { AppSettings, FloatingFx, FurColorName, HudSnapshot, OutfitId, SkinToneName } from './core/types';
import { loadSettings, saveSettings } from './core/storage';
import { parseEmbedConfig } from './core/embedConfig';
import { MossyEngine } from './scene/MossyEngine';
import { Hud } from './ui/Hud';
import { Dock, type DockTabId } from './ui/Dock';
import { WardrobeSheet } from './ui/WardrobeSheet';
import { SettingsSheet } from './ui/SettingsSheet';
import { ActionsSheet, type ActivityTriggerId } from './ui/ActionsSheet';

function getInitialHud(): HudSnapshot {
  const isWidget =
    typeof window !== 'undefined'
      ? parseEmbedConfig(window.location.search, window.location.hash).isWidget
      : false;
  if (isWidget && typeof document !== 'undefined') {
    document.documentElement.dataset['widget'] = 'true';
  }
  return {
    mood: 'Happy',
    action: 'idle',
    needs: { hunger: 0.22, energy: 0.88, fun: 0.74, love: 0.68 },
    speech: null,
    speechScreenX: 300,
    speechScreenY: 160,
    furColor: 'Lime',
    skinTone: 'Match',
    outfit: 'none',
    spin: false,
    isSleeping: false,
    isWidget,
    lastZone: null,
    diagnostics: {
      fps: 60,
      frameTimeMs: 16.6,
      strandCount: 0,
      clothParticles: 0,
      activeAction: 'idle',
      quality: 'high',
      modelSource: 'procedural-fallback',
      gpuRenderer: '',
      reflectionStatus: 'off',
    },
  };
}

export const App: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<MossyEngine | null>(null);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [hud, setHud] = useState<HudSnapshot>(() => getInitialHud());
  const [fxList, setFxList] = useState<FloatingFx[]>([]);
  const [activeTab, setActiveTab] = useState<DockTabId>('pet');
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const engine = new MossyEngine(canvas, settings, {
        onHud: (snapshot) => setHud(snapshot),
        onFx: (fx) => {
          setFxList((prev) => [...prev.slice(-14), fx]);
          window.setTimeout(() => {
            setFxList((prev) => prev.filter((item) => item.id !== fx.id));
          }, 1450);
        },
      });
      engineRef.current = engine;
      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'Unable to start WebGL2 3D rendering.');
      return undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen to OS light/dark changes when theme is set to Auto
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const handler = (): void => {
      if (settings.theme === 'auto') engineRef.current?.applyTheme();
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings.theme]);

  // Keyboard shortcuts for quick, joyful interaction (disabled while typing inside chat input)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const engine = engineRef.current;
      if (!engine) return;
      const key = e.key.toLowerCase();
      if (key === 'escape') {
        setWardrobeOpen(false);
        setSettingsOpen(false);
        setActionsOpen(false);
        return;
      }
      if (key === 'a') {
        setWardrobeOpen(false);
        setSettingsOpen(false);
        setActionsOpen((o) => !o);
        return;
      }
      const keyMap: Record<string, () => void> = {
        ' ': () => engine.api.jump(),
        f: () => engine.api.feed(),
        p: () => engine.api.pet(),
        d: () => engine.api.dance(),
        b: () => engine.api.bubbles(),
        t: () => engine.api.party(),
        r: () => engine.api.backflip(),
        g: () => engine.api.spin(),
        s: () => engine.api.sing(),
        c: () => engine.api.cry(),
        w: () => engine.api.wave(),
        l: () => engine.api.laugh(),
        z: () => (engine.api && hud.isSleeping ? engine.api.wake() : engine.api.sleep()),
      };
      const fn = keyMap[key];
      if (fn) {
        e.preventDefault();
        engine.sound.unlock();
        fn();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud.isSleeping]);

  const handleSettingsChange = (next: AppSettings): void => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.applySettings(next);
  };

  const handleDockAction = (tab: DockTabId): void => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.sound.unlock();
    setActiveTab(tab);

    if (tab === 'dress') {
      setSettingsOpen(false);
      setActionsOpen(false);
      setWardrobeOpen((o) => !o);
      return;
    }

    setWardrobeOpen(false);
    setActionsOpen(false);
    switch (tab) {
      case 'feed':
        engine.api.feed();
        break;
      case 'play':
        engine.api.play();
        break;
      case 'pet':
        engine.api.pet();
        break;
      case 'dance':
        engine.api.dance();
        break;
      case 'sleep':
        if (hud.isSleeping) engine.api.wake();
        else engine.api.sleep();
        break;
    }
  };

  const handleAsk = async (text: string): Promise<void> => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.sound.unlock();
    const reply = await engine.api.onAsk(text);
    engine.api.say(reply);
  };

  return (
    <main className="mossy-app">
      <div className="mossy-stage">
        <canvas
          ref={canvasRef}
          className="mossy-canvas"
          aria-label="Mossy, an interactive furry 3D virtual pet. Tap, rub, squeeze, or drag Mossy; drag background to orbit."
        />
      </div>

      {webglError && (
        <div
          className="mossy-bubble"
          style={{ left: '50%', top: '50%', pointerEvents: 'auto' }}
        >
          {webglError}
        </div>
      )}

      <Hud
        hud={hud}
        fxList={fxList}
        settingsOpen={settingsOpen}
        actionsOpen={actionsOpen}
        onToggleSpin={() => engineRef.current?.toggleSpin()}
        onResetCamera={() => engineRef.current?.resetCamera()}
        onToggleActions={() => {
          setWardrobeOpen(false);
          setSettingsOpen(false);
          setActionsOpen((o) => !o);
        }}
        onToggleSettings={() => {
          setWardrobeOpen(false);
          setActionsOpen(false);
          setSettingsOpen((o) => !o);
        }}
      />

      {settings.showDiagnostics && !hud.isWidget && (
        <div className="mossy-diag-badge" aria-live="off">
          <div>{hud.diagnostics.fps} FPS · {hud.diagnostics.frameTimeMs.toFixed(1)} ms</div>
          <div>{hud.diagnostics.strandCount.toLocaleString()} strands · {hud.diagnostics.clothParticles} cloth pts</div>
          <div>Mesh: {hud.diagnostics.modelSource} · {hud.diagnostics.quality} · Refl: {hud.diagnostics.reflectionStatus}</div>
          {hud.diagnostics.gpuRenderer && (
            <div>{hud.diagnostics.gpuRenderer.replace(/^ANGLE \(([^,]+),\s*/, '').replace(/\s*Direct3D.*$/i, '')}</div>
          )}
        </div>
      )}

      {!hud.isWidget && (
        <>
          <Dock
            activeTab={activeTab}
            wardrobeOpen={wardrobeOpen}
            onAction={handleDockAction}
            onAsk={handleAsk}
          />

          <ActionsSheet
            open={actionsOpen}
            activeAction={hud.action}
            onTrigger={(id: ActivityTriggerId) => {
              const engine = engineRef.current;
              if (!engine) return;
              engine.sound.unlock();
              engine.api[id]();
            }}
            onClose={() => setActionsOpen(false)}
          />

          <WardrobeSheet
            open={wardrobeOpen}
            outfit={hud.outfit}
            furColor={hud.furColor}
            skinTone={hud.skinTone}
            onSelectOutfit={(id: OutfitId) => engineRef.current?.setOutfit(id)}
            onSelectColor={(name: FurColorName) => engineRef.current?.setColor(name)}
            onSelectSkinTone={(name: SkinToneName) => engineRef.current?.setSkinTone(name)}
            onClose={() => setWardrobeOpen(false)}
          />

          <SettingsSheet
            open={settingsOpen}
            settings={settings}
            onChange={handleSettingsChange}
            onResetPet={() => engineRef.current?.resetPet()}
            onFocusFace={() => {
              engineRef.current?.focusFace();
              setSettingsOpen(false);
            }}
            onTrigger={(act) => engineRef.current?.api[act]()}
            onClose={() => setSettingsOpen(false)}
          />
        </>
      )}
    </main>
  );
};
