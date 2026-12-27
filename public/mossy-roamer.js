/**
 * MOSSY Roamer v2 — Zero-dependency autonomous website pet controller (~9 KB).
 * Features:
 *   1. FREE 2D MOUSE DRAG & DROP anywhere across the viewport (moves the whole
 *      transparent iframe — ZERO clipping inside cards or edges!), plus throw
 *      velocity & real gravity drop onto the nearest DOM ledge underneath.
 *   2. REAL WALK + JUMP PLATFORMER PHYSICS: walks along ledges with alternating
 *      footstep cycles & strolls horizontally when idle; walks to the edge, coils
 *      in anticipation crouch, jumps on a true gravity arc, and lands with squash!
 *   3. SELF-ADAPTIVE ENVIRONMENT & AUTONOMOUS CHAMELEON MIND: samples the exact
 *      RGB color & brightness of the DOM surface / CSS gradient / image beneath
 *      Mossy, adapts lighting to dark/light sections, and autonomously decides
 *      when to hide/camouflage like a chameleon before popping back out!
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.MossyRoamer) return;

  const scriptEl = document.currentScript;
  const ds = (scriptEl && scriptEl.dataset) || {};
  const BASE_URL = (ds.mossySrc || 'http://localhost:5173/').replace(/\/+$/, '') + '/';
  const SIZE = Math.max(100, Math.min(280, Number(ds.size) || 148));
  const BOX_H = Math.round(SIZE * 1.08);
  const COLOR = ds.color || 'Lime';
  const SKIN = ds.skin || 'Match';
  const OUTFIT = ds.outfit || 'none';
  const QUALITY = ds.quality || 'eco';
  const DENSITY = ds.density || '0.65';
  const ZOOM = ds.zoom || '1.35';
  const THEME = ds.theme || 'light';
  const SELECTOR = ds.perch || 'h1, h2, h3, img, .card, .slide.active, [data-mossy-perch]';
  const INTERVAL_MS = Math.max(3000, Number(ds.interval) || 5600);
  const FOOT_OFFSET = Number(ds.footOffset) || Math.round(SIZE * 0.26);
  const CHAMELEON_DEFAULT = ds.chameleon !== '0' && ds.chameleon !== 'false';
  const ORIGIN = (() => {
    try {
      return new URL(BASE_URL, window.location.href).origin;
    } catch {
      return '*';
    }
  })();

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile = () => window.innerWidth < 640;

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
    `height:${BOX_H}px`,
    'border:0',
    'background:transparent',
    'z-index:2147483000',
    'will-change:transform',
    'pointer-events:auto',
    'cursor:grab',
    'touch-action:none',
    'transition:opacity 240ms ease',
    'transform:translate3d(24px, 24px, 0)',
  ].join(';');
  document.body.appendChild(iframe);

  const send = (petCmd, arg) => {
    try {
      iframe.contentWindow?.postMessage({ petCmd, arg }, ORIGIN);
    } catch {
      // Ignore pre-load cross-origin timing
    }
  };

  let curX = Math.max(16, window.innerWidth - SIZE - 20);
  let curY = Math.max(16, window.innerHeight - BOX_H - 16);
  let currentPerch = null;
  let perchRatioX = 0.5;
  let mode = 'idle'; // 'idle' | 'walk' | 'jump' | 'drag' | 'fall'
  let paused = false;
  let destroyed = false;
  let chameleonEnabled = CHAMELEON_DEFAULT;
  let camouflaged = false;
  let camoTimer = 0;
  let lastChameleonAt = 0;
  let animRaf = 0;
  let autoTimer = 0;
  let lastActionIdx = -1;
  let dragStartSX = 0;
  let dragStartSY = 0;
  let dragOriginX = 0;
  let dragOriginY = 0;
  let dragLastT = 0;
  let dragVx = 0;
  let dragVy = 0;
  let lastDragX = 0;
  let lastDragY = 0;

  const LANDING_ACTIONS = ['sit', 'wave', 'wink', 'clap', 'bubbles', 'dance', 'party', 'stretch', 'sing'];
  const DEFAULT_LINES = ['Cozy spot!', 'Ooh, nice view!', 'Ta-da!', 'Just strolling!', 'Wheeee!'];
  const HIDE_LINES = ['Shh... blending in!', 'Stealth mode!', 'Can you see me?', 'Hehe, camouflaged!'];
  const REVEAL_LINES = ['Peekaboo! Found me?', 'Ta-da! Back again!', 'Pop!'];

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const applyPos = (x, y, allowFree = false) => {
    if (allowFree) {
      curX = clamp(x, -SIZE * 0.25, window.innerWidth - SIZE * 0.75);
      curY = clamp(y, -BOX_H * 0.15, window.innerHeight - BOX_H * 0.85);
    } else {
      curX = clamp(x, 4, window.innerWidth - SIZE - 4);
      curY = clamp(y, 4, window.innerHeight - BOX_H - 4);
    }
    iframe.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
  };
  applyPos(curX, curY);

  const getPerchCoords = (el, ratioX = 0.5) => {
    const r = el.getBoundingClientRect();
    const minPad = Math.min(36, r.width * 0.22);
    const leftEdge = r.left + minPad;
    const rightEdge = Math.max(leftEdge, r.right - minPad);
    const cx = clamp(r.left + r.width * ratioX, leftEdge, rightEdge);
    const x = cx - SIZE / 2;
    const y = r.top - BOX_H + FOOT_OFFSET;
    return { x, y, cx, rect: r, leftX: leftEdge - SIZE / 2, rightX: rightEdge - SIZE / 2 };
  };

  const getVisiblePerches = () => {
    const nodes = Array.from(document.querySelectorAll(SELECTOR));
    const minTop = Math.round(SIZE * 0.45);
    const maxTop = window.innerHeight - 36;
    return nodes.filter((el) => {
      if (el === iframe || el.hasAttribute('data-mossy-skip')) return false;
      const r = el.getBoundingClientRect();
      return (
        r.width >= 80 &&
        r.height >= 24 &&
        r.top >= minTop &&
        r.top <= maxTop &&
        r.right > 40 &&
        r.left < window.innerWidth - 40
      );
    });
  };

  // --- Environment Color Sampling & Adaptive Chameleon Mind ---
  const toHex = (r, g, b) =>
    '#' +
    [r, g, b]
      .map((n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0'))
      .join('');

  const parseRgbString = (str) => {
    if (!str) return null;
    const hexMatch = str.match(/#([0-9a-f]{3}|[0-9a-f]{6})/i);
    if (hexMatch) {
      let h = hexMatch[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: 1,
      };
    }
    const rgbMatch = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
    if (rgbMatch) {
      return {
        r: Number(rgbMatch[1]),
        g: Number(rgbMatch[2]),
        b: Number(rgbMatch[3]),
        a: rgbMatch[4] === undefined ? 1 : Number(rgbMatch[4]),
      };
    }
    return null;
  };

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 4;
  sampleCanvas.height = 4;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  const sampleElementColor = (el, ratioX = 0.5) => {
    if (el instanceof HTMLImageElement && el.complete && sampleCtx) {
      try {
        sampleCtx.clearRect(0, 0, 4, 4);
        sampleCtx.drawImage(el, 0, 0, 4, 4);
        const col = Math.min(3, Math.max(0, Math.floor(ratioX * 4)));
        const d = sampleCtx.getImageData(col, 0, 1, 1).data;
        if (d[3] > 180) {
          const lum = (0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2]) / 255;
          return { r: d[0], g: d[1], b: d[2], lum, hex: toHex(d[0], d[1], d[2]) };
        }
      } catch {
        // Cross-origin tainted image — fall back to DOM CSS below
      }
    }
    let node = el;
    while (node && node instanceof Element) {
      const cs = getComputedStyle(node);
      if (cs.backgroundImage && cs.backgroundImage.includes('gradient')) {
        const matches = cs.backgroundImage.match(/#[0-9a-f]{3,6}|rgba?\([^)]+\)/gi);
        if (matches && matches.length > 0) {
          const idx = clamp(Math.round(ratioX * (matches.length - 1)), 0, matches.length - 1);
          const c = parseRgbString(matches[idx]);
          if (c) {
            const lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
            return { r: c.r, g: c.g, b: c.b, lum, hex: toHex(c.r, c.g, c.b) };
          }
        }
      }
      const bg = parseRgbString(cs.backgroundColor);
      if (bg && bg.a >= 0.35) {
        const lum = (0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b) / 255;
        return { r: bg.r, g: bg.g, b: bg.b, lum, hex: toHex(bg.r, bg.g, bg.b) };
      }
      node = node.parentElement;
    }
    return { r: 235, g: 245, b: 238, lum: 0.92, hex: '#ebf5ee' };
  };

  const syncEnvironmentLight = (el, ratioX = perchRatioX) => {
    const sample = sampleElementColor(el || document.body, ratioX);
    send('envLight', { r: sample.r / 255, g: sample.g / 255, b: sample.b / 255, lum: sample.lum });
    return sample;
  };

  const reveal = (line) => {
    if (!camouflaged) return;
    camouflaged = false;
    clearTimeout(camoTimer);
    send('reveal', { line: line || REVEAL_LINES[Math.floor(Math.random() * REVEAL_LINES.length)] });
  };

  const blendIntoSurface = (el = currentPerch, line) => {
    const sample = syncEnvironmentLight(el || document.body, perchRatioX);
    // Keep neutral white surfaces slightly mossy-pastel so Mossy feels shy & camouflaged, never erased
    const sat =
      Math.max(sample.r, sample.g, sample.b) - Math.min(sample.r, sample.g, sample.b);
    const hex = sat < 18 && sample.lum > 0.85 ? '#dbe7ea' : sample.hex;
    camouflaged = true;
    lastChameleonAt = performance.now();
    send('hide', { hex, line: line || HIDE_LINES[Math.floor(Math.random() * HIDE_LINES.length)] });
    clearTimeout(camoTimer);
    camoTimer = window.setTimeout(() => {
      if (!destroyed && camouflaged && mode === 'idle') reveal();
    }, 3800 + Math.random() * 2000);
    return hex;
  };

  const maybeChameleonHide = (el) => {
    if (!chameleonEnabled || camouflaged || mode !== 'idle') return;
    const now = performance.now();
    if (now - lastChameleonAt < 9500) return;
    const sample = sampleElementColor(el || document.body, perchRatioX);
    const sat = Math.max(sample.r, sample.g, sample.b) - Math.min(sample.r, sample.g, sample.b);
    // Higher instinct to camouflage on vivid colored images/slides or dark sections!
    const chance = sat > 45 ? 0.62 : sample.lum < 0.35 ? 0.55 : 0.24;
    if (Math.random() < chance) {
      blendIntoSurface(el);
    }
  };

  const pickLandingAction = (preferred) => {
    if (preferred) return preferred;
    let idx = Math.floor(Math.random() * LANDING_ACTIONS.length);
    if (idx === lastActionIdx) idx = (idx + 1) % LANDING_ACTIONS.length;
    lastActionIdx = idx;
    return LANDING_ACTIONS[idx];
  };

  const stopMotion = () => {
    if (animRaf) cancelAnimationFrame(animRaf);
    animRaf = 0;
    send('roamWalk', false);
    send('roamRun', false);
  };

  // --- Grounded Horizontal Walk Physics (Zero Flying!) ---
  const walkAlongSurface = (el, targetRatioX, speedPxPerSec, onDone) => {
    if (!el || destroyed) return;
    stopMotion();
    if (camouflaged) reveal('Gotta move!');
    mode = 'walk';
    currentPerch = el;
    const startX = curX;
    const dest = getPerchCoords(el, targetRatioX);
    const dx = dest.x - startX;
    if (reducedMotion || Math.abs(dx) < 10) {
      perchRatioX = targetRatioX;
      applyPos(dest.x, dest.y);
      mode = 'idle';
      syncEnvironmentLight(el, targetRatioX);
      if (onDone) onDone();
      return;
    }

    const dir = dx >= 0 ? 1 : -1;
    const dist = Math.abs(dx);
    const duration = Math.max(0.28, dist / speedPxPerSec);
    const t0 = performance.now();
    send('face', dir);
    send('roamWalk', true);

    const step = (now) => {
      if (destroyed || mode !== 'walk') return;
      const t = Math.min(1, (now - t0) / 1000 / duration);
      // Smooth acceleration + deceleration while feet walk flat on the exact surface edge
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const liveDest = getPerchCoords(el, targetRatioX);
      const x = startX + (liveDest.x - startX) * ease;
      const rNow = el.getBoundingClientRect();
      perchRatioX = clamp((x + SIZE / 2 - rNow.left) / Math.max(1, rNow.width), 0.12, 0.88);
      applyPos(x, liveDest.y);
      syncEnvironmentLight(el, perchRatioX);
      if (t < 1) {
        animRaf = requestAnimationFrame(step);
      } else {
        send('roamWalk', false);
        send('face', 0);
        mode = 'idle';
        if (onDone) onDone();
      }
    };
    animRaf = requestAnimationFrame(step);
  };

  // --- Ballistic Gravity Jump Across Ledges (Anticipation -> Rise -> Apex -> Fall -> Land) ---
  const launchJumpTo = (el, targetRatioX, landingAction, sayLine) => {
    if (!el || destroyed) return;
    stopMotion();
    if (camouflaged) reveal();
    mode = 'jump';
    currentPerch = el;
    perchRatioX = targetRatioX;
    const dest = getPerchCoords(el, targetRatioX);
    const startX = curX;
    const startY = curY;
    const dx = dest.x - startX;
    const dy = dest.y - startY;
    const dir = dx >= 0 ? 1 : -1;
    const isFlip = landingAction === 'backflip' || (Math.abs(dy) > 100 && Math.random() < 0.3);

    const GRAVITY = 2400;
    const arcHeight = Math.min(185, Math.max(70, Math.abs(dx) * 0.22 + (dy < 0 ? 84 : 52)));
    const apexY = Math.min(startY, dest.y) - arcHeight;
    const hUp = Math.max(28, startY - apexY);
    const hDown = Math.max(28, dest.y - apexY);
    const vy0 = -Math.sqrt(2 * GRAVITY * hUp);
    const tUp = Math.sqrt((2 * hUp) / GRAVITY);
    const tDown = Math.sqrt((2 * hDown) / GRAVITY);
    const flightSec = tUp + tDown;
    const ANTICIPATION_SEC = isFlip ? 0.22 : 0.18;
    const LAND_SETTLE_SEC = 0.24;

    const t0 = performance.now();
    let stage = 'anticipation';
    send('face', dir);
    send('roamJump', { phase: 'anticipation', duration: ANTICIPATION_SEC, flip: isFlip });

    const step = (now) => {
      if (destroyed || mode !== 'jump') return;
      const elapsed = (now - t0) / 1000;
      if (elapsed < ANTICIPATION_SEC) {
        animRaf = requestAnimationFrame(step);
        return;
      }
      const ft = elapsed - ANTICIPATION_SEC;
      if (ft < flightSec) {
        const liveDest = getPerchCoords(el, targetRatioX);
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
        const liveDest = getPerchCoords(el, targetRatioX);
        applyPos(liveDest.x, liveDest.y);
        send('roamJump', { phase: 'land', duration: 0.28, flip: false });
        send('face', 0);
        syncEnvironmentLight(el, targetRatioX);
        const customSay = sayLine || el.getAttribute('data-mossy-say');
        if (customSay) send('say', customSay);
        else if (Math.random() < 0.45) send('say', DEFAULT_LINES[Math.floor(Math.random() * DEFAULT_LINES.length)]);
      }
      if (ft < flightSec + LAND_SETTLE_SEC) {
        animRaf = requestAnimationFrame(step);
      } else {
        mode = 'idle';
        if (chameleonEnabled && !landingAction && Math.random() < 0.52) {
          maybeChameleonHide(el);
        } else if (landingAction && !(isFlip && landingAction === 'backflip')) {
          send(pickLandingAction(landingAction));
        }
      }
    };
    animRaf = requestAnimationFrame(step);
  };

  /** Smart locomotion: WALKS on the same ledge; walks to edge -> JUMPS across gaps/levels! */
  const goTo = (target, landingAction, sayLine) => {
    if (destroyed || mode === 'drag') return;
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) return;

    const targetRatioX =
      el.tagName === 'H1' || el.tagName === 'H2'
        ? 0.5 + (Math.random() - 0.5) * 0.48
        : 0.22 + Math.random() * 0.56;
    const dest = getPerchCoords(el, targetRatioX);
    const sameSurface =
      el === currentPerch ||
      (Math.abs(dest.y - curY) <= 18 && Math.abs(dest.x - curX) <= 180);

    if (reducedMotion || (sameSurface && landingAction !== 'backflip')) {
      walkAlongSurface(el, targetRatioX, 125, () => {
        const act = landingAction ? pickLandingAction(landingAction) : undefined;
        if (act) send(act);
        const customSay = sayLine || el.getAttribute('data-mossy-say');
        if (customSay) send('say', customSay);
        else maybeChameleonHide(el);
      });
      return;
    }

    // Different ledge: first walk briskly to the nearest edge facing target, THEN jump!
    if (currentPerch && currentPerch !== el) {
      const rCur = currentPerch.getBoundingClientRect();
      const goingRight = dest.cx > curX + SIZE / 2;
      const edgeRatio = goingRight ? 0.86 : 0.14;
      const edgeX = rCur.left + rCur.width * edgeRatio - SIZE / 2;
      if (Math.abs(edgeX - curX) > 26 && Math.abs(rCur.top - (curY + BOX_H - FOOT_OFFSET)) < 24) {
        walkAlongSurface(currentPerch, edgeRatio, 165, () => {
          launchJumpTo(el, targetRatioX, landingAction, sayLine);
        });
        return;
      }
    }
    launchJumpTo(el, targetRatioX, landingAction, sayLine);
  };

  // --- Free 2D Viewport Drag + Throw Gravity Drop onto Nearest Ledge Underneath! ---
  const startGravityDrop = (vx = 0, vy = 0) => {
    stopMotion();
    mode = 'fall';
    let x = curX;
    let y = curY;
    let curVx = clamp(vx, -900, 900);
    let curVy = clamp(vy, -750, 900);
    const GRAVITY = 2100;
    const floorY = window.innerHeight - BOX_H - 6;
    let prevFeetY = y + BOX_H - FOOT_OFFSET;
    let lastNow = performance.now();
    send('roamJump', { phase: curVy < 0 ? 'rise' : 'fall', duration: 0.35, flip: false });

    const step = (now) => {
      if (destroyed || mode !== 'fall') return;
      const dt = Math.min(0.035, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;
      curVy += GRAVITY * dt;
      curVx *= Math.pow(0.28, dt);
      x += curVx * dt;
      y += curVy * dt;

      if (x < 4) {
        x = 4;
        curVx = Math.abs(curVx) * 0.45;
      } else if (x > window.innerWidth - SIZE - 4) {
        x = window.innerWidth - SIZE - 4;
        curVx = -Math.abs(curVx) * 0.45;
      }

      const centerX = x + SIZE / 2;
      const feetY = y + BOX_H - FOOT_OFFSET;

      // Catch ANY visible DOM ledge right underneath Mossy's descending feet!
      let landedEl = null;
      if (curVy >= 0) {
        const perches = getVisiblePerches();
        for (const el of perches) {
          const r = el.getBoundingClientRect();
          if (centerX >= r.left + 12 && centerX <= r.right - 12 && prevFeetY <= r.top + 18 && feetY >= r.top) {
            if (!landedEl || r.top < landedEl.getBoundingClientRect().top) {
              landedEl = el;
            }
          }
        }
      }

      if (landedEl) {
        const r = landedEl.getBoundingClientRect();
        currentPerch = landedEl;
        perchRatioX = clamp((centerX - r.left) / Math.max(1, r.width), 0.14, 0.86);
        applyPos(x, r.top - BOX_H + FOOT_OFFSET);
        mode = 'idle';
        send('roamJump', { phase: 'land', duration: 0.28, flip: false });
        send('face', 0);
        syncEnvironmentLight(landedEl, perchRatioX);
        send('say', 'Safe landing!', 1.5);
        window.setTimeout(() => maybeChameleonHide(landedEl), 600);
        return;
      }

      if (y >= floorY) {
        currentPerch = null;
        applyPos(x, floorY);
        mode = 'idle';
        send('roamJump', { phase: 'land', duration: 0.28, flip: false });
        send('face', 0);
        syncEnvironmentLight(document.body, clamp(centerX / Math.max(1, window.innerWidth), 0, 1));
        send('say', 'Boing! Floor!', 1.4);
        return;
      }

      prevFeetY = feetY;
      applyPos(x, y, true);
      animRaf = requestAnimationFrame(step);
    };
    animRaf = requestAnimationFrame(step);
  };

  window.addEventListener('message', (e) => {
    if (e.source !== iframe.contentWindow) return;
    const msg = e.data;
    if (!msg || !msg.mossyEvent) return;
    if (msg.mossyEvent === 'dragStart') {
      stopMotion();
      if (camouflaged) reveal();
      mode = 'drag';
      iframe.style.cursor = 'grabbing';
      dragStartSX = msg.sx;
      dragStartSY = msg.sy;
      dragOriginX = curX;
      dragOriginY = curY;
      lastDragX = curX;
      lastDragY = curY;
      dragLastT = performance.now();
      dragVx = 0;
      dragVy = 0;
    } else if (msg.mossyEvent === 'dragMove' && mode === 'drag') {
      const now = performance.now();
      const dt = Math.max(0.008, (now - dragLastT) / 1000);
      const nextX = dragOriginX + (msg.sx - dragStartSX);
      const nextY = dragOriginY + (msg.sy - dragStartSY);
      dragVx = dragVx * 0.55 + ((nextX - lastDragX) / dt) * 0.45;
      dragVy = dragVy * 0.55 + ((nextY - lastDragY) / dt) * 0.45;
      lastDragX = nextX;
      lastDragY = nextY;
      dragLastT = now;
      applyPos(nextX, nextY, true);
      // Sample background live under cursor while dragging freely!
      const under = document.elementsFromPoint(clamp(curX + SIZE / 2, 1, window.innerWidth - 1), clamp(curY + BOX_H / 2, 1, window.innerHeight - 1))
        .find((el) => el !== iframe);
      if (under) syncEnvironmentLight(under, 0.5);
    } else if (msg.mossyEvent === 'dragEnd' && mode === 'drag') {
      iframe.style.cursor = 'grab';
      startGravityDrop(dragVx, dragVy);
    }
  });

  // --- Autonomous Roaming (Walk on Current Surface OR Walk-to-Edge & Jump OR Chameleon Hide!) ---
  const autonomousTick = () => {
    if (paused || mode !== 'idle' || destroyed || isMobile()) return;
    if (camouflaged) return;

    // 32% chance: stroll horizontally on the current ledge with real walking footsteps!
    if (currentPerch && Math.random() < 0.34) {
      const r = currentPerch.getBoundingClientRect();
      if (r.width > 160) {
        const nextRatio = perchRatioX > 0.5 ? 0.16 + Math.random() * 0.25 : 0.58 + Math.random() * 0.26;
        walkAlongSurface(currentPerch, nextRatio, 105, () => {
          if (Math.random() < 0.4) maybeChameleonHide(currentPerch);
        });
        return;
      }
    }

    // 18% chance: hide right here like a chameleon!
    if (chameleonEnabled && currentPerch && Math.random() < 0.22) {
      blendIntoSurface(currentPerch);
      return;
    }

    // Otherwise pick another visible ledge -> walk to edge -> ballistic jump!
    const candidates = getVisiblePerches();
    if (candidates.length === 0) return;
    const pool = candidates.length > 1 ? candidates.filter((c) => c !== currentPerch) : candidates;
    const next = pool[Math.floor(Math.random() * pool.length)];
    goTo(next);
  };

  const syncScroll = () => {
    if (!currentPerch || mode !== 'idle' || destroyed || isMobile()) return;
    const r = currentPerch.getBoundingClientRect();
    if (r.top < 16 || r.top > window.innerHeight + 16) return;
    const p = getPerchCoords(currentPerch, perchRatioX);
    applyPos(p.x, p.y);
  };

  const onHover = (e) => {
    if (paused || mode !== 'idle' || destroyed || isMobile()) return;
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
      autonomousTick();
      scheduleNext();
    }, INTERVAL_MS);
  };

  iframe.addEventListener('load', () => {
    window.setTimeout(() => {
      if (destroyed) return;
      if (!isMobile()) {
        const first = getVisiblePerches()[0];
        if (first) goTo(first, 'wave', 'Drag me anywhere or watch me roam!');
      } else {
        send('wave');
      }
      scheduleNext();
    }, 1500);
  });

  window.MossyRoamer = {
    goTo,
    walkTo: (target, ratioX = 0.5) => {
      const el = typeof target === 'string' ? document.querySelector(target) : target;
      if (el) walkAlongSurface(el, clamp(ratioX, 0.12, 0.88), 115);
    },
    hopRandom: () => {
      const candidates = getVisiblePerches();
      if (!candidates.length) return;
      const pool = candidates.length > 1 ? candidates.filter((c) => c !== currentPerch) : candidates;
      goTo(pool[Math.floor(Math.random() * pool.length)]);
    },
    blendNow: () => blendIntoSurface(currentPerch),
    reveal,
    setChameleon: (enabled) => {
      chameleonEnabled = Boolean(enabled);
      if (!chameleonEnabled && camouflaged) reveal('Normal colors!');
    },
    drop: () => startGravityDrop(0, -120),
    do: send,
    setColor: (name) => {
      camouflaged = false;
      send('setColor', name);
    },
    setCustomColor: (hex) => send('setCustomColor', hex),
    setSkinTone: (name) => send('setSkinTone', name),
    setOutfit: (id) => send('setOutfit', id),
    pause: () => {
      paused = true;
      clearTimeout(autoTimer);
      stopMotion();
      send('sit');
    },
    resume: () => {
      paused = false;
      scheduleNext();
      autonomousTick();
    },
    destroy: () => {
      destroyed = true;
      clearTimeout(autoTimer);
      clearTimeout(camoTimer);
      stopMotion();
      window.removeEventListener('scroll', syncScroll);
      window.removeEventListener('resize', syncScroll);
      document.removeEventListener('pointerenter', onHover, true);
      iframe.remove();
      delete window.MossyRoamer;
    },
    get element() {
      return iframe;
    },
    get mode() {
      return mode;
    },
    get camouflaged() {
      return camouflaged;
    },
  };
})();
