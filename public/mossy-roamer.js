/**
 * MOSSY Roamer — Zero-dependency website mascot controller (~5 KB).
 * Moves a small transparent Mossy #widget iframe across your webpage so Mossy can
 * run between elements, hop on parabolic arcs onto headings/cards/images/slides,
 * sit, wave, dance, blow bubbles, backflip, and ride smoothly with page scrolling.
 *
 * Drop-in usage:
 *   <script
 *     src="https://your-site.com/mossy/mossy-roamer.js"
 *     data-mossy-src="https://your-site.com/mossy/"
 *     data-color="Lime"
 *     data-size="148"
 *     data-perch="h1, h2, img, .card, .slide, [data-mossy-perch]"
 *   ></script>
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.MossyRoamer) return;

  const scriptEl = document.currentScript;
  const ds = (scriptEl && scriptEl.dataset) || {};
  const BASE_URL = (ds.mossySrc || 'http://localhost:5173/').replace(/\/+$/, '') + '/';
  const SIZE = Math.max(100, Math.min(280, Number(ds.size) || 150));
  const COLOR = ds.color || 'Lime';
  const SKIN = ds.skin || 'Match';
  const OUTFIT = ds.outfit || 'none';
  const QUALITY = ds.quality || 'eco';
  const DENSITY = ds.density || '0.65';
  const ZOOM = ds.zoom || '1.35';
  const THEME = ds.theme || 'light';
  const SELECTOR = ds.perch || 'h1, h2, h3, img, .card, .slide, [data-mossy-perch]';
  const INTERVAL_MS = Math.max(2500, Number(ds.interval) || 5200);
  const FOOT_OFFSET = Number(ds.footOffset) || Math.round(SIZE * 0.26);
  const ORIGIN = (() => {
    try {
      return new URL(BASE_URL, window.location.href).origin;
    } catch {
      return '*';
    }
  })();

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile = () => window.innerWidth < 640;

  // Create tiny transparent iframe (pointer-events only on Mossy's box, NEVER blocking the website!)
  const iframe = document.createElement('iframe');
  const params = new URLSearchParams({
    widget: '1',
    color: COLOR,
    skin: SKIN,
    outfit: OUTFIT,
    quality: QUALITY,
    density: DENSITY,
    zoom: ZOOM,
    theme: THEME,
    auto: '0',
    greet: '0',
  });
  iframe.src = `${BASE_URL}?${params.toString()}#widget`;
  iframe.title = 'Mossy Roaming Pet';
  iframe.setAttribute('allow', 'autoplay');
  iframe.setAttribute('allowtransparency', 'true');
  iframe.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    `width:${SIZE}px`,
    `height:${Math.round(SIZE * 1.08)}px`,
    'border:0',
    'background:transparent',
    'z-index:9999',
    'will-change:transform',
    'pointer-events:auto',
    'transition:opacity 240ms ease',
    'transform:translate3d(24px, 24px, 0)',
  ].join(';');
  document.body.appendChild(iframe);

  const send = (petCmd, arg) => {
    try {
      iframe.contentWindow?.postMessage({ petCmd, arg }, ORIGIN);
    } catch {
      // Ignore cross-origin timing before frame loads
    }
  };

  let curX = Math.max(16, window.innerWidth - SIZE - 20);
  let curY = Math.max(16, window.innerHeight - Math.round(SIZE * 1.08) - 16);
  let currentPerch = null;
  let perchRatioX = 0.5;
  let traveling = false;
  let paused = false;
  let destroyed = false;
  let animRaf = 0;
  let autoTimer = 0;
  let lastActionIdx = -1;

  const LANDING_ACTIONS = ['sit', 'wave', 'wink', 'clap', 'bubbles', 'dance', 'party', 'backflip', 'stretch', 'sing'];
  const DEFAULT_LINES = [
    'Cozy spot!',
    'Ooh, nice view!',
    'Ta-da!',
    'Look at this!',
    'Wheeee!',
  ];

  const applyPos = (x, y) => {
    curX = Math.max(4, Math.min(window.innerWidth - SIZE - 4, x));
    curY = Math.max(4, Math.min(window.innerHeight - Math.round(SIZE * 1.08) - 4, y));
    iframe.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
  };
  applyPos(curX, curY);

  const getPerchCoords = (el, ratioX = 0.5) => {
    const r = el.getBoundingClientRect();
    const h = Math.round(SIZE * 1.08);
    const x = r.left + r.width * ratioX - SIZE / 2;
    const y = r.top - h + FOOT_OFFSET;
    return { x, y, rect: r };
  };

  const getVisiblePerches = () => {
    const nodes = Array.from(document.querySelectorAll(SELECTOR));
    const minTop = Math.round(SIZE * 0.58);
    const maxTop = window.innerHeight - 40;
    return nodes.filter((el) => {
      if (el === iframe || el.hasAttribute('data-mossy-skip')) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 90 && r.height >= 24 && r.top >= minTop && r.top <= maxTop && r.right > 40 && r.left < window.innerWidth - 40;
    });
  };

  const pickLandingAction = (preferred) => {
    if (preferred) return preferred;
    let idx = Math.floor(Math.random() * LANDING_ACTIONS.length);
    if (idx === lastActionIdx) idx = (idx + 1) % LANDING_ACTIONS.length;
    lastActionIdx = idx;
    return LANDING_ACTIONS[idx];
  };

  /** Hop smoothly with real anticipation crouch -> ballistic gravity arc -> landing squash! */
  const goTo = (target, landingAction, sayLine) => {
    if (destroyed) return;
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) return;

    if (animRaf) cancelAnimationFrame(animRaf);
    currentPerch = el;
    perchRatioX = el.tagName === 'H1' || el.tagName === 'H2' ? 0.5 + (Math.random() - 0.5) * 0.45 : 0.25 + Math.random() * 0.5;
    const dest = getPerchCoords(el, perchRatioX);
    const startX = curX;
    const startY = curY;
    const dx = dest.x - startX;
    const dy = dest.y - startY;
    const dist = Math.hypot(dx, dy);

    if (reducedMotion || dist < 18) {
      applyPos(dest.x, dest.y);
      const act = pickLandingAction(landingAction);
      send('face', 0);
      send(act);
      if (sayLine || el.getAttribute('data-mossy-say')) send('say', sayLine || el.getAttribute('data-mossy-say'));
      return;
    }

    traveling = true;
    const dir = dx >= 0 ? 1 : -1;
    const isFlip = landingAction === 'backflip' || (Math.abs(dy) > 90 && Math.random() < 0.35);

    // Real ballistic physics (screen Y downward, so UP is negative)
    const GRAVITY = 2400;
    const arcHeight = Math.min(185, Math.max(72, Math.abs(dx) * 0.24 + (dy < 0 ? 84 : 52)));
    const apexY = Math.min(startY, dest.y) - arcHeight;
    const hUp = Math.max(28, startY - apexY);
    const hDown = Math.max(28, dest.y - apexY);
    const vy0 = -Math.sqrt(2 * GRAVITY * hUp);
    const tUp = Math.sqrt((2 * hUp) / GRAVITY);
    const tDown = Math.sqrt((2 * hDown) / GRAVITY);
    const flightSec = tUp + tDown;
    const ANTICIPATION_SEC = isFlip ? 0.22 : 0.18;
    const LAND_SETTLE_SEC = 0.22;

    const t0 = performance.now();
    let stage = 'anticipation';
    send('face', dir);
    send('roamJump', { phase: 'anticipation', duration: ANTICIPATION_SEC, flip: isFlip });

    const step = (now) => {
      if (destroyed) return;
      const elapsed = (now - t0) / 1000;

      if (elapsed < ANTICIPATION_SEC) {
        // Stay planted on source surface while coiling into deep crouch!
        animRaf = requestAnimationFrame(step);
        return;
      }

      const ft = elapsed - ANTICIPATION_SEC;
      if (ft < flightSec) {
        const liveDest = getPerchCoords(el, perchRatioX);
        const u = ft / flightSec;
        const x = startX + (liveDest.x - startX) * u;
        const deltaDestY = (liveDest.y - dest.y) * u;
        const y = startY + vy0 * ft + 0.5 * GRAVITY * ft * ft + deltaDestY;
        applyPos(x, y);

        let nextStage = 'apex';
        if (ft < tUp - 0.08) nextStage = 'rise';
        else if (ft > tUp + 0.08) nextStage = 'fall';
        if (nextStage !== stage) {
          stage = nextStage;
          send('roamJump', { phase: nextStage, duration: nextStage === 'apex' ? 0.18 : 0.28, flip: isFlip });
        }
        animRaf = requestAnimationFrame(step);
        return;
      }

      if (stage !== 'land') {
        stage = 'land';
        const liveDest = getPerchCoords(el, perchRatioX);
        applyPos(liveDest.x, liveDest.y);
        send('roamJump', { phase: 'land', duration: 0.28, flip: false });
        send('face', 0);
        const customSay = sayLine || el.getAttribute('data-mossy-say');
        if (customSay) {
          send('say', customSay);
        } else if (Math.random() < 0.45) {
          send('say', DEFAULT_LINES[Math.floor(Math.random() * DEFAULT_LINES.length)]);
        }
      }

      if (ft < flightSec + LAND_SETTLE_SEC) {
        animRaf = requestAnimationFrame(step);
      } else {
        traveling = false;
        const postAct = isFlip && landingAction === 'backflip' ? undefined : landingAction;
        if (postAct) send(pickLandingAction(postAct));
      }
    };
    animRaf = requestAnimationFrame(step);
  };

  const hopRandom = () => {
    if (paused || traveling || destroyed || isMobile()) return;
    const candidates = getVisiblePerches();
    if (candidates.length === 0) return;
    const pool = candidates.length > 1 ? candidates.filter((c) => c !== currentPerch) : candidates;
    const next = pool[Math.floor(Math.random() * pool.length)];
    goTo(next);
  };

  const syncScroll = () => {
    if (!currentPerch || traveling || destroyed || isMobile()) return;
    const r = currentPerch.getBoundingClientRect();
    if (r.top < 20 || r.top > window.innerHeight + 20) return;
    const p = getPerchCoords(currentPerch, perchRatioX);
    applyPos(p.x, p.y);
  };

  const onHover = (e) => {
    if (paused || traveling || destroyed || isMobile()) return;
    const el = e.target;
    if (!(el instanceof Element)) return;
    if (el.matches('img, [data-mossy-hover]') && el !== currentPerch) {
      goTo(el, 'wave', el.getAttribute('data-mossy-say') || 'Ooh, look at this!');
    }
  };

  window.addEventListener('scroll', syncScroll, { passive: true });
  window.addEventListener('resize', syncScroll, { passive: true });
  document.addEventListener('pointerenter', onHover, true);

  const scheduleNext = () => {
    clearTimeout(autoTimer);
    if (paused || destroyed || reducedMotion) return;
    autoTimer = window.setTimeout(() => {
      hopRandom();
      scheduleNext();
    }, INTERVAL_MS);
  };

  iframe.addEventListener('load', () => {
    window.setTimeout(() => {
      if (destroyed) return;
      if (!isMobile()) {
        const first = getVisiblePerches()[0];
        if (first) goTo(first, 'wave', 'Hi! I live here now!');
      } else {
        send('wave');
      }
      scheduleNext();
    }, 1500);
  });

  window.MossyRoamer = {
    goTo,
    hopRandom,
    do: send,
    setColor: (name) => send('setColor', name),
    setSkinTone: (name) => send('setSkinTone', name),
    setOutfit: (id) => send('setOutfit', id),
    pause: () => {
      paused = true;
      clearTimeout(autoTimer);
      send('sit');
    },
    resume: () => {
      paused = false;
      scheduleNext();
      hopRandom();
    },
    destroy: () => {
      destroyed = true;
      clearTimeout(autoTimer);
      if (animRaf) cancelAnimationFrame(animRaf);
      window.removeEventListener('scroll', syncScroll);
      window.removeEventListener('resize', syncScroll);
      document.removeEventListener('pointerenter', onHover, true);
      iframe.remove();
      delete window.MossyRoamer;
    },
    get element() {
      return iframe;
    },
  };
})();
