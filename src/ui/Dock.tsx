import React, { useEffect, useRef, useState } from 'react';
import { Cookie, Gamepad2, Heart, MessageCircle, Moon, Music2, Shirt } from 'lucide-react';
import { ensureLiquidGlassFilters } from './liquidGlass';

export type DockTabId = 'feed' | 'play' | 'pet' | 'dance' | 'sleep' | 'dress';

interface DockProps {
  activeTab: DockTabId;
  wardrobeOpen: boolean;
  onAction: (tab: DockTabId) => void;
  onAsk: (text: string) => Promise<void>;
}

const ITEMS: Array<{ id: DockTabId; label: string; Icon: React.FC<{ size?: number }> }> = [
  { id: 'feed', label: 'Feed', Icon: Cookie },
  { id: 'play', label: 'Play', Icon: Gamepad2 },
  { id: 'pet', label: 'Pet', Icon: Heart },
  { id: 'dance', label: 'Dance', Icon: Music2 },
  { id: 'sleep', label: 'Sleep', Icon: Moon },
  { id: 'dress', label: 'Dress', Icon: Shirt },
];

/**
 * Apple iOS 27 Clear Liquid Glass gliding capsule dock with sub-stepped spring physics,
 * elastic velocity stretch, 0ms press reaction, and detached chat pill.
 */
export const Dock: React.FC<DockProps> = ({ activeTab, wardrobeOpen, onAction, onAsk }) => {
  const navRef = useRef<HTMLElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [prompt, setPrompt] = useState('');

  // Spring-driven pill position & velocity elastic stretch
  const springRef = useRef({ x: 5, vx: 0, w: 62, vw: 0, targetX: 5, targetW: 62, pressed: 0 });

  useEffect(() => {
    ensureLiquidGlassFilters();
  }, []);

  useEffect(() => {
    const idx = Math.max(0, ITEMS.findIndex((i) => i.id === (wardrobeOpen ? 'dress' : activeTab)));
    const nav = navRef.current;
    const btn = btnRefs.current[idx];
    if (nav && btn) {
      const nr = nav.getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      springRef.current.targetX = br.left - nr.left;
      springRef.current.targetW = br.width;
    }
  }, [activeTab, wardrobeOpen]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number): void => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const st = springRef.current;

      // Sub-stepped semi-implicit Euler spring (dt <= 1/240s)
      const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / sub;
      for (let i = 0; i < sub; i++) {
        st.vx += (420 * (st.targetX - st.x) - 29 * st.vx) * h;
        st.x += st.vx * h;
        st.vw += (380 * (st.targetW - st.w) - 30 * st.vw) * h;
        st.w += st.vw * h;
      }

      const stretch = Math.min(0.14, Math.abs(st.vx) / 3600);
      const swell = 1 + st.pressed * 0.08;
      if (pillRef.current) {
        pillRef.current.style.width = `${st.w}px`;
        pillRef.current.style.transform = `translate3d(${st.x}px, 0, 0) scale(${(1 + stretch) * swell}, ${(1 - stretch * 0.42) * swell})`;
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const submitChat = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const text = prompt.trim();
    if (!text) return;
    setPrompt('');
    await onAsk(text);
  };

  return (
    <div className="lg-dock-anchor">
      {chatOpen && (
        <form className="lg-chat-bar" onSubmit={(e) => void submitChat(e)}>
          <input
            className="lg-chat-input"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Say something to Mossy (try “dance”, “run”, “laugh”)…"
            aria-label="Message to Mossy"
            autoFocus
          />
          <button type="submit" className="lg-chat-send">
            Send
          </button>
        </form>
      )}

      <div className="lg-tabbar-row">
        <nav
          ref={navRef}
          className="lg-tabbar"
          aria-label="Mossy interactions dock"
          onPointerDown={() => {
            springRef.current.pressed = 1;
          }}
          onPointerUp={() => {
            springRef.current.pressed = 0;
          }}
          onPointerLeave={() => {
            springRef.current.pressed = 0;
          }}
        >
          <span ref={pillRef} className="lg-tabbar-indicator" aria-hidden="true" />
          {ITEMS.map(({ id, label, Icon }, i) => {
            const isActive = wardrobeOpen ? id === 'dress' : activeTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  btnRefs.current[i] = el;
                }}
                type="button"
                className="lg-tab"
                data-active={isActive}
                aria-label={label}
                onClick={() => onAction(id)}
              >
                <Icon size={19} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          className="lg-tab-detached"
          aria-label="Talk to Mossy"
          aria-expanded={chatOpen}
          title="Chat with Mossy"
          onClick={() => setChatOpen((o) => !o)}
        >
          <MessageCircle size={20} />
        </button>
      </div>
    </div>
  );
};
