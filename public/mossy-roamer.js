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
  // Generous dynamic transparent frame (2.25x character size) so wide waves, backflips, tall hats,
  // confetti, soap bubbles, tears, and soft ground shadows NEVER clip at ANY character size!
  const FRAME_MULT = 2.25;
  const ZOOM = Math.max(1.05, Number(ds.zoom) || 1.35);
  const CUSTOM_FOOT_OFFSET = ds.footOffset ? Number(ds.footOffset) : 0;
  const computeMetrics = (px) => {
    const s = Math.max(96, Math.min(280, Math.round(Number(px) || 148)));
    const boxH = Math.round(s * 1.08);
    const fw = Math.round(s * FRAME_MULT);
    const fh = Math.round(s * FRAME_MULT);
    const effZoom = Math.min(4.35, ZOOM * (fh / boxH));
    // Exact perspective floor projection matching StudioScene (fov=28°, baseDist=9.5, lookY=-0.14, floorY=-1.62)
    const visibleH = 2 * 9.5 * effZoom * Math.tan((14 * Math.PI) / 180);
    const floorFrac = Math.max(0.22, Math.min(0.45, 0.5 - 1.475 / visibleH));
    const footOff = CUSTOM_FOOT_OFFSET ? Math.round(CUSTOM_FOOT_OFFSET * (fh / Math.round(148 * 1.72))) : Math.round(fh * floorFrac);
    return { size: s, boxH, fw, fh, effZoom: effZoom.toFixed(3), footOff };
  };
  const initM = computeMetrics(ds.size || 148);
  let SIZE = initM.size;
  let BOX_H = initM.boxH;
  // Spacious transparent WebGL frame so Santa cap, arms, backflips, confetti, bubbles & full cast shadow are NEVER cut!
  let FRAME_W = initM.fw;
  let FRAME_H = initM.fh;
  const COLOR = ds.color || 'Lime';
  const SKIN = ds.skin || 'Match';
  const OUTFIT = ds.outfit || 'none';
  const QUALITY = ds.quality || 'eco';
  const DENSITY = ds.density || '0.65';
  let EFFECTIVE_ZOOM = initM.effZoom;
  const THEME = ds.theme || 'light';
  const SELECTOR = ds.perch || 'h1, h2, h3, img, .card, .slide.active, [data-mossy-perch]';
  const INTERVAL_MS = Math.max(2200, Number(ds.interval) || 3200);
  let FOOT_OFFSET = initM.footOff;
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
    hostBubble: '1',
    color: COLOR,
    skin: SKIN,
    outfit: OUTFIT,
    quality: QUALITY,
    density: DENSITY,
    zoom: EFFECTIVE_ZOOM,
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
    `width:${FRAME_W}px`,
    `height:${FRAME_H}px`,
    'border:0',
    'background:transparent',
    'z-index:2147483000',
    'will-change:transform',
    'pointer-events:none',
    'cursor:grab',
    'touch-action:none',
    'transition:opacity 240ms ease',
    'transform:translate3d(24px, 24px, 0)',
  ].join(';');
  iframe.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  document.body.appendChild(iframe);

  const send = (petCmd, arg) => {
    try {
      iframe.contentWindow?.postMessage({ petCmd, arg }, ORIGIN);
    } catch {
      // Ignore pre-load cross-origin timing
    }
  };

  // Spawn grounded on the bottom floor — NEVER flying straight up on initial load!
  let curX = Math.max(8, window.innerWidth - FRAME_W * 0.85 - 24);
  let curY = window.innerHeight - FRAME_H + FOOT_OFFSET - 10;
  let currentPerch = null;
  let perchRatioX = 0.5;
  let mode = 'idle'; // 'idle' | 'walk' | 'jump' | 'drag' | 'fall' | 'hide' | 'unhide' | 'hang' | 'climb' | 'swing'
  let hideState = null; // { el, side: 'top' | 'left' | 'right', ratio }
  let swingHostEl = null; // Active real card/element Mossy is currently hanging beneath
  let swingRatioX = 0.5;
  let currentSwingAngle = 0;
  let climbState = null; // { el, ratioX, phase: 'hang' | 'climb' }
  let hideSeq = 0;
  let bubbleOffsetX = 0;
  let bubbleOffsetY = 0;
  let bubbleTiltDeg = 0;
  let bubbleScale = 1;
  let bubbleAnchorOverride = null; // { x, y } used only while peeking behind a card edge
  let peekBubble = null;
  let paused = false;
  let destroyed = false;
  let chameleonEnabled = CHAMELEON_DEFAULT;
  let currentColor = COLOR;
  let currentOutfit = OUTFIT;
  let userOutfitLocked = OUTFIT !== 'none';
  let autoOutfitCooldown = Date.now() + 9000;
  let camouflaged = false;
  const getHatLift = () =>
    currentOutfit === 'santahat' || currentOutfit === 'partyhat' || currentOutfit === 'beanie' || currentOutfit === 'winter'
      ? 0.14
      : 0;
  let camoTimer = 0;
  let lastChameleonAt = 0;
  let animRaf = 0;
  let animTimer = 0;
  let autoTimer = 0;
  const pendingTimers = new Set();
  const scheduleTemp = (fn, ms) => {
    const id = window.setTimeout(() => {
      pendingTimers.delete(id);
      if (!destroyed) fn();
    }, ms);
    pendingTimers.add(id);
    return id;
  };
  const clearTempTimers = () => {
    for (const id of pendingTimers) clearTimeout(id);
    pendingTimers.clear();
  };
  let userPlayUntil = 0;
  let troubledUntil = 0;
  let lastActionIdx = -1;
  let lastMicroTrickIdx = -1;
  let lastTextTarget = null;
  let dragStartSX = 0;
  let dragStartSY = 0;
  let dragStartT = 0;
  let dragOriginX = 0;
  let dragOriginY = 0;
  let dragLastT = 0;
  let dragVx = 0;
  let dragVy = 0;
  let lastDragX = 0;
  let lastDragY = 0;

  const LANDING_ACTIONS = ['sit', 'wave', 'wink', 'clap', 'bubbles', 'dance', 'party', 'stretch', 'sing', 'curious', 'scratch', 'giggle', 'spin', 'yawn'];
  const DEFAULT_LINES = ['Cozy spot!', 'Ooh, nice view!', 'Ta-da!', 'Just strolling!', 'Wheeee!', 'Comfy perch!', 'Tip-toe patrol!', 'Hi hi!'];
  const HIDE_LINES = ['Shh... blending in!', 'Stealth mode!', 'Can you see me?', 'Hehe, camouflaged!', 'Ninja fluff!', 'Secret spot!'];
  const REVEAL_LINES = ['Peekaboo! Found me?', 'Ta-da! Back again!', 'Pop!', 'Surprise fluff!'];
  const MICRO_TRICKS = ['wave', 'wink', 'stretch', 'scratch', 'yawn', 'curious', 'giggle', 'clap', 'spin', 'sneeze', 'sing', 'sit'];
  const ROAM_BAND_LINES = {
    dawn: ['Early bird fluff!', 'Quiet sunrise vibes!', 'Biiig morning stretch!'],
    morning: ['Good morning!', 'Fresh start energy!', 'Ready to hop around!'],
    midday: ['Sunny midday check-in!', 'High-energy patrol!', 'Snack break soon?'],
    afternoon: ['Afternoon vibes!', 'Card-hopping time!', 'Cozy stretch break!'],
    evening: ['Evening glow!', 'Golden hour fluff!', 'Winding down nicely!'],
    lateNight: ['Shh, quiet hours...', 'Moonlight perch!', 'Getting slightly sleepy...'],
  };
  const ROAM_SURFACE_LINES = {
    headline: ['King of the headline!', 'Big bold title!', 'Top-shelf view!'],
    card: ['Comfy card edge!', 'Prime fluffy real estate!', 'Cozy corner!'],
    image: ['Ooh, pretty colors!', 'Gallery buddy!', 'Best frame in town!'],
    slide: ['Slide show surfer!', 'Smooth carousel stage!', 'Ready for the next slide!'],
    text: ['Reading over your words!', 'Ticklish letters!', 'Story-time perch!'],
  };
  const recentRoamLines = [];
  const getRoamBand = () => {
    const h = new Date().getHours();
    if (h >= 5 && h < 8) return 'dawn';
    if (h >= 8 && h < 12) return 'morning';
    if (h >= 12 && h < 15) return 'midday';
    if (h >= 15 && h < 18) return 'afternoon';
    if (h >= 18 && h < 22) return 'evening';
    return 'lateNight';
  };
  const pickFreshRoamLine = (pool) => {
    const fresh = pool.filter((s) => !recentRoamLines.includes(s));
    const src = fresh.length ? fresh : pool;
    const line = src[Math.floor(Math.random() * src.length)] || '';
    if (line) {
      recentRoamLines.push(line);
      if (recentRoamLines.length > 14) recentRoamLines.shift();
    }
    return line;
  };
  const classifySurface = (el) => {
    if (!(el instanceof Element)) return 'card';
    if (el.matches('h1, h2, h3')) return 'headline';
    if (el.matches('img, picture, .photo-card')) return 'image';
    if (el.matches('.slide, .carousel')) return 'slide';
    if (el.matches('p, li, blockquote')) return 'text';
    return 'card';
  };
  const pickContextualRoamLine = (el) => {
    if (Math.random() < 0.35) return pickFreshRoamLine(ROAM_BAND_LINES[getRoamBand()]);
    if (el && isRealContentElement(el)) return pickFreshRoamLine(ROAM_SURFACE_LINES[classifySurface(el)]);
    return pickFreshRoamLine(DEFAULT_LINES);
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const applyPos = (x, y, allowFree = false, allowOffscreen = false) => {
    const padX = (FRAME_W - SIZE) / 2;
    if (allowOffscreen) {
      curX = x;
      curY = y;
    } else if (allowFree) {
      curX = clamp(x, -FRAME_W * 0.55, window.innerWidth - FRAME_W * 0.45);
      curY = clamp(y, -FRAME_H * 0.45, window.innerHeight - FRAME_H * 0.45);
    } else {
      // Keep visible pet body AND tall hats inside viewport while letting transparent shadow/FX padding extend freely!
      const headClear = Math.round(SIZE * (0.76 + getHatLift()));
      const minTopY = -(FRAME_H - FOOT_OFFSET - headClear - 6);
      curX = clamp(x, -padX + 4, window.innerWidth - FRAME_W + padX - 4);
      curY = clamp(y, minTopY, window.innerHeight - FRAME_H + FOOT_OFFSET - 6);
    }
    iframe.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
    if (!bubbleAnchorOverride && peekBubble && peekBubble.style.opacity === '1') {
      syncBubblePos();
    }
  };
  applyPos(curX, curY);

  const getPerchCoords = (el, ratioX = 0.5) => {
    const r = el.getBoundingClientRect();
    const minPad = Math.min(36, r.width * 0.22);
    const leftEdge = r.left + minPad;
    const rightEdge = Math.max(leftEdge, r.right - minPad);
    const cx = clamp(r.left + r.width * ratioX, leftEdge, rightEdge);
    const x = cx - FRAME_W / 2;
    const y = r.top - FRAME_H + FOOT_OFFSET;
    return { x, y, cx, rect: r, leftX: leftEdge - FRAME_W / 2, rightX: rightEdge - FRAME_W / 2 };
  };

  const getVisiblePerches = () => {
    const nodes = Array.from(document.querySelectorAll(SELECTOR));
    const minTop = Math.round(SIZE * 0.45);
    const maxTop = window.innerHeight - 36;
    return nodes.filter((el) => {
      if (el === iframe || el.hasAttribute('data-mossy-skip') || !isRealContentElement(el)) return false;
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

  // Includes small text paragraphs too so Mossy can grab, hang & climb text-by-text!
  const getClimbableLedges = () => {
    const raw = Array.from(document.querySelectorAll(`${SELECTOR}, p, [data-mossy-grab]`));
    const seen = new Set();
    const minTop = Math.round(SIZE * 0.35);
    const maxTop = window.innerHeight - 32;
    return raw.filter((el) => {
      if (seen.has(el) || el === iframe || el.hasAttribute('data-mossy-skip')) return false;
      seen.add(el);
      const r = el.getBoundingClientRect();
      return (
        r.width >= 60 &&
        r.height >= 16 &&
        r.top >= minTop &&
        r.top <= maxTop &&
        r.right > 30 &&
        r.left < window.innerWidth - 30
      );
    });
  };

  // BFS card-by-card / text-by-text pathfinder (ZERO long-distance automatic flying!)
  const planRoute = (fromEl, toEl) => {
    if (!toEl) return [];
    const ledges = getClimbableLedges();
    if (!fromEl || fromEl === toEl) return [toEl];
    const startRect = fromEl.getBoundingClientRect();
    const sx = startRect.left + startRect.width * 0.5;
    const sy = startRect.top;
    const targetRect = toEl.getBoundingClientRect();
    const directDx = Math.abs(targetRect.left + targetRect.width * 0.5 - sx);
    const directDy = targetRect.top - sy;
    if (directDx <= 360 && directDy >= -185 && directDy <= 240) return [toEl];

    const queue = [[fromEl]];
    const visited = new Set([fromEl]);
    while (queue.length > 0) {
      const path = queue.shift();
      const tail = path[path.length - 1];
      if (path.length >= 4) continue;
      const tr = tail.getBoundingClientRect();
      const tx = tr.left + tr.width * 0.5;
      const ty = tr.top;
      for (const cand of ledges) {
        if (visited.has(cand)) continue;
        const cr = cand.getBoundingClientRect();
        const cx = cr.left + cr.width * 0.5;
        const cy = cr.top;
        const dx = Math.abs(cx - tx);
        const dy = cy - ty;
        if (dx <= 360 && dy >= -205 && dy <= 250) {
          const nextPath = [...path, cand];
          if (cand === toEl) return nextPath.slice(1);
          visited.add(cand);
          queue.push(nextPath);
        }
      }
    }
    // Fallback if isolated: hop directly to the visible target element
    return [toEl];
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
  sampleCanvas.width = 16;
  sampleCanvas.height = 16;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  // Parse linear-gradient stops + angle and interpolate the EXACT RGB color at screen coordinate (px, py)
  const sampleGradientColor = (bgImage, el, ratioX, px, py) => {
    const rawStops = [];
    const re = /(rgba?\([^)]+\)|#[0-9a-f]{3,6})(?:\s+([\d.]+)%)?/gi;
    let m;
    while ((m = re.exec(bgImage)) !== null) {
      const c = parseRgbString(m[1]);
      if (c) rawStops.push({ c, pos: m[2] !== undefined ? Number(m[2]) / 100 : null });
    }
    if (rawStops.length === 0) return null;
    if (rawStops.length === 1) {
      const c = rawStops[0].c;
      const lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
      return { r: c.r, g: c.g, b: c.b, lum, hex: toHex(c.r, c.g, c.b) };
    }
    // Fill missing stop positions evenly
    if (rawStops[0].pos === null) rawStops[0].pos = 0;
    if (rawStops[rawStops.length - 1].pos === null) rawStops[rawStops.length - 1].pos = 1;
    let lastDefined = 0;
    for (let i = 1; i < rawStops.length; i++) {
      if (rawStops[i].pos !== null) {
        const span = i - lastDefined;
        for (let k = lastDefined + 1; k < i; k++) {
          rawStops[k].pos = rawStops[lastDefined].pos + ((rawStops[i].pos - rawStops[lastDefined].pos) * (k - lastDefined)) / span;
        }
        lastDefined = i;
      }
    }
    // Compute exact normalized t along the CSS linear-gradient angle
    let t = clamp(ratioX, 0, 1);
    if (el instanceof Element) {
      const r = el.getBoundingClientRect();
      const useW = Math.max(1, el === document.body || el === document.documentElement ? window.innerWidth : r.width);
      const useH = Math.max(1, el === document.body || el === document.documentElement ? window.innerHeight : r.height);
      const originX = el === document.body || el === document.documentElement ? 0 : r.left;
      const originY = el === document.body || el === document.documentElement ? 0 : r.top;
      const u = clamp(px !== undefined ? (px - originX) / useW : ratioX, 0, 1);
      const v = clamp(py !== undefined ? (py - originY) / useH : 0.5, 0, 1);
      const angMatch = bgImage.match(/linear-gradient\(\s*([-\d.]+)deg/i);
      const kwMatch = bgImage.match(/linear-gradient\(\s*to\s+(top|bottom|left|right)(?:\s+(top|bottom|left|right))?/i);
      let deg = 180;
      if (angMatch) {
        deg = Number(angMatch[1]);
      } else if (kwMatch) {
        const dirs = `${kwMatch[1]} ${kwMatch[2] || ''}`.trim().toLowerCase();
        const kwMap = {
          'top': 0, 'right': 90, 'bottom': 180, 'left': 270,
          'top right': 45, 'right top': 45,
          'bottom right': 135, 'right bottom': 135,
          'bottom left': 225, 'left bottom': 225,
          'top left': 315, 'left top': 315,
        };
        if (dirs in kwMap) deg = kwMap[dirs];
      }
      const rad = ((deg - 90) * Math.PI) / 180;
      const dx = Math.cos(rad);
      const dy = Math.sin(rad);
      const proj = (u - 0.5) * dx + (v - 0.5) * dy;
      const halfLen = 0.5 * (Math.abs(dx) + Math.abs(dy)) || 0.5;
      t = clamp(0.5 + proj / (2 * halfLen), 0, 1);
    }
    let a = rawStops[0];
    let b = rawStops[rawStops.length - 1];
    for (let i = 0; i < rawStops.length - 1; i++) {
      if (t >= rawStops[i].pos && t <= rawStops[i + 1].pos) {
        a = rawStops[i];
        b = rawStops[i + 1];
        break;
      }
    }
    const f = b.pos > a.pos ? clamp((t - a.pos) / (b.pos - a.pos), 0, 1) : 0;
    const red = Math.round(a.c.r + (b.c.r - a.c.r) * f);
    const grn = Math.round(a.c.g + (b.c.g - a.c.g) * f);
    const blu = Math.round(a.c.b + (b.c.b - a.c.b) * f);
    const lum = (0.2126 * red + 0.7152 * grn + 0.0722 * blu) / 255;
    return { r: red, g: grn, b: blu, lum, hex: toHex(red, grn, blu) };
  };

  const sampleElementColor = (el, ratioX = 0.5, px, py) => {
    if (el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0 && sampleCtx) {
      try {
        sampleCtx.clearRect(0, 0, 16, 16);
        sampleCtx.drawImage(el, 0, 0, 16, 16);
        const r = el.getBoundingClientRect();
        const u = clamp(px !== undefined && r.width > 1 ? (px - r.left) / r.width : ratioX, 0, 0.99);
        const v = clamp(py !== undefined && r.height > 1 ? (py - r.top) / r.height : 0.32, 0, 0.99);
        const d = sampleCtx.getImageData(Math.floor(u * 16), Math.floor(v * 16), 1, 1).data;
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
        const gSample = sampleGradientColor(cs.backgroundImage, node, ratioX, px, py);
        if (gSample) return gSample;
      }
      const bg = parseRgbString(cs.backgroundColor);
      if (bg && bg.a >= 0.45) {
        const lum = (0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b) / 255;
        return { r: bg.r, g: bg.g, b: bg.b, lum, hex: toHex(bg.r, bg.g, bg.b) };
      }
      node = node.parentElement;
    }
    return { r: 238, g: 242, b: 240, lum: 0.94, hex: '#eef2f0' };
  };

  // Sample the real visible surface directly behind Mossy at its exact (cx, cy) coordinate!
  const sampleBehindCenter = (fallbackEl, ratioX = perchRatioX) => {
    const cx = clamp(curX + FRAME_W / 2, 1, window.innerWidth - 1);
    const cy = clamp(curY + FRAME_H - FOOT_OFFSET - SIZE * 0.24, 1, window.innerHeight - 1);
    const stack = document.elementsFromPoint(cx, cy);
    for (const el of stack) {
      if (el === iframe || el === peekBubble) continue;
      if (el === document.documentElement) continue;
      return sampleElementColor(el, ratioX, cx, cy);
    }
    return sampleElementColor(fallbackEl || document.body, ratioX, cx, cy);
  };

  // Preserve the EXACT sampled surface color (only guard extreme pitch-black or 100% pure clipping white)
  const toCamoHex = (sample) => {
    if (sample.lum < 0.06) return '#181a1f';
    if (sample.lum > 0.96) return '#f2f3f5';
    return sample.hex;
  };

  const syncEnvironmentLight = (el, ratioX = perchRatioX, px, py) => {
    const sample = sampleElementColor(el || document.body, ratioX, px, py);
    send('envLight', { r: sample.r / 255, g: sample.g / 255, b: sample.b / 255, lum: sample.lum });
    return sample;
  };

  const reveal = (line, silent = false) => {
    clearTimeout(camoTimer);
    if (!camouflaged) return;
    camouflaged = false;
    send('reveal', { line: line || '', color: currentColor, silent: Boolean(silent) });
  };

  const blendIntoSurface = (el = null, line) => {
    // NEVER camouflage on empty floor / bare body without a real card or text element!
    const target = el || currentPerch;
    if (!target || !isRealContentElement(target)) return null;
    const sample = syncEnvironmentLight(target, perchRatioX);
    const hex = toCamoHex(sample);
    camouflaged = true;
    lastChameleonAt = performance.now();
    send('hide', { hex, line: line !== undefined ? line : pickFreshRoamLine(HIDE_LINES) });
    clearTimeout(camoTimer);
    camoTimer = window.setTimeout(() => {
      if (!destroyed && camouflaged && mode === 'idle') reveal();
    }, 3000 + Math.random() * 1200);
    return hex;
  };

  const maybeChameleonHide = (el) => {
    if (!chameleonEnabled || camouflaged || mode !== 'idle') return;
    if (!el || !isRealContentElement(el)) return;
    const now = performance.now();
    if (now - lastChameleonAt < 14000) return;
    const sample = sampleElementColor(el, perchRatioX);
    const sat = Math.max(sample.r, sample.g, sample.b) - Math.min(sample.r, sample.g, sample.b);
    const chance = sat > 45 ? 0.36 : sample.lum < 0.35 ? 0.30 : 0.14;
    if (Math.random() < chance) {
      blendIntoSurface(el, Math.random() < 0.4 ? pickFreshRoamLine(HIDE_LINES) : '');
    }
  };

  const pickLandingAction = (preferred) => {
    if (preferred) return preferred;
    let idx = Math.floor(Math.random() * LANDING_ACTIONS.length);
    if (idx === lastActionIdx) idx = (idx + 1) % LANDING_ACTIONS.length;
    lastActionIdx = idx;
    return LANDING_ACTIONS[idx];
  };

  const WALK_SPEED = 54;       // Natural cute toddler waddle speed matching 2 steps/sec (~25px stride)
  const WALK_EDGE_SPEED = 68;  // Slightly brisker walk to ledge edge before jumping

  const clearHideClip = () => {
    hideState = null;
    bubbleAnchorOverride = null;
    iframe.style.clipPath = 'none';
    send('roamPeek', 'none');
    hidePeekBubble();
  };

  // True Apple Liquid Glass host-level bubble — blurs the ACTUAL website cards/images/text behind Mossy!
  peekBubble = document.createElement('div');
  peekBubble.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    'transform:translate(-50%, -100%)',
    'transform-origin:center center',
    'padding:6px 12px',
    'border-radius:999px',
    'background:linear-gradient(155deg, rgba(255,255,255,0.58) 0%, rgba(255,255,255,0.24) 100%)',
    'backdrop-filter:blur(24px) saturate(1.9)',
    '-webkit-backdrop-filter:blur(24px) saturate(1.9)',
    'color:#0f172a',
    'font:600 11.5px/1.22 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif',
    'letter-spacing:-0.01em',
    'box-shadow:0 10px 28px rgba(15,23,42,0.14),0 2px 6px rgba(15,23,42,0.08),inset 0 1px 0 rgba(255,255,255,0.88),inset 0 -1px 0 rgba(255,255,255,0.24)',
    'border:1px solid rgba(255,255,255,0.68)',
    'pointer-events:none',
    'z-index:2147483001',
    'max-width:min(260px, calc(100vw - 24px))',
    'text-align:center',
    'white-space:normal',
    'overflow-wrap:break-word',
    'opacity:0',
    'transition:opacity 180ms ease,transform 80ms linear',
  ].join(';');
  document.body.appendChild(peekBubble);
  let peekBubbleTimer = 0;

  const syncBubblePos = () => {
    const hatLift = getHatLift();
    const baseX = bubbleAnchorOverride ? bubbleAnchorOverride.x : curX + FRAME_W / 2;
    const baseY = bubbleAnchorOverride
      ? bubbleAnchorOverride.y
      : curY + FRAME_H - FOOT_OFFSET - Math.round(SIZE * (0.62 + hatLift * 0.85));
    const halfW = Math.max(40, Math.ceil((peekBubble.offsetWidth || 96) / 2));
    const h = Math.max(28, Math.ceil(peekBubble.offsetHeight || 28));
    peekBubble.style.left = `${clamp(baseX + bubbleOffsetX, halfW + 10, window.innerWidth - halfW - 10)}px`;
    peekBubble.style.top = `${clamp(baseY + bubbleOffsetY, h + 12, window.innerHeight - 14)}px`;
    peekBubble.style.transform = `translate(-50%, -100%) rotate(${bubbleTiltDeg.toFixed(1)}deg) scale(${bubbleScale.toFixed(2)})`;
  };

  const hidePeekBubble = () => {
    clearTimeout(peekBubbleTimer);
    peekBubble.style.opacity = '0';
  };

  const showPeekBubble = (text, anchorX, anchorY, durationMs = 1900, tilt = 0) => {
    if (!text) {
      hidePeekBubble();
      return;
    }
    peekBubble.textContent = text;
    if (anchorX !== undefined && anchorY !== undefined) {
      bubbleAnchorOverride = { x: anchorX, y: anchorY };
      bubbleOffsetX = 0;
      bubbleOffsetY = 0;
    }
    bubbleTiltDeg = tilt;
    syncBubblePos();
    peekBubble.style.opacity = '1';
    clearTimeout(peekBubbleTimer);
    peekBubbleTimer = window.setTimeout(() => {
      peekBubble.style.opacity = '0';
      if (mode === 'swing' && swingHostEl instanceof Element && swingHostEl.isConnected && swingHostEl.getBoundingClientRect().height < 96) {
        const swR = swingHostEl.getBoundingClientRect();
        bubbleAnchorOverride = {
          x: swR.left + swR.width * swingRatioX,
          y: Math.min(window.innerHeight - 16, swR.bottom + Math.round(getBodyPx() * 1.18) + 40),
        };
      } else {
        bubbleAnchorOverride = null;
      }
    }, durationMs);
  };

  // Strict real-content validator: Mossy may ONLY hide/peek/blend behind actual visible cards, images, slides, or text!
  const isRealContentElement = (el) => {
    if (!(el instanceof Element)) return false;
    if (el === iframe || el === peekBubble || el === document.body || el === document.documentElement) return false;
    if (el.hasAttribute('data-mossy-skip')) return false;
    if (el.tagName === 'MAIN' || el.classList?.contains('wrap') || el.classList?.contains('grid') || el.classList?.contains('controls') || el.classList?.contains('page-switcher')) {
      return false;
    }
    if (!el.matches('h1, h2, h3, h4, p, blockquote, li, img, picture, .card, .photo-card, .carousel, .slide.active, [data-mossy-perch]')) {
      return false;
    }
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.08) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 48 || r.height < 26) return false;
    if (r.bottom < 32 || r.top > window.innerHeight - 32 || r.right < 24 || r.left > window.innerWidth - 24) return false;
    if (el.matches('h1, h2, h3, h4, p, blockquote, li') && !(el.textContent || '').trim()) return false;
    return true;
  };

  // Exact rounded card-rectangle cutout occlusion: hides ONLY the part of Mossy actually covered by the card/text box,
  // matching ALL 4 CSS border-radius corners (including elliptical & % radii) smoothly with 0.1px precision!
  const applyCardCutoutClip = (x, y, r, scale = 1, el = null) => {
    if (scale <= 0.01) {
      iframe.style.clipPath = 'none';
      return;
    }
    const cx = (r.left + r.right) * 0.5;
    const cy = (r.top + r.bottom) * 0.5;
    const halfW = (r.right - r.left) * 0.5 * scale;
    const halfH = (r.bottom - r.top) * 0.5 * scale;
    const l = cx - halfW - x;
    const ri = cx + halfW - x;
    const t = cy - halfH - y;
    const b = cy + halfH - y;
    if (ri <= 0 || l >= FRAME_W || b <= 0 || t >= FRAME_H || ri <= l || b <= t) {
      iframe.style.clipPath = 'none';
      return;
    }
    const w = ri - l;
    const h = b - t;
    const parseCorner = (str, bw, bh) => {
      const parts = String(str || '0').trim().split(/\s+/);
      const parseVal = (tok, dim) => {
        if (!tok) return 0;
        const n = parseFloat(tok);
        if (!Number.isFinite(n) || n <= 0) return 0;
        return tok.endsWith('%') ? (n / 100) * dim : n * scale;
      };
      const rx = parseVal(parts[0], bw);
      const ry = parts[1] ? parseVal(parts[1], bh) : rx;
      return { rx, ry };
    };
    const readRadii = (node) => {
      if (!(node instanceof Element)) return null;
      const cs = getComputedStyle(node);
      const tl = parseCorner(cs.borderTopLeftRadius, w, h);
      const tr = parseCorner(cs.borderTopRightRadius, w, h);
      const br = parseCorner(cs.borderBottomRightRadius, w, h);
      const bl = parseCorner(cs.borderBottomLeftRadius, w, h);
      return { tl, tr, br, bl };
    };
    let rads = readRadii(el);
    // If an inner image has no border-radius of its own, inherit the clipping rounded parent container's radii
    if (rads && el instanceof Element && Math.max(rads.tl.rx, rads.tr.rx, rads.br.rx, rads.bl.rx) < 1) {
      let cur = el.parentElement;
      for (let d = 0; d < 2 && cur; d++) {
        const pcs = getComputedStyle(cur);
        if (pcs.overflow === 'hidden' || pcs.overflow === 'clip') {
          const pr = readRadii(cur);
          if (pr && Math.max(pr.tl.rx, pr.tr.rx, pr.br.rx, pr.bl.rx) >= 1) {
            rads = pr;
            break;
          }
        }
        cur = cur.parentElement;
      }
    }
    const zero = { rx: 0, ry: 0 };
    const tl = rads?.tl ?? zero;
    const tr = rads?.tr ?? zero;
    const br = rads?.br ?? zero;
    const bl = rads?.bl ?? zero;
    // CSS Backgrounds & Borders Level 3 proportional radius scaling
    const f = Math.min(
      1,
      tl.rx + tr.rx > 0 ? w / (tl.rx + tr.rx) : 1,
      bl.rx + br.rx > 0 ? w / (bl.rx + br.rx) : 1,
      tl.ry + bl.ry > 0 ? h / (tl.ry + bl.ry) : 1,
      tr.ry + br.ry > 0 ? h / (tr.ry + br.ry) : 1,
    );
    const s = (c) => ({ rx: c.rx * f, ry: c.ry * f });
    const stl = s(tl);
    const str = s(tr);
    const sbr = s(br);
    const sbl = s(bl);
    const maxR = Math.max(stl.rx, stl.ry, str.rx, str.ry, sbr.rx, sbr.ry, sbl.rx, sbl.ry);
    const pts = [];
    const fmt = (n) => Number(n.toFixed(1));
    const pushPt = (px, py) => pts.push(`${fmt(clamp(px, 0, FRAME_W))}px ${fmt(clamp(py, 0, FRAME_H))}px`);
    if (maxR < 1.5) {
      pushPt(l, t);
      pushPt(l, b);
      pushPt(ri, b);
      pushPt(ri, t);
      pushPt(l, t);
    } else {
      const arc = (acx, acy, rx, ry, a0, a1) => {
        if (rx < 1 || ry < 1) {
          pushPt(acx, acy);
          return;
        }
        for (let k = 0; k <= 8; k++) {
          const ang = a0 + ((a1 - a0) * k) / 8;
          pushPt(acx + Math.cos(ang) * rx, acy + Math.sin(ang) * ry);
        }
      };
      // Counter-clockwise rounded rectangle hole matching all 4 CSS border-radius corners
      arc(l + stl.rx, t + stl.ry, stl.rx, stl.ry, Math.PI * 1.5, Math.PI);
      arc(l + sbl.rx, b - sbl.ry, sbl.rx, sbl.ry, Math.PI, Math.PI * 0.5);
      arc(ri - sbr.rx, b - sbr.ry, sbr.rx, sbr.ry, Math.PI * 0.5, 0);
      arc(ri - str.rx, t + str.ry, str.rx, str.ry, 0, -Math.PI * 0.5);
      pts.push(pts[0]);
    }
    iframe.style.clipPath = `polygon(evenodd, 0px 0px, ${FRAME_W}px 0px, ${FRAME_W}px ${FRAME_H}px, 0px ${FRAME_H}px, 0px 0px, ${pts.join(', ')})`;
  };

  // Always snap hiding/peeking to the OUTERMOST card/container edge — never poke out from inside a padded wrapper like .slide inside .carousel!
  const resolveHideHost = (el) => {
    if (!(el instanceof Element)) return el;
    const outer = el.closest('.carousel, .photo-card');
    if (outer) return outer;
    if (el.matches('p, h2, h3, span, a, strong, em')) {
      const parentCard = el.closest('.card, header, .carousel, .photo-card');
      if (parentCard && isRealContentElement(parentCard)) return parentCard;
    }
    return el;
  };

  // Detect whether left or right side of a card/text has real open space (not blocked by viewport or sibling card!)
  const hasSideClearance = (el, side) => {
    const target = resolveHideHost(el);
    if (!isRealContentElement(target)) return false;
    const r = target.getBoundingClientRect();
    const minRoom = Math.max(66, Math.round(SIZE * 0.56));
    if (r.height < 40) return false;
    if (side === 'left' && r.left < minRoom) return false;
    if (side === 'right' && window.innerWidth - r.right < minRoom) return false;
    const probesX = [12, 28, Math.round(SIZE * 0.34), Math.round(SIZE * 0.54)];
    const probesY = [r.top + r.height * 0.32, r.top + r.height * 0.66];
    for (const off of probesX) {
      const testX = clamp(side === 'left' ? r.left - off : r.right + off, 1, window.innerWidth - 1);
      for (const py of probesY) {
        const testY = clamp(py, 1, window.innerHeight - 1);
        const blockers = document.elementsFromPoint(testX, testY);
        for (const b of blockers) {
          if (b === iframe || b === peekBubble || b === target || b === document.body || b === document.documentElement) continue;
          if (b.tagName === 'MAIN' || b.classList?.contains('wrap') || b.classList?.contains('grid')) continue;
          if (b.matches && b.matches('.card, .photo-card, img, .carousel, .slide, .page-switcher, .controls, header, h1')) {
            return false;
          }
        }
      }
    }
    return true;
  };

  // Detect whether the top edge of a card has enough vertical clearance to hide/peek cleanly without clipping UI or viewport top
  // Exact projected 3D character height in CSS pixels inside the transparent frame (matches StudioScene fov=28°, baseDist=9.5)
  const getBodyPx = () => {
    const effZ = Number(EFFECTIVE_ZOOM) || 2.8125;
    const visibleH = 2 * 9.5 * effZ * Math.tan((14 * Math.PI) / 180);
    return (2.58 / visibleH) * FRAME_H;
  };

  // Exact pixel Y inside the transparent frame corresponding to a rig world Y height (matches CameraRig lookY=-0.14)
  const getGripScreenY = (gripWorldY = 1.30) => {
    const effZ = Number(EFFECTIVE_ZOOM) || 2.8125;
    const visibleH = 2 * 9.5 * effZ * Math.tan((14 * Math.PI) / 180);
    return Math.round(FRAME_H * 0.5 - ((gripWorldY + 0.14) / visibleH) * FRAME_H);
  };

  const hasTopClearance = (el, ratio = 0.5) => {
    const target = resolveHideHost(el);
    if (!isRealContentElement(target)) return false;
    const r = target.getBoundingClientRect();
    const bodyPx = getBodyPx();
    const needTop = Math.round(bodyPx * 0.68 + SIZE * getHatLift()) + 14;
    if (r.width < Math.max(90, Math.round(SIZE * 0.65))) return false;
    if (r.top < needTop) return false;
    const testX = clamp(r.left + r.width * ratio, 1, window.innerWidth - 1);
    const testY = clamp(r.top - Math.round(bodyPx * 0.36), 1, window.innerHeight - 1);
    const blockers = document.elementsFromPoint(testX, testY);
    for (const b of blockers) {
      if (b === iframe || b === peekBubble || b === target || b === document.body || b === document.documentElement) continue;
      if (b.tagName === 'MAIN' || b.classList?.contains('wrap') || b.classList?.contains('grid')) continue;
      if (b.matches && b.matches('.card, .photo-card, img, .carousel, .slide, .page-switcher, header, h1')) {
        return false;
      }
    }
    return true;
  };

  const isCornerPeek = (side) => side === 'corner-left' || side === 'corner-right';
  const basePeekSide = (side) => (side === 'corner-left' ? 'left' : side === 'corner-right' ? 'right' : side);

  // Detect whether an upper card corner ('corner-left' | 'corner-right') has real side AND upper corner clearance
  const hasCornerClearance = (el, cornerSide) => {
    const target = resolveHideHost(el);
    if (!(target instanceof Element)) return false;
    const base = basePeekSide(cornerSide);
    if (!hasSideClearance(target, base)) return false;
    const r = target.getBoundingClientRect();
    const bodyPx = getBodyPx();
    const needTop = Math.round(bodyPx * 0.44 + SIZE * getHatLift()) + 10;
    if (r.top < needTop) return false;
    const testX = clamp(base === 'left' ? r.left - Math.round(SIZE * 0.18) : r.right + Math.round(SIZE * 0.18), 1, window.innerWidth - 1);
    const testY = clamp(r.top - Math.round(bodyPx * 0.24), 1, window.innerHeight - 1);
    const blockers = document.elementsFromPoint(testX, testY);
    for (const b of blockers) {
      if (b === iframe || b === peekBubble || b === target || b === document.body || b === document.documentElement) continue;
      if (b.tagName === 'MAIN' || b.classList?.contains('wrap') || b.classList?.contains('grid')) continue;
      if (b.matches && b.matches('.card, .photo-card, img, .carousel, .slide, .page-switcher, .controls, header, h1')) {
        return false;
      }
    }
    return true;
  };

  // Detect whether a card's bottom edge has real open vertical room to hang & swing without hitting cards or the dock
  const hasBottomClearance = (el, ratio = 0.5, allowTight = false) => {
    const target = resolveHideHost(el);
    if (!isRealContentElement(target)) return false;
    const r = target.getBoundingClientRect();
    const bodyPx = getBodyPx();
    if (r.width < Math.max(96, Math.round(SIZE * 0.72))) return false;
    const minDrop = allowTight ? Math.round(bodyPx * 0.88) : Math.round(bodyPx * 1.18);
    if (window.innerHeight - r.bottom < minDrop) return false;
    const gripPad = Math.max(24, Math.min(r.width * 0.32, Math.round(bodyPx * 0.56)));
    const gripX = clamp(r.left + r.width * ratio, r.left + gripPad, Math.max(r.left + gripPad, r.right - gripPad));
    const offsetsX = [-Math.round(bodyPx * 0.48), 0, Math.round(bodyPx * 0.48)];
    const offsetsY = [Math.round(bodyPx * 0.34), Math.round(bodyPx * (allowTight ? 0.76 : 1.02))];
    for (const ox of offsetsX) {
      const tx = clamp(gripX + ox, 1, window.innerWidth - 1);
      for (const oy of offsetsY) {
        const ty = clamp(r.bottom + oy, 1, window.innerHeight - 1);
        const blockers = document.elementsFromPoint(tx, ty);
        for (const b of blockers) {
          if (b === iframe || b === peekBubble || b === target || b === document.body || b === document.documentElement) continue;
          if (b.tagName === 'MAIN' || b.classList?.contains('wrap') || b.classList?.contains('grid')) continue;
          if (b.matches && b.matches('.card, .photo-card, img, .carousel, .slide, .page-switcher, .controls, header, h1')) {
            return false;
          }
        }
      }
    }
    return true;
  };

  // Returns 'left' | 'right' | 'corner-left' | 'corner-right' | 'top' ONLY if that spot truly has room — otherwise null!
  const choosePeekSide = (el, requested, ratio = 0.5) => {
    if (requested === 'top') {
      return hasTopClearance(el, ratio) ? 'top' : null;
    }
    if (isCornerPeek(requested)) {
      return hasCornerClearance(el, requested) ? requested : hasSideClearance(el, basePeekSide(requested)) ? basePeekSide(requested) : null;
    }
    if ((requested === 'left' || requested === 'right') && hasSideClearance(el, requested)) {
      return requested;
    }
    const leftOk = hasSideClearance(el, 'left');
    const rightOk = hasSideClearance(el, 'right');
    let chosen = null;
    if (leftOk && !rightOk) chosen = 'left';
    else if (rightOk && !leftOk) chosen = 'right';
    else if (leftOk && rightOk) {
      const r = resolveHideHost(el).getBoundingClientRect();
      chosen = r.left > window.innerWidth - r.right ? 'left' : 'right';
    }
    if (chosen) {
      const cornerOpt = `corner-${chosen}`;
      if (hasCornerClearance(el, cornerOpt) && Math.random() < 0.44) {
        return cornerOpt;
      }
      return chosen;
    }
    return hasTopClearance(el, ratio) ? 'top' : null;
  };

  /**
   * Computes exact iframe clip-path so Mossy hides cleanly behind a real card border
   * — ONLY the card's vertical edge clips Mossy (ZERO flat mid-air bottom cut!).
   */
  const applyHideTransformAndClip = (el, side, ratio, slideT = 1) => {
    const r = el.getBoundingClientRect();
    const ease = 1 - Math.pow(1 - slideT, 3);
    const bodyPx = getBodyPx();
    if (side === 'top') {
      // Exact perspective-scaled top hide (~48% of true projected body height) with true card-rect cutout:
      // ONLY the area covered by the card/text box is hidden; if the card is shorter than Mossy, unhidden lower parts show naturally AS THEY ARE!
      const standY = r.top - FRAME_H + FOOT_OFFSET;
      const hiddenDepth = Math.round(bodyPx * 0.48);
      const y = standY + hiddenDepth * ease;
      const x = clamp(r.left + r.width * ratio - FRAME_W / 2, r.left + 12 - FRAME_W / 2, r.right - 12 - FRAME_W / 2);
      applyPos(x, y, true);
      applyCardCutoutClip(x, y, r, 1, el);
      if (bubbleAnchorOverride) {
        bubbleAnchorOverride = {
          x: clamp(x + FRAME_W / 2, 64, window.innerWidth - 64),
          y: Math.max(36, r.top - Math.round(bodyPx * 0.64 + SIZE * getHatLift())),
        };
        if (peekBubble.style.opacity === '1') syncBubblePos();
      }
    } else if (side === 'left' || side === 'corner-left') {
      // Lean OUT to the LEFT (or diagonally around upper-left corner); ONLY the card rectangle occludes Mossy!
      const corner = side === 'corner-left';
      const slideOut = Math.round(SIZE * 0.12 * ease);
      const x = r.left - FRAME_W / 2 + SIZE * 0.04 - slideOut;
      const y = corner
        ? r.top - FRAME_H + FOOT_OFFSET + Math.round(bodyPx * 0.54)
        : clamp(r.top + r.height * ratio - FRAME_H + FOOT_OFFSET + SIZE * 0.12, r.top - FRAME_H * 0.34, r.bottom - FRAME_H * 0.72);
      applyPos(x, y, true);
      applyCardCutoutClip(x, y, r, 1, el);
      if (bubbleAnchorOverride) {
        bubbleAnchorOverride = {
          x: clamp(r.left - 34, 64, window.innerWidth - 64),
          y: Math.max(28, corner ? r.top - Math.round(bodyPx * 0.68 + SIZE * getHatLift() * 0.55) : y + FRAME_H * 0.32),
        };
        bubbleTiltDeg = corner ? -14 : -9;
        if (peekBubble.style.opacity === '1') syncBubblePos();
      }
    } else {
      // Lean OUT to the RIGHT (or diagonally around upper-right corner); ONLY the card rectangle occludes Mossy!
      const corner = side === 'corner-right';
      const slideOut = Math.round(SIZE * 0.12 * ease);
      const x = r.right - FRAME_W / 2 - SIZE * 0.04 + slideOut;
      const y = corner
        ? r.top - FRAME_H + FOOT_OFFSET + Math.round(bodyPx * 0.54)
        : clamp(r.top + r.height * ratio - FRAME_H + FOOT_OFFSET + SIZE * 0.12, r.top - FRAME_H * 0.34, r.bottom - FRAME_H * 0.72);
      applyPos(x, y, true);
      applyCardCutoutClip(x, y, r, 1, el);
      if (bubbleAnchorOverride) {
        bubbleAnchorOverride = {
          x: clamp(r.right + 34, 64, window.innerWidth - 64),
          y: Math.max(28, corner ? r.top - Math.round(bodyPx * 0.68 + SIZE * getHatLift() * 0.55) : y + FRAME_H * 0.32),
        };
        bubbleTiltDeg = corner ? 14 : 9;
        if (peekBubble.style.opacity === '1') syncBubblePos();
      }
    }
  };

  /** Start the clipped hide-behind-edge pose once Mossy has physically reached the hiding area. */
  const startHideClipPose = (el, chosenSide, ratio, withCamo, sideExplicit) => {
    if (destroyed || mode === 'drag') return;
    stopMotion();
    clearTimeout(camoTimer);
    currentPerch = el;
    perchRatioX = ratio;
    mode = 'hide';
    hideState = { el, side: chosenSide, ratio };
    const engineSide = basePeekSide(chosenSide);
    const corner = isCornerPeek(chosenSide);
    send('face', 0);
    send('roamPeek', engineSide);
    if (withCamo && chameleonEnabled) {
      const hr = el.getBoundingClientRect();
      const sampleEl = el.querySelector('img') || el;
      const sampleRatio = engineSide === 'left' ? 0.08 : engineSide === 'right' ? 0.92 : ratio;
      const samplePx = hr.left + hr.width * sampleRatio;
      const samplePy = chosenSide === 'top' || corner ? hr.top + Math.min(34, hr.height * 0.22) : hr.top + hr.height * ratio;
      const sample = syncEnvironmentLight(sampleEl, sampleRatio, samplePx, samplePy);
      const hex = toCamoHex(sample);
      camouflaged = true;
      lastChameleonAt = performance.now();
      send('setCustomColor', hex);
    } else if (!withCamo && camouflaged) {
      camouflaged = false;
      send('setColor', currentColor);
    }
    send('say', '');
    applyHideTransformAndClip(el, chosenSide, ratio, 0.15);
    const r = el.getBoundingClientRect();
    if (Math.random() < 0.72 || sideExplicit) {
      const label = chosenSide === 'top' ? 'Shh... hiding!' : corner ? 'Ooh, peeking!' : 'Peekaboo!';
      const ax = chosenSide === 'top' ? r.left + r.width * ratio : engineSide === 'left' ? r.left - 34 : r.right + 34;
      const ay =
        chosenSide === 'top'
          ? r.top - Math.round(getBodyPx() * 0.64 + SIZE * getHatLift())
          : corner
            ? r.top - Math.round(getBodyPx() * 0.68 + SIZE * getHatLift() * 0.55)
            : r.top + r.height * ratio - Math.round(SIZE * (0.48 + getHatLift() * 0.5));
      showPeekBubble(label, ax, ay, 2100, engineSide === 'left' ? (corner ? -14 : -9) : engineSide === 'right' ? (corner ? 14 : 9) : 0);
    }

    const t0 = performance.now();
    const DUR = 0.44;
    const step = () => {
      if (destroyed || mode !== 'hide' || !hideState) return;
      const t = Math.min(1, (performance.now() - t0) / 1000 / DUR);
      applyHideTransformAndClip(el, chosenSide, ratio, t);
      if (t < 1) {
        animRaf = requestAnimationFrame(step);
      }
    };
    animRaf = requestAnimationFrame(step);

    clearTimeout(camoTimer);
    camoTimer = window.setTimeout(() => {
      if (!destroyed && mode === 'hide') popOutFromHide('Aha! Peekaboo!');
    }, 3800 + Math.random() * 1600);
  };

  /** Step down along the vertical card edge facing INTO the wall before sneaking behind to peek! */
  const stepDownToHide = (el, chosenSide, ratio, withCamo, sideExplicit, seq) => {
    if (destroyed || seq !== hideSeq || mode === 'drag') return;
    stopMotion();
    const r = el.getBoundingClientRect();
    const bodyPx = getBodyPx();
    const startX = curX;
    const startY = curY;
    const engineSide = basePeekSide(chosenSide);
    const corner = isCornerPeek(chosenSide);
    const wallX =
      engineSide === 'left'
        ? r.left - FRAME_W / 2 - Math.round(bodyPx * 0.39)
        : r.right - FRAME_W / 2 + Math.round(bodyPx * 0.39);
    const targetY = corner
      ? r.top - FRAME_H + FOOT_OFFSET + Math.round(bodyPx * 0.54)
      : clamp(
          r.top + r.height * ratio - FRAME_H + FOOT_OFFSET + SIZE * 0.12,
          r.top - FRAME_H * 0.34,
          r.bottom - FRAME_H * 0.72,
        );
    const cornerDropY = Math.min(targetY, r.top - FRAME_H + FOOT_OFFSET + Math.round(bodyPx * 0.42));
    const grabKind = engineSide === 'left' ? 'sideDownRight' : 'sideDownLeft';
    const pivotDur = reducedMotion ? 0.05 : 0.28;
    const climbDownDur = reducedMotion ? 0.05 : clamp(Math.abs(targetY - cornerDropY) / 95, 0.22, 0.72);
    const t0 = performance.now();
    let stage = 'pivot';
    mode = 'climb';
    climbState = { el, ratioX: ratio, phase: 'climb', sideEdge: engineSide, dir: 'down' };
    send('roamGrab', grabKind);

    const step = (now) => {
      if (destroyed || paused || seq !== hideSeq || mode !== 'climb') return;
      const elapsed = Math.max(0, (now - t0) / 1000);
      const lr = el.getBoundingClientRect();
      const bp = getBodyPx();
      const liveWallX =
        engineSide === 'left'
          ? lr.left - FRAME_W / 2 - Math.round(bp * 0.39)
          : lr.right - FRAME_W / 2 + Math.round(bp * 0.39);
      const liveTargetY = corner
        ? lr.top - FRAME_H + FOOT_OFFSET + Math.round(bp * 0.54)
        : clamp(
            lr.top + lr.height * ratio - FRAME_H + FOOT_OFFSET + SIZE * 0.12,
            lr.top - FRAME_H * 0.34,
            lr.bottom - FRAME_H * 0.72,
          );
      const liveCornerY = Math.min(liveTargetY, lr.top - FRAME_H + FOOT_OFFSET + Math.round(bp * 0.42));
      if (elapsed < pivotDur) {
        const u = Math.min(1, elapsed / pivotDur);
        const ease = 1 - Math.pow(1 - u, 2.2);
        if (climbState) climbState.progress = 0;
        applyPos(startX + (liveWallX - startX) * ease, startY + (liveCornerY - startY) * (u * u) - Math.sin(u * Math.PI) * 10, true);
        animRaf = requestAnimationFrame(step);
        return;
      }
      if (stage !== 'down') stage = 'down';
      const ct = Math.min(1, (elapsed - pivotDur) / climbDownDur);
      const ease = cruiseEase(ct, Math.max(12, Math.abs(liveTargetY - liveCornerY)));
      if (climbState) climbState.progress = ease;
      const shimmy = Math.sin(ct * Math.PI * 4) * 1.8 * (1 - ct * 0.3);
      applyPos(liveWallX + shimmy, liveCornerY + (liveTargetY - liveCornerY) * ease, true);
      if (ct < 1) {
        animRaf = requestAnimationFrame(step);
      } else {
        climbState = null;
        send('roamGrab', 'none');
        send('face', 0);
        mode = 'idle';
        animTimer = window.setTimeout(() => {
          if (destroyed || paused || seq !== hideSeq || mode !== 'idle') return;
          startHideClipPose(el, chosenSide, ratio, withCamo, sideExplicit);
        }, 120);
      }
    };
    animRaf = requestAnimationFrame(step);
  };

  /**
   * Hide behind a card showing upper head, wide peeking eye & edge-gripping hand!
   * Unless `immediate = true` (explicit mouse drag-release), Mossy physically:
   *   1. Lands on top of the card if not already there
   *   2. Walks along the card top straight to the corner edge
   *   3. Steps down off the corner onto the side hiding area
   *   4. Tucks behind the card border and peeks out!
   */
  const hideBehind = (target, side, ratio = 0.48, withCamo = true, forceSide = false, immediate = false) => {
    if (destroyed || paused || mode === 'drag') return false;
    // STRICT: NEVER hide or peek in empty space without a real visible card or text element!
    const rawEl =
      target !== undefined && target !== null
        ? typeof target === 'string'
          ? document.querySelector(target)
          : target
        : currentPerch ||
          getVisiblePerches().find((e) => isRealContentElement(e) && e.matches('.card, .photo-card, img, .carousel, .slide.active, h1, p')) ||
          getVisiblePerches().find((e) => isRealContentElement(e));
    if (!rawEl) return false;

    const el = resolveHideHost(rawEl);
    if (!isRealContentElement(el)) return false;
    const chosenSide =
      forceSide && (side === 'left' || side === 'right' || side === 'top' || isCornerPeek(side))
        ? side
        : choosePeekSide(el, side, ratio);
    if (!chosenSide) {
      // Not enough room to hide or peek cleanly here — do NOT clip awkwardly!
      return false;
    }
    const seq = ++hideSeq;
    const engineSide = basePeekSide(chosenSide);

    if (immediate || reducedMotion) {
      startHideClipPose(el, chosenSide, ratio, withCamo, side !== undefined);
      return true;
    }

    const r = el.getBoundingClientRect();
    const myFeetY = curY + FRAME_H - FOOT_OFFSET;
    const myCx = curX + FRAME_W / 2;
    const onThisCard =
      currentPerch === el &&
      Math.abs(myFeetY - r.top) < 28 &&
      myCx >= r.left - 18 &&
      myCx <= r.right + 18 &&
      mode !== 'hide';

    const walkThenPeek = () => {
      if (destroyed || paused || seq !== hideSeq || mode === 'drag') return;
      if (chosenSide === 'top') {
        walkAlongSurface(el, clamp(ratio, 0.14, 0.86), WALK_EDGE_SPEED, () => {
          if (destroyed || paused || seq !== hideSeq || mode === 'drag') return;
          startHideClipPose(el, 'top', ratio, withCamo, side !== undefined);
        });
      } else {
        const cornerRatio = engineSide === 'left' ? 0.08 : 0.92;
        walkAlongSurface(el, cornerRatio, WALK_EDGE_SPEED, () => {
          if (destroyed || paused || seq !== hideSeq || mode === 'drag') return;
          stepDownToHide(el, chosenSide, ratio, withCamo, side !== undefined, seq);
        });
      }
    };

    if (mode === 'hide' && hideState && hideState.el === el && hideState.side === chosenSide) {
      startHideClipPose(el, chosenSide, ratio, withCamo, side !== undefined);
      return true;
    }

    if (onThisCard) {
      walkThenPeek();
    } else {
      // First hop cleanly onto the card itself (never teleport straight into a corner peek!)
      const entryRatio = engineSide === 'left' ? 0.28 : engineSide === 'right' ? 0.72 : clamp(ratio, 0.2, 0.8);
      launchJumpTo(el, entryRatio, undefined, '', () => {
        if (destroyed || paused || seq !== hideSeq || mode === 'drag') return;
        walkThenPeek();
      });
    }
    return true;
  };

  // Animated pop-out unhide with ease-out-back overshoot, live clip-path reveal, color morph, sparkles & wave!
  const popOutFromHide = (line = '') => {
    if (mode !== 'hide' && !hideState) return;
    const seq = ++hideSeq;
    stopMotion();
    clearTimeout(camoTimer);
    const el = hideState?.el || currentPerch;
    const side = hideState?.side || 'top';
    const ratio = hideState?.ratio ?? 0.5;
    const engineSide = basePeekSide(side);
    const corner = isCornerPeek(side);
    const bodyPx = getBodyPx();
    const padX = (FRAME_W - SIZE) / 2;
    const msgLine = line || 'Ta-da! Peekaboo!';
    camouflaged = false;

    const finalizeUnhide = () => {
      if (destroyed || seq !== hideSeq) return;
      clearHideClip();
      mode = 'idle';
      if (engineSide !== 'top' && el) {
        scheduleTemp(() => {
          if (!destroyed && !paused && seq === hideSeq && mode === 'idle' && el.isConnected) launchJumpTo(el, 0.5, 'wave', '');
        }, 220);
      }
    };

    // Fire reveal IMMEDIATELY so wave, yellow sparkles, giggle & GPU color morph animate simultaneously with pop-out!
    send('reveal', { line: msgLine, color: currentColor });

    if (!el || reducedMotion) {
      if (el) {
        const r = el.getBoundingClientRect();
        if (engineSide === 'top') applyPos(r.left + r.width * ratio - FRAME_W / 2, r.top - FRAME_H + FOOT_OFFSET);
        else if (engineSide === 'left') applyPos(clamp(r.left - FRAME_W / 2 - SIZE * 0.34, -padX + 4, window.innerWidth - FRAME_W + padX - 4), r.top + r.height * ratio - FRAME_H + FOOT_OFFSET, true);
        else applyPos(clamp(r.right - FRAME_W / 2 + SIZE * 0.34, -padX + 4, window.innerWidth - FRAME_W + padX - 4), r.top + r.height * ratio - FRAME_H + FOOT_OFFSET, true);
      }
      finalizeUnhide();
      return;
    }

    const r = el.getBoundingClientRect();
    const startX = curX;
    const startY = curY;
    const endX =
      engineSide === 'top'
        ? clamp(r.left + r.width * ratio - FRAME_W / 2, r.left + 12 - FRAME_W / 2, r.right - 12 - FRAME_W / 2)
        : engineSide === 'left'
          ? clamp(r.left - FRAME_W / 2 - Math.round(SIZE * 0.36), -padX + 4, window.innerWidth - FRAME_W + padX - 4)
          : clamp(r.right - FRAME_W / 2 + Math.round(SIZE * 0.36), -padX + 4, window.innerWidth - FRAME_W + padX - 4);
    const endY =
      engineSide === 'top'
        ? r.top - FRAME_H + FOOT_OFFSET
        : corner
          ? r.top - FRAME_H + FOOT_OFFSET + Math.round(bodyPx * 0.14)
          : startY - Math.round(bodyPx * 0.08);

    mode = 'unhide';
    bubbleAnchorOverride = null;
    const t0 = performance.now();
    const DUR = 0.42;
    const easeOutBack = (u) => {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
    };

    const step = (now) => {
      if (destroyed || paused || seq !== hideSeq || mode !== 'unhide') return;
      const u = Math.min(1, (now - t0) / 1000 / DUR);
      const pop = easeOutBack(u);
      const x = startX + (endX - startX) * pop;
      const y = startY + (endY - startY) * pop - Math.sin(u * Math.PI) * (engineSide === 'top' ? 6 : 12);
      applyPos(x, y, true);

      // Smoothly shrink the rounded card-rect cutout using LIVE rect so scrolling mid-unhide never shifts the hole!
      const clipScale = Math.max(0, 1 - u * 1.45);
      const liveR = el.isConnected ? el.getBoundingClientRect() : r;
      applyCardCutoutClip(x, y, liveR, clipScale, el);

      if (u < 1) {
        animRaf = requestAnimationFrame(step);
      } else {
        applyPos(endX, endY, true);
        finalizeUnhide();
      }
    };
    animRaf = requestAnimationFrame(step);
  };

  // Touched while peeking: get startled with fear expression and DROP onto the next bottom card or ground!
  const dropFromPeek = () => {
    if (mode !== 'hide' && !hideState) return;
    hideSeq++;
    stopMotion();
    const el = hideState?.el || currentPerch;
    const side = hideState?.side || 'top';
    const ratio = hideState?.ratio ?? 0.5;
    clearHideClip();
    camouflaged = false;
    currentPerch = null;
    if (el) {
      const r = el.getBoundingClientRect();
      const base = basePeekSide(side);
      if (base === 'left') {
        applyPos(r.left - FRAME_W / 2 - SIZE * 0.34, r.top + r.height * ratio - FRAME_H + FOOT_OFFSET + 10, true);
      } else if (base === 'right') {
        applyPos(r.right - FRAME_W / 2 + SIZE * 0.34, r.top + r.height * ratio - FRAME_H + FOOT_OFFSET + 10, true);
      } else {
        applyPos(r.left + r.width * ratio - FRAME_W / 2, r.top - FRAME_H + FOOT_OFFSET - 12, true);
      }
    }
    send('reveal', { line: '', color: currentColor, silent: true });
    send('roamFall', 'fear');
    send('say', 'Eek!!', 1.4);
    const kickX = side === 'left' ? -68 : side === 'right' ? 68 : 0;
    startGravityDrop(kickX, -145);
  };

  // Detect if Mossy was dragged and released near ANY outer card edge OR right inside the gap BETWEEN two cards!
  const findNearbyCardSide = (cx, cy) => {
    const seen = new Set();
    const rawCards = Array.from(document.querySelectorAll('.card, .photo-card, .carousel, img, .slide.active, [data-mossy-perch]'));
    let best = null;
    for (const rawEl of rawCards) {
      const el = resolveHideHost(rawEl);
      if (seen.has(el) || !isRealContentElement(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width < 80 || r.height < 48) continue;
      if (cy < r.top - 12 || cy > r.bottom + 10) continue;
      const dLeft = Math.abs(cx - r.left);
      const dRight = Math.abs(cx - r.right);
      const ratio = clamp((cy - r.top) / Math.max(1, r.height), 0.24, 0.72);
      // Explicit drag allows peeking BETWEEN two adjacent cards as long as there's viewport room!
      if (dLeft <= 76 && r.left >= 22) {
        if (!best || dLeft < best.dist) best = { el, side: 'left', ratio, dist: dLeft };
      }
      if (dRight <= 76 && window.innerWidth - r.right >= 22) {
        if (!best || dRight < best.dist) best = { el, side: 'right', ratio, dist: dRight };
      }
    }
    return best;
  };

  // Detect if Mossy was dragged and released directly under ANY real card's bottom border (snap into real hanging!)
  const findNearbyCardBottom = (cx, topY) => {
    const seen = new Set();
    const rawCards = Array.from(document.querySelectorAll('.card, .photo-card, .carousel, img, h1, [data-mossy-perch]'));
    let best = null;
    for (const rawEl of rawCards) {
      const el = resolveHideHost(rawEl);
      if (seen.has(el) || !isRealContentElement(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (cx < r.left + 26 || cx > r.right - 26) continue;
      const distY = Math.abs(topY - r.bottom);
      const ratioX = clamp((cx - r.left) / Math.max(1, r.width), 0.16, 0.84);
      if (distY <= 62 && hasBottomClearance(el, ratioX, true)) {
        if (!best || distY < best.dist) best = { el, ratioX, dist: distY };
      }
    }
    return best;
  };

  const stopMotion = () => {
    if (animRaf) cancelAnimationFrame(animRaf);
    if (animTimer) clearTimeout(animTimer);
    clearTempTimers();
    animRaf = 0;
    animTimer = 0;
    if (swingHostEl) {
      swingHostEl = null;
      currentSwingAngle = 0;
      iframe.style.clipPath = 'none';
    }
    climbState = null;
    mode = 'idle';
    send('roamWalk', false);
    send('roamRun', false);
    send('roamSwing', 0);
    send('roamGrab', 'none');
    send('roamFall', 'none');
  };

  /**
   * Hang from the real lower border of a visible card/text element with BOTH fists pinned pixel-for-pixel
   * onto `r.bottom` (via MossyEngine's exact fixed-grip pendulum pivot) while fingertips tuck behind the card lip!
   */
  const hangBottomAndSwing = (target, ratioX = 0.5, allowTight = false) => {
    if (destroyed || paused || mode === 'drag') return false;
    const rawEl = typeof target === 'string' ? document.querySelector(target) : target;
    if (!rawEl) return false;
    const el = resolveHideHost(rawEl);
    if (!isRealContentElement(el) || !hasBottomClearance(el, ratioX, allowTight)) return false;

    const seq = ++hideSeq;
    stopMotion();
    if (hideState) clearHideClip();
    if (camouflaged) reveal('', true);

    const beginApproach = () => {
      if (destroyed || paused || seq !== hideSeq || mode === 'drag') return;
      const r = el.getBoundingClientRect();
      const gripPad = Math.max(24, Math.min(r.width * 0.32, Math.round(getBodyPx() * 0.56)));
      const gripLocalY = getGripScreenY(1.27);
      const gripX = clamp(r.left + r.width * ratioX, r.left + gripPad, Math.max(r.left + gripPad, r.right - gripPad));
      const anchorX = gripX - FRAME_W / 2;
      const anchorY = r.bottom - gripLocalY;
      const startX = curX;
      const startY = curY;
      const dist = Math.hypot(anchorX - startX, anchorY - startY);
      const JUMP_DUR = reducedMotion ? 0.05 : clamp(dist / 320, 0.34, 0.78);
      const JUMP_ARC = clamp(16 + dist * 0.10, 16, 58);
      const SWING_DUR = 3.6;
      let stage = 'approach';
      let swingStart = 0;

      mode = 'jump';
      currentPerch = null;
      swingRatioX = ratioX;
      send('face', anchorX >= startX ? 1 : -1);
      send('roamJump', { phase: 'rise', duration: 0.24, flip: false });

      const t0 = performance.now();
      const step = (now) => {
        if (destroyed || paused || seq !== hideSeq || (mode !== 'jump' && mode !== 'swing')) return;
        const elapsed = Math.max(0, (now - t0) / 1000);
        if (stage === 'approach') {
          const u = Math.min(1, elapsed / JUMP_DUR);
          const x = startX + (anchorX - startX) * u;
          const y = startY + (anchorY - startY) * u - Math.sin(u * Math.PI) * JUMP_ARC;
          applyPos(x, y, true);
          if (u < 1) {
            animRaf = requestAnimationFrame(step);
            return;
          }
          stage = 'swing';
          mode = 'swing';
          swingHostEl = el;
          swingStart = now;
          send('roamJump', { phase: 'idle', duration: 0.1, flip: false });
          send('roamGrab', 'swing');
          send('face', 0);
          const swR = el.getBoundingClientRect();
          if (swR.height < 96) {
            // Avoid covering short card labels above the grip bar — float bubble below Mossy's swinging feet!
            showPeekBubble('Wheee! Swinging!', swR.left + swR.width * ratioX, Math.min(window.innerHeight - 16, swR.bottom + Math.round(getBodyPx() * 1.18) + 40), 2200, 0);
          } else {
            send('say', 'Wheee! Swinging!', 2.2);
          }
          animRaf = requestAnimationFrame(step);
          return;
        }

        const st = Math.max(0, (now - swingStart) / 1000);
        if (st >= SWING_DUR) {
          const finalKick = Math.cos(st * 4.2) * Math.exp(-0.22 * st) * 165;
          swingHostEl = null;
          currentSwingAngle = 0;
          iframe.style.clipPath = 'none';
          send('roamSwing', 0);
          send('roamGrab', 'none');
          startGravityDrop(finalKick, -72);
          return;
        }
        // Keep iframe glued rock-steady to the real card bottom while Three.js pivots around fixed world grip points!
        const angle = reducedMotion ? 0 : Math.exp(-0.22 * st) * 0.36 * Math.sin(st * 4.2);
        currentSwingAngle = angle;
        const liveR = el.getBoundingClientRect();
        const livePad = Math.max(24, Math.min(liveR.width * 0.32, Math.round(getBodyPx() * 0.56)));
        const liveGripX = clamp(liveR.left + liveR.width * ratioX, liveR.left + livePad, Math.max(liveR.left + livePad, liveR.right - livePad));
        const liveAnchorX = liveGripX - FRAME_W / 2;
        const liveAnchorY = liveR.bottom - getGripScreenY(1.27);
        applyPos(liveAnchorX, liveAnchorY, true);
        applyCardCutoutClip(liveAnchorX, liveAnchorY, liveR, 1, el);
        send('roamSwing', angle);
        animRaf = requestAnimationFrame(step);
      };
      animRaf = requestAnimationFrame(step);
    };

    // If standing on top of this card, walk to its nearer edge first instead of teleporting straight through the card!
    const rNow = el.getBoundingClientRect();
    const myFeetY = curY + FRAME_H - FOOT_OFFSET;
    const myCx = curX + FRAME_W / 2;
    if (
      !reducedMotion &&
      currentPerch === el &&
      Math.abs(myFeetY - rNow.top) < 28 &&
      myCx >= rNow.left - 18 &&
      myCx <= rNow.right + 18
    ) {
      const edgeRatio = ratioX < 0.5 ? 0.12 : 0.88;
      walkAlongSurface(el, edgeRatio, WALK_EDGE_SPEED, beginApproach);
    } else {
      beginApproach();
    }
    return true;
  };

    // Pick a free vertical edge ('left' = outside r.left facing right, 'right' = outside r.right facing left)
  const chooseSideClimbEdge = (el, preferredEdge) => {
    if (!el || !isRealContentElement(el)) return null;
    const r = el.getBoundingClientRect();
    const minRoom = Math.max(58, Math.round(getBodyPx() * 0.62));
    const roomLeft = r.left >= minRoom;
    const roomRight = window.innerWidth - r.right >= minRoom;
    if (preferredEdge === 'left' && (hasSideClearance(el, 'left') || roomLeft)) return 'left';
    if (preferredEdge === 'right' && (hasSideClearance(el, 'right') || roomRight)) return 'right';
    const leftClear = hasSideClearance(el, 'left');
    const rightClear = hasSideClearance(el, 'right');
    const myCx = curX + FRAME_W / 2;
    const closer = Math.abs(myCx - r.left) <= Math.abs(myCx - r.right) ? 'left' : 'right';
    if (leftClear && rightClear) return closer;
    if (leftClear) return 'left';
    if (rightClear) return 'right';
    if (roomLeft && roomRight) return closer;
    if (roomLeft) return 'left';
    if (roomRight) return 'right';
    return null;
  };

  /**
   * Grab a card's vertical side edge sideways, face directly INTO the wall, climb hand-over-hand UP,
   * then mantle smoothly over the rounded top corner onto the card top!
   */
  const sideClimbUp = (target, preferredEdge, landRatioX, onDone) => {
    if (destroyed || paused || mode === 'drag') return false;
    let el = target ? (typeof target === 'string' ? document.querySelector(target) : target) : null;
    if (!el) {
      const candidates = getVisiblePerches().filter((c) => {
        const cr = c.getBoundingClientRect();
        return cr.height >= 42 && chooseSideClimbEdge(c) !== null;
      });
      if (!candidates.length) {
        send('say', 'No side wall to climb!', 1.4);
        return false;
      }
      el = candidates.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    }
    el = resolveHideHost(el);
    if (!el || !isRealContentElement(el)) return false;
    const edge = chooseSideClimbEdge(el, preferredEdge);
    if (!edge) {
      send('say', 'Too tight on the sides!', 1.4);
      return false;
    }

    const seq = ++hideSeq;
    stopMotion();
    if (hideState) clearHideClip();
    if (camouflaged) reveal('', true);

    const r0 = el.getBoundingClientRect();
    const grabKind = edge === 'left' ? 'sideUpRight' : 'sideUpLeft';
    const faceWallDir = edge === 'left' ? 1 : -1;
    const bodyPx0 = getBodyPx();
    const wallX0 =
      edge === 'left'
        ? r0.left - FRAME_W / 2 - Math.round(bodyPx0 * 0.39)
        : r0.right - FRAME_W / 2 + Math.round(bodyPx0 * 0.39);
    const startWallY0 = clamp(
      r0.bottom - FRAME_H + FOOT_OFFSET - 8,
      r0.top - FRAME_H + FOOT_OFFSET + Math.round(bodyPx0 * 0.45),
      window.innerHeight - FRAME_H + FOOT_OFFSET - 4,
    );
    const startX = curX;
    const startY = curY;
    const approachDist = Math.hypot(wallX0 - startX, startWallY0 - startY);
    const JUMP_DUR = reducedMotion ? 0.05 : clamp(approachDist / 320, 0.30, 0.72);
    const JUMP_ARC = clamp(18 + approachDist * 0.11, 18, 64);
    const LATCH_DUR = reducedMotion ? 0.04 : 0.22;
    const verticalSpan = Math.max(24, startWallY0 - (r0.top - FRAME_H + FOOT_OFFSET));
    const CLIMB_DUR = reducedMotion ? 0.05 : clamp(verticalSpan / 92, 0.68, 1.45);
    const MANTLE_DUR = reducedMotion ? 0.05 : 0.42;
    const finalRatio =
      typeof landRatioX === 'number'
        ? clamp(landRatioX, 0.14, 0.86)
        : edge === 'left'
          ? 0.18
          : 0.82;

    mode = 'hang';
    climbState = { el, ratioX: finalRatio, phase: 'hang', sideEdge: edge, dir: 'up' };
    currentPerch = el;
    perchRatioX = finalRatio;
    send('face', wallX0 >= startX ? 1 : -1);
    send('roamJump', { phase: 'rise', duration: 0.22, flip: false });
    if (Math.random() < 0.55) send('say', 'Climbing the side!', 1.5);

    const t0 = performance.now();
    let stage = 'approach';
    const step = (now) => {
      if (destroyed || paused || seq !== hideSeq || (mode !== 'hang' && mode !== 'climb')) return;
      const elapsed = Math.max(0, (now - t0) / 1000);
      const lr = el.getBoundingClientRect();
      const bodyPx = getBodyPx();
      const liveWallX =
        edge === 'left'
          ? lr.left - FRAME_W / 2 - Math.round(bodyPx * 0.39)
          : lr.right - FRAME_W / 2 + Math.round(bodyPx * 0.39);
      const liveTopY = lr.top - FRAME_H + FOOT_OFFSET;
      const liveStartY = clamp(
        lr.bottom - FRAME_H + FOOT_OFFSET - 8,
        liveTopY + Math.round(bodyPx * 0.45),
        window.innerHeight - FRAME_H + FOOT_OFFSET - 4,
      );
      const liveMantleX = lr.left + lr.width * finalRatio - FRAME_W / 2;

      if (elapsed < JUMP_DUR) {
        const u = Math.min(1, elapsed / JUMP_DUR);
        applyPos(
          startX + (liveWallX - startX) * u,
          startY + (liveStartY - startY) * u - Math.sin(u * Math.PI) * JUMP_ARC,
          true,
        );
        animRaf = requestAnimationFrame(step);
        return;
      }

      if (elapsed < JUMP_DUR + LATCH_DUR) {
        if (stage !== 'latch') {
          stage = 'latch';
          mode = 'climb';
          climbState = { el, ratioX: finalRatio, phase: 'hang', sideEdge: edge, dir: 'up' };
          send('roamJump', { phase: 'idle', duration: 0.1, flip: false });
          send('roamGrab', grabKind);
        }
        applyPos(liveWallX, liveStartY, true);
        animRaf = requestAnimationFrame(step);
        return;
      }

      if (elapsed < JUMP_DUR + LATCH_DUR + CLIMB_DUR) {
        if (stage !== 'climbUp') {
          stage = 'climbUp';
          climbState = { el, ratioX: finalRatio, phase: 'climb', sideEdge: edge, dir: 'up' };
          send('roamGrab', grabKind);
        }
        const ct = Math.min(1, (elapsed - JUMP_DUR - LATCH_DUR) / CLIMB_DUR);
        const surge = ct + Math.sin(ct * Math.PI * 6) * 0.018 * (1 - ct);
        const p = clamp(surge, 0, 1);
        if (climbState) climbState.progress = p;
        const y = liveStartY + (liveTopY + Math.round(bodyPx * 0.24) - liveStartY) * p;
        const leanIn = Math.sin(ct * Math.PI * 6) * 1.8 * faceWallDir;
        applyPos(liveWallX + leanIn, y, true);
        animRaf = requestAnimationFrame(step);
        return;
      }

      const mt = Math.min(1, (elapsed - JUMP_DUR - LATCH_DUR - CLIMB_DUR) / MANTLE_DUR);
      if (stage !== 'mantle') {
        stage = 'mantle';
        send('roamGrab', 'none');
        send('face', faceWallDir);
        send('roamJump', { phase: 'rise', duration: 0.18, flip: false });
      }
      const easeX = 1 - Math.pow(1 - mt, 2);
      const fromY = liveTopY + Math.round(bodyPx * 0.24);
      const arc = Math.sin(mt * Math.PI) * 18;
      applyPos(liveWallX + (liveMantleX - liveWallX) * easeX, fromY + (liveTopY - fromY) * mt - arc, true);
      if (mt < 1) {
        animRaf = requestAnimationFrame(step);
        return;
      }
      climbState = null;
      applyPos(liveMantleX, liveTopY, true);
      send('roamJump', { phase: 'land', duration: 0.18, flip: false });
      send('face', 0);
      mode = 'idle';
      syncEnvironmentLight(el, finalRatio);
      if (Math.random() < 0.55) send('say', 'Made it up!', 1.4);
      if (onDone) onDone();
    };
    animRaf = requestAnimationFrame(step);
    return true;
  };

  /**
   * Walk to the edge corner of a card, turn sideways facing INTO the vertical border,
   * climb carefully DOWN hand-over-hand, then step onto the lower card or ground!
   */
  const sideClimbDown = (fromTarget, toTarget, preferredEdge, onDone) => {
    if (destroyed || paused || mode === 'drag') return false;
    const rawFrom = fromTarget
      ? (typeof fromTarget === 'string' ? document.querySelector(fromTarget) : fromTarget)
      : currentPerch || getVisiblePerches().sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    if (!rawFrom) return false;
    const el = resolveHideHost(rawFrom);
    if (!el || !isRealContentElement(el)) return false;

    const toEl = toTarget
      ? (typeof toTarget === 'string' ? document.querySelector(toTarget) : toTarget)
      : null;
    const autoEdge =
      preferredEdge ||
      (toEl
        ? toEl.getBoundingClientRect().left + toEl.getBoundingClientRect().width * 0.5 <
          el.getBoundingClientRect().left + el.getBoundingClientRect().width * 0.5
          ? 'left'
          : 'right'
        : undefined);
    let edge = chooseSideClimbEdge(el, autoEdge);
    if (!edge) {
      send('say', 'No side room to step down!', 1.4);
      return false;
    }
    // Check downward vertical clearance along chosen edge; switch to opposite open edge if blocked beneath!
    const hasEdgeDownClear = (side) => {
      const rr = el.getBoundingClientRect();
      const tx = clamp(side === 'left' ? rr.left - Math.round(getBodyPx() * 0.39) : rr.right + Math.round(getBodyPx() * 0.39), 1, window.innerWidth - 1);
      const ty = clamp(rr.bottom + 14, 1, window.innerHeight - 1);
      const blockers = document.elementsFromPoint(tx, ty);
      return !blockers.some((b) => b !== iframe && b !== peekBubble && b !== el && b !== toEl && b.matches?.('.card, .photo-card, img, .carousel, .slide, .page-switcher, .controls, header, h1'));
    };
    const otherEdge = edge === 'left' ? 'right' : 'left';
    if (!hasEdgeDownClear(edge) && chooseSideClimbEdge(el, otherEdge) === otherEdge && hasEdgeDownClear(otherEdge)) {
      edge = otherEdge;
    }

    const seq = ++hideSeq;
    const beginDescend = () => {
      if (destroyed || paused || seq !== hideSeq || mode === 'drag') return;
      stopMotion();
      if (hideState) clearHideClip();
      if (camouflaged) reveal('', true);

      const grabKind = edge === 'left' ? 'sideDownRight' : 'sideDownLeft';
      const stepOffDir = edge === 'left' ? -1 : 1;
      const r0 = el.getBoundingClientRect();
      const bodyPx0 = getBodyPx();
      const wallX0 =
        edge === 'left'
          ? r0.left - FRAME_W / 2 - Math.round(bodyPx0 * 0.44)
          : r0.right - FRAME_W / 2 + Math.round(bodyPx0 * 0.44);
      const topWallY0 = r0.top - FRAME_H + FOOT_OFFSET + Math.round(bodyPx0 * 0.24);
      const floorY = window.innerHeight - FRAME_H + FOOT_OFFSET - 8;
      const destRect = toEl ? toEl.getBoundingClientRect() : null;
      const destTopY = destRect ? destRect.top - FRAME_H + FOOT_OFFSET : floorY;
      const bottomWallY0 = clamp(
        destRect ? Math.min(destTopY - 6, r0.bottom - FRAME_H + FOOT_OFFSET) : r0.bottom - FRAME_H + FOOT_OFFSET,
        topWallY0 + 26,
        floorY,
      );
      const startX = curX;
      const startY = curY;
      const PIVOT_DUR = reducedMotion ? 0.05 : 0.36;
      const DOWN_DUR = reducedMotion ? 0.05 : clamp((bottomWallY0 - topWallY0) / 88, 0.56, 1.38);
      const STEPOFF_DUR = reducedMotion ? 0.05 : 0.34;
      const t0 = performance.now();
      let stage = 'pivot';

      mode = 'climb';
      climbState = { el, ratioX: edge === 'left' ? 0.1 : 0.9, phase: 'climb', sideEdge: edge, dir: 'down' };
      send('roamGrab', grabKind);
      if (Math.random() < 0.55) send('say', 'Stepping down!', 1.5);

      const step = (now) => {
        if (destroyed || paused || seq !== hideSeq || mode !== 'climb') return;
        const elapsed = Math.max(0, (now - t0) / 1000);
        const lr = el.getBoundingClientRect();
        const bodyPx = getBodyPx();
        const liveWallX =
          edge === 'left'
            ? lr.left - FRAME_W / 2 - Math.round(bodyPx * 0.44)
            : lr.right - FRAME_W / 2 + Math.round(bodyPx * 0.44);
        const liveTopWallY = lr.top - FRAME_H + FOOT_OFFSET + Math.round(bodyPx * 0.24);
        const liveFloorY = window.innerHeight - FRAME_H + FOOT_OFFSET - 8;
        const liveDestR = toEl ? toEl.getBoundingClientRect() : null;
        const liveLandY = liveDestR ? liveDestR.top - FRAME_H + FOOT_OFFSET : liveFloorY;
        const liveBottomWallY = clamp(
          liveDestR ? Math.min(liveLandY - 6, lr.bottom - FRAME_H + FOOT_OFFSET) : lr.bottom - FRAME_H + FOOT_OFFSET,
          liveTopWallY + 26,
          liveFloorY,
        );

        if (elapsed < PIVOT_DUR) {
          const u = Math.min(1, elapsed / PIVOT_DUR);
          const easeX = 1 - Math.pow(1 - u, 2.2);
          applyPos(
            startX + (liveWallX - startX) * easeX,
            startY + (liveTopWallY - startY) * (u * u) - Math.sin(u * Math.PI) * 12,
            true,
          );
          animRaf = requestAnimationFrame(step);
          return;
        }

        if (elapsed < PIVOT_DUR + DOWN_DUR) {
          if (stage !== 'climbDown') stage = 'climbDown';
          const ct = Math.min(1, (elapsed - PIVOT_DUR) / DOWN_DUR);
          const ease = ct + Math.sin(ct * Math.PI * 5) * 0.015 * (1 - ct);
          const p = clamp(ease, 0, 1);
          if (climbState) climbState.progress = p;
          const shimmy = Math.sin(ct * Math.PI * 5) * 1.6 * stepOffDir;
          applyPos(liveWallX + shimmy, liveTopWallY + (liveBottomWallY - liveTopWallY) * p, true);
          animRaf = requestAnimationFrame(step);
          return;
        }

        const st = Math.min(1, (elapsed - PIVOT_DUR - DOWN_DUR) / STEPOFF_DUR);
        const liveLandX = liveDestR
          ? clamp(
              edge === 'left' ? liveDestR.right - FRAME_W / 2 - bodyPx * 0.4 : liveDestR.left - FRAME_W / 2 + bodyPx * 0.4,
              liveDestR.left + 20 - FRAME_W / 2,
              liveDestR.right - 20 - FRAME_W / 2,
            )
          : clamp(
              liveWallX + stepOffDir * Math.round(bodyPx * 0.36),
              -((FRAME_W - SIZE) / 2) + 6,
              window.innerWidth - FRAME_W + ((FRAME_W - SIZE) / 2) - 6,
            );
        if (stage !== 'stepOff') {
          stage = 'stepOff';
          climbState = null;
          send('roamGrab', 'none');
          send('face', stepOffDir);
          send('roamJump', { phase: 'fall', duration: 0.22, flip: false });
        }
        applyPos(
          liveWallX + (liveLandX - liveWallX) * st,
          liveBottomWallY + (liveLandY - liveBottomWallY) * (st * st) - Math.sin(st * Math.PI) * 12,
          true,
        );
        if (st < 1) {
          animRaf = requestAnimationFrame(step);
          return;
        }
        applyPos(liveLandX, liveLandY, true);
        send('roamJump', { phase: 'land', duration: 0.18, flip: false });
        send('face', 0);
        currentPerch = toEl || null;
        if (toEl && liveDestR) {
          perchRatioX = clamp((liveLandX + FRAME_W / 2 - liveDestR.left) / Math.max(1, liveDestR.width), 0.14, 0.86);
          syncEnvironmentLight(toEl, perchRatioX);
        }
        mode = 'idle';
        if (onDone) onDone();
      };
      animRaf = requestAnimationFrame(step);
    };

    const rNow = el.getBoundingClientRect();
    const myFeetY = curY + FRAME_H - FOOT_OFFSET;
    const myCx = curX + FRAME_W / 2;
    const cornerRatio = edge === 'left' ? 0.10 : 0.90;
    const cornerX = rNow.left + rNow.width * cornerRatio - FRAME_W / 2;
    if (
      !reducedMotion &&
      Math.abs(myFeetY - rNow.top) < 28 &&
      myCx >= rNow.left - 18 &&
      myCx <= rNow.right + 18 &&
      Math.abs(cornerX - curX) > 26
    ) {
      walkAlongSurface(el, cornerRatio, WALK_EDGE_SPEED, beginDescend);
    } else {
      beginDescend();
    }
    return true;
  };

  /**
   * Physically grounded climb: if target is far away (> 200px), walks/hops card-by-card
   * closer FIRST (zero cross-screen teleporting!), then executes a distance-scaled arc grab,
   * hangs dangling & swinging, climbs hand-over-hand, and turns back around to smile!
   */
  const grabAndClimb = (target, nextTarget, ratioX = 0.5, _hopsLeft = 3, _seqOverride = null) => {
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el || !isRealContentElement(el) || destroyed || paused || mode === 'drag') return;
    const seq = _seqOverride !== null ? _seqOverride : ++hideSeq;
    const r = el.getBoundingClientRect();
    const grabX = clamp(r.left + r.width * ratioX - FRAME_W / 2, -((FRAME_W - SIZE) / 2) + 4, window.innerWidth - FRAME_W + ((FRAME_W - SIZE) / 2) - 4);
    // Align overhead grabbing hands cleanly right onto the ledge top border (r.top) so Mossy visibly grips the edge!
    const hangY = clamp(r.top - getGripScreenY(1.24), -FRAME_H * 0.3, window.innerHeight - FRAME_H + FOOT_OFFSET - 4);
    const topY = r.top - FRAME_H + FOOT_OFFSET;
    const startX = curX;
    const startY = curY;
    const jumpDist = Math.hypot(grabX - startX, hangY - startY);

    // If the target text/card is far away, walk/hop closer card-by-card FIRST — NEVER teleport straight there!
    if (_hopsLeft > 0 && jumpDist > 210) {
      const parentCard = el.closest('.card, .photo-card, .carousel, .slide.active, header');
      if (parentCard && parentCard !== currentPerch && !parentCard.contains(currentPerch)) {
        const queue = planRoute(currentPerch, parentCard);
        const hopTarget = queue.length > 1 ? queue[0] : parentCard;
        const hopDist = Math.hypot(
          hopTarget.getBoundingClientRect().left + hopTarget.getBoundingClientRect().width * 0.5 - (curX + FRAME_W / 2),
          hopTarget.getBoundingClientRect().top - (curY + FRAME_H - FOOT_OFFSET),
        );
        const hr = hopTarget.getBoundingClientRect();
        if (hopTarget !== el && hopDist < jumpDist + 40) {
          // 1. Walk to the departure edge of the current card facing the next card
          const myCxNow = curX + FRAME_W / 2;
          if (currentPerch && currentPerch !== hopTarget) {
            const cr = currentPerch.getBoundingClientRect();
            const fromEdge = hr.left + hr.width * 0.5 >= myCxNow ? 0.88 : 0.12;
            const distFromEdge = Math.abs(cr.left + cr.width * fromEdge - FRAME_W / 2 - curX);
            if (Math.abs(cr.top - (curY + FRAME_H - FOOT_OFFSET)) < 32 && distFromEdge > 36) {
              walkAlongSurface(currentPerch, fromEdge, WALK_EDGE_SPEED, () => {
                if (!destroyed && !paused && seq === hideSeq && mode === 'idle') grabAndClimb(el, nextTarget, ratioX, _hopsLeft, seq);
              });
              return;
            }
          }
          // 2. Short ballistic bunny-hop straight onto the CLOSEST edge of the next card!
          stopMotion();
          if (hideState) clearHideClip();
          if (camouflaged) reveal('', true);
          const nearRatio = hr.left + hr.width * 0.5 < myCxNow ? 0.84 : 0.16;
          launchJumpTo(hopTarget, nearRatio, undefined, '', () => {
            if (destroyed || paused || seq !== hideSeq || mode !== 'idle') return;
            scheduleTemp(() => {
              if (!destroyed && !paused && seq === hideSeq && mode === 'idle') grabAndClimb(el, nextTarget, ratioX, _hopsLeft - 1, seq);
            }, 160);
          });
          return;
        }
      }
      // Same row / floor: walk horizontally toward the target before hopping up to grab!
      if (currentPerch && Math.abs(grabX - startX) > 150) {
        const cr = currentPerch.getBoundingClientRect();
        const edgeRatio = grabX >= startX ? 0.88 : 0.12;
        if (Math.abs(cr.left + cr.width * edgeRatio - FRAME_W / 2 - startX) > 28) {
          walkAlongSurface(currentPerch, edgeRatio, WALK_EDGE_SPEED, () => {
            if (!destroyed && !paused && seq === hideSeq && mode === 'idle') grabAndClimb(el, nextTarget, ratioX, _hopsLeft - 1, seq);
          });
          return;
        }
      }
    }

    stopMotion();
    if (hideState) clearHideClip();
    if (camouflaged) reveal('', true);

    if (reducedMotion) {
      applyPos(grabX, topY, true);
      currentPerch = el;
      perchRatioX = ratioX;
      mode = 'idle';
      syncEnvironmentLight(el, ratioX);
      if (nextTarget) {
        scheduleTemp(() => {
          if (!destroyed && !paused && seq === hideSeq && mode === 'idle') goTo(nextTarget, 'wave');
        }, 120);
      }
      return;
    }

    mode = 'hang';
    climbState = { el, ratioX, phase: 'hang' };
    currentPerch = el;
    perchRatioX = ratioX;
    send('face', grabX >= startX ? 1 : -1);
    send('roamJump', { phase: 'rise', duration: 0.3, flip: false });
    if (Math.random() < 0.35) send('say', 'Up I go!', 1.3);

    const t0 = performance.now();
    // Distance-scaled ballistic jump duration & arc (ZERO fixed 0.30s teleport!)
    const JUMP_DUR = clamp(jumpDist / 310, 0.34, 0.86);
    const JUMP_ARC = clamp(24 + jumpDist * 0.14, 24, 92);
    const HANG_DUR = 0.62;
    const CLIMB_DUR = Math.max(0.72, Math.abs(hangY - topY) / 70);
    const TURN_FACE_DUR = 0.68;
    let stage = 'jumpToEdge';
    let madeItSaid = false;
    let scheduled = false;

    const scheduleStep = () => {
      if (scheduled || destroyed || paused || seq !== hideSeq || (mode !== 'hang' && mode !== 'climb')) return;
      scheduled = true;
      animRaf = requestAnimationFrame(() => {
        scheduled = false;
        if (animTimer) { clearTimeout(animTimer); animTimer = 0; }
        step();
      });
      // Safety fallback if rAF is temporarily starved/throttled during WebGL frame work
      animTimer = window.setTimeout(() => {
        if (!scheduled) return;
        scheduled = false;
        if (animRaf) { cancelAnimationFrame(animRaf); animRaf = 0; }
        step();
      }, 90);
    };

    const step = () => {
      if (destroyed || paused || seq !== hideSeq || (mode !== 'hang' && mode !== 'climb')) return;
      const elapsed = Math.max(0, (performance.now() - t0) / 1000);
      const liveR = el.getBoundingClientRect();
      const liveGrabX = clamp(liveR.left + liveR.width * ratioX - FRAME_W / 2, -((FRAME_W - SIZE) / 2) + 4, window.innerWidth - FRAME_W + ((FRAME_W - SIZE) / 2) - 4);
      const liveHangY = clamp(liveR.top - getGripScreenY(1.24), -FRAME_H * 0.3, window.innerHeight - FRAME_H + FOOT_OFFSET - 4);
      const liveTopY = liveR.top - FRAME_H + FOOT_OFFSET;

      if (elapsed < JUMP_DUR) {
        const u = elapsed / JUMP_DUR;
        const arc = Math.sin(u * Math.PI) * JUMP_ARC;
        applyPos(startX + (liveGrabX - startX) * u, startY + (liveHangY - startY) * u - arc, true);
        scheduleStep();
        return;
      }

      if (elapsed < JUMP_DUR + HANG_DUR) {
        if (stage !== 'hang') {
          stage = 'hang';
          climbState = { el, ratioX, phase: 'hang' };
          send('roamJump', { phase: 'idle', duration: 0.1, flip: false });
          // Keep Mossy facing forward/slightly tilted on approach? No — turn back cleanly with raised arms reaching UP past head onto r.top!
          send('roamGrab', 'hang');
          send('face', 'back');
        }
        const ht = (elapsed - JUMP_DUR) / HANG_DUR;
        const swayX = Math.sin(ht * Math.PI * 2.5) * 3.5 * (1 - ht * 0.3);
        applyPos(liveGrabX + swayX, liveHangY + Math.abs(Math.sin(ht * Math.PI * 2.5)) * 1.5, true);
        scheduleStep();
        return;
      }

      const ct = Math.min(1, (elapsed - JUMP_DUR - HANG_DUR) / CLIMB_DUR);
      if (ct < 1) {
        if (stage !== 'climb') {
          stage = 'climb';
          mode = 'climb';
          climbState = { el, ratioX, phase: 'climb' };
          send('roamGrab', 'climb');
          send('face', 'back');
          if (Math.random() < 0.35) send('say', 'Hup... hup!', 1.1);
        }
        const ease = cruiseEase(ct, Math.abs(liveHangY - liveTopY));
        const wiggle = Math.sin(ct * Math.PI * 5) * 2.5 * (1 - ct * 0.4);
        applyPos(liveGrabX + wiggle, liveHangY + (liveTopY - liveHangY) * ease, true);
        scheduleStep();
        return;
      }

    // Reached top ledge: turn BACK AROUND to show smiling face before declaring victory!
      if (stage !== 'turnBack') {
        stage = 'turnBack';
        climbState = null;
        applyPos(liveGrabX, liveTopY, true);
        send('roamGrab', 'none');
        send('face', 0);
        send('roamJump', { phase: 'land', duration: 0.24, flip: false });
        syncEnvironmentLight(el, ratioX);
      }

      const turnElapsed = elapsed - (JUMP_DUR + HANG_DUR + CLIMB_DUR);
      if (!madeItSaid && turnElapsed >= 0.28) {
        madeItSaid = true;
        if (Math.random() < 0.45) send('say', 'Made it!', 1.4);
      }

      if (turnElapsed < TURN_FACE_DUR) {
        scheduleStep();
      } else {
        mode = 'idle';
        if (nextTarget) {
          scheduleTemp(() => {
            if (!destroyed && !paused && seq === hideSeq && mode === 'idle') goTo(nextTarget, 'wave');
          }, 360);
        }
      }
    };
    scheduleStep();
  };

  // Smooth linear cruise speed with brief soft accel/decel ramps (zero mid-walk speed spike!)
  const cruiseEase = (t, totalDist) => {
    const r = Math.min(0.20, 14 / Math.max(28, totalDist));
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const v = 1 / (1 - r);
    if (t < r) return 0.5 * v * (t * t) / r;
    if (t > 1 - r) {
      const u = 1 - t;
      return 1 - 0.5 * v * (u * u) / r;
    }
    return 0.5 * v * r + v * (t - r);
  };

  // --- Grounded Horizontal Walk Physics (Natural Speed, Zero Skating, Zero Flying!) ---
  const walkAlongSurface = (el, targetRatioX, speedPxPerSec = WALK_SPEED, onDone) => {
    if (!el || destroyed || paused || mode === 'drag') return;
    const dest = getPerchCoords(el, targetRatioX);
    // Refuse instant vertical air-teleports onto a different elevation — hop/climb cleanly via goTo!
    if (currentPerch !== el && Math.abs(dest.y - curY) > 28) {
      goTo(el);
      return;
    }
    const mySeq = hideSeq;
    stopMotion();
    if (mode === 'hide' || hideState) clearHideClip();
    if (camouflaged) reveal('', true);
    mode = 'walk';
    currentPerch = el;
    const startX = curX;
    const dx = dest.x - startX;
    if (reducedMotion || Math.abs(dx) < 8) {
      perchRatioX = targetRatioX;
      applyPos(dest.x, dest.y);
      mode = 'idle';
      syncEnvironmentLight(el, targetRatioX);
      if (onDone && !paused && mySeq === hideSeq) onDone();
      return;
    }

    const dir = dx >= 0 ? 1 : -1;
    const dist = Math.abs(dx);
    const duration = Math.max(0.45, dist / speedPxPerSec);
    const t0 = performance.now();
    send('face', dir);
    send('roamWalk', true);

    const step = (now) => {
      if (destroyed || paused || mySeq !== hideSeq || mode !== 'walk') return;
      const t = Math.min(1, (now - t0) / 1000 / duration);
      const ease = cruiseEase(t, dist);
      const liveDest = getPerchCoords(el, targetRatioX);
      const x = startX + (liveDest.x - startX) * ease;
      const rNow = el.getBoundingClientRect();
      perchRatioX = clamp((x + FRAME_W / 2 - rNow.left) / Math.max(1, rNow.width), 0.12, 0.88);
      applyPos(x, liveDest.y);
      syncEnvironmentLight(el, perchRatioX);
      if (t < 1) {
        animRaf = requestAnimationFrame(step);
      } else {
        send('roamWalk', false);
        send('face', 0);
        mode = 'idle';
        if (onDone && !paused && mySeq === hideSeq) onDone();
      }
    };
    animRaf = requestAnimationFrame(step);
  };

  // --- Ballistic Gravity Jump Across Ledges (Short crisp bunny-hops for close cards!) ---
  const launchJumpTo = (el, targetRatioX, landingAction, sayLine, onDone) => {
    if (!el || destroyed || paused || mode === 'drag') return;
    const mySeq = hideSeq;
    stopMotion();
    if (mode === 'hide' || hideState) clearHideClip();
    if (camouflaged) reveal('', true);
    mode = 'jump';
    currentPerch = el;
    perchRatioX = targetRatioX;
    const dest = getPerchCoords(el, targetRatioX);
    const startX = curX;
    const startY = curY;
    const dx = dest.x - startX;
    const dy = dest.y - startY;
    const gap = Math.hypot(dx, dy);
    const dir = dx >= 0 ? 1 : -1;
    const isShortHop = gap < 155 && Math.abs(dy) < 65 && landingAction !== 'backflip';
    const isFlip =
      landingAction === 'backflip' ||
      (!isShortHop && Math.abs(dy) > 120 && gap > 180 && Math.random() < 0.28);

    const GRAVITY = isShortHop ? 2900 : gap < 290 ? 2550 : 2400;
    const arcHeight = isShortHop
      ? clamp(20 + gap * 0.14, 18, 42)
      : gap < 290
        ? clamp(38 + (gap - 140) * 0.24, 38, 78)
        : Math.min(155, Math.max(76, gap * 0.20 + (dy < 0 ? 52 : 28)));
    const apexY = Math.min(startY, dest.y) - arcHeight;
    const hUp = Math.max(16, startY - apexY);
    const hDown = Math.max(16, dest.y - apexY);
    const vy0 = -Math.sqrt(2 * GRAVITY * hUp);
    const tUp = Math.sqrt((2 * hUp) / GRAVITY);
    const tDown = Math.sqrt((2 * hDown) / GRAVITY);
    const flightSec = tUp + tDown;
    const ANTICIPATION_SEC = isFlip ? 0.22 : isShortHop ? 0.11 : 0.16;
    const LAND_SETTLE_SEC = isShortHop ? 0.16 : 0.22;

    const t0 = performance.now();
    let stage = 'anticipation';
    send('face', dir);
    send('roamJump', { phase: 'anticipation', duration: ANTICIPATION_SEC, flip: isFlip });

    const step = (now) => {
      if (destroyed || paused || mySeq !== hideSeq || mode !== 'jump') return;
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
        applyPos(x, y, true);

        let nextStage = 'apex';
        let stageDur = 0.12;
        if (ft < tUp - 0.06) {
          nextStage = 'rise';
          stageDur = Math.max(0.08, tUp - 0.06);
        } else if (ft > tUp + 0.06) {
          nextStage = 'fall';
          stageDur = Math.max(0.08, tDown - 0.06);
        }
        if (nextStage !== stage) {
          stage = nextStage;
          send('roamJump', { phase: nextStage, duration: stageDur, flip: isFlip });
        }
        animRaf = requestAnimationFrame(step);
        return;
      }
      if (stage !== 'land') {
        stage = 'land';
        const liveDest = getPerchCoords(el, targetRatioX);
        applyPos(liveDest.x, liveDest.y);
        send('roamJump', { phase: 'land', duration: isShortHop ? 0.18 : 0.26, flip: false });
        send('face', 0);
        syncEnvironmentLight(el, targetRatioX);
        const customSay = sayLine || el.getAttribute('data-mossy-say');
        if (customSay && (sayLine || Math.random() < 0.28)) send('say', customSay, 1.5);
        else if (!isShortHop && Math.random() < 0.22) send('say', pickContextualRoamLine(el), 1.5);
      }
      if (ft < flightSec + LAND_SETTLE_SEC) {
        animRaf = requestAnimationFrame(step);
      } else {
        mode = 'idle';
        if (onDone) {
          if (!paused && mySeq === hideSeq) onDone();
        } else if (chameleonEnabled && !landingAction && Math.random() < 0.52) {
          maybeChameleonHide(el);
        } else if (landingAction && !(isFlip && landingAction === 'backflip')) {
          send(pickLandingAction(landingAction));
        }
      }
    };
    animRaf = requestAnimationFrame(step);
  };

  /** Card-by-card / text-by-text smart locomotion (ZERO direct long-distance flying!). */
  const goTo = (target, landingAction, sayLine, _routeQueue = null) => {
    if (destroyed || paused || mode === 'drag') return;
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) return;
    const seq = hideSeq;

    const queue = _routeQueue ?? planRoute(currentPerch, el);
    const nextEl = queue[0] || el;
    const remaining = queue.slice(1);
    const isFinal = remaining.length === 0;
    const stepAction = isFinal ? landingAction : undefined;
    const stepSay = isFinal ? sayLine : undefined;

    const finishOrNext = () => {
      if (!isFinal && !destroyed && !paused && seq === hideSeq && mode === 'idle') {
        scheduleTemp(() => {
          if (!destroyed && !paused && seq === hideSeq && mode === 'idle') goTo(el, landingAction, sayLine, remaining);
        }, 180);
      }
    };

    // Prefer the closest edge of adjacent cards/texts for short natural hops!
    const nextRect = nextEl.getBoundingClientRect();
    const myCx = curX + FRAME_W / 2;
    const isNeighbor = nextEl !== currentPerch && Math.abs(nextRect.left + nextRect.width * 0.5 - myCx) < 420;
    const goingRightNext = nextRect.left + nextRect.width * 0.5 > myCx;
    const targetRatioX =
      nextEl === currentPerch
        ? nextEl.tagName === 'H1' || nextEl.tagName === 'H2'
          ? 0.5 + (Math.random() - 0.5) * 0.44
          : 0.24 + Math.random() * 0.52
        : isNeighbor
          ? goingRightNext
            ? 0.16 + Math.random() * 0.12
            : 0.72 + Math.random() * 0.12
          : 0.28 + Math.random() * 0.44;
    const dest = getPerchCoords(nextEl, targetRatioX);
    const dy = dest.y - curY;
    const sameSurface =
      nextEl === currentPerch ||
      (Math.abs(dy) <= 18 && Math.abs(dest.x - curX) <= 150);

    if (reducedMotion || (sameSurface && stepAction !== 'backflip')) {
      walkAlongSurface(nextEl, targetRatioX, WALK_SPEED, () => {
        if (stepAction) send(pickLandingAction(stepAction));
        if (stepSay) send('say', stepSay);
        else if (isFinal && nextEl.getAttribute('data-mossy-say')) send('say', nextEl.getAttribute('data-mossy-say'));
        else if (isFinal) maybeChameleonHide(nextEl);
        finishOrNext();
      });
      return;
    }

    // Tall upward climb onto a nearby higher card or text line -> alternate real SIDEWAYS wall climb and front ledge climb!
    if (dy < -75 && Math.abs(dest.x - curX) <= 260 && stepAction !== 'backflip') {
      const hostNext = resolveHideHost(nextEl);
      if (hostNext && chooseSideClimbEdge(hostNext) && Math.random() < 0.55) {
        sideClimbUp(hostNext, undefined, targetRatioX, finishOrNext);
        return;
      }
      if (dy < -95 && Math.abs(dest.x - curX) <= 210) {
        grabAndClimb(nextEl, isFinal ? null : el, targetRatioX);
        return;
      }
    }

    // Stepping DOWN off the current card onto a lower ledge -> walk to edge, turn sideways, climb DOWN!
    if (currentPerch && currentPerch !== nextEl && dy > 70 && stepAction !== 'backflip') {
      const rCurDown = currentPerch.getBoundingClientRect();
      const myFeetDown = curY + FRAME_H - FOOT_OFFSET;
      const prefEdge = dest.cx < curX + FRAME_W / 2 ? 'left' : 'right';
      if (Math.abs(rCurDown.top - myFeetDown) < 28 && chooseSideClimbEdge(currentPerch, prefEdge) && Math.random() < 0.5) {
        sideClimbDown(currentPerch, nextEl, prefEdge, finishOrNext);
        return;
      }
    }

    // Different ledge: walk to the nearest edge facing nextEl, THEN short/medium hop (chained cleanly via onDone!)
    const hopNext = () => {
      if (isFinal) {
        launchJumpTo(nextEl, targetRatioX, stepAction, stepSay);
      } else {
        launchJumpTo(nextEl, targetRatioX, undefined, undefined, finishOrNext);
      }
    };

    if (currentPerch && currentPerch !== nextEl) {
      const rCur = currentPerch.getBoundingClientRect();
      const goingRight = dest.cx > curX + FRAME_W / 2;
      const edgeRatio = goingRight ? 0.86 : 0.14;
      const edgeX = rCur.left + rCur.width * edgeRatio - FRAME_W / 2;
      if (Math.abs(edgeX - curX) > 26 && Math.abs(rCur.top - (curY + FRAME_H - FOOT_OFFSET)) < 24) {
        walkAlongSurface(currentPerch, edgeRatio, WALK_EDGE_SPEED, hopNext);
        return;
      }
    }
    hopNext();
  };

  // --- Free 2D Viewport Drag + Throw Gravity Drop onto Nearest Ledge Underneath! ---
  const startGravityDrop = (vx = 0, vy = 0) => {
    stopMotion();
    mode = 'fall';
    let x = curX;
    let y = curY;
    let curVx = clamp(vx, -420, 420);
    let curVy = clamp(vy, -360, 460);
    const GRAVITY = 2100;
    const floorY = window.innerHeight - FRAME_H + FOOT_OFFSET - 8;
    const padX = (FRAME_W - SIZE) / 2;
    let prevFeetY = y + FRAME_H - FOOT_OFFSET;
    let lastNow = performance.now();
    let fallFaceSent = false;
    send('roamJump', { phase: curVy < 0 ? 'rise' : 'fall', duration: 0.35, flip: false });

    const step = () => {
      if (destroyed || mode !== 'fall') return;
      const now = performance.now();
      const dt = Math.min(0.035, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;
      curVy += GRAVITY * dt;
      curVx *= Math.pow(0.28, dt);
      x += curVx * dt;
      y += curVy * dt;

      if (!fallFaceSent && curVy > 260) {
        fallFaceSent = true;
        send('roamFall', 'fall');
        if (Math.random() < 0.65) send('say', 'Whoa!!', 1.1);
      }

      if (x < -padX + 4) {
        x = -padX + 4;
        curVx = Math.abs(curVx) * 0.45;
      } else if (x > window.innerWidth - FRAME_W + padX - 4) {
        x = window.innerWidth - FRAME_W + padX - 4;
        curVx = -Math.abs(curVx) * 0.45;
      }

      const centerX = x + FRAME_W / 2;
      const feetY = y + FRAME_H - FOOT_OFFSET;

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
        applyPos(x, r.top - FRAME_H + FOOT_OFFSET);
        mode = 'idle';
        send('roamJump', { phase: 'land', duration: 0.28, flip: false });
        send('roamFall', curVy > 340 ? 'afterFall' : 'none');
        send('face', 0);
        syncEnvironmentLight(landedEl, perchRatioX);
        if (curVy > 380) send('say', 'Oof! Safe!', 1.4);
        scheduleTemp(() => {
          if (!destroyed && !paused && mode === 'idle' && landedEl.isConnected) maybeChameleonHide(landedEl);
        }, 1800);
        return;
      }

      if (y >= floorY) {
        currentPerch = null;
        applyPos(x, floorY);
        mode = 'idle';
        send('roamJump', { phase: 'land', duration: 0.28, flip: false });
        send('roamFall', curVy > 340 ? 'afterFall' : 'none');
        send('face', 0);
        syncEnvironmentLight(document.body, clamp(centerX / Math.max(1, window.innerWidth), 0, 1));
        if (curVy > 380) send('say', 'Oof! Bumpy!', 1.4);
        return;
      }

      prevFeetY = feetY;
      applyPos(x, y, true);
      animRaf = requestAnimationFrame(step);
    };
    animRaf = requestAnimationFrame(step);
  };

  const extendUserPlay = (ms = 4500) => {
    if (Date.now() < troubledUntil) return;
    userPlayUntil = Math.max(userPlayUntil, Date.now() + ms);
    scheduleNext();
  };

  // Worried escape: NEVER jump straight into a peek! First show fear expression, jump onto a card/nearest ledge visibly, THEN hide/peek!
  const escapeWhenTroubled = (reason = 'poke') => {
    userPlayUntil = 0;
    troubledUntil = Date.now() + 9200;
    clearTimeout(autoTimer);
    stopMotion();
    if (hideState) clearHideClip();
    send('roamFall', 'fear');
    const perches = getVisiblePerches();
    if (!perches.length) {
      send('say', reason === 'shake' ? 'Too dizzy! Stop!' : 'Hmph! Scared!', 1.8);
      scheduleNext();
      return;
    }
    const myCx = curX + FRAME_W / 2;
    const myCy = curY + FRAME_H - FOOT_OFFSET;
    const others = perches.filter((el) => el !== currentPerch).sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return Math.hypot(ra.left + ra.width * 0.5 - myCx, ra.top - myCy) - Math.hypot(rb.left + rb.width * 0.5 - myCx, rb.top - myCy);
    });
    const firstLanding = others[0] || perches[0];
    const line = reason === 'shake' ? 'Whoa! Scary shake!' : 'Eek! Running away!';
    send('say', line, 1.5);
    const hideAfterPause = (el) => {
      scheduleTemp(() => {
        if (destroyed || paused || mode !== 'idle' || Date.now() < userPlayUntil || !el.isConnected) return;
        const hostEl = resolveHideHost(el);
        const side = choosePeekSide(hostEl);
        if (side) {
          hideBehind(hostEl, side, side === 'top' ? 0.5 : 0.46, chameleonEnabled);
        }
      }, 720);
    };
    if (firstLanding && firstLanding !== currentPerch) {
      // Step 1: jump visibly onto the nearest card/ledge with fear expression
      launchJumpTo(firstLanding, 0.5, undefined, '', () => {
        send('roamFall', 'fear');
        // Step 2: optional second short hop to a second card before finally sneaking behind to hide!
        const second = others[1];
        if (second && Math.random() < 0.45) {
          scheduleTemp(() => {
            if (destroyed || paused || mode !== 'idle' || Date.now() < userPlayUntil || !second.isConnected) return;
            launchJumpTo(second, 0.5, undefined, '', () => hideAfterPause(second));
          }, 420);
        } else {
          hideAfterPause(firstLanding);
        }
      });
    } else if (firstLanding) {
      hideAfterPause(firstLanding);
    }
    scheduleNext();
  };

  const finishDrag = () => {
    if (mode !== 'drag') return;
    mode = 'idle';
    iframe.style.cursor = 'grab';
    const now = performance.now();
    const totalMoved = Math.hypot(curX - dragOriginX, curY - dragOriginY);
    const stale = now - dragLastT > 90;
    const tinyClick = totalMoved < 36 || now - dragStartT < 160;
    // If dropped beside a card's LEFT/RIGHT edge -> peek; if dropped right underneath a real card's bottom edge -> hang & swing!
    const dropCx = curX + FRAME_W / 2;
    const dropCy = curY + FRAME_H - FOOT_OFFSET - SIZE * 0.28;
    const dropTopY = curY + getGripScreenY(1.27);
    const edgeSnap = findNearbyCardSide(dropCx, dropCy);
    const bottomSnap = !edgeSnap ? findNearbyCardBottom(dropCx, dropTopY) : null;
    setIframeInteractive(false);
    if (edgeSnap && !tinyClick) {
      hideBehind(edgeSnap.el, edgeSnap.side, edgeSnap.ratio, chameleonEnabled, true, true);
    } else if (bottomSnap && !tinyClick) {
      hangBottomAndSwing(bottomSnap.el, bottomSnap.ratioX, true);
    } else if (tinyClick || stale) {
      startGravityDrop(0, 0);
    } else {
      startGravityDrop(dragVx, dragVy);
    }
  };

  // Pass-through transparent box: keep iframe pointer-events:none everywhere EXCEPT Mossy's real unclipped 3D body silhouette!
  let iframeInteractive = false;
  const setIframeInteractive = (on) => {
    const next = Boolean(on || mode === 'drag');
    if (next === iframeInteractive) return;
    iframeInteractive = next;
    iframe.style.pointerEvents = next ? 'auto' : 'none';
  };

  const isPointOnMossyBody = (cx, cy) => {
    // Respect exact card-rect cutout while hiding or unhiding so clicks on cards pass straight through,
    // while clicks on ANY unhidden visible part of Mossy hit Mossy!
    if (hideState && (mode === 'hide' || mode === 'unhide') && hideState.el instanceof Element && hideState.el.isConnected) {
      const hr = hideState.el.getBoundingClientRect();
      if (cx >= hr.left && cx <= hr.right && cy >= hr.top && cy <= hr.bottom) {
        return false;
      }
    }
    if (swingHostEl && mode === 'swing' && swingHostEl instanceof Element && swingHostEl.isConnected) {
      const sr = swingHostEl.getBoundingClientRect();
      if (cx >= sr.left && cx <= sr.right && cy >= sr.top && cy <= sr.bottom) {
        return false;
      }
    }
    const bodyPx = getBodyPx();
    let petCx = curX + FRAME_W / 2;
    if (climbState && climbState.sideEdge) {
      petCx += (climbState.sideEdge === 'left' ? 1 : -1) * bodyPx * 0.08;
    }
    const petFootY = curY + FRAME_H - FOOT_OFFSET;
    let testX = cx;
    let testY = cy;
    // Rotate hit-test point into Mossy's tilted frame during bottom-edge pendulum swing!
    if (mode === 'swing' && swingHostEl instanceof Element && Math.abs(currentSwingAngle) > 0.01) {
      const sr = swingHostEl.getBoundingClientRect();
      const pivX = petCx;
      const pivY = sr.bottom;
      const dx = cx - pivX;
      const dy = cy - pivY;
      const c = Math.cos(currentSwingAngle);
      const s = Math.sin(currentSwingAngle);
      testX = pivX + dx * c - dy * s;
      testY = pivY + dx * s + dy * c;
    }
    const rx = bodyPx * 0.62;
    const hatExtra = getHatLift() > 0 ? bodyPx * 0.34 : bodyPx * 0.08;
    const topY = petFootY - bodyPx - hatExtra;
    const botY = petFootY + 8;
    if (testY < topY || testY > botY) return false;
    const midY = (topY + botY) * 0.5;
    const ry = Math.max(12, (botY - topY) * 0.5);
    const nx = (testX - petCx) / Math.max(12, rx);
    const ny = (testY - midY) / ry;
    return nx * nx + ny * ny <= 1.08;
  };

  const onHostPointerMove = (e) => {
    if (destroyed) return;
    if (mode === 'drag') {
      setIframeInteractive(true);
      return;
    }
    setIframeInteractive(isPointOnMossyBody(e.clientX, e.clientY));
  };

  window.addEventListener('pointermove', onHostPointerMove, { passive: true });
  window.addEventListener('pointerup', finishDrag);
  window.addEventListener('mouseup', finishDrag);
  window.addEventListener('blur', finishDrag);

  window.addEventListener('message', (e) => {
    if (e.source !== iframe.contentWindow) return;
    const msg = e.data;
    if (!msg || !msg.mossyEvent) return;
    if (msg.mossyEvent === 'hoverState') {
      if (!msg.onPet && mode !== 'drag') setIframeInteractive(false);
    } else if (msg.mossyEvent === 'userPlay') {
      extendUserPlay(Math.min(5500, msg.durationMs || 4500));
    } else if (msg.mossyEvent === 'troubled') {
      escapeWhenTroubled(msg.reason);
    } else if (msg.mossyEvent === 'dragStart') {
      setIframeInteractive(true);
      extendUserPlay(4500);
      hideSeq++;
      stopMotion();
      if (hideState) clearHideClip();
      if (camouflaged) reveal('', true);
      mode = 'drag';
      iframe.style.cursor = 'grabbing';
      dragStartSX = msg.sx;
      dragStartSY = msg.sy;
      dragStartT = performance.now();
      dragOriginX = curX;
      dragOriginY = curY;
      lastDragX = curX;
      lastDragY = curY;
      dragLastT = dragStartT;
      dragVx = 0;
      dragVy = 0;
    } else if (msg.mossyEvent === 'dragMove' && mode === 'drag') {
      if (!Number.isFinite(msg.sx) || !Number.isFinite(msg.sy)) return;
      const offX = msg.sx - dragStartSX;
      const offY = msg.sy - dragStartSY;
      // Drop bogus screen-coordinate spikes from pointer handoffs or window transitions
      if (Math.abs(offX) > window.innerWidth * 1.1 || Math.abs(offY) > window.innerHeight * 1.1) return;
      const now = performance.now();
      const dt = Math.max(0.016, (now - dragLastT) / 1000);
      const nextX = dragOriginX + offX;
      const nextY = dragOriginY + offY;
      const stepVx = clamp((nextX - lastDragX) / dt, -480, 480);
      const stepVy = clamp((nextY - lastDragY) / dt, -480, 480);
      dragVx = dragVx * 0.65 + stepVx * 0.35;
      dragVy = dragVy * 0.65 + stepVy * 0.35;
      lastDragX = nextX;
      lastDragY = nextY;
      dragLastT = now;
      applyPos(nextX, nextY, true);
      // Sample background live under cursor while dragging freely!
      const under = document.elementsFromPoint(clamp(curX + FRAME_W / 2, 1, window.innerWidth - 1), clamp(curY + FRAME_H / 2, 1, window.innerHeight - 1))
        .find((el) => el !== iframe);
      if (under) syncEnvironmentLight(under, 0.5);
    } else if (msg.mossyEvent === 'dragEnd' && mode === 'drag') {
      finishDrag();
    } else if (msg.mossyEvent === 'peekTouched') {
      dropFromPeek();
    } else if (msg.mossyEvent === 'rightClick') {
      extendUserPlay(5000);
      if (mode === 'hide' || hideState) {
        dropFromPeek();
      }
    } else if (msg.mossyEvent === 'autoOutfit') {
      currentOutfit = msg.outfit || 'none';
      if (peekBubble && peekBubble.style.opacity === '1') syncBubblePos();
    } else if (msg.mossyEvent === 'speech') {
      if (mode === 'hide' || (hideState && mode !== 'unhide')) return;
      if (!msg.text) {
        hidePeekBubble();
        return;
      }
      if (mode === 'swing' && swingHostEl instanceof Element && swingHostEl.isConnected && swingHostEl.getBoundingClientRect().height < 96) {
        const swR = swingHostEl.getBoundingClientRect();
        bubbleAnchorOverride = {
          x: swR.left + swR.width * swingRatioX,
          y: Math.min(window.innerHeight - 16, swR.bottom + Math.round(getBodyPx() * 1.18) + 40),
        };
      } else {
        bubbleAnchorOverride = null;
      }
      bubbleOffsetX = msg.offsetX || 0;
      bubbleOffsetY = msg.offsetY || 0;
      bubbleTiltDeg = msg.tiltDeg || 0;
      bubbleScale = msg.scale || 1;
      peekBubble.textContent = msg.text;
      syncBubblePos();
      peekBubble.style.opacity = '1';
      clearTimeout(peekBubbleTimer);
      peekBubbleTimer = window.setTimeout(hidePeekBubble, 2400);
    }
  });

  // --- Autonomous Roaming (Balanced Weighted Pool + Anti-Repetition!) ---
  const autonomousTick = () => {
    if (paused || destroyed || isMobile()) return false;
    if (mode !== 'idle' || camouflaged || Date.now() < userPlayUntil) return 'retry';

    // Autonomous dress-up during random movement when no user outfit is locked
    if (
      !userOutfitLocked &&
      currentOutfit === 'none' &&
      Date.now() >= autoOutfitCooldown &&
      Math.random() < 0.25
    ) {
      autoOutfitCooldown = Date.now() + 14000;
      send('autoOutfit');
    }

    const myCx = curX + FRAME_W / 2;
    const myCy = curY + FRAME_H - FOOT_OFFSET;
    const textTargets = Array.from(document.querySelectorAll('p, [data-mossy-grab]')).filter((el) => {
      if (!isRealContentElement(el) || el === lastTextTarget) return false;
      const r = el.getBoundingClientRect();
      if (r.top <= 120 || r.top >= window.innerHeight - 80 || r.width <= 80) return false;
      return Math.hypot(r.left + r.width * 0.5 - myCx, r.top - myCy) <= 130;
    });
    const hostEl = currentPerch && currentPerch.isConnected ? resolveHideHost(currentPerch) : null;
    const widePerch = Boolean(currentPerch && currentPerch.isConnected && currentPerch.getBoundingClientRect().width > 160);
    const peekSideOpt = hostEl ? choosePeekSide(hostEl) : null;

    const actions = [];
    if (widePerch) {
      actions.push({
        w: 22,
        run: () => {
          const nextRatio = perchRatioX > 0.5 ? 0.16 + Math.random() * 0.25 : 0.58 + Math.random() * 0.26;
          walkAlongSurface(currentPerch, nextRatio, WALK_SPEED, () => {
            if (Math.random() < 0.4) maybeChameleonHide(currentPerch);
          });
        },
      });
    }
    if (textTargets.length > 0) {
      actions.push({
        w: 14,
        run: () => {
          const tx = textTargets[Math.floor(Math.random() * textTargets.length)];
          lastTextTarget = tx;
          grabAndClimb(tx, currentPerch && currentPerch !== tx ? currentPerch : null, 0.5);
        },
      });
    }
    actions.push({
      w: 13,
      run: () => {
        if (!swingBottom()) window.MossyRoamer?.hopRandom();
      },
    });
    if (hostEl && peekSideOpt) {
      actions.push({
        w: 14,
        run: () => {
          hideBehind(hostEl, peekSideOpt, peekSideOpt === 'top' ? 0.5 : isCornerPeek(peekSideOpt) ? 0.14 : 0.44, chameleonEnabled);
        },
      });
    }
    if (currentPerch) {
      actions.push({
        w: 12,
        run: () => {
          let idx = Math.floor(Math.random() * MICRO_TRICKS.length);
          if (idx === lastMicroTrickIdx) idx = (idx + 1) % MICRO_TRICKS.length;
          lastMicroTrickIdx = idx;
          send(MICRO_TRICKS[idx]);
          if (Math.random() < 0.38) send('say', pickContextualRoamLine(currentPerch), 1.6);
        },
      });
    }
    if (chameleonEnabled && currentPerch && isRealContentElement(currentPerch)) {
      actions.push({
        w: 9,
        run: () => blendIntoSurface(currentPerch, ''),
      });
    }
    if (currentPerch) {
      actions.push({
        w: 3,
        run: () => {
          send('roamFall', 'fear');
          scheduleTemp(() => {
            if (!destroyed && !paused && mode === 'idle' && Date.now() >= userPlayUntil) {
              window.MossyRoamer?.hopRandom();
            }
          }, 950);
        },
      });
    }
    actions.push({
      w: 24,
      run: () => {
        const candidates = getVisiblePerches();
        if (candidates.length === 0) return;
        const pool = candidates.length > 1 ? candidates.filter((c) => c !== currentPerch) : candidates;
        pool.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return (
            Math.hypot(ra.left + ra.width * 0.5 - myCx, ra.top - myCy) -
            Math.hypot(rb.left + rb.width * 0.5 - myCx, rb.top - myCy)
          );
        });
        const nearPool = pool.slice(0, Math.min(3, pool.length));
        const next = nearPool[Math.floor(Math.random() * nearPool.length)];
        goTo(next);
      },
    });

    const totalW = actions.reduce((acc, a) => acc + a.w, 0);
    let r = Math.random() * totalW;
    for (const a of actions) {
      r -= a.w;
      if (r <= 0) {
        a.run();
        return;
      }
    }
    actions[actions.length - 1].run();
  };

  const syncScroll = () => {
    if (destroyed || isMobile()) return;
    if (mode === 'hide' && hideState) {
      if (!hideState.el?.isConnected) {
        clearHideClip();
        mode = 'idle';
        return;
      }
      applyHideTransformAndClip(hideState.el, hideState.side, hideState.ratio, 1);
      return;
    }
    if (mode === 'swing' && swingHostEl instanceof Element) {
      if (!swingHostEl.isConnected) {
        stopMotion();
        return;
      }
      const lr = swingHostEl.getBoundingClientRect();
      const pad = Math.max(24, Math.min(lr.width * 0.32, Math.round(getBodyPx() * 0.56)));
      const gx = clamp(lr.left + lr.width * swingRatioX, lr.left + pad, Math.max(lr.left + pad, lr.right - pad));
      const ax = gx - FRAME_W / 2;
      const ay = lr.bottom - getGripScreenY(1.27);
      applyPos(ax, ay, true);
      applyCardCutoutClip(ax, ay, lr, 1, swingHostEl);
      return;
    }
    if ((mode === 'hang' || mode === 'climb') && climbState && climbState.el instanceof Element) {
      if (!climbState.el.isConnected) {
        stopMotion();
        return;
      }
      const lr = climbState.el.getBoundingClientRect();
      if (climbState.sideEdge) {
        const bp = getBodyPx();
        const wx =
          climbState.sideEdge === 'left'
            ? lr.left - FRAME_W / 2 - Math.round(bp * 0.44)
            : lr.right - FRAME_W / 2 + Math.round(bp * 0.44);
        const topW = lr.top - FRAME_H + FOOT_OFFSET + Math.round(bp * 0.24);
        const botW = clamp(lr.bottom - FRAME_H + FOOT_OFFSET - 8, topW + 24, window.innerHeight - FRAME_H + FOOT_OFFSET - 4);
        const p = typeof climbState.progress === 'number' ? clamp(climbState.progress, 0, 1) : climbState.dir === 'down' ? 0.25 : 0.65;
        const wy = climbState.dir === 'down' ? topW + (botW - topW) * p : botW + (topW - botW) * p;
        applyPos(wx, wy, true);
      } else {
        const gx = clamp(lr.left + lr.width * climbState.ratioX - FRAME_W / 2, -((FRAME_W - SIZE) / 2) + 4, window.innerWidth - FRAME_W + ((FRAME_W - SIZE) / 2) - 4);
        const gy = climbState.phase === 'hang'
          ? clamp(lr.top - getGripScreenY(1.24), -FRAME_H * 0.3, window.innerHeight - FRAME_H + FOOT_OFFSET - 4)
          : lr.top - FRAME_H + FOOT_OFFSET;
        applyPos(gx, gy, true);
      }
      return;
    }
    if (!currentPerch || mode !== 'idle') return;
    if (!currentPerch.isConnected) {
      currentPerch = null;
      return;
    }
    const r = currentPerch.getBoundingClientRect();
    const p = getPerchCoords(currentPerch, perchRatioX);
    const offscreen = r.top < 16 || r.top > window.innerHeight - 16;
    applyPos(p.x, p.y, offscreen, offscreen);
  };

  const onHover = (e) => {
    if (paused || mode !== 'idle' || destroyed || isMobile()) return;
    if (Date.now() < userPlayUntil || Date.now() < troubledUntil) return;
    const el = e.target;
    if (!(el instanceof Element)) return;
    if (el.matches('img, [data-mossy-hover]') && el !== currentPerch) {
      goTo(el, 'wave', el.getAttribute('data-mossy-say') || 'Ooh, look at this!');
    }
  };

  window.addEventListener('scroll', syncScroll, { passive: true });
  window.addEventListener('resize', syncScroll, { passive: true });
  document.addEventListener('pointerenter', onHover, true);

  const scheduleNext = (overrideMs) => {
    clearTimeout(autoTimer);
    if (paused || destroyed || reducedMotion) return;
    const delay =
      overrideMs !== undefined
        ? overrideMs
        : INTERVAL_MS + Math.round(Math.random() * 1200);
    autoTimer = window.setTimeout(() => {
      const res = autonomousTick();
      scheduleNext(res === 'retry' ? 1200 : undefined);
    }, delay);
  };

  // Walk calmly along the bottom floor to find the nearest climbable card/ledge before climbing!
  const walkToNearestAndClimb = () => {
    if (destroyed || mode !== 'idle' || paused) return;
    const perches = getVisiblePerches();
    if (perches.length === 0) {
      send('wave');
      scheduleNext();
      return;
    }
    const myCx = curX + FRAME_W / 2;
    // Choose the lowest (closest to floor) visible ledge rather than flying straight to the top heading!
    const lowest = perches
      .slice()
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const scoreA = -ra.top * 2 + Math.abs(ra.left + ra.width * 0.5 - myCx) * 0.35;
        const scoreB = -rb.top * 2 + Math.abs(rb.left + rb.width * 0.5 - myCx) * 0.35;
        return scoreA - scoreB;
      })[0];
    const r = lowest.getBoundingClientRect();
    const targetX = clamp(r.left + r.width * 0.5 - FRAME_W / 2, -((FRAME_W - SIZE) / 2) + 8, window.innerWidth - FRAME_W + ((FRAME_W - SIZE) / 2) - 8);
    const startX = curX;
    const floorY = window.innerHeight - FRAME_H + FOOT_OFFSET - 10;
    const dist = Math.abs(targetX - startX);
    if (dist < 24 || reducedMotion) {
      grabAndClimb(lowest, null, 0.5);
      scheduleNext();
      return;
    }
    mode = 'walk';
    const dur = Math.max(0.9, dist / WALK_SPEED);
    const t0 = performance.now();
    send('face', targetX >= startX ? 1 : -1);
    send('roamWalk', true);
    const step = () => {
      if (destroyed || mode !== 'walk') return;
      if (Date.now() < userPlayUntil) {
        send('roamWalk', false);
        send('face', 0);
        mode = 'idle';
        scheduleNext();
        return;
      }
      const t = Math.min(1, (performance.now() - t0) / 1000 / dur);
      applyPos(startX + (targetX - startX) * cruiseEase(t, dist), floorY);
      if (t < 1) {
        animRaf = requestAnimationFrame(step);
      } else {
        send('roamWalk', false);
        send('face', 0);
        mode = 'idle';
        // Brief curious pause looking up at the ledge before climbing onto it!
        scheduleTemp(() => {
          if (!destroyed && mode === 'idle' && !paused && Date.now() >= userPlayUntil) grabAndClimb(lowest, null, 0.5);
          scheduleNext();
        }, 280);
      }
    };
    animRaf = requestAnimationFrame(step);
  };

  iframe.addEventListener('load', () => {
    scheduleTemp(() => {
      if (destroyed) return;
      if (!isMobile()) {
        walkToNearestAndClimb();
      } else {
        send('wave');
        scheduleNext();
      }
    }, 700);
  });

  // Pick the best visible OUTER card edge that genuinely has open side-peek clearance!
  const peekBest = (withCamo = chameleonEnabled) => {
    if (destroyed || mode === 'drag') return false;
    const seen = new Set();
    const raw = Array.from(document.querySelectorAll('.card, .photo-card, .carousel, [data-mossy-perch]'));
    const myCx = curX + FRAME_W / 2;
    const myCy = curY + FRAME_H - FOOT_OFFSET;
    let best = null;
    for (const rEl of raw) {
      const el = resolveHideHost(rEl);
      if (seen.has(el) || el === iframe || el.hasAttribute('data-mossy-skip')) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.bottom < 80 || r.top > window.innerHeight - 60) continue;
      for (const side of ['right', 'left']) {
        if (!hasSideClearance(el, side)) continue;
        const edgeX = side === 'left' ? r.left : r.right;
        const dist = Math.hypot(edgeX - myCx, r.top + r.height * 0.44 - myCy);
        if (!best || dist < best.dist) best = { el, side, dist };
      }
    }
    if (best) {
      return hideBehind(best.el, best.side, 0.44, withCamo, true, false);
    }
    if (currentPerch && hasTopClearance(currentPerch, 0.5)) {
      return hideBehind(currentPerch, 'top', 0.5, withCamo, true, false);
    }
    send('say', 'No room to peek here!', 1.5);
    return false;
  };

  // Pick the best visible card edge that genuinely has open vertical room above it for a shy top hide!
  const hideTopBest = (withCamo = chameleonEnabled) => {
    if (destroyed || mode === 'drag') return false;
    const seen = new Set();
    const raw = Array.from(document.querySelectorAll('.photo-card, .card, h1, .carousel, [data-mossy-perch]'));
    const myCx = curX + FRAME_W / 2;
    const myCy = curY + FRAME_H - FOOT_OFFSET;
    let best = null;
    for (const rEl of raw) {
      const el = resolveHideHost(rEl);
      if (seen.has(el) || el === iframe || el.hasAttribute('data-mossy-skip')) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.bottom < 80 || r.top > window.innerHeight - 60) continue;
      if (!hasTopClearance(el, 0.5)) continue;
      const dist = Math.hypot(r.left + r.width * 0.5 - myCx, r.top - myCy);
      if (!best || dist < best.dist) best = { el, dist };
    }
    if (best) {
      return hideBehind(best.el, 'top', 0.5, withCamo, true, false);
    }
    send('say', 'No room on top!', 1.5);
    return false;
  };

  // Pick the best visible card upper corner ('left' | 'right' or auto) with real side + top clearance!
  const peekCorner = (side, withCamo = chameleonEnabled) => {
    if (destroyed || mode === 'drag') return false;
    const seen = new Set();
    const raw = Array.from(document.querySelectorAll('.card, .photo-card, .carousel, [data-mossy-perch]'));
    const myCx = curX + FRAME_W / 2;
    const myCy = curY + FRAME_H - FOOT_OFFSET;
    const sides = side === 'left' || side === 'right' ? [`corner-${side}`] : ['corner-right', 'corner-left'];
    let best = null;
    for (const rEl of raw) {
      const el = resolveHideHost(rEl);
      if (seen.has(el) || el === iframe || el.hasAttribute('data-mossy-skip')) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.bottom < 80 || r.top > window.innerHeight - 60) continue;
      for (const cs of sides) {
        if (!hasCornerClearance(el, cs)) continue;
        const edgeX = cs === 'corner-left' ? r.left : r.right;
        const dist = Math.hypot(edgeX - myCx, r.top - myCy);
        if (!best || dist < best.dist) best = { el, cs, dist };
      }
    }
    if (best) {
      return hideBehind(best.el, best.cs, 0.14, withCamo, true, false);
    }
    send('say', 'No corner room here!', 1.5);
    return false;
  };

  // Pick the best visible card bottom edge with real clearance below it to hang & swing!
  const swingBottom = (target, ratioX = 0.5) => {
    if (destroyed || mode === 'drag') return false;
    if (target) {
      return hangBottomAndSwing(target, ratioX, true);
    }
    const seen = new Set();
    const raw = Array.from(document.querySelectorAll('.card, .photo-card, .carousel, [data-mossy-perch]'));
    const myCx = curX + FRAME_W / 2;
    const myCy = curY + FRAME_H - FOOT_OFFSET;
    for (const allowTight of [false, true]) {
      let best = null;
      for (const rEl of raw) {
        const el = resolveHideHost(rEl);
        if (seen.has(el) && !allowTight) continue;
        if (el === iframe || el.hasAttribute('data-mossy-skip')) continue;
        if (!allowTight) seen.add(el);
        const r = el.getBoundingClientRect();
        if (r.bottom < 60 || r.bottom > window.innerHeight - 40) continue;
        if (!hasBottomClearance(el, ratioX, allowTight)) continue;
        const dist = Math.hypot(r.left + r.width * ratioX - myCx, r.bottom - myCy);
        if (!best || dist < best.dist) best = { el, dist };
      }
      if (best) {
        return hangBottomAndSwing(best.el, ratioX, allowTight);
      }
    }
    send('say', 'No room to swing here!', 1.5);
    return false;
  };

  window.MossyRoamer = {
    goTo,
    walkTo: (target, ratioX = 0.5) => {
      const el = typeof target === 'string' ? document.querySelector(target) : target;
      if (el && isRealContentElement(el)) walkAlongSurface(el, clamp(ratioX, 0.12, 0.88), WALK_SPEED);
    },
    hideBehind,
    peekBest,
    peekCorner,
    hideTopBest,
    swingBottom,
    sideClimbUp,
    sideClimbDown,
    climbText: grabAndClimb,
    popOut: popOutFromHide,
    hopRandom: () => {
      const candidates = getVisiblePerches();
      if (!candidates.length) return;
      const pool = candidates.length > 1 ? candidates.filter((c) => c !== currentPerch) : candidates;
      goTo(pool[Math.floor(Math.random() * pool.length)]);
    },
    blendNow: () => blendIntoSurface(null),
    reveal,
    setChameleon: (enabled) => {
      chameleonEnabled = Boolean(enabled);
      if (!chameleonEnabled && camouflaged) reveal('Normal colors!');
    },
    drop: () => startGravityDrop(0, -120),
    do: (cmd, arg) => {
      if (cmd && cmd !== 'say' && cmd !== 'roamPeek' && cmd !== 'roamGrab' && cmd !== 'roamFall' && cmd !== 'envLight') {
        extendUserPlay(4500);
      }
      send(cmd, arg);
    },
    setColor: (name) => {
      clearTimeout(camoTimer);
      camouflaged = false;
      currentColor = name;
      send('setColor', name);
    },
    setCustomColor: (hex) => send('setCustomColor', hex),
    setSkinTone: (name) => {
      clearTimeout(camoTimer);
      camouflaged = false;
      send('setSkinTone', name);
    },
    setOutfit: (id) => {
      currentOutfit = id;
      userOutfitLocked = id !== 'none';
      if (!userOutfitLocked) {
        autoOutfitCooldown = Date.now() + 8500;
      }
      send('setOutfit', id);
      if (peekBubble && peekBubble.style.opacity === '1') syncBubblePos();
    },
    get outfitLocked() {
      return userOutfitLocked;
    },
    get outfit() {
      return currentOutfit;
    },
    setSize: (nextPx) => {
      const m = computeMetrics(nextPx);
      const anchorCx = curX + FRAME_W / 2;
      const anchorFootY = curY + FRAME_H - FOOT_OFFSET;
      SIZE = m.size;
      BOX_H = m.boxH;
      FRAME_W = m.fw;
      FRAME_H = m.fh;
      FOOT_OFFSET = m.footOff;
      EFFECTIVE_ZOOM = m.effZoom;
      iframe.style.width = `${FRAME_W}px`;
      iframe.style.height = `${FRAME_H}px`;
      send('setZoom', Number(EFFECTIVE_ZOOM));
      if (mode === 'hide' && hideState) {
        if (!hideState.el?.isConnected) {
          clearHideClip();
          mode = 'idle';
        } else {
          applyHideTransformAndClip(hideState.el, hideState.side, hideState.ratio, 1);
        }
      } else if (mode === 'swing' && swingHostEl instanceof Element) {
        if (!swingHostEl.isConnected) {
          stopMotion();
        } else {
          const lr = swingHostEl.getBoundingClientRect();
          const pad = Math.max(24, Math.min(lr.width * 0.32, Math.round(getBodyPx() * 0.56)));
          const gx = clamp(lr.left + lr.width * swingRatioX, lr.left + pad, Math.max(lr.left + pad, lr.right - pad));
          const ax = gx - FRAME_W / 2;
          const ay = lr.bottom - getGripScreenY(1.27);
          applyPos(ax, ay, true);
          applyCardCutoutClip(ax, ay, lr, 1, swingHostEl);
        }
      } else if ((mode === 'hang' || mode === 'climb') && climbState && climbState.el instanceof Element) {
        if (!climbState.el.isConnected) {
          stopMotion();
        } else {
          const lr = climbState.el.getBoundingClientRect();
          if (climbState.sideEdge) {
            const bp = getBodyPx();
            const wx =
              climbState.sideEdge === 'left'
                ? lr.left - FRAME_W / 2 - Math.round(bp * 0.44)
                : lr.right - FRAME_W / 2 + Math.round(bp * 0.44);
            const topW = lr.top - FRAME_H + FOOT_OFFSET + Math.round(bp * 0.24);
            const botW = clamp(lr.bottom - FRAME_H + FOOT_OFFSET - 8, topW + 24, window.innerHeight - FRAME_H + FOOT_OFFSET - 4);
            const p = typeof climbState.progress === 'number' ? clamp(climbState.progress, 0, 1) : climbState.dir === 'down' ? 0.25 : 0.65;
            const wy = climbState.dir === 'down' ? topW + (botW - topW) * p : botW + (topW - botW) * p;
            applyPos(wx, wy, true);
          } else {
            const gx = clamp(lr.left + lr.width * climbState.ratioX - FRAME_W / 2, -((FRAME_W - SIZE) / 2) + 4, window.innerWidth - FRAME_W + ((FRAME_W - SIZE) / 2) - 4);
            const gy = climbState.phase === 'hang'
              ? clamp(lr.top - getGripScreenY(1.24), -FRAME_H * 0.3, window.innerHeight - FRAME_H + FOOT_OFFSET - 4)
              : lr.top - FRAME_H + FOOT_OFFSET;
            applyPos(gx, gy, true);
          }
        }
      } else {
        applyPos(anchorCx - FRAME_W / 2, anchorFootY - (FRAME_H - FOOT_OFFSET));
      }
      if (peekBubble && peekBubble.style.opacity === '1') syncBubblePos();
      return SIZE;
    },
    get size() {
      return SIZE;
    },
    syncBg: () => {
      const sample = hideState?.el?.isConnected
        ? (() => {
            const hr = hideState.el.getBoundingClientRect();
            const sampleEl = hideState.el.querySelector('img') || hideState.el;
            const sr = basePeekSide(hideState.side) === 'left' ? 0.08 : basePeekSide(hideState.side) === 'right' ? 0.92 : hideState.ratio;
            const px = hr.left + hr.width * sr;
            const py = hideState.side === 'top' || isCornerPeek(hideState.side) ? hr.top + Math.min(34, hr.height * 0.22) : hr.top + hr.height * hideState.ratio;
            return syncEnvironmentLight(sampleEl, sr, px, py);
          })()
        : (() => {
            const s = sampleBehindCenter(currentPerch?.isConnected ? currentPerch : document.body, perchRatioX);
            send('envLight', { r: s.r / 255, g: s.g / 255, b: s.b / 255, lum: s.lum });
            return s;
          })();
      if (sample.lum < 0.42) {
        peekBubble.style.background = 'linear-gradient(155deg, rgba(30,41,59,0.72) 0%, rgba(15,23,42,0.46) 100%)';
        peekBubble.style.color = '#f8fafc';
        peekBubble.style.border = '1px solid rgba(255,255,255,0.22)';
      } else {
        peekBubble.style.background = 'linear-gradient(155deg, rgba(255,255,255,0.58) 0%, rgba(255,255,255,0.24) 100%)';
        peekBubble.style.color = '#0f172a';
        peekBubble.style.border = '1px solid rgba(255,255,255,0.68)';
      }
      if (camouflaged) {
        send('setCustomColor', toCamoHex(sample));
      }
      return sample;
    },
    pause: () => {
      paused = true;
      hideSeq++;
      clearTimeout(autoTimer);
      clearTimeout(camoTimer);
      const wasHide = mode === 'hide' && Boolean(hideState);
      stopMotion();
      if (wasHide) {
        mode = 'hide';
      } else {
        send('sit');
      }
    },
    resume: () => {
      paused = false;
      if (mode === 'hide' && hideState) {
        camoTimer = window.setTimeout(() => {
          if (!destroyed && !paused && mode === 'hide') popOutFromHide('Aha! Peekaboo!');
        }, 1800);
        scheduleNext();
        return;
      }
      scheduleNext();
      autonomousTick();
    },
    destroy: () => {
      destroyed = true;
      hideSeq++;
      clearTimeout(autoTimer);
      clearTimeout(camoTimer);
      clearTimeout(peekBubbleTimer);
      stopMotion();
      window.removeEventListener('scroll', syncScroll);
      window.removeEventListener('resize', syncScroll);
      window.removeEventListener('pointermove', onHostPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('mouseup', finishDrag);
      window.removeEventListener('blur', finishDrag);
      document.removeEventListener('pointerenter', onHover, true);
      peekBubble.remove();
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
    get playing() {
      return Date.now() < userPlayUntil;
    },
    get troubled() {
      return Date.now() < troubledUntil;
    },
  };
})();
