const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const bridge = window.nova;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const island = $('#island');
const ICON_X = '<svg class="s" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const ICON_PLUS = '<svg class="s" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';

const state = {
  hover: false,
  pinned: false,
  moving: false,
  mediaFront: false, // the player showing the media is the window in front
  dragging: false,
  tab: 'media',
  media: { has: false },
  mediaAt: 0,
  vol: null,
  muted: false,
  bright: -1,
  volLockUntil: 0,
  brightLockUntil: 0,
  peekUntil: 0,
  toast: null,
  toastUntil: 0,
  timer: { total: 0, remaining: 0, endAt: 0, running: false },
  dl: { active: false, title: '', tab: false }, // IDM Nova, filled by views/downloads.js
  features: {}, // switches from the Settings window; a missing key means on
  visible: true, // false while hidden (fullscreen app, or hidden from the menu)
  reminderUntil: 0, // a dhikr / du'a / verse card is on screen until then (views/reminders.js)
  reminderSize: [500, 140],
  sceneUntil: 0, // the island is a character (views/scene.js) until then
  novaPreviewUntil: 0, // live Companion Studio preview override
  meeting: { active: false, drawer: false },
  focusMode: false,
};
const feat = (key) => state.features[key] !== false;

// ---------------- GPU shell morph (spring physics, composited) ----------------
let hasBackdropImage = false;
let frameRunning = false;
let awakeUntil = 0;
const clipEl = island.querySelector('.clip');
const shellProbe = document.createElement('i');
shellProbe.id = 'shell-probe';
shellProbe.setAttribute('aria-hidden', 'true');
island.appendChild(shellProbe);
const reduceMotionMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const SPRING_GROW = { k: 520, z: 0.72 };   // lively overshoot on expand
const SPRING_SHRINK = { k: 680, z: 1.0 };  // critically damped settle on shrink (zero undershoot)
const SPRING_RADIUS = { k: 600, z: 1 };
const SHELL_POS = ['x', 'y', 'w', 'h'];
const SHELL_RAD = ['tl', 'tr', 'br', 'bl'];
const zeroShell = () => ({ x: 0, y: 0, w: 0, h: 0, tl: 0, tr: 0, br: 0, bl: 0 });
const shell = { init: false, running: false, last: 0, frames: 0, spring: SPRING_GROW, cur: zeroShell(), vel: zeroShell(), tgt: zeroShell(), union: { x: 0, y: 0, w: 0, h: 0 }, fromW: 0, fromH: 0, activeLayer: null, fromLayer: null, boxSnap: null, contentAtOrigin: true, safety: 0, fallbackTimer: 0, lastRectAt: 0 };
function measureShellTarget() {
  const cs = getComputedStyle(shellProbe);
  return { w: shellProbe.offsetWidth, h: shellProbe.offsetHeight, tl: parseFloat(cs.borderTopLeftRadius) || 0, tr: parseFloat(cs.borderTopRightRadius) || 0, br: parseFloat(cs.borderBottomRightRadius) || 0, bl: parseFloat(cs.borderBottomLeftRadius) || 0 };
}
function applyShellBox(u, t) {
  island.style.transform = `translate3d(${u.x}px, ${u.y}px, 0)`;
  const cx = t.x - u.x, cy = t.y - u.y;
  const sizeChanged = u.w !== shell.union.w || u.h !== shell.union.h || !shell.init;
  const contentChanged = cx !== 0 || cy !== 0 || !shell.contentAtOrigin || sizeChanged;
  if (sizeChanged) { island.style.width = `${u.w}px`; island.style.height = `${u.h}px`; }
  if (contentChanged) {
    island.style.setProperty('--cx', `${cx}px`); island.style.setProperty('--cy', `${cy}px`);
    island.style.setProperty('--cw', `${t.w}px`); island.style.setProperty('--ch', `${t.h}px`);
    shell.contentAtOrigin = cx === 0 && cy === 0;
  }
  shell.union = { x: u.x, y: u.y, w: u.w, h: u.h };
}
function writeShellClip() {
  const u = shell.union, c = shell.cur;
  const f = (v) => Math.max(0, v).toFixed(2);
  clipEl.style.clipPath = `inset(${f(c.y - u.y)}px ${f(u.x + u.w - c.x - c.w)}px ${f(u.y + u.h - c.y - c.h)}px ${f(c.x - u.x)}px round ${f(c.tl)}px ${f(c.tr)}px ${f(c.br)}px ${f(c.bl)}px)`;
}
function getActiveLayerEl() {
  const mode = lastMode || 'idle';
  let sel = '.l-info';
  if (anchor?.vertical && (mode === 'idle' || mode === 'compact' || mode === 'toast')) {
    sel = mode === 'idle' ? '.l-vinfo' : (mode === 'compact' ? '.l-vcompact' : '.l-vtoast');
  } else if (mode === 'idle' && island.classList.contains('eyes') && !island.classList.contains('show-slide')) {
    sel = '.l-eyes';
  } else {
    const map = {
      idle: '.l-info',
      compact: '.l-compact',
      toast: '.l-toast',
      peek: '.l-peek',
      expanded: '.l-expanded',
      focus: '.l-focus',
      notification: '.l-notification',
      reminder: '.l-reminder',
      scene: '.l-scene',
    };
    sel = map[mode] || '.l-info';
  }
  return clipEl?.querySelector(sel) || null;
}
function syncMorphTargetLayer(ux, uy, prevBox) {
  const nextLayer = getActiveLayerEl();
  if (nextLayer !== shell.activeLayer) {
    const prevLayer = shell.activeLayer;
    shell.activeLayer = nextLayer;
    // Only pin outgoing large card layers (.l-expanded, .l-focus, .l-reminder, .l-peek, .l-notification)
    // Pill layers (.l-info, .l-eyes) must always stay at pill size (--cw, --ch), never stretched to 560x290.
    const isCardLayer = prevLayer && (prevLayer.classList.contains('l-expanded') || prevLayer.classList.contains('l-focus') || prevLayer.classList.contains('l-reminder') || prevLayer.classList.contains('l-peek') || prevLayer.classList.contains('l-notification'));
    if (isCardLayer && prevBox && prevBox.w > 0) {
      shell.fromLayer = prevLayer;
      shell.boxSnap = { ...prevBox };
    } else {
      shell.fromLayer = null;
      shell.boxSnap = null;
    }
  }
  clipEl?.querySelectorAll(':scope > .layer').forEach((el) => {
    el.classList.toggle('morph-target', el === nextLayer);
    el.classList.toggle('morph-from', el === shell.fromLayer);
  });
  if (shell.fromLayer && shell.boxSnap) {
    island.style.setProperty('--ox', `${Math.round(shell.boxSnap.x - ux)}px`);
    island.style.setProperty('--oy', `${Math.round(shell.boxSnap.y - uy)}px`);
    island.style.setProperty('--ow', `${Math.round(shell.boxSnap.w)}px`);
    island.style.setProperty('--oh', `${Math.round(shell.boxSnap.h)}px`);
  } else {
    island.style.removeProperty('--ox');
    island.style.removeProperty('--oy');
    island.style.removeProperty('--ow');
    island.style.removeProperty('--oh');
  }
}
function finalizeShell() {
  const t = shell.tgt;
  applyShellBox({ x: t.x, y: t.y, w: t.w, h: t.h }, t);
  clipEl.style.clipPath = '';
  island.classList.remove('morphing');
  island.style.removeProperty('--ox');
  island.style.removeProperty('--oy');
  island.style.removeProperty('--ow');
  island.style.removeProperty('--oh');
  shell.fromLayer = null;
  shell.boxSnap = null;
  clipEl?.querySelectorAll(':scope > .layer').forEach((el) => el.classList.remove('morph-target', 'morph-from'));
  shell.running = false;
  clearTimeout(shell.safety);
  clearInterval(shell.fallbackTimer);
  shell.fallbackTimer = 0;
  try { reportRect(true); } catch {}
}
function snapShell() {
  for (const k of [...SHELL_POS, ...SHELL_RAD]) { shell.cur[k] = shell.tgt[k]; shell.vel[k] = 0; }
  shell.activeLayer = getActiveLayerEl();
  finalizeShell();
  shell.init = true;
}
function retargetShell(x = shell.tgt.x, y = shell.tgt.y) {
  const m = measureShellTarget();
  if (!m.w || !m.h) return;
  const t = shell.tgt;
  const same = Math.abs(x - t.x) < 0.5 && Math.abs(y - t.y) < 0.5 && Math.abs(m.w - t.w) < 0.5 && Math.abs(m.h - t.h) < 0.5 && SHELL_RAD.every((k) => Math.abs(m[k] - t[k]) < 0.5);
  if (same && shell.init) return;
  const sizeSame = Math.abs(m.w - t.w) < 0.5 && Math.abs(m.h - t.h) < 0.5 && SHELL_RAD.every((k) => Math.abs(m[k] - t[k]) < 0.5);
  const prevSettledBox = { x: shell.cur.x, y: shell.cur.y, w: shell.cur.w, h: shell.cur.h };
  const grow = m.w >= shell.cur.w && m.h >= shell.cur.h;
  const dx = x - t.x, dy = y - t.y;
  Object.assign(t, m, { x, y });
  if (!shell.init || reduceMotionMq?.matches) { snapShell(); return; }
  if (state.moving) {
    // dragging: the pill stays glued to the cursor; only size/radius spring
    shell.cur.x += dx; shell.cur.y += dy; shell.vel.x = 0; shell.vel.y = 0;
    if (!shell.running && sizeSame) { applyShellBox({ x: t.x, y: t.y, w: t.w, h: t.h }, t); try { reportRect(true); } catch {} return; }
    if (shell.running) { applyShellBox({ x: shell.union.x + dx, y: shell.union.y + dy, w: shell.union.w, h: shell.union.h }, t); writeShellClip(); return; }
  }
  shell.spring = grow ? SPRING_GROW : SPRING_SHRINK;
  const c = shell.cur;
  shell.fromW = c.w;
  shell.fromH = c.h;
  const pad = grow ? Math.round(14 + 0.06 * Math.max(Math.abs(t.w - c.w), Math.abs(t.h - c.h))) : 6;
  const W = window.innerWidth, H = window.innerHeight;
  const ux = Math.max(0, Math.floor(Math.min(c.x, t.x) - pad));
  const uy = Math.max(0, Math.floor(Math.min(c.y, t.y) - pad));
  const ur = Math.min(W, Math.ceil(Math.max(c.x + c.w, t.x + t.w) + pad));
  const ub = Math.min(H, Math.ceil(Math.max(c.y + c.h, t.y + t.h) + pad));
  syncMorphTargetLayer(ux, uy, prevSettledBox);
  applyShellBox({ x: ux, y: uy, w: ur - ux, h: ub - uy }, t);
  island.classList.add('morphing');
  writeShellClip();
  shell.running = true;
  shell.last = 0;
  clearTimeout(shell.safety);
  shell.safety = setTimeout(() => { if (shell.running) snapShell(); }, 650);
  if (!shell.fallbackTimer) {
    shell.fallbackTimer = setInterval(() => {
      if (!shell.running) { clearInterval(shell.fallbackTimer); shell.fallbackTimer = 0; return; }
      const now = performance.now();
      if (shell.last && now - shell.last > 42) stepShell(now);
    }, 32);
  }
  startFrameLoop();
}
function setShellTarget(x, y) { retargetShell(Math.round(x), Math.round(y)); }
function stepShell(now) {
  if (!shell.running) return false;
  const first = !shell.last;
  let dt = first ? 1 / 120 : (now - shell.last) / 1000;
  shell.last = first ? Math.max(now, performance.now()) : now;
  dt = Math.min(Math.max(dt, 0), 0.025);
  const n = Math.max(1, Math.ceil(dt * 240));
  const h = dt / n;
  const { cur, vel, tgt } = shell;
  for (let i = 0; i < n; i++) {
    for (const k of SHELL_POS) { const sp = shell.spring; const a = -sp.k * (cur[k] - tgt[k]) - 2 * sp.z * Math.sqrt(sp.k) * vel[k]; vel[k] += a * h; cur[k] += vel[k] * h; }
    for (const k of SHELL_RAD) { const sp = SPRING_RADIUS; const a = -sp.k * (cur[k] - tgt[k]) - 2 * sp.z * Math.sqrt(sp.k) * vel[k]; vel[k] += a * h; cur[k] += vel[k] * h; }
  }
  // Only clamp width/height when shrinking in that dimension, so we never undershoot below target width/height
  if (tgt.w < shell.fromW) {
    if (cur.w <= tgt.w) { cur.w = tgt.w; vel.w = 0; }
  } else {
    cur.w = Math.max(2, cur.w);
  }
  if (tgt.h < shell.fromH) {
    if (cur.h <= tgt.h) { cur.h = tgt.h; vel.h = 0; }
  } else {
    cur.h = Math.max(2, cur.h);
  }
  cur.x = Math.max(0, cur.x);
  cur.y = Math.max(0, cur.y);
  shell.frames++;
  const settled = [...SHELL_POS, ...SHELL_RAD].every((k) => Math.abs(cur[k] - tgt[k]) < 0.35 && Math.abs(vel[k]) < 6);
  if (settled) { snapShell(); return false; }
  writeShellClip();
  if (now - shell.lastRectAt >= 32) { shell.lastRectAt = now; try { reportRect(false); } catch {} }
  return true;
}
function getIslandVisualRect() {
  if (!shell.init) return island.getBoundingClientRect();
  const c = shell.cur;
  return { left: c.x, top: c.y, width: c.w, height: c.h, right: c.x + c.w, bottom: c.y + c.h, x: c.x, y: c.y };
}
function startFrameLoop() { if (!frameRunning) { frameRunning = true; shell.last = 0; requestAnimationFrame(frame); } }
let _lastObsClass = '';
new MutationObserver(() => {
  if (!shell.init) return;
  const cls = island.className.replace(/\b(morphing|shrinking)\b/g, '').trim();
  if (cls === _lastObsClass) return;
  _lastObsClass = cls;
  retargetShell();
}).observe(island, { attributes: true, attributeFilter: ['class'] });
new MutationObserver(() => { if (shell.init) retargetShell(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
window.__shellDebug = () => ({ running: shell.running, frames: shell.frames, frameRunning, cur: { ...shell.cur }, tgt: { ...shell.tgt }, union: { ...shell.union }, clipPath: clipEl.style.clipPath });
window.__shellSnap = () => { if (shell.init) { if (typeof positionIsland === 'function') positionIsland(); else retargetShell(); snapShell(); } };

// Good news: sparkles fly out of the island's edges.
function celebrate(colors = ['#ffd479', '#30d158', '#8ab4ff', '#ff6b9d']) {
  if (!feat('celebrate') || anchor.vertical) return;
  window.setNovaState?.('celebrate', 3500);
  const r = getIslandVisualRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  for (let i = 0; i < 18; i++) {
    const a = (Math.PI * 2 * i) / 18 + Math.random() * 0.3;
    // start on the pill's outline, fly outward
    const sx = cx + Math.cos(a) * r.width / 2;
    const sy = cy + Math.sin(a) * r.height / 2;
    const dist = 18 + Math.random() * 34;
    const p = document.createElement('i');
    p.className = 'spark';
    p.style.cssText = `left:${sx}px;top:${sy}px;background:${colors[i % colors.length]};--s:${(3 + Math.random() * 3).toFixed(1)}px`;
    document.body.append(p);
    p.animate([
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * dist}px), calc(-50% + ${Math.sin(a) * dist}px)) scale(.2)`, opacity: 0 },
    ], { duration: 700 + Math.random() * 400, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => p.remove();
  }
}

// Things worth telling the user when they come back to the computer (views call note()).
const happenings = [];
function note(icon, text) {
  happenings.push({ at: Date.now(), icon, text });
  if (happenings.length > 40) happenings.shift();
}
let internalDrag = false; // set by the shelf while dragging a file out

// Liquid glass dynamic specular reflection tracking
let _liqRaf = 0;
let _liqEv = null;
let _liqLastX = '';
let _liqLastY = '';
window.addEventListener('mousemove', (e) => {
  if (typeof feat === 'function' && feat('liquidGlass') === false) return;
  if (lastMode !== 'expanded' && lastMode !== 'focus' && lastMode !== 'notification' && !state.hover) return;
  _liqEv = e;
  if (_liqRaf) return;
  _liqRaf = requestAnimationFrame(() => {
    _liqRaf = 0;
    const ev = _liqEv;
    const islandEl = document.getElementById('island');
    if (!ev || !islandEl) return;
    const rect = getIslandVisualRect();
    const px = `${Math.max(0, Math.min(100, ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100)).toFixed(1)}%`;
    const py = `${Math.max(0, Math.min(100, ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100)).toFixed(1)}%`;
    if (px !== _liqLastX) { _liqLastX = px; islandEl.style.setProperty('--liquid-x', px); }
    if (py !== _liqLastY) { _liqLastY = py; islandEl.style.setProperty('--liquid-y', py); }
  });
}, { passive: true });

const fmt = (sec) => {
  sec = Math.max(0, Math.floor(sec));
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

// ---------------- mode ----------------
const SIZE = { idle: 1, meeting: 2, compact: 2, toast: 3, peek: 4, reminder: 4, scene: 4, notification: 4, focus: 5, expanded: 6 };

function timerActive() {
  return state.timer.running || state.timer.remaining > 0;
}

function isQuranPlaying() {
  if (window.quranRadio?.state) {
    return !!(window.quranRadio.state.isRadioMode && window.quranRadio.state.isPlaying);
  }
  return false;
}

function getQuranTrackInfo() {
  if (!window.quranRadio?.state) return null;
  const s = window.quranRadio.state;
  if (!s.isRadioMode) return null;
  const reciter = (typeof window.quranRadio.getReciter === 'function')
    ? window.quranRadio.getReciter()
    : (window.quranRadio.QURAN_RECITERS?.find(r => r.id === s.reciterId) || { name: 'إذاعة القرآن الكريم', shortName: 'القرآن الكريم' });
  const surahs = window.quranRadio.SURAHS_114 || [];
  const surahObj = surahs.find(x => x.id === s.surah) || { name: 'البقرة' };

  const title = s.isLiveStream
    ? `إذاعة القرآن الكريم بث مباشر (${reciter.name})`
    : `سورة ${surahObj.name} · ${reciter.shortName}`;
  const artist = s.isLiveStream ? 'بث إذاعي مباشر 24 ساعة · موفّر للإنترنت' : `الآية ${s.ayah}`;
  return { title, artist };
}

// What the compact pill shows, by priority: timer, playing media, a running download.
function compactKind() {
  if (timerActive()) return 'timer';
  if (isQuranPlaying()) return 'media';
  if (feat('mediaPill') && state.media.has && state.media.playing && !state.mediaFront) return 'media';
  if (state.dl.active) return 'dl';
  return '';
}

function currentMode() {
  const now = Date.now();
  // NeuroFocus Command Bar & Single-Step Capsule
  if (state.focusMode && !anchor.vertical) return 'focus';
  // Live iOS/Dynamic-Island Notification Banner
  if (state.notificationActive && !anchor.vertical) return 'notification';
  // a character scene (adhan, water, focus) owns the island until it ends or is closed
  if (state.sceneUntil > now && !anchor.vertical) return 'scene';
  // a toast with a button (Join) stays under the cursor so it can be clicked
  if (state.toastAction && state.toast && now < state.toastUntil && !state.pinned) return 'toast';
  // a reminder stays put under the cursor so it can be read (hovering pauses it)
  if (state.reminderUntil > now && !state.pinned && !state.dragging) {
    return state.toast && now < state.toastUntil ? 'toast' : 'reminder';
  }
  // Live Companion Studio / petting stage preview
  if (state.novaPreviewUntil > now && !anchor.vertical) return 'idle';
  // Meeting HUD + Recorder Drawer owns drawer state & compact strip
  if (state.meeting?.active && state.meeting?.drawer && !anchor.vertical) return 'meeting';
  if (!state.moving && (state.hover || state.pinned || state.dragging)) return 'expanded';
  if (state.toast && now < state.toastUntil) return 'toast';
  if (now < state.peekUntil && !state.mediaFront) return 'peek';
  if (state.meeting?.active && !anchor.vertical) return 'meeting';
  if (compactKind()) return 'compact';
  return 'idle';
}

let lastMode = '';
function syncInteractiveMode(mode = lastMode) {
  bridge.setInteractiveMode?.(
    mode === 'notification' || mode === 'reminder' || mode === 'focus' || mode === 'scene'
    || (mode === 'meeting' && !!state.meeting?.drawer)
    || (mode === 'toast' && !!state.toastAction)
  );
}
function render() {
  const clipEl = $('.clip');
  if (clipEl && (clipEl.scrollTop !== 0 || clipEl.scrollLeft !== 0)) {
    clipEl.scrollTop = 0;
    clipEl.scrollLeft = 0;
  }
  const mode = currentMode();
  island.classList.toggle('meeting-drawer', mode === 'meeting' && !!state.meeting?.drawer);
  if (mode !== lastMode) {
    island.classList.toggle('shrinking', !!lastMode && SIZE[mode] < SIZE[lastMode]);
    island.classList.remove('idle', 'meeting', 'compact', 'toast', 'peek', 'reminder', 'scene', 'notification', 'expanded', 'focus');
    if (mode !== 'toast') island.classList.remove('toast-hud', 'toast-kbd');
    island.classList.add(mode);
    const prev = lastMode;
    lastMode = mode;
    syncInteractiveMode(mode);
    if (typeof syncViewState === 'function') syncViewState();
    if (typeof syncMediaProgressTimer === 'function') syncMediaProgressTimer();
    if (typeof positionIsland === 'function') positionIsland();
    if (typeof scheduleReportRect === 'function') scheduleReportRect(340);
    if (mode === 'expanded' && typeof placeSegThumb === 'function') {
      syncTabLabelWidths?.();
      placeSegThumb(true);
    }
    if (typeof wake === 'function') wake(320);
    window.dispatchEvent(new CustomEvent('island:mode', { detail: { mode, prev } }));
  }
  const qActive = isQuranActive();
  const qPlaying = isQuranPlaying();
  const qInfo = qActive ? getQuranTrackInfo() : null;

  island.classList.toggle('has-media', qActive || !!state.media.has);
  island.classList.toggle('playing', qPlaying || (state.media.has && !!state.media.playing && !qActive));
  if (typeof syncMediaProgressTimer === 'function') syncMediaProgressTimer();
  const kind = compactKind();
  for (const el of [$('.l-compact'), $('.l-vcompact')]) {
    el.classList.toggle('timer', kind === 'timer');
    el.classList.toggle('dl', kind === 'dl');
  }
  const timerStepTitle = kind === 'timer' ? (state.timer?.stepTitle || '') : '';
  const showTitle = kind === 'dl' || (kind === 'media' && feat('mediaTitle')) || (kind === 'timer' && !!timerStepTitle);
  const wide = showTitle;
  if (wide !== island.classList.contains('c-wide')) {
    island.classList.toggle('c-wide', wide);
    if (typeof positionIsland === 'function') positionIsland();
  }
  let activeTitle = '';
  if (showTitle) {
    if (kind === 'dl') {
      activeTitle = state.dl.title;
    } else if (kind === 'timer') {
      activeTitle = timerStepTitle;
    } else if (qActive) {
      activeTitle = qInfo ? qInfo.title : 'إذاعة القرآن الكريم';
    } else {
      activeTitle = cleanMediaText(state.media.title);
    }
  }
  setCompactTitle(activeTitle);
  const elCTitle = $('.c-title'); if (elCTitle) elCTitle.hidden = !showTitle;
}

// Title between the art and the equalizer; scrolls back and forth when it doesn't fit.
let cTitle = null;
let fitTimer = null;
function setCompactTitle(text) {
  text = cleanMediaText(text) || '';
  if (text === cTitle) return;
  cTitle = text;
  $('#c-title').textContent = text;
  fitCompactTitle();
}
function fitCompactTitle() {
  const box = $('.c-title');
  if (!box) return;
  box.classList.remove('scroll', 'rtl');
  clearTimeout(fitTimer);
  // measure once the pill has finished morphing to its width
  fitTimer = setTimeout(() => {
    const span = $('#c-title');
    if (!span || lastMode !== 'compact') return;
    const over = span.scrollWidth - box.clientWidth;
    const hasRtl = /[\u0600-\u06FF]/.test(span.textContent || '');
    box.style.textAlign = over > 2 ? 'left' : 'center';
    if (over <= 2) return;
    box.classList.toggle('rtl', hasRtl);
    box.style.setProperty('--dist', `${-over - 10}px`);
    box.style.setProperty('--dur', `${Math.max(5, over / 22 + 3)}s`);
    box.classList.add('scroll');
  }, 480);
}
window.addEventListener('island:mode', (e) => {
  if (e.detail.mode === 'compact') fitCompactTitle();
});

// ---------------- hover (main process polls the cursor with hover intent) ----------------
let hoverTimer = null;
bridge.onHover((v) => {
  clearTimeout(hoverTimer);
  if (v) {
    if (state.notificationActive) return;
    if (Date.now() < (window.__novaPettingLockUntil || 0)) return;
    state.hover = true;
    render();
  } else {
    hoverTimer = setTimeout(() => {
      state.hover = false;
      render();
    }, 70);
  }
});

let lastRect = '';
let lastRectSettled = false;
function reportRect(settled = true) {
  let r = getIslandVisualRect();
  // during a scene the card beside the character must take the mouse too
  if (lastMode === 'scene') {
    const c = $('#scene-card').getBoundingClientRect();
    const left = Math.min(r.left, c.left);
    const top = Math.min(r.top, c.top);
    r = { left, top, width: Math.max(r.right, c.right) - left, height: Math.max(r.bottom, c.bottom) - top };
  }
  const isSettled = !!settled && !shell.running;
  const rect = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
  const key = JSON.stringify(rect);
  if (key !== lastRect || (isSettled && !lastRectSettled)) {
    lastRect = key;
    lastRectSettled = isSettled;
    bridge.setRect({ ...rect, settled: isSettled });
  }
}
let rectRaf = 0;
function scheduleReportRect() {
  if (rectRaf) return;
  rectRaf = requestAnimationFrame(() => {
    rectRaf = 0;
    reportRect(!shell.running);
    if (state.moving || state.dragging) scheduleReportRect();
  });
}
window.addEventListener('resize', () => positionIsland());
setTimeout(() => reportRect(true), 0);

bridge.onToggle(() => {
  state.pinned = !state.pinned;
  if (!state.pinned) state.hover = false;
  render();
});

bridge.onFocusToggle?.(() => {
  window.neuroFocus?.toggle();
});

// ---------------- drag to move (docks when dropped at the top edge) ----------------
const NO_DRAG = 'button, input, .slider, .file, .app, .pick, .picker, .clip-item, .shelf-items, .l-notification, .notifs-list, .notif-hist-item';
let press = null;
let justMoved = false;

island.addEventListener('pointerdown', (e) => {
  if (e.target === island) return;
  if (e.button !== 0 || e.target.closest(NO_DRAG)) return;
  press = { x: e.screenX, y: e.screenY, id: e.pointerId };
});
window.addEventListener('pointermove', (e) => {
  if (!press || state.moving) return;
  if (Math.hypot(e.screenX - press.x, e.screenY - press.y) < 5) return; // drag threshold
  state.moving = true;
  island.setPointerCapture(press.id);
  island.classList.add('moving');
  render();
  bridge.dragStart();
});
function endMove() {
  if (state.moving) {
    state.moving = false;
    state.hover = false;
    justMoved = true;
    setTimeout(() => (justMoved = false), 50);
    island.classList.remove('moving');
    bridge.dragEnd();
    render();
  }
  press = null;
}
window.addEventListener('pointerup', endMove);
island.addEventListener('lostpointercapture', endMove);

// a plain click on the collapsed island opens it (also right after a move)
island.addEventListener('click', (e) => {
  if (e.target === island) return;
  if (!justMoved && lastMode === 'toast' && state.toastAction) {
    const act = state.toastAction;
    state.toastAction = null;
    state.toastUntil = 0;
    render();
    act();
    return;
  }
  if (justMoved || lastMode === 'expanded' || lastMode === 'reminder' || lastMode === 'scene' || e.target.closest(NO_DRAG)) return;
  state.hover = true;
  render();
});

// ---------------- placement inside the window ----------------
// Main sends the pill's anchor (top-center) in window coordinates. Each mode is centered
// on it, then pushed back inside the window, so near the bottom or the sides the island
// opens upward / inward instead of off screen. Sizes mirror style.css.
const SIZE_DIMS = {
  s: { expanded: [480, 248], idle: [198, 28], compact: [228, 28] },
  m: { expanded: [560, 290], idle: [224, 30], compact: [256, 30] },
  l: { expanded: [632, 324], idle: [252, 32], compact: [284, 32] }
};
const COMPACT_WIDE_BY_SIZE = { s: 276, m: 312, l: 348 };
const DIMS = {
  idle: [224, 30], meeting: [330, 32], compact: [256, 30], toast: [276, 30], peek: [356, 70], notification: [248, 30], focus: [560, 72], expanded: [560, 290],
};
const TOAST_HUD_DIMS = [176, 26]; // volume / brightness compact HUD
const TOAST_KBD_DIMS = [148, 26]; // keyboard language / Caps Lock compact HUD
const COMPACT_WIDE = COMPACT_WIDE_BY_SIZE.m; // compact with a title (media / download / quran)
const SIZE_EYES_COMPACT = { s: [112, 30], m: [118, 34], l: [130, 36] };
const SIZE_EYES_STAGE = { s: [196, 66], m: [224, 74], l: [252, 82] };
const VDIMS = { ...DIMS, idle: [44, 244], compact: [44, 136], toast: [44, 168] };
let anchor = { x: window.innerWidth / 2, y: 8, docked: false, vertical: false, side: 'right' };

function positionIsland() {
  let [w, h] = (anchor.vertical ? VDIMS : DIMS)[lastMode] || DIMS.idle;
  if (lastMode === 'toast' && !anchor.vertical) {
    if (['vol', 'bright'].includes(state.toast)) [w, h] = TOAST_HUD_DIMS;
    else if (['kbd', 'caps', 'copied'].includes(state.toast)) [w, h] = TOAST_KBD_DIMS;
  }
  if (lastMode === 'idle' && !anchor.vertical && island.classList.contains('eyes') && !island.classList.contains('show-slide')) {
    const currentSize = state.features?.islandSize || 'm';
    const stage = island.classList.contains('nova-stage');
    [w, h] = (stage ? SIZE_EYES_STAGE : SIZE_EYES_COMPACT)[currentSize]
      || (stage ? SIZE_EYES_STAGE.m : SIZE_EYES_COMPACT.m);
  }
  const currentIslandStyle = state.features?.islandStyle || 'pill';
  if (lastMode === 'idle' && !anchor.vertical && !anchor.addr) {
    if (currentIslandStyle === 'line' && !island.classList.contains('nova-preview')) {
      [w, h] = [140, 5];
    }
  }
  if (lastMode === 'meeting' && !anchor.vertical) {
    [w, h] = state.meeting?.drawer ? [400, 268] : [330, 32];
  }
  if (lastMode === 'compact' && !anchor.vertical && island.classList.contains('c-wide')) {
    const currentSize = state.features?.islandSize || 'm';
    w = COMPACT_WIDE_BY_SIZE[currentSize] || COMPACT_WIDE;
  }
  if (lastMode === 'reminder') [w, h] = state.reminderSize;
  if (lastMode === 'notification' && !anchor.vertical && island.classList.contains('notif-hover')) {
    [w, h] = [316, 64];
  }
  if (lastMode === 'focus') {
    const hasTask = island.classList.contains('has-task');
    const hasSubsteps = island.classList.contains('has-substeps');
    const fw = Math.min(DIMS.focus?.[0] || 560, Math.max(460, window.innerWidth - 24));
    [w, h] = [fw, hasTask ? (hasSubsteps ? 186 : 148) : 72];
  }
  // in the browser's address bar: a slim pill, or a thin line while the user types there
  if (anchor.addr && !anchor.vertical && (lastMode === 'idle' || lastMode === 'compact')) {
    [w, h] = anchor.addr === 'line' ? [90, 3] : [anchor.sw, anchor.sh];
  }
  if (lastMode === 'scene') {
    // the body on the right, the card on its left: [card 430][gap 22][body 64], kept inside the window
    const CW = 516;
    const rawLeft = anchor.slot === 'top-right' && Number.isFinite(anchor.rightEdge)
      ? anchor.rightEdge - CW
      : anchor.x - CW / 2;
    const left = Math.min(Math.max(rawLeft, 8), window.innerWidth - CW - 8);
    const top = anchor.docked ? 30 : Math.min(Math.max(anchor.y + 22, 10), window.innerHeight - 130);
    setShellTarget(left + CW - 64, top);
    const card = $('#scene-card');
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top - 14)}px`;
    wake();
    return;
  }
  const W = window.innerWidth;
  const H = window.innerHeight;
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  let x;
  let y;
  if (anchor.vertical) {
    // flush against the screen edge, centered on the anchor, kept inside the window
    x = anchor.side === 'left' ? 0 : W - w;
    y = clamp(anchor.y - h / 2, 4, H - h - 4);
  } else {
    if (anchor.slot === 'top-right' && Number.isFinite(anchor.rightEdge)) {
      x = clamp(anchor.rightEdge - w, 4, W - w - 4);
    } else {
      x = clamp(anchor.x - w / 2, 4, W - w - 4);
    }
    const topBarH = anchor.topBarH || 0;
    const topBarActive = topBarH >= 24 || anchor.slot === 'top-center' || anchor.slot === 'top-right';
    const overlayOnTaskbar = (anchor.onTopTaskbar || anchor.slot === 'top-center' || anchor.slot === 'top-right')
      && feat('topBarOverlay') !== false
      && anchor.topBarOverlay !== false;
    const isBarHeightMode = lastMode === 'idle' || lastMode === 'compact' || lastMode === 'toast' || (lastMode === 'meeting' && !state.meeting?.drawer);
    const isExpandedOverlay = !isBarHeightMode;
    const barInset = (!overlayOnTaskbar && Number.isFinite(anchor.topBarInset) && anchor.topBarInset > 0)
      ? anchor.topBarInset
      : ((!overlayOnTaskbar && topBarActive) ? (topBarH || 36) : 0);
    y = anchor.docked ? 0 : clamp(anchor.y, 0, H - h - 6);
    if (barInset > 0 && isExpandedOverlay) {
      y = clamp(Math.max(y, barInset + 6), 0, H - h - 6);
    } else if (currentIslandStyle === 'notch' || (currentIslandStyle === 'line' && lastMode === 'idle' && (!anchor.slot || anchor.slot === 'auto'))) {
      y = 0;
    } else if (topBarH >= 24 && (anchor.onTopTaskbar || anchor.slot === 'top-center' || anchor.slot === 'top-right') && currentIslandStyle !== 'line') {
      const pillBaseH = 30;
      const originY = clamp(Math.round((topBarH - pillBaseH) / 2), 1, Math.max(1, topBarH - pillBaseH));
      if (isBarHeightMode) {
        y = clamp(Math.round((topBarH - h) / 2), 1, Math.max(1, topBarH - 26));
      } else if (overlayOnTaskbar) {
        y = clamp(originY, 1, H - h - 6);
      }
    }
  }
  setShellTarget(x, y);
  wake(320); // only activates if backdrop image is present
}

bridge.onAnchor((a) => {
  anchor = a;
  island.classList.toggle('addr-slim', a.addr === 'slim');
  island.classList.toggle('addr-line', a.addr === 'line');
  if (a.addr) {
    island.style.setProperty('--sw', `${a.sw}px`);
    island.style.setProperty('--sh', `${a.sh}px`);
  }
  island.classList.toggle('docked', !!a.docked);
  island.classList.toggle('vertical', !!a.vertical);
  island.classList.toggle('side-left', !!a.vertical && a.side === 'left');
  island.classList.toggle('side-right', !!a.vertical && a.side === 'right');
  island.classList.toggle('slot-top-right', !a.vertical && a.slot === 'top-right');
  island.classList.toggle('slot-top-center', !a.vertical && a.slot === 'top-center');
  positionIsland();
});

island.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (e.target.closest('.apps-grid, .file, input')) return;
  bridge.contextMenu();
});

// ---------------- glass backdrop ----------------
const bd = $('#bd');
const bdCtx = bd.getContext('2d');
const off = document.createElement('canvas');
const offCtx = off.getContext('2d');
let fadeFrames = 0;

function sizeCanvases() {
  [bd, off].forEach((c) => {
    c.width = window.innerWidth;
    c.height = window.innerHeight;
  });
  bd.style.width = `${window.innerWidth}px`;
  bd.style.height = `${window.innerHeight}px`;
}
sizeCanvases();
window.addEventListener('resize', sizeCanvases);

bridge.onBackdrop((url) => {
  const img = new Image();
  img.onload = () => {
    hasBackdropImage = true;
    const { width: w, height: h } = off;
    offCtx.filter = 'none';
    offCtx.drawImage(img, 0, 0, w, h);
    offCtx.filter = 'blur(22px) saturate(180%) brightness(.92)';
    offCtx.drawImage(img, -24, -24, w + 48, h + 48);
    fadeFrames = 10;
    wake(300);
  };
  img.src = url;
});

const segThumb = $('.seg-thumb');
const PRIMARY_TAB_ORDER = ['downloads', 'media', 'prayer', 'focus', 'apps', 'shelf', 'system', 'notifs'];
const INLINE_TAB_LIMIT = 5;

function closeMoreTabsPopover() {
  const pop = $('#more-tabs-popover');
  const btn = $('#more-tabs-btn');
  if (pop && !pop.hidden) pop.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function syncMoreTabsState() {
  const moreBtn = $('#more-tabs-btn');
  const moreLabel = $('#more-tabs-label');
  const moreBadge = $('#more-tabs-badge');
  const pop = $('#more-tabs-popover');
  const activeTab = $('.tab.active');
  const activeIsOverflowed = Boolean(
    activeTab && !activeTab.hidden && activeTab.classList.contains('tab-overflowed') && moreBtn && !moreBtn.hidden
  );

  if (moreBtn) {
    moreBtn.classList.toggle('active', activeIsOverflowed);
    const labelText = activeIsOverflowed
      ? (activeTab.querySelector('span')?.textContent || activeTab.getAttribute('aria-label') || '')
      : '';
    if (moreLabel) moreLabel.textContent = labelText;
    moreBtn.title = activeIsOverflowed ? `More tabs (${labelText})` : 'More tabs';
  }

  let hasOverflowBadge = false;
  if (pop) {
    pop.querySelectorAll('.more-tab-item').forEach((item) => {
      const t = item.dataset.tab;
      const srcBtn = $(`.tab[data-tab="${t}"]`);
      const isAct = t === state.tab;
      const badgeOn = Boolean(srcBtn?.querySelector('.badge.on'));
      if (badgeOn) hasOverflowBadge = true;
      item.classList.toggle('active', isAct);
      item.setAttribute('aria-current', isAct ? 'page' : 'false');
      item.querySelector('.more-tab-badge')?.classList.toggle('on', badgeOn);
    });
  }
  moreBadge?.classList.toggle('on', hasOverflowBadge);
  if (!$('#island')?.classList.contains('expanded')) closeMoreTabsPopover();
}

let lastTabLabelMeasureKey = '';
function syncTabLabelWidths(force = false) {
  const segEl = $('.topbar .seg');
  if (!segEl) return;
  const isSmall = document.body.classList.contains('size-s');
  const manySmall = segEl.classList.contains('many-tabs') && isSmall;
  const maxLabelW = manySmall ? 48 : (isSmall ? 56 : 68);
  const key = `${document.documentElement.lang || 'ar'}|${document.documentElement.dataset.size || 'm'}|${manySmall ? 1 : 0}`;
  if (!force && key === lastTabLabelMeasureKey) return;
  const btns = segEl.querySelectorAll('.tab, .more-tabs-btn');
  const spans = [];
  btns.forEach((b) => {
    const sp = b.querySelector('span');
    if (sp) spans.push({ b, sp, prevW: sp.style.width });
  });
  if (!spans.length) return;
  spans.forEach(({ sp }) => {
    sp.style.transition = 'none';
    sp.style.transform = 'none';
    sp.style.width = 'max-content';
  });
  const measured = spans.map(({ sp }) => Math.min(maxLabelW, Math.ceil(sp.getBoundingClientRect().width) + 2));
  spans.forEach(({ b, sp, prevW }, idx) => {
    const w = Math.max(0, measured[idx] || 0);
    sp.style.width = prevW;
    sp.style.transform = '';
    sp.style.transition = '';
    if (w > 0) {
      b.dataset.lblW = String(w);
      sp.style.setProperty('--lbl-w', `${w}px`);
    }
  });
  if (measured.some((w) => w > 0)) lastTabLabelMeasureKey = key;
}

if (document.fonts?.ready) {
  document.fonts.ready.then(() => {
    lastTabLabelMeasureKey = '';
    syncTabLabelWidths(true);
    if (lastMode === 'expanded') placeSegThumb(true);
  }).catch(() => {});
}

function placeSegThumb(instant = false) {
  syncMoreTabsState();
  syncTabLabelWidths();
  const a = $('.tab.active');
  const moreBtn = $('#more-tabs-btn');
  const target = (a && !a.hidden && a.classList.contains('tab-overflowed') && moreBtn && !moreBtn.hidden)
    ? moreBtn
    : (a && !a.hidden ? a : null);
  if (!target || !segThumb) {
    if (segThumb) segThumb.style.width = '0px';
    return;
  }
  const applyThumbRect = (leftPx, widthPx) => {
    if (instant) segThumb.style.setProperty('transition', 'none', 'important');
    segThumb.style.width = `${widthPx}px`;
    segThumb.style.transform = `translate3d(${leftPx}px, 0, 0)`;
    if (instant) {
      void segThumb.offsetWidth;
      segThumb.style.removeProperty('transition');
    }
  };
  const segEl = target.parentElement;
  if (segEl) {
    const segStyle = getComputedStyle(segEl);
    const isRtlSeg = segStyle.direction === 'rtl';
    const gap = parseFloat(segStyle.gap || segStyle.columnGap) || 0;
    const children = Array.from(segEl.children).filter(
      (el) => el !== segThumb && !el.hidden && !el.classList.contains('tab-overflowed')
    );
    const ordered = isRtlSeg ? [...children].reverse() : children;
    const padStart = parseFloat(segStyle.paddingLeft) || 3;
    const isSmall = document.body.classList.contains('size-s');
    const manySmall = segEl.classList.contains('many-tabs') && isSmall;
    const maxLabelW = manySmall ? 48 : (isSmall ? 56 : 68);
    const defaultIdleW = manySmall ? 24 : 28;
    const settledIconW = isSmall ? 13 : 14;
    const activeGap = manySmall ? 3 : (isSmall ? 4 : 5);
    const activePadX = manySmall ? 14 : (isSmall ? 18 : 20);
    let settledLeft = padStart;
    let settledWidth = 0;
    for (const btn of ordered) {
      if (btn === target) {
        const minW = defaultIdleW;
        const icon = btn.querySelector('svg');
        const label = btn.querySelector('span');
        const iconW = icon ? settledIconW : 0;
        const measuredLblW = Number(btn.dataset.lblW) || (label ? Math.ceil(label.scrollWidth) : 0);
        const labelW = Math.min(maxLabelW, measuredLblW);
        const btnGap = (iconW > 0 && labelW > 0) ? activeGap : 0;
        settledWidth = Math.max(minW, Math.round(iconW + btnGap + labelW + activePadX));
        break;
      }
      const btnW = btn.classList.contains('more-tabs-btn') && !btn.classList.contains('active') && btn.offsetWidth > 0
        ? btn.offsetWidth
        : defaultIdleW;
      settledLeft += btnW + gap;
    }
    if (settledWidth > 0) {
      applyThumbRect(settledLeft, settledWidth);
      return;
    }
  }
  if (!target.offsetWidth) {
    segThumb.style.width = '0px';
    return;
  }
  applyThumbRect(target.offsetLeft, target.offsetWidth);
}

function positionMoreTabsPopover() {
  const topbar = $('.topbar');
  const btn = $('#more-tabs-btn');
  const pop = $('#more-tabs-popover');
  if (!topbar || !btn || !pop) return;
  const tbRect = topbar.getBoundingClientRect();
  const btnRect = btn.getBoundingClientRect();
  const popWidth = Math.max(pop.offsetWidth || 156, 156);
  const idealLeft = btnRect.left - tbRect.left + (btnRect.width - popWidth) / 2;
  const maxLeft = Math.max(8, tbRect.width - popWidth - 8);
  pop.style.left = `${Math.round(Math.max(8, Math.min(maxLeft, idealLeft)))}px`;
}

function initMoreTabsController() {
  const btn = $('#more-tabs-btn');
  const pop = $('#more-tabs-popover');
  if (!btn || !pop || btn.dataset.wired) return;
  btn.dataset.wired = '1';

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = pop.hidden;
    if (opening) {
      syncMoreTabsState();
      pop.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      positionMoreTabsPopover();
    } else {
      closeMoreTabsPopover();
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) {
      closeMoreTabsPopover();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) {
      closeMoreTabsPopover();
      btn.focus();
    }
  });

  // Mirror live badge state changes (e.g. notification dot) into #more-tabs-badge.
  const badgeObserver = new MutationObserver(() => syncMoreTabsState());
  $$('.tab .badge').forEach((badge) => {
    badgeObserver.observe(badge, { attributes: true, attributeFilter: ['class'] });
  });
}

// The backdrop frame loop runs strictly when a captured backdrop exists and moves/fades.
// Media progress runs on a lightweight 250ms interval ONLY while the Music view is open and playing.
let mediaProgressTimer = null;
let lastViewStateKey = '';

function syncViewState() {
  const systemActive = lastMode === 'expanded' && state.tab === 'system';
  const idleStatsActive = lastMode === 'idle' && typeof feat === 'function' && !!feat('slideStats');
  const key = `${systemActive ? 1 : 0}|${idleStatsActive ? 1 : 0}`;
  if (key === lastViewStateKey) return;
  lastViewStateKey = key;
  bridge.setViewState?.({ systemActive, idleStatsActive });
}

function syncMediaProgressTimer() {
  const active =
    lastMode === 'expanded' &&
    state.tab === 'media' &&
    !isQuranActive() &&
    !!state.media?.has &&
    !!state.media?.playing &&
    state.media?.dur > 0;
  if (active) {
    if (!mediaProgressTimer) {
      tickProgress();
      mediaProgressTimer = setInterval(tickProgress, 250);
    }
  } else if (mediaProgressTimer) {
    clearInterval(mediaProgressTimer);
    mediaProgressTimer = null;
  }
}

function wake(ms = 320) {
  if (!hasBackdropImage) return;
  awakeUntil = Math.max(awakeUntil, performance.now() + ms);
  startFrameLoop();
}

function frame(now) {
  const shellBusy = stepShell(now);
  let bdBusy = false;
  if (hasBackdropImage) {
    const r = getIslandVisualRect();
    bd.style.transform = `translate(${-r.left}px, ${-r.top}px)`;
    if (fadeFrames > 0) {
      bdCtx.globalAlpha = fadeFrames === 1 ? 1 : 0.22;
      bdCtx.drawImage(off, 0, 0);
      fadeFrames--;
    }
    bdBusy = fadeFrames > 0 || state.moving || performance.now() < awakeUntil;
  }
  if (shellBusy || bdBusy) {
    requestAnimationFrame(frame);
  } else {
    frameRunning = false;
    shell.last = 0;
  }
}

// ---------------- tabs ----------------
let tabHoverTimer = null;
let viewLeaveTimer = 0;
let lastWinPointerAt = 0;
let segLastMoveAt = 0;
let segLastX = 0;
let segMoveSpeed = 0;

window.addEventListener('pointermove', (e) => {
  const now = performance.now();
  lastWinPointerAt = now;
  if (e.target.closest?.('.seg')) {
    if (segLastMoveAt > 0) {
      const dt = Math.max(1, now - segLastMoveAt);
      segMoveSpeed = Math.abs(e.clientX - segLastX) / dt;
    }
    segLastMoveAt = now;
    segLastX = e.clientX;
  }
}, { passive: true });
$('.topbar .seg')?.addEventListener('pointerleave', () => {
  clearTimeout(tabHoverTimer);
});

$$('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    clearTimeout(tabHoverTimer);
    closeMoreTabsPopover();
    selectTab(btn.dataset.tab);
    btn.blur();
  });
  btn.addEventListener('pointerenter', () => {
    if (btn.dataset.tab === state.tab) return;
    const now = performance.now();
    // Ignore phantom enters caused when sibling buttons shift under a stationary cursor
    if (lastWinPointerAt > 0 && now - lastWinPointerAt > 95) return;
    clearTimeout(tabHoverTimer);
    const delay = segMoveSpeed > 0.7 ? 56 : 22;
    tabHoverTimer = setTimeout(() => {
      closeMoreTabsPopover();
      selectTab(btn.dataset.tab);
    }, delay);
  });
  btn.addEventListener('pointerleave', () => {
    clearTimeout(tabHoverTimer);
  });
});

function selectTab(tab) {
  if (tab === 'timer') {
    window.setFocusSubMode?.('pomodoro');
    tab = 'focus';
  }
  const prevTab = state.tab;
  const nextView = $(`#v-${tab}`);
  if (prevTab === tab && nextView?.classList.contains('active')) return;

  const prevBtn = $(`.tab[data-tab="${prevTab}"]`);
  const nextBtn = $(`.tab[data-tab="${tab}"]`);
  let dir = 1;
  if (prevBtn && nextBtn && !prevBtn.hidden && !nextBtn.hidden) {
    const px = prevBtn.getBoundingClientRect().left;
    const nx = nextBtn.getBoundingClientRect().left;
    if (Math.abs(nx - px) > 1) dir = nx > px ? 1 : -1;
  }

  state.tab = tab;
  $$('.tab').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on);
  });

  const vp = $('#views-viewport');
  if (vp) vp.style.setProperty('--tab-dir', String(dir));
  const prevView = $('.view.active');
  clearTimeout(viewLeaveTimer);
  $$('.view.leaving').forEach((v) => {
    if (v !== prevView) v.classList.remove('leaving');
  });
  if (nextView) nextView.classList.remove('leaving');
  if (prevView && prevView !== nextView) {
    prevView.classList.remove('active');
    prevView.classList.add('leaving');
    viewLeaveTimer = setTimeout(() => {
      prevView.classList.remove('leaving');
    }, 175);
  }
  $$('.view').forEach((v) => {
    if (v !== prevView) v.classList.toggle('active', v === nextView);
  });

  if (tab === 'notifs') {
    notifUnread = false;
    $('#notifs-badge')?.classList.remove('on');
    renderNotifHistory?.();
  }
  syncViewState();
  syncMediaProgressTimer();
  schedulePlaceSegThumb();
  window.dispatchEvent(new CustomEvent('island:tab', { detail: { tab } }));
}

let segThumbRaf = 0;
function schedulePlaceSegThumb() {
  if (segThumbRaf) return;
  segThumbRaf = requestAnimationFrame(() => {
    segThumbRaf = 0;
    placeSegThumb(false);
  });
}

// ---------------- clock & compact vertical card (Image 2 reference) ----------------
let lastClockKey = '';
function tickClock(force = false) {
  const d = new Date();
  const isAr = (state.features?.appLang || 'ar') === 'ar';
  const adj = Number(state.features?.hijriAdjust) || 0;
  const clockKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}|${isAr ? 1 : 0}|${adj}`;
  if (!force && clockKey === lastClockKey) return;
  lastClockKey = clockKey;
  
  // 1. Clock (e.g. 6:17 AM - AM/PM strictly on right)
  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  
  // 2. Authentic Hijri Date via Um Al-Qura with moon sighting adjustment
  // User Requirement: "التاريخ .. الهجري دايما عربي" (Hijri Date is ALWAYS in authentic Arabic script)
  const hijriDate = new Date(d);
  if (adj) hijriDate.setDate(hijriDate.getDate() + adj);

  let hijriStr = '';
  let hijriShortStr = '';
  try {
    // Format clearly in authentic Arabic calligraphy: "2 جمادى الآخرة 1448 هـ" (Day first strictly)
    const f = new Intl.DateTimeFormat('ar-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(hijriDate);
    hijriStr = f.includes('هـ') ? f : `${f} هـ`;
    hijriShortStr = new Intl.DateTimeFormat('ar-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric',
      month: 'long'
    }).format(hijriDate);
  } catch {
    hijriStr = '2 جمادى الآخرة 1448 هـ';
    hijriShortStr = '2 جمادى الآخرة';
  }

  // 3. Gregorian Date matching selected language (full for idle/tooltip, compact for topbar)
  const gregStr = isAr
    ? d.toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    : d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  const gregShortStr = isAr
    ? d.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  // Update Compact Card with sub-scaled, colored AM/PM and crisp 2-row date strip
  const xClock = $('#x-clock');
  if (xClock) {
    xClock.innerHTML = `<span id="x-clock-time" class="c-digits">${hour12}:${minutes}</span><span id="x-clock-ampm" class="c-meridian">${ampm}</span>`;
  }
  const xHijri = $('#x-hijri');
  if (xHijri) {
    xHijri.dir = 'rtl';
    xHijri.innerHTML = `<bdi dir="rtl">${hijriShortStr}</bdi>`;
  }
  const xDate = $('#x-date');
  if (xDate) {
    xDate.dir = isAr ? 'rtl' : 'ltr';
    xDate.innerHTML = `<bdi dir="${isAr ? 'rtl' : 'ltr'}">${gregShortStr}</bdi>`;
  }

  const clockCard = $('#clock-card');
  if (clockCard) {
    clockCard.dir = isAr ? 'rtl' : 'ltr';
    clockCard.title = `${hijriStr} · ${gregStr}`;
  }

  // Sync other views if present
  if ($('#i-time')) $('#i-time').innerHTML = `<span class="i-digits">${hour12}:${minutes}</span> <span class="i-meridian">${ampm}</span>`;
  const isArLang = state.features?.appLang ? state.features.appLang === 'ar' : (document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl');
  const idleDateStr = d.toLocaleDateString(isArLang ? 'ar-EG-u-nu-latn' : 'en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
  if ($('#i-date')) $('#i-date').textContent = idleDateStr;
  if ($('#v-time')) $('#v-time').textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  if ($('#v-day')) $('#v-day').textContent = d.toLocaleDateString([], { weekday: 'short', day: 'numeric' });
}
tickClock();
setInterval(tickClock, 1000);

// ---------------- idle pill: rotates clock/weather, CPU/RAM and the next prayer ----------------
let infoSlide = 0;
let slideIntervalTimer = null;
function resetSlideTimer() {
  if (slideIntervalTimer) clearInterval(slideIntervalTimer);
  const sec = (state.features?.slideInterval !== undefined) ? Number(state.features.slideInterval) : 15;
  if (sec <= 0) return; // 0 = fixed slide (no rotation)
  slideIntervalTimer = setInterval(() => {
    if (lastMode !== 'idle') return;
    showSlide(infoSlide + 1);
  }, sec * 1000);
}
resetSlideTimer();

// Shows the n-th slide among those turned on; with all of them off the clock stays.
// If novaEyes is enabled and rotation is active, gracefully rotates between Nova and info slides
let slideStep = 0;
function showSlide(n) {
  const all = [...$$('.info-slide')];
  let slides = all.filter((s) => !s.hidden && !s.classList.contains('off'));
  if (!slides.length) slides = [all[0]];

  const hasEyes = feat('novaEyes') && !anchor.vertical;
  if (hasEyes && slides.length > 0) {
    slideStep = n % (slides.length + 1);
    if (slideStep === 0) {
      island.classList.remove('show-slide');
    } else {
      island.classList.add('show-slide');
      infoSlide = (slideStep - 1) % slides.length;
      all.forEach((s) => s.classList.toggle('on', s === slides[infoSlide]));
    }
  } else {
    island.classList.remove('show-slide');
    infoSlide = n % slides.length;
    all.forEach((s) => s.classList.toggle('on', s === slides[infoSlide]));
  }
  if (typeof positionIsland === 'function') positionIsland();
}

bridge.onStats((s) => {
  const set = (id, v) => {
    $(`#i-${id}`).textContent = `${Math.round(v * 100)}%`;
    const bar = $(`#i-${id}-bar`);
    bar.style.width = `${Math.round(v * 100)}%`;
    bar.classList.toggle('warn', v >= 0.7 && v < 0.9);
    bar.classList.toggle('hot', v >= 0.9);
  };
  set('cpu', s.cpu);
  set('ram', s.ram);
  $('#v-cpu').textContent = `${Math.round(s.cpu * 100)}%`;
  $('#v-ram').textContent = `${Math.round(s.ram * 100)}%`;
});

// ---------------- sliders ----------------
function makeSlider(el, { onInput, onCommit } = {}) {
  const fill = el.querySelector('.fill');
  let value = 0;
  let dragging = false;
  const set = (v) => {
    value = Math.max(0, Math.min(1, v));
    fill.style.width = `${value * 100}%`;
    el.setAttribute('aria-valuenow', Math.round(value * 100));
  };
  const at = (e) => {
    const r = el.getBoundingClientRect();
    if (!r.width) return 0;
    const isRtl = window.getComputedStyle(el).direction === 'rtl';
    const ratio = (e.clientX - r.left) / r.width;
    return isRtl ? 1 - ratio : ratio;
  };
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    dragging = true;
    el.classList.add('drag');
    try { el.setPointerCapture(e.pointerId); } catch {}
    set(at(e));
    onInput?.(value);
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    e.stopPropagation();
    set(at(e));
    onInput?.(value);
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('drag');
    try { el.releasePointerCapture(e.pointerId); } catch {}
    onCommit?.(value);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  return { set, get dragging() { return dragging; } };
}

function throttle(fn, ms) {
  let last = 0;
  let timer = null;
  return (...args) => {
    const wait = ms - (Date.now() - last);
    clearTimeout(timer);
    if (wait <= 0) {
      last = Date.now();
      fn(...args);
    } else {
      timer = setTimeout(() => { last = Date.now(); fn(...args); }, wait);
    }
  };
}

// ---------------- media ----------------
const APP_NAMES = {
  spotify: 'Spotify', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', opera: 'Opera',
  vlc: 'VLC', zunemusic: 'Media Player', microsoftmediaplayer: 'Media Player', applemusic: 'Apple Music',
  brave: 'Brave', telegram: 'Telegram', whatsapp: 'WhatsApp', youtube: 'YouTube',
};
function appName(id) {
  if (!id) return '';
  const raw = id.split('!').pop().split('\\').pop().replace(/\.exe$/i, '');
  // Filter out raw hexadecimal IDs (e.g. 308046B0AF4A3462) or GUIDs
  if (/^[0-9a-fA-F_-]{10,}$/.test(raw) || /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}/.test(raw)) {
    return 'HyperNova';
  }
  const key = raw.toLowerCase().replace(/[^a-z]/g, '');
  for (const k of Object.keys(APP_NAMES)) if (key.includes(k)) return APP_NAMES[k];
  const cleaned = raw.split('.').pop();
  return /^[0-9a-fA-F_-]{10,}$/.test(cleaned) ? 'HyperNova' : cleaned;
}

function setAccent(r, g, b) {
  document.documentElement.style.setProperty('--accent-rgb', `${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}`);
}

function setAccentFromImage(img) {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 24;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 24, 24);
    const px = ctx.getImageData(0, 0, 24, 24).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < px.length; i += 4) {
      const max = Math.max(px[i], px[i + 1], px[i + 2]);
      const min = Math.min(px[i], px[i + 1], px[i + 2]);
      if (max < 50 || max - min < 30) continue; // skip dark / grey pixels
      const wgt = max - min; // favour saturated pixels
      r += px[i] * wgt; g += px[i + 1] * wgt; b += px[i + 2] * wgt; n += wgt;
    }
    if (!n) return setAccent(220, 220, 230);
    r /= n; g /= n; b /= n;
    const k = 235 / Math.max(r, g, b); // lift so the accent reads on dark glass
    setAccent(Math.min(255, r * k), Math.min(255, g * k), Math.min(255, b * k));
  } catch {}
}

// Gradient tile with a note, used until (or when) the player provides no artwork.
function placeholderArt(seed) {
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const ctx = c.getContext('2d');
  let h = 210;
  for (const ch of seed || '') h = (h * 31 + ch.charCodeAt(0)) % 360;
  const g = ctx.createLinearGradient(0, 0, 160, 160);
  g.addColorStop(0, `hsl(${h}, 70%, 58%)`);
  g.addColorStop(1, `hsl(${(h + 45) % 360}, 65%, 28%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 160, 160);
  ctx.translate(32, 32);
  ctx.scale(4, 4);
  ctx.fillStyle = 'rgba(255,255,255,.88)';
  ctx.fill(new Path2D('M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6Z'));
  return c.toDataURL('image/png');
}

function setArt(url) {
  ['#c-art', '#vc-art', '#p-art', '#m-art', '#m-art-glow'].forEach((s) => ($(s).src = url));
  const img = new Image();
  img.onload = () => setAccentFromImage(img);
  img.src = url;
}

function setPlayingUI(playing) {
  const view = $('#v-media');
  view.classList.toggle('playing', playing);
  view.classList.toggle('paused', state.media.has && !playing);
  $$('.eq').forEach((e) => e.classList.toggle('paused', !playing));
}

// True while the user is looking at the player itself (e.g. the YouTube tab in Chrome),
// so the island doesn't repeat what is already on screen.
const BROWSERS = ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi'];
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
function isMediaInFront(m) {
  if (!m.has || !m.fgProc) return false;
  const proc = m.fgProc.toLowerCase();
  const appId = (m.app || '').toLowerCase();
  const sameApp = appId.includes(proc) || (proc === 'firefox' && appId === '308046b0af4a39cb');
  if (!sameApp) return false;
  if (!BROWSERS.includes(proc)) return true;
  // browsers: only when the active tab is the one playing
  const title = norm(m.fgTitle);
  return (!!m.title && title.includes(norm(m.title))) || title.includes('youtube');
}

let lastTrack = null;
let hasRealArt = false;

function cleanMediaText(s) {
  if (!s) return '';
  return s.replace(/[\uFFFD?]{2,}/g, '').trim() || s;
}

function isQuranActive() {
  if (window.quranRadio?.state) return !!window.quranRadio.state.isRadioMode;
  try {
    const s = JSON.parse(localStorage.getItem('hypernova_quran_radio_v2') || '{}');
    return !!s.isRadioMode;
  } catch {
    return false;
  }
}

function renderMediaTrack() {
  if (isQuranActive()) return;
  const m = state.media;
  if (!m) return;
  const isAr = document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl';
  const cleanTitle = cleanMediaText(m.title) || (isAr ? 'مقطع صوتي' : 'Unknown Track');
  const cleanArtist = cleanMediaText(m.artist || m.album || appName(m.app));

  if (m.has) {
    $('#m-title').textContent = $('#p-title').textContent = cleanTitle;
    $('#m-artist').textContent = $('#p-artist').textContent = cleanArtist;
    $('#p-eyebrow').textContent = appName(m.app) ? `Now Playing · ${appName(m.app)}` : (isAr ? 'قيد التشغيل' : 'Now Playing');
  }
  const idleText = isAr ? 'جاهز للعمل' : 'Idle';
  $('#x-app-name').textContent = m.has ? appName(m.app) || (isAr ? 'وسائط' : 'Media') : idleText;
  if (m.thumb) {
    setArt(`data:image/png;base64,${m.thumb}`);
  } else if (m.has) {
    setArt(placeholderArt(cleanTitle + (m.app || '')));
  }
  $('#v-media').classList.toggle('browser-src', m.has && BROWSERS.some((b) => (m.app || '').toLowerCase().includes(b)) && !(m.app || '').toLowerCase().includes('firefox'));
  $('#v-media').classList.toggle('none', !m.has);
  setPlayingUI(!!m.playing);
  $('#m-progress').classList.toggle('hidden', !(m.dur > 0));
}
window.renderMediaTrack = renderMediaTrack;

let lastUiMediaKey = '';
let lastThumbKey = '';
let lastQuranRenderKey = '';

bridge.onMedia((m) => {
  if (m.error) return;
  const isQuranRadio = isQuranActive();
  if (isQuranRadio) {
    // Keep Quran Radio in foreground without rebuilding DOM or overwriting track info
    handleVolume(m);
    handleBrightness(m);
    const qKey = `${isQuranPlaying() ? 1 : 0}|${m.has ? 1 : 0}|${m.playing ? 1 : 0}`;
    if (qKey !== lastQuranRenderKey) {
      lastQuranRenderKey = qKey;
      render();
    }
    return;
  }
  lastQuranRenderKey = '';
  const lock = state.playLock;
  if (lock && Date.now() < lock.until && m.has && m.playing !== lock.value) {
    m.playing = lock.value;
    m.pos = mediaPos();
  } else if (lock && m.playing === lock.value) {
    state.playLock = null;
  }
  const prevPos = state.media?.pos;
  state.media = m;
  state.mediaAt = performance.now();
  state.mediaFront = isMediaInFront(m);

  const cleanTitle = cleanMediaText(m.title);
  const cleanArtist = cleanMediaText(m.artist);
  const key = m.has ? `${cleanTitle}|${cleanArtist}|${m.app}` : null;
  if (key !== lastTrack) {
    if (key && lastTrack && cleanTitle && !state.mediaFront && feat('trackPeek')) {
      state.peekUntil = Date.now() + 3200;
      setTimeout(render, 3300);
    }
    lastTrack = key;
    hasRealArt = false;
    lastThumbKey = '';
    if (key) setArt(placeholderArt(cleanTitle + m.app));
  }
  if (m.thumb) {
    const thumbKey = `${key || ''}|${m.thumb.length}|${m.thumb.slice(0, 24)}`;
    if (thumbKey !== lastThumbKey) {
      lastThumbKey = thumbKey;
      hasRealArt = true;
      setArt(`data:image/png;base64,${m.thumb}`);
    }
  }

  const isAr = document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl';
  const uiKey = m.has
    ? `${cleanTitle}|${cleanArtist}|${cleanMediaText(m.album)}|${m.app || ''}|${m.playing ? 1 : 0}|${m.dur > 0 ? 1 : 0}|${isAr ? 1 : 0}|${state.mediaFront ? 1 : 0}`
    : `none|${isAr ? 1 : 0}`;
  const uiChanged = uiKey !== lastUiMediaKey;

  if (uiChanged) {
    lastUiMediaKey = uiKey;
    if (m.has) {
      $('#m-title').textContent = $('#p-title').textContent = cleanTitle || 'Unknown';
      const sub = cleanArtist || cleanMediaText(m.album) || appName(m.app);
      $('#m-artist').textContent = $('#p-artist').textContent = sub;
      $('#p-eyebrow').textContent = appName(m.app) ? `Now Playing · ${appName(m.app)}` : (isAr ? 'قيد التشغيل' : 'Now Playing');
    }
    const idleText = isAr ? 'جاهز للعمل' : 'Idle';
    $('#x-app-name').textContent = m.has ? appName(m.app) || (isAr ? 'وسائط' : 'Media') : idleText;
    $('#v-media').classList.toggle('browser-src', m.has && BROWSERS.some((b) => (m.app || '').toLowerCase().includes(b)) && !(m.app || '').toLowerCase().includes('firefox'));
    $('#v-media').classList.toggle('none', !m.has);
    setPlayingUI(!!m.playing);
    $('#m-progress').classList.toggle('hidden', !(m.dur > 0));
  }

  handleVolume(m);
  handleBrightness(m);
  if (uiChanged) {
    render();
    syncMediaProgressTimer();
  } else if (lastMode === 'expanded' && state.tab === 'media' && m.has && m.dur > 0 && m.pos !== prevPos) {
    tickProgress();
  }
});

function mediaPos() {
  const m = state.media;
  let pos = m.pos || 0;
  if (m.playing) pos += (performance.now() - state.mediaAt) / 1000;
  return Math.min(pos, m.dur || 0);
}

let seekLockUntil = 0;
const seek = makeSlider($('#m-bar'), {
  onInput: (v) => {
    if (window.quranRadio?.state?.isRadioMode) {
      if (window.quranRadio.state.isLiveStream) return;
      const dur = window.quranRadio.primaryAudio?.duration || 0;
      if (dur > 0) {
        const pos = v * dur;
        $('#m-pos').textContent = fmt(pos);
        $('#m-dur').textContent = `-${fmt(Math.max(0, dur - pos))}`;
      }
      return;
    }
    const m = state.media;
    if (!m.has || !(m.dur > 0)) return;
    const pos = v * m.dur;
    $('#m-pos').textContent = fmt(pos);
    $('#m-dur').textContent = `-${fmt(m.dur - pos)}`;
  },
  onCommit: (v) => {
    if (window.quranRadio?.state?.isRadioMode) {
      if (window.quranRadio.state.isLiveStream) return;
      const dur = window.quranRadio.primaryAudio?.duration || 0;
      if (dur > 0 && window.quranRadio.primaryAudio) {
        window.quranRadio.primaryAudio.currentTime = v * dur;
      }
      return;
    }
    const m = state.media;
    if (!m.has || !(m.dur > 0)) return;
    const sec = v * m.dur;
    bridge.mediaCmd(`seek ${sec.toFixed(1)}`);
    state.media.pos = sec;
    state.mediaAt = performance.now();
    seekLockUntil = Date.now() + 1500;
  },
});

function tickProgress() {
  if (window.quranRadio?.state?.isRadioMode) return;
  const m = state.media;
  if (!m.has || !(m.dur > 0)) return;
  const pos = seek.dragging ? parseFloat($('#m-bar').getAttribute('aria-valuenow')) / 100 * m.dur : mediaPos();
  $('#m-pos').textContent = fmt(pos);
  $('#m-dur').textContent = `-${fmt(m.dur - pos)}`;
  if (!seek.dragging && Date.now() > seekLockUntil) seek.set(pos / m.dur);
}

$$('[data-cmd]').forEach((btn) =>
  btn.addEventListener('click', (e) => {
    const cmd = btn.dataset.cmd;
    if (window.quranRadio && window.quranRadio.state && window.quranRadio.state.isRadioMode) {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (cmd === 'toggle') {
        window.quranRadio.togglePlayPause();
      } else if (cmd === 'prev') {
        window.quranRadio.previousAyah();
      } else if (cmd === 'next') {
        window.quranRadio.nextAyah();
      }
      return;
    }
    bridge.mediaCmd(cmd);
    if (cmd === 'toggle' && state.media.has) {
      // optimistic UI; hold it until the player reports the new state (it lags ~0.5 s),
      // otherwise the island morphs back and forth for a moment
      state.media.pos = mediaPos();
      state.mediaAt = performance.now();
      state.media.playing = !state.media.playing;
      state.playLock = { value: state.media.playing, until: Date.now() + 1800 };
      setPlayingUI(state.media.playing);
      render();
    }
  })
);

// ---------------- mini player ----------------
const pipBtn = $('#pip-btn');
function flashError(text) {
  const el = $('#m-artist');
  const prev = el.textContent;
  el.textContent = text;
  el.classList.add('err');
  setTimeout(() => {
    el.classList.remove('err');
    el.textContent = prev;
  }, 3500);
}
pipBtn.addEventListener('click', async () => {
  const m = state.media;
  if (!m.has || pipBtn.classList.contains('busy')) return;
  pipBtn.classList.add('busy');
  const res = await bridge.miniOpen({ app: m.app, title: m.title, pos: mediaPos(), playing: !!m.playing });
  pipBtn.classList.remove('busy');
  if (!res?.ok) {
    flashError(res?.error === 'no-url' ? "Couldn't find this video's YouTube link" : 'Works with YouTube in Chrome, Edge or Brave');
    return;
  }
  state.hover = false;
  state.pinned = false;
  render();
});

// ---------------- volume ----------------
function volIconClass(el, vol, muted) {
  el.classList.toggle('vol-mute', muted || vol === 0);
  el.classList.toggle('vol-low', !muted && vol > 0 && vol < 0.4);
}

const sendVol = throttle((v) => bridge.mediaCmd(`vol ${v.toFixed(3)}`), 60);
function setVolume(v) {
  state.vol = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  state.muted = false;
  state.volLockUntil = Date.now() + 900;
  volSlider.set(state.vol);
  showVolPct(state.vol, false);
  const radioActive = !!(window.quranRadio && window.quranRadio.state?.isRadioMode);
  if (!radioActive) {
    sendVol(state.vol);
  }
  if (window.quranRadio && window.quranRadio.primaryAudio) {
    try {
      window.quranRadio.state.volume = state.vol;
      window.quranRadio.saveState?.();
      window.quranRadio.primaryAudio.volume = state.vol;
      window.quranRadio.primaryAudio.muted = state.vol === 0;
    } catch (e) {}
  }
}
function showVolPct(vol, muted) {
  volIconClass($('.vol'), vol, muted);
  const isAr = document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl';
  $('#vol-pct').textContent = muted ? (isAr ? 'صامت' : 'Muted') : `${Math.round(vol * 100)}%`;
}
const volSlider = makeSlider($('#vol-slider'), { onInput: setVolume });

$('#vol-btn').addEventListener('click', () => {
  state.muted = !state.muted;
  state.volLockUntil = Date.now() + 900;
  showVolPct(state.vol ?? 0, state.muted);
  const radioActive = !!(window.quranRadio && window.quranRadio.state?.isRadioMode);
  if (!radioActive) {
    bridge.mediaCmd('mute');
  }
  if (window.quranRadio && window.quranRadio.primaryAudio) {
    try {
      window.quranRadio.primaryAudio.muted = state.muted;
    } catch (e) {}
  }
});

island.addEventListener('wheel', (e) => {
  // If user is inside any scrollable container or view, let normal scroll happen freely!
  const isScrollTarget = e.target.closest('.scrollable, .view, .pr-daily-body, .nf-dashboard, .apps-list, .clip-list, .picker-list, .shelf-items, [style*="overflow"], [class*="list"], #v-focus, #v-prayer, #v-apps');
  if (isScrollTarget) return;

  // Only adjust volume if explicitly targeting volume slider, volume button, or HUD
  const isVolTarget = e.target.closest('#vol-btn, #vol-slider, .hud, .m-vol');
  if (!isVolTarget || state.vol === null) return;

  e.preventDefault();
  const perPx = e.deltaMode === 1 ? 0.01 : 0.0003;
  const step = Math.max(-0.05, Math.min(0.05, -e.deltaY * perPx));
  setVolume(state.vol + step);
  if (state.tab !== 'media' || lastMode !== 'expanded') showHud('vol', state.vol, false);
}, { passive: false });

function handleVolume(m) {
  if (typeof m.vol !== 'number') return;
  const locked = Date.now() < state.volLockUntil;
  const changed = state.vol !== null && (Math.abs(m.vol - state.vol) > 0.004 || !!m.muted !== state.muted);
  if (locked) return;
  state.vol = m.vol;
  state.muted = !!m.muted;
  if (!volSlider.dragging) volSlider.set(m.vol);
  showVolPct(m.vol, state.muted);
  if (changed && !(lastMode === 'expanded' && state.tab === 'media')) showHud('vol', m.vol, state.muted);
}

// ---------------- brightness ----------------
const sendBright = throttle((v) => bridge.mediaCmd(`bright ${Math.round(v * 100)}`), 150);
const brightSlider = makeSlider($('#bright-slider'), {
  onInput: (v) => {
    state.bright = Math.round(v * 100);
    state.brightLockUntil = Date.now() + 2500;
    const elBrightVal = $('#bright-val'); if (elBrightVal) elBrightVal.textContent = `${state.bright}%`;
    sendBright(v);
  },
});

function handleBrightness(m) {
  if (typeof m.bright !== 'number') return;
  const elBrightRow = $('#bright-row');
  if (elBrightRow) elBrightRow.hidden = true; // Never clutter telemetry card with brightness slider
  if (m.bright < 0 || Date.now() < state.brightLockUntil) return;
  const changed = state.bright >= 0 && m.bright !== state.bright;
  state.bright = m.bright;
  if (!brightSlider.dragging) brightSlider.set(m.bright / 100);
  $('#bright-val').textContent = `${m.bright}%`;
  if (changed && lastMode !== 'expanded') showHud('bright', m.bright / 100);
}

// ---------------- toasts & HUD ----------------
let toastTimer = null;
// state.toastAction: what a click on the current toast does (set right after showToast)
function showToast(kind, label, value, pct, ms = 3200, action = null) {
  state.toastAction = typeof action === 'function' ? action : null;
  queueMicrotask(() => { try { syncInteractiveMode(); } catch {} });
  const isHud = ['vol', 'bright'].includes(kind);
  const isKbd = ['kbd', 'caps', 'copied'].includes(kind);
  island.classList.toggle('toast-hud', isHud);
  island.classList.toggle('toast-kbd', isKbd);
  const t = $('.l-toast');
  t.className = `layer l-toast ${kind}`;
  $('#t-label').textContent = label;
  $('#t-value').textContent = value;
  $('.l-toast .batt b').style.width = `${Math.round((pct ?? 0) * 100)}%`;
  $('.t-bar b').style.width = `${Math.round((pct ?? 0) * 100)}%`;
  // vertical variant
  $('.l-vtoast').className = `layer vlayer l-vtoast ${kind}`;
  $('#vt-value').textContent = kind === 'done' ? 'Done' : value;
  $('.v-bar b').style.height = `${Math.round((pct ?? 0) * 100)}%`;
  state.toast = kind;
  state.toastUntil = Date.now() + ms;
  render();
  if (lastMode === 'toast') positionIsland();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(render, ms + 50);
}

function showHud(kind, value, muted) {
  if (!feat(kind === 'vol' ? 'hudVolume' : 'hudBrightness')) return;
  const pct = muted ? 0 : value;
  showToast(kind, '', muted ? 'Muted' : `${Math.round(value * 100)}%`, pct, 1600);
  if (kind === 'vol') {
    volIconClass($('.l-toast'), value, !!muted);
    volIconClass($('.l-vtoast'), value, !!muted);
  }
}

// ---------------- battery ----------------
if (navigator.getBattery) {
  navigator.getBattery().then((b) => {
    let lowShown = false;
    const pct = () => `${Math.round(b.level * 100)}%`;
    b.addEventListener('chargingchange', () => {
      if (!feat('battery')) return;
      if (b.charging) showToast('charging', 'Charging', pct(), b.level);
      else showToast(b.level <= 0.2 ? 'low' : 'battery', 'On Battery', pct(), b.level);
    });
    b.addEventListener('levelchange', () => {
      if (!b.charging && b.level <= 0.2 && !lowShown && feat('battery')) {
        lowShown = true;
        showToast('low', 'Low Battery', pct(), b.level, 4500);
      }
      if (b.level > 0.2) lowShown = false;
    });
  });
}

// ---------------- file drag & drop (routes to the shelf) ----------------
const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
function endDrop() {
  state.dragging = false;
  island.classList.remove('dropping');
  render();
}
window.addEventListener('dragenter', (e) => {
  // with the Shelf tab switched off the island doesn't take files at all
  if (internalDrag || !hasFiles(e) || !feat('tabShelf')) return;
  e.preventDefault();
  if (!state.dragging) {
    state.dragging = true;
    island.classList.add('dropping');
    selectTab('shelf');
    render();
  }
});
window.addEventListener('dragover', (e) => {
  if (internalDrag || !hasFiles(e) || !feat('tabShelf')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) endDrop();
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const files = Array.from(e.dataTransfer.files || []);
  endDrop();
  if (internalDrag || !files.length) return;
  if (!bridge.shelf.addFiles(files)) showToast('dl-error', "Couldn't add these files to the shelf", '', 0, 3500);
});
document.addEventListener('pointermove', (e) => {
  if (internalDrag && e.buttons === 0) internalDrag = false;
});

// ---------------- timer ----------------
const RING = 276.46;
const TIMER_STORE_KEY = 'hypernova_timer_state';
const focus = { round: 0 };
const timerMeta = { activeSource: null, stepId: null, stepTitle: '' };
const timerListeners = new Set();
let timerTickId = null;

function getTimerRemainingSec() {
  const t = state.timer || {};
  if (t.running && t.endAt) return Math.max(0, (t.endAt - Date.now()) / 1000);
  return Math.max(0, Number(t.remaining) || 0);
}

function getTimerSnapshot() {
  const t = state.timer || {};
  return {
    activeSource: timerMeta.activeSource,
    phase: t.phase || null,
    totalSec: Number(t.total) || 0,
    remainingSec: getTimerRemainingSec(),
    endAt: Number(t.endAt) || 0,
    running: !!t.running,
    round: focus.round,
    stepId: timerMeta.stepId,
    stepTitle: timerMeta.stepTitle || '',
    active: timerActive(),
  };
}

function persistTimerState() {
  try {
    const snap = getTimerSnapshot();
    if (!snap.totalSec && !snap.active) {
      localStorage.removeItem(TIMER_STORE_KEY);
      return;
    }
    localStorage.setItem(TIMER_STORE_KEY, JSON.stringify({ ...snap, updatedAt: Date.now() }));
  } catch {}
}

function emitTimerEvent(type, extra = {}) {
  const detail = { type, snapshot: getTimerSnapshot(), ...extra };
  for (const fn of timerListeners) {
    try { fn(detail); } catch {}
  }
  try {
    window.dispatchEvent(new CustomEvent('hypernova:timer', { detail }));
  } catch {}
}

function syncTimerTick() {
  if (state.timer.running && !timerTickId) {
    timerTickId = setInterval(onTimerTick, 250);
  } else if (!state.timer.running && timerTickId) {
    clearInterval(timerTickId);
    timerTickId = null;
  }
}

function setTimer(min, phase = null, meta = {}) {
  const totalSec = meta.seconds != null ? Math.max(0, Math.round(meta.seconds)) : Math.max(0, Math.round(min * 60));
  timerMeta.activeSource = totalSec > 0 ? (meta.source || timerMeta.activeSource || 'classic') : null;
  timerMeta.stepId = meta.stepId != null ? meta.stepId : null;
  timerMeta.stepTitle = meta.stepTitle || '';
  state.timer = {
    total: totalSec,
    remaining: totalSec,
    endAt: 0,
    running: false,
    phase,
    source: timerMeta.activeSource,
    stepId: timerMeta.stepId,
    stepTitle: timerMeta.stepTitle,
  };
  island.classList.toggle('focus-on', phase === 'focus' || phase === 'unstick');
  island.classList.toggle('break-on', phase === 'break');
  $$('[data-min]').forEach((b) => b.classList.toggle('sel', Number(b.dataset.min) === min));
  syncTimerTick();
  drawTimer();
  render();
  persistTimerState();
}

function drawTimer() {
  const t = state.timer;
  const rem = getTimerRemainingSec();
  const isAr = (state.features?.appLang || 'ar') === 'ar';
  const text = fmt(Math.ceil(rem));
  $('#tm-digits').textContent = text;
  $('#c-time').textContent = $('#vc-time').textContent = text;
  $('#tm-ring').style.strokeDashoffset = t.total ? RING * (1 - rem / t.total) : RING;
  const started = rem > 0 && rem < t.total;
  $('#tm-start').textContent = t.running
    ? (isAr ? 'إيقاف مؤقت' : 'Pause')
    : started
      ? (isAr ? 'استئناف' : 'Resume')
      : (isAr ? 'ابدأ' : 'Start');
  const label = t.phase === 'focus'
    ? (isAr ? `تركيز ${focus.round + 1}` : `Focus ${focus.round + 1}`)
    : t.phase === 'unstick'
      ? (isAr ? 'بداية 2د' : '2m Start')
      : t.phase === 'break'
        ? (isAr ? 'استراحة' : 'Break')
        : (isAr ? 'قيد التشغيل' : 'Running');
  $('#tm-state').textContent = t.running
    ? label
    : started
      ? (isAr ? 'متوقف مؤقتاً' : 'Paused')
      : t.total
        ? (isAr ? 'جاهز — انقر للبدء' : 'Ready — click dial')
        : (isAr ? 'اختر أو لف العجلة' : 'Pick or scroll');
  $('#tm-focus').classList.toggle('sel', !!t.phase);
  const focusLbl = $('#tm-focus-lbl');
  if (focusLbl) focusLbl.textContent = isAr ? 'بومودورو' : 'Pomodoro';
  $('#tm-reset').disabled = !t.total;
  return rem;
}

// One AudioContext for every sound: Chromium limits how many can be open, so creating one
// per alert made sounds silently stop after a while.
let audioCtx = null;
function playTones(notes, { peak = 0.25, attack = 0.02, decay = 0.35, type = 'sine' } = {}) {
  try {
    if (!audioCtx || audioCtx.state === 'closed') audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime;
    for (const [d, f] of notes) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(peak, t0 + d + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + decay);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0 + d);
      o.stop(t0 + d + decay + 0.05);
    }
  } catch {}
}

function focusSoundsAllowed() {
  return feat('focusSound') !== false;
}

function playTimerTones(notes, opts) {
  if (!focusSoundsAllowed()) return false;
  playTones(notes, opts);
  return true;
}

function beep() {
  playTimerTones([[0, 880], [0.22, 1108], [0.44, 1318]], { peak: 0.25, decay: 0.35 });
}

const timerService = {
  getSnapshot: getTimerSnapshot,
  isSoundEnabled: focusSoundsAllowed,
  playChime: playTimerTones,
  onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    timerListeners.add(fn);
    return () => timerListeners.delete(fn);
  },
  startSession({
    source = 'classic',
    phase = null,
    minutes = 25,
    seconds = null,
    round = null,
    stepId = null,
    stepTitle = '',
    paused = false,
    force = false,
  } = {}) {
    const busyOther = timerActive() && timerMeta.activeSource && source && timerMeta.activeSource !== source;
    if (busyOther && !force) {
      return {
        ok: false,
        conflict: true,
        currentSource: timerMeta.activeSource,
        currentPhase: state.timer.phase,
        currentTitle: timerMeta.stepTitle,
        remainingSec: Math.ceil(getTimerRemainingSec()),
      };
    }
    if (round != null && Number.isFinite(Number(round))) {
      focus.round = Math.max(0, Number(round));
    }
    const minVal = seconds != null ? Math.round((Number(seconds) / 60) * 100) / 100 : (Number(minutes) || 25);
    timerMeta.activeSource = source;
    setTimer(minVal, phase, { source, seconds, stepId, stepTitle });
    if (!paused && state.timer.total > 0) {
      state.timer.endAt = Date.now() + state.timer.remaining * 1000;
      state.timer.running = true;
    }
    syncTimerTick();
    drawTimer();
    render();
    persistTimerState();
    emitTimerEvent(paused ? 'ready' : 'start');
    return { ok: true, snapshot: getTimerSnapshot() };
  },
  pause(reason = 'manual') {
    if (!state.timer.total && !timerActive()) return false;
    state.timer.remaining = getTimerRemainingSec();
    state.timer.endAt = 0;
    state.timer.running = false;
    syncTimerTick();
    drawTimer();
    render();
    persistTimerState();
    emitTimerEvent('pause', { reason });
    return true;
  },
  resume() {
    const rem = getTimerRemainingSec();
    if (rem <= 0) return false;
    state.timer.remaining = rem;
    state.timer.endAt = Date.now() + rem * 1000;
    state.timer.running = true;
    syncTimerTick();
    drawTimer();
    render();
    persistTimerState();
    emitTimerEvent('resume');
    return true;
  },
  stop(reason = 'reset') {
    const prevSource = timerMeta.activeSource;
    const prevPhase = state.timer.phase;
    focus.round = 0;
    timerMeta.activeSource = null;
    timerMeta.stepId = null;
    timerMeta.stepTitle = '';
    island.classList.remove('focus-on', 'break-on');
    state.timer = { total: 0, remaining: 0, endAt: 0, running: false, phase: null, source: null, stepId: null, stepTitle: '' };
    $$('[data-min]').forEach((b) => b.classList.remove('sel'));
    syncTimerTick();
    drawTimer();
    render();
    persistTimerState();
    emitTimerEvent('stop', { reason, prevSource, prevPhase });
    return true;
  },
};
window.timerService = timerService;

function adjustTimerMinutes(deltaMin) {
  if (timerMeta.activeSource === 'neurofocus' && timerActive()) return;
  const curMin = state.timer.total ? Math.max(1, Math.round(state.timer.total / 60)) : 25;
  const nextMin = Math.max(1, Math.min(90, state.timer.total ? curMin + deltaMin : (deltaMin > 0 ? 5 : 1)));
  window.audioHaptics?.playWoodTap?.();
  timerService.startSession({ source: 'classic', phase: null, minutes: nextMin, paused: true, force: true });
}

$('#tm-dial')?.addEventListener('click', () => {
  $('#tm-start')?.click();
});
$('#tm-dial')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    $('#tm-start')?.click();
  }
});
$('#tm-dial')?.addEventListener('wheel', (e) => {
  if (state.timer.running) return;
  e.preventDefault();
  const step = e.shiftKey ? 5 : 1;
  adjustTimerMinutes(e.deltaY < 0 ? step : -step);
}, { passive: false });
$('#tm-minus')?.addEventListener('click', (e) => {
  if (state.timer.running) return;
  adjustTimerMinutes(e.shiftKey ? -5 : -1);
});
$('#tm-plus')?.addEventListener('click', (e) => {
  if (state.timer.running) return;
  adjustTimerMinutes(e.shiftKey ? 5 : 1);
});

$$('[data-min]').forEach((b) => b.addEventListener('click', () => {
  if (timerMeta.activeSource === 'neurofocus' && timerActive()) {
    const isAr = document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl';
    showToast('alert', isAr ? 'جلسة تركيز شغالة' : 'Focus session active', isAr ? 'أوقف جلسة Focus الأول أو استكملها' : 'Stop Focus session first', 0, 4000);
    return;
  }
  window.audioHaptics?.playWoodTap?.();
  timerService.startSession({ source: 'classic', phase: null, minutes: Number(b.dataset.min), paused: true, force: true });
}));

$('#tm-start').addEventListener('click', () => {
  if (!state.timer.total) {
    timerService.startSession({ source: 'classic', phase: null, minutes: 5, paused: true, force: true });
  }
  if (state.timer.running) {
    timerService.pause('classic-toggle');
  } else if (getTimerRemainingSec() > 0) {
    timerService.resume();
  }
});

// ---- focus sessions: focus, then a break that starts by itself (longer after every Nth) ----
function startPhase(phase) {
  const f = state.features;
  const longEvery = Math.max(2, Number(f.longBreakEvery) || 4);
  const isLongBreak = phase !== 'focus' && focus.round > 0 && focus.round % longEvery === 0;
  const min = phase === 'focus' ? (f.focusMin || 25) : (isLongBreak ? (f.longBreakMin || 15) : (f.breakMin || 5));
  timerService.startSession({ source: 'classic', phase, minutes: min, round: focus.round, paused: false, force: true });
  // Nova puts her headband on and opens her laptop
  if (phase === 'focus' && feat('novaFocus')) {
    const isAr = (state.features?.appLang || 'ar') === 'ar';
    $('.sc-laptop-time').textContent = `${min}:00`;
    window.playScene?.({
      who: 'nova', props: ['band', 'laptop'], arms: 'type', tone: 'focus', badge: isAr ? 'التركيز' : 'Focus',
      title: isAr ? 'وقت التركيز' : 'Focus time',
      sub: isAr ? `<b>${min} د</b> من العمل العميق` : `<b>${min} min</b> of deep work — reminders stay quiet until it ends`,
      ms: 6000,
    });
  }
}
// while focusing, reminders and other gentle interruptions wait
const focusing = () => (state.timer.phase === 'focus' || state.timer.phase === 'unstick') && timerActive();
$('#tm-focus').addEventListener('click', () => {
  if (state.timer.phase) return;
  focus.round = 0;
  startPhase('focus');
});

$('#tm-reset').addEventListener('click', () => {
  timerService.stop('classic-reset');
});

function onTimerTick() {
  if (!state.timer.running) {
    syncTimerTick();
    return;
  }
  const rem = drawTimer();
  emitTimerEvent('tick', { remainingSec: rem });
  if (rem > 0) return;

  if (timerMeta.activeSource === 'neurofocus') {
    const completedPhase = state.timer.phase;
    const completedStepId = timerMeta.stepId;
    const completedStepTitle = timerMeta.stepTitle;
    const completedTotal = state.timer.total;
    state.timer.running = false;
    state.timer.remaining = 0;
    state.timer.endAt = 0;
    syncTimerTick();
    drawTimer();
    render();
    persistTimerState();
    island.classList.add('alert');
    setTimeout(() => island.classList.remove('alert'), 1000);
    if (completedPhase === 'break') {
      beep();
    } else {
      playTimerTones([[0, 523.25], [0.16, 659.25], [0.32, 783.99]], { peak: 0.2, decay: 0.5 });
    }
    emitTimerEvent('complete', {
      source: 'neurofocus',
      phase: completedPhase,
      stepId: completedStepId,
      stepTitle: completedStepTitle,
      totalSec: completedTotal,
    });
    return;
  }

  if (state.timer.phase) {
    const wasFocus = state.timer.phase === 'focus';
    island.classList.add('alert');
    setTimeout(() => island.classList.remove('alert'), 1000);
    if (wasFocus) {
      focus.round++;
      startPhase('break');
      const brk = Math.round(state.timer.total / 60);
      const shown = feat('novaFocus') && window.playScene?.({
        who: 'nova', props: ['band'], arms: 'rest', tone: 'focus', badge: 'Focus',
        title: 'Well done!',
        sub: `Focus session <b>${focus.round}</b> done · <b>${brk} min</b> break`,
        ms: 8000,
      });
      if (!shown) showToast('done', `Focus ${focus.round} done`, `Break ${brk} min`, 0, 4500);
      celebrate(['#ff6b6b', '#ffd479', '#ff9f0a']);
      playTimerTones([[0, 784], [0.2, 988]], { peak: 0.2, decay: 0.6 });
    } else {
      timerService.startSession({ source: 'classic', phase: null, minutes: state.features.focusMin || 25, paused: true, force: true });
      island.classList.remove('focus-on', 'break-on');
      showToast('done', 'Break over', 'Focus', 0, 9000);
      state.toastAction = () => startPhase('focus');
      beep();
    }
    return;
  }

  timerService.stop('classic-done');
  showToast('done', 'Timer Done', '', 0, 4000);
  island.classList.add('alert');
  setTimeout(() => island.classList.remove('alert'), 1000);
  beep();
}

(function restorePersistedTimer() {
  try {
    const raw = localStorage.getItem(TIMER_STORE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || !saved.totalSec) return;
    const ageMs = Date.now() - (Number(saved.updatedAt) || 0);
    if (saved.running && saved.endAt > Date.now()) {
      const rem = Math.max(1, (saved.endAt - Date.now()) / 1000);
      focus.round = Math.max(0, Number(saved.round) || 0);
      timerMeta.activeSource = saved.activeSource || 'classic';
      timerMeta.stepId = saved.stepId || null;
      timerMeta.stepTitle = saved.stepTitle || '';
      state.timer = {
        total: Number(saved.totalSec),
        remaining: rem,
        endAt: Number(saved.endAt),
        running: true,
        phase: saved.phase || null,
        source: timerMeta.activeSource,
        stepId: timerMeta.stepId,
        stepTitle: timerMeta.stepTitle,
      };
      island.classList.toggle('focus-on', saved.phase === 'focus' || saved.phase === 'unstick');
      island.classList.toggle('break-on', saved.phase === 'break');
      syncTimerTick();
      drawTimer();
      render();
    } else if (!saved.running && saved.remainingSec > 0 && ageMs < 6 * 3600 * 1000) {
      focus.round = Math.max(0, Number(saved.round) || 0);
      timerMeta.activeSource = saved.activeSource || 'classic';
      timerMeta.stepId = saved.stepId || null;
      timerMeta.stepTitle = saved.stepTitle || '';
      state.timer = {
        total: Number(saved.totalSec),
        remaining: Number(saved.remainingSec),
        endAt: 0,
        running: false,
        phase: saved.phase || null,
        source: timerMeta.activeSource,
        stepId: timerMeta.stepId,
        stepTitle: timerMeta.stepTitle,
      };
      island.classList.toggle('focus-on', saved.phase === 'focus' || saved.phase === 'unstick');
      island.classList.toggle('break-on', saved.phase === 'break');
      drawTimer();
      render();
    } else {
      localStorage.removeItem(TIMER_STORE_KEY);
    }
  } catch {}
})();

// ---------------- settings ----------------
const TAB_FEATURE = { media: 'tabMedia', apps: 'tabApps', shelf: 'tabShelf', prayer: 'tabPrayer', timer: 'tabTimer', focus: 'tabFocus', system: 'tabSystem', notifs: 'tabNotifs' };

// Hide tabs that are switched off and overflow excess secondary tabs into "More" (>5 enabled tabs).
function syncOverflowTabsMenu(overflowBtns) {
  const pop = $('#more-tabs-popover');
  const moreBtn = $('#more-tabs-btn');
  if (!pop || !moreBtn) return;
  moreBtn.hidden = overflowBtns.length === 0;
  if (overflowBtns.length === 0) {
    pop.innerHTML = '';
    closeMoreTabsPopover();
    return;
  }
  pop.innerHTML = '';
  overflowBtns.forEach((srcBtn) => {
    const t = srcBtn.dataset.tab;
    const label = srcBtn.querySelector('span')?.textContent || srcBtn.getAttribute('aria-label') || t;
    const row = document.createElement('div');
    row.className = 'more-tab-row';

    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'more-tab-item';
    item.setAttribute('role', 'menuitem');
    item.dataset.tab = t;

    const svgClone = srcBtn.querySelector('svg')?.cloneNode(true);
    if (svgClone) item.appendChild(svgClone);

    const lblSpan = document.createElement('span');
    lblSpan.textContent = label;
    item.appendChild(lblSpan);

    const badgeDot = document.createElement('i');
    badgeDot.className = 'more-tab-badge';
    item.appendChild(badgeDot);

    item.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMoreTabsPopover();
      selectTab(t);
    });

    const isAr = (state.features?.appLang || 'ar') === 'ar';
    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'more-tab-pin';
    pinBtn.title = isAr ? 'تثبيت في الشريط العلوي' : 'Pin to top bar';
    pinBtn.setAttribute('aria-label', pinBtn.title);
    pinBtn.innerHTML = `<svg class="s" viewBox="0 0 24 24" width="12" height="12"><path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`;
    pinBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const basePinned = Array.isArray(state.features?.pinnedTabs) && state.features.pinnedTabs.length
        ? [...state.features.pinnedTabs]
        : ['media', 'apps', 'prayer', 'focus'];
      if (!basePinned.includes(t)) {
        basePinned.push(t);
        state.features.pinnedTabs = basePinned;
        bridge.setFeatures?.({ pinnedTabs: basePinned });
        refreshTabs();
      }
    });

    row.appendChild(item);
    row.appendChild(pinBtn);
    pop.appendChild(row);
  });
}

function refreshTabs() {
  initMoreTabsController();
  let changed = false;
  $$('.tab').forEach((b) => {
    const t = b.dataset.tab;
    const hide = t === 'timer' ? true : (t === 'downloads' ? !state.dl.tab : !feat(TAB_FEATURE[t]));
    if (b.hidden !== hide) {
      b.hidden = hide;
      changed = true;
    }
  });

  const pinnedOrder = Array.isArray(state.features?.pinnedTabs) && state.features.pinnedTabs.length
    ? state.features.pinnedTabs
    : ['media', 'apps', 'prayer', 'focus'];
  const pinnedRank = new Map(pinnedOrder.map((t, i) => [t, i]));
  const baseRank = new Map(PRIMARY_TAB_ORDER.map((t, i) => [t, i]));

  const seg = $('.topbar .seg');
  const moreBtn = $('#more-tabs-btn');
  const allTabBtns = [...$$('.tab')];
  const sortedBtns = [...allTabBtns].sort((a, b) => {
    const ta = a.dataset.tab;
    const tb = b.dataset.tab;
    if (ta === 'downloads' && !a.hidden) return -1;
    if (tb === 'downloads' && !b.hidden) return 1;
    const pa = pinnedRank.has(ta);
    const pb = pinnedRank.has(tb);
    if (pa && pb) return pinnedRank.get(ta) - pinnedRank.get(tb);
    if (pa) return -1;
    if (pb) return 1;
    return (baseRank.get(ta) ?? 99) - (baseRank.get(tb) ?? 99);
  });
  if (seg && moreBtn) {
    for (const btn of sortedBtns) {
      seg.insertBefore(btn, moreBtn);
    }
  }

  const enabledTabs = sortedBtns.filter((b) => !b.hidden);
  const hideExtra = feat('hideExtraTabs') === true;
  const inlineSet = new Set();
  if (!hideExtra) {
    enabledTabs.forEach((b) => inlineSet.add(b.dataset.tab));
  } else {
    for (const b of enabledTabs) {
      const t = b.dataset.tab;
      if ((t === 'downloads' && !b.hidden) || pinnedRank.has(t)) {
        inlineSet.add(t);
      }
    }
    if (!inlineSet.size && enabledTabs.length) {
      inlineSet.add(enabledTabs[0].dataset.tab);
    }
  }

  const overflowBtns = [];
  enabledTabs.forEach((b) => {
    const isOverflow = !inlineSet.has(b.dataset.tab);
    b.classList.toggle('tab-overflowed', isOverflow);
    if (isOverflow) overflowBtns.push(b);
  });
  if (seg) {
    const visibleInlineCount = enabledTabs.length - overflowBtns.length + (overflowBtns.length > 0 ? 1 : 0);
    seg.classList.toggle('many-tabs', visibleInlineCount >= 6);
  }
  syncOverflowTabsMenu(overflowBtns);

  if ($(`.tab[data-tab="${state.tab}"]`)?.hidden) {
    const first = enabledTabs[0];
    if (first) selectTab(first.dataset.tab);
  } else {
    syncTabLabelWidths(changed);
    placeSegThumb(changed);
  }
}

function applyFeatures(f) {
  state.features = f || {};
  const appLang = state.features.appLang || 'ar';
  if (state.features.themeColor) {
    document.documentElement.style.setProperty('--theme-accent', state.features.themeColor);
    document.documentElement.style.setProperty('--yellow', state.features.themeColor);
  }
  const currentTheme = state.features.islandTheme || 'dark';
  if (state.features.glassOpacity != null) {
    const rawVal = Number(state.features.glassOpacity);
    const isSolid = rawVal >= 105;
    document.body.classList.toggle('solid-opaque', isSolid);
    document.documentElement.classList.toggle('solid-opaque', isSolid);

    if (isSolid) {
      // Solid Opaque Dark Mode (Non-glassy solid background / دارك غامق معتم مش زجاجي)
      document.documentElement.style.setProperty('--glass-opacity', '1.0');
      document.documentElement.style.setProperty('--glass-tint-opacity', '0');
      document.documentElement.style.setProperty('--glass-blur', '0px');
      document.documentElement.style.setProperty('--card', currentTheme === 'light' ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.06)');
    } else {
      // Liquid Glass Mode (0% to 104%): 0% = ultra-translucent crystal glass, 100% = dense frosted acrylic
      const op = Math.max(0.0, Math.min(1.0, rawVal / 100));
      const islandAlpha = (0.10 + op * 0.85).toFixed(2);
      const tintAlpha = (0.05 + op * 0.95).toFixed(2);
      const cardAlpha = (0.02 + op * 0.12).toFixed(2);
      const glassBlur = Math.round(8 + op * 14);
      document.documentElement.style.setProperty('--glass-opacity', islandAlpha);
      document.documentElement.style.setProperty('--glass-tint-opacity', tintAlpha);
      document.documentElement.style.setProperty('--card', currentTheme === 'light' ? `rgba(0, 0, 0, ${cardAlpha})` : `rgba(255, 255, 255, ${cardAlpha})`);
      document.documentElement.style.setProperty('--glass-blur', `${glassBlur}px`);
    }
  }
  document.documentElement.setAttribute('data-theme', currentTheme);
  document.body.classList.toggle('theme-light', currentTheme === 'light');
  document.body.classList.toggle('theme-dark', currentTheme === 'dark');
  document.body.classList.toggle('theme-black', currentTheme === 'black');
  const currentSize = state.features.islandSize || 'm';
  const sizeConfig = SIZE_DIMS[currentSize] || SIZE_DIMS.m;
  DIMS.expanded = sizeConfig.expanded;
  DIMS.idle = sizeConfig.idle;
  DIMS.compact = sizeConfig.compact;
  VDIMS.expanded = sizeConfig.expanded;
  document.body.classList.toggle('size-s', currentSize === 's');
  document.body.classList.toggle('size-m', currentSize === 'm');
  document.body.classList.toggle('size-l', currentSize === 'l');
  document.documentElement.setAttribute('data-size', currentSize);

  const currentStyle = state.features.islandStyle || 'pill';
  document.body.classList.toggle('style-pill', currentStyle === 'pill');
  document.body.classList.toggle('style-line', currentStyle === 'line');
  document.body.classList.toggle('style-notch', currentStyle === 'notch');
  document.documentElement.setAttribute('data-style', currentStyle);

  const island = document.getElementById('island');
  if (island) {
    island.classList.toggle('no-liquid-glass', state.features.liquidGlass === false);
  }

  // Internationalized tab names & status
  const TAB_LABELS = {
    ar: { media: 'الصوتيات', apps: 'التطبيقات', shelf: 'الرف', prayer: 'الصلاة', timer: 'المؤقت', focus: 'التركيز', system: 'النظام', notifs: 'الإشعارات' },
    en: { media: 'Music', apps: 'Apps', shelf: 'Shelf', prayer: 'Prayer', timer: 'Timer', focus: 'Focus', system: 'System', notifs: 'Notifs' }
  };
  const labels = TAB_LABELS[appLang] || TAB_LABELS.ar;
  $$('.seg .tab[data-tab]').forEach((tab) => {
    const span = tab.querySelector('span');
    const tabKey = tab.dataset.tab;
    if (span && labels[tabKey]) span.textContent = labels[tabKey];
  });
  drawTimer();
  if (!$('#x-app-name').closest('#island').classList.contains('playing')) {
    $('#x-app-name').textContent = appLang === 'ar' ? 'جاهز للعمل' : 'Ready';
  }
  const emptyTitle = $('#v-media .empty-text-wrap .title');
  const emptySub = $('#v-media .empty-text-wrap .sub');
  if (emptyTitle) emptyTitle.textContent = appLang === 'ar' ? 'لا يوجد مشغل نشط' : 'Nothing playing';
  if (emptySub) emptySub.textContent = appLang === 'ar' ? 'شغّل أي مقطع في سبوتيفاي أو يوتيوب أو أي مشغل وسيظهر هنا تلقائياً.' : 'Play something in Spotify, YouTube or any player and it shows up here.';
  const emptyRadioBtn = document.getElementById('qr-empty-launch-btn');
  if (emptyRadioBtn) {
    const labelSpan = emptyRadioBtn.querySelector('span');
    if (labelSpan) labelSpan.textContent = appLang === 'ar' ? 'تشغيل راديو القرآن الكريم' : 'Play Quran Radio';
    emptyRadioBtn.title = appLang === 'ar' ? 'تشغيل راديو وتلاوة القرآن الكريم' : 'Play Quran Radio & Recitations';
  }
  document.documentElement.lang = appLang;
  document.documentElement.dir = appLang === 'ar' ? 'rtl' : 'ltr';
  const nh = $('#notifs-heading');
  const nc = $('#notifs-clear');
  const nof = $('#notifs-open-file');
  const nofLbl = $('#notifs-file-lbl');
  const net = $('#notifs-empty-title');
  const nes = $('#notifs-empty-sub');
  if (nh) nh.textContent = appLang === 'ar' ? 'سجل الإشعارات' : 'Notifications History';
  if (nc) nc.textContent = appLang === 'ar' ? 'مسح الكل' : 'Clear all';
  if (nofLbl) nofLbl.textContent = appLang === 'ar' ? 'ملف السجل' : 'History File';
  if (nof) nof.title = appLang === 'ar' ? 'فتح ملف سجل الإشعارات' : 'Open Notifications History File';
  if (net) net.textContent = appLang === 'ar' ? 'لا توجد إشعارات بعد' : 'No notifications yet';
  if (nes) nes.textContent = appLang === 'ar' ? 'ستظهر هنا إشعارات التطبيقات ويمكنك الضغط على أي إشعار لفتح تطبيقه.' : 'Incoming app alerts appear here and open their app when clicked.';
  pruneNotifHistory?.();
  renderNotifHistory?.();
  $$('[data-feat]').forEach((el) => el.classList.toggle('off', !feat(el.dataset.feat)));
  if ($('.info-slide.on')?.classList.contains('off')) showSlide(0);
  if (typeof tickClock === 'function') tickClock(true);
  resetSlideTimer();
  lastTabLabelMeasureKey = '';
  refreshTabs();
  render();
  positionIsland();
  syncViewState();
  syncMediaProgressTimer();
  scheduleReportRect(340);
  window.dispatchEvent(new CustomEvent('island:features', { detail: state.features }));
}
bridge.onFeatures(applyFeatures);
bridge.onVisibility((v) => { state.visible = !!v; });
bridge.features().then(applyFeatures);
$('#open-settings').addEventListener('click', () => {
  window.collapseIsland();
  bridge.openSettings();
});

// Explicit topbar collapse / close button
$('#btn-collapse-island')?.addEventListener('click', (e) => {
  e.stopPropagation();
  window.collapseIsland();
});

// Auto-collapse island when clicking outside or losing focus so it never blocks other windows
window.addEventListener('blur', () => {
  if (!state.pinned && !state.focusMode) {
    window.collapseIsland();
  }
});

// Windsland / iOS style live notification banner + Persistent History
const NOTIF_HIST_KEY = 'hypernova_notif_history_v1';
let notifTimer = null;
let notifEndTime = 0;
let notifTotalMs = 0;
let activeNotifPayload = null;
let notifUnread = false;

function loadNotifHistory() {
  try {
    const raw = localStorage.getItem(NOTIF_HIST_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 60) : [];
  } catch {
    return [];
  }
}

let notifHistory = loadNotifHistory();

function saveNotifHistory() {
  try {
    localStorage.setItem(NOTIF_HIST_KEY, JSON.stringify(notifHistory.slice(0, 60)));
  } catch {}
}

function toNotifLogRecord(item) {
  return {
    app: item.app || 'Windows',
    title: item.title || '',
    message: item.message || '',
    ts: Number(item.at) || Date.now(),
  };
}

function pruneNotifHistory() {
  const hours = Number(state.features?.notifAutoClearHours) || 0;
  if (hours <= 0 || !notifHistory.length) return false;
  const maxAgeMs = hours * 3600 * 1000;
  const cutoff = Date.now() - maxAgeMs;
  const before = notifHistory.length;
  notifHistory = notifHistory.filter((item) => (Number(item?.at) || Date.now()) >= cutoff);
  if (notifHistory.length === before) return false;
  if (!notifHistory.length) notifUnread = false;
  saveNotifHistory();
  renderNotifHistory();
  return true;
}

if (notifHistory.length) {
  bridge.notifHistory?.seed(notifHistory.map(toNotifLogRecord));
}
setInterval(() => { pruneNotifHistory(); }, 60000);

function formatNotifStamp(ts, isAr) {
  try {
    return new Date(ts).toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

function renderNotifHistory() {
  const listEl = document.getElementById('notifs-list');
  const emptyEl = document.getElementById('notifs-empty');
  const countEl = document.getElementById('notifs-count');
  const badgeEl = document.getElementById('notifs-badge');
  if (countEl) countEl.textContent = String(notifHistory.length);
  if (badgeEl) badgeEl.classList.remove('on');
  if (!listEl || !emptyEl) return;

  const isAr = (state.features?.appLang || 'ar') === 'ar';
  emptyEl.hidden = notifHistory.length > 0;
  listEl.hidden = notifHistory.length === 0;
  if (!notifHistory.length) {
    listEl.innerHTML = '';
    return;
  }

  listEl.innerHTML = notifHistory.map((item, idx) => {
    const hasImg = !!(item.icon && /^https?:|^data:image\//i.test(item.icon));
    const appText = esc(item.app || 'Windows');
    const titleText = esc(item.title || '');
    const msgText = esc(item.message || '');
    const stamp = esc(formatNotifStamp(item.at, isAr) || item.time || '');
    const initial = esc((item.app || 'N')[0].toUpperCase());
    return `<div class="notif-hist-item" data-idx="${idx}" title="${isAr ? 'اضغط لفتح التطبيق' : 'Click to open app'}">
      <div class="notif-hist-ava${hasImg ? ' has-icon' : ''}">${hasImg ? `<img src="${esc(item.icon)}" alt="">` : `<span>${initial}</span>`}</div>
      <div class="notif-hist-body">
        <div class="notif-hist-meta"><span class="notif-hist-app">${appText}</span><span class="notif-hist-time">${stamp}</span></div>
        <div class="notif-hist-title" dir="auto">${titleText}</div>
        ${msgText ? `<div class="notif-hist-msg" dir="auto">${msgText}</div>` : ''}
      </div>
      <button type="button" class="notif-hist-del" data-del="${idx}" aria-label="Remove">&times;</button>
    </div>`;
  }).join('');
}

function recordNotifHistory(n) {
  if (!n || typeof n !== 'object') return;
  const sig = `${n.app || ''}|${n.title || ''}|${n.message || ''}`;
  const head = notifHistory[0];
  if (head && head.sig === sig && (Date.now() - (head.at || 0)) < 2000) return;
  const entry = {
    sig,
    app: n.app || 'Windows',
    aumid: n.aumid || '',
    title: n.title || n.app || 'Notification',
    message: n.message || '',
    icon: n.icon || '',
    filePath: n.filePath || '',
    time: n.time || '',
    test: !!n.test,
    at: Date.now(),
  };
  notifHistory.unshift(entry);
  if (notifHistory.length > 60) notifHistory.length = 60;
  notifUnread = false;
  saveNotifHistory();
  bridge.notifHistory?.append(toNotifLogRecord(entry));
  renderNotifHistory();
}

window.notifHistoryApi = {
  list: () => notifHistory,
  add: recordNotifHistory,
  clear: () => { notifHistory = []; notifUnread = false; saveNotifHistory(); renderNotifHistory(); },
};

document.getElementById('notifs-open-file')?.addEventListener('click', (e) => {
  e.stopPropagation();
  bridge.notifHistory?.openFile(notifHistory.map(toNotifLogRecord));
});

document.getElementById('notifs-clear')?.addEventListener('click', (e) => {
  e.stopPropagation();
  window.notifHistoryApi.clear();
});

document.getElementById('notifs-list')?.addEventListener('click', (e) => {
  const delBtn = e.target.closest('.notif-hist-del');
  if (delBtn) {
    e.stopPropagation();
    const idx = Number(delBtn.dataset.del);
    if (Number.isInteger(idx) && idx >= 0 && idx < notifHistory.length) {
      notifHistory.splice(idx, 1);
      saveNotifHistory();
      renderNotifHistory();
    }
    return;
  }
  const row = e.target.closest('.notif-hist-item');
  if (!row) return;
  const item = notifHistory[Number(row.dataset.idx)];
  if (item) {
    bridge.activateNotification?.({
      app: item.app,
      aumid: item.aumid,
      title: item.title,
      message: item.message,
      filePath: item.filePath || '',
      test: !!item.test,
    });
    window.collapseIsland?.();
  }
});

window.showIslandNotification = (n) => {
  activeNotifPayload = n;
  recordNotifHistory(n);
  const notifEl = document.getElementById('island-notification');
  if (!notifEl) return;
  const appEl = document.getElementById('notif-app');
  const timeEl = document.getElementById('notif-time');
  const titleEl = document.getElementById('notif-title');
  const msgEl = document.getElementById('notif-msg');
  const avatarBox = document.getElementById('notif-avatar');
  const avatarText = document.getElementById('notif-avatar-text');
  const avatarImg = document.getElementById('notif-avatar-img');
  const bar = document.getElementById('notif-progress-bar');

  if (appEl) appEl.textContent = n.app || 'Messages';
  if (timeEl) timeEl.textContent = n.time || 'now';
  const cleanTitle = (n.title || '').trim();
  const cleanMsg = (n.message || '').trim();
  if (titleEl) titleEl.textContent = cleanTitle || cleanMsg || (n.app || '');
  if (msgEl) msgEl.textContent = (cleanMsg && cleanMsg !== cleanTitle) ? cleanMsg : '';
  if (avatarText) avatarText.textContent = (n.app || 'M')[0].toUpperCase();
  const hasImg = !!(avatarImg && n.icon && /^https?:|^data:image\//i.test(n.icon));
  avatarBox?.classList.toggle('has-icon', hasImg);
  if (hasImg) {
    avatarImg.src = n.icon;
    avatarImg.style.display = 'block';
    if (avatarText) avatarText.style.display = 'none';
  } else {
    if (avatarImg) avatarImg.style.display = 'none';
    if (avatarText) avatarText.style.display = 'flex';
  }
  if (bar) bar.style.width = '100%';

  notifTotalMs = n.ms || (state.features?.notifDuration || 6) * 1000;
  notifEndTime = Date.now() + notifTotalMs;
  notifPausedRemaining = 0;
  island.classList.remove('notif-hover');
  state.notificationActive = true;
  render();
  positionIsland();

  clearInterval(notifTimer);
  notifTimer = setInterval(() => {
    if (island.classList.contains('notif-hover')) {
      notifEndTime = Date.now() + (notifPausedRemaining || notifTotalMs);
      return;
    }
    const remaining = notifEndTime - Date.now();
    if (bar) bar.style.width = `${Math.max(0, (remaining / notifTotalMs) * 100)}%`;
    if (remaining <= 0) {
      window.closeIslandNotification();
    }
  }, 100);

  window.setNovaState?.('surprised', 1500);
  if (feat('notifSound') && !feat('notifSilentMode')) {
    const tone = state.features?.notifSoundTone || 'chime';
    if (tone === 'chime') window.audioHaptics?.playGentleChime?.(0.18);
    else window.audioHaptics?.playNotificationSound?.(tone, 0.18);
  }
};

let notifPausedRemaining = 0;
window.closeIslandNotification = () => {
  clearInterval(notifTimer);
  notifPausedRemaining = 0;
  state.notificationActive = false;
  state.hover = false;
  island.classList.remove('notification', 'notif-hover');
  render();
  positionIsland();
};

window.setMeetingUIState = (active, drawer) => {
  state.meeting = { active: !!active, drawer: !!drawer };
  if (active && drawer) state.hover = false;
  render();
  positionIsland();
};

bridge.onNovaState?.((st) => {
  const isResetIdle = !st || st === 'idle';
  state.hover = false;
  state.pinned = false;
  state.dragging = false;
  state.focusMode = false;
  state.notificationActive = false;
  state.sceneUntil = 0;
  state.reminderUntil = 0;
  state.toastUntil = 0;
  if (state.meeting) state.meeting.drawer = false;
  state.novaPreviewUntil = Date.now() + (isResetIdle ? 3200 : 6200);
  island.classList.remove('show-slide');
  render();
  if (typeof window.setNovaState === 'function') window.setNovaState(st, isResetIdle ? 3000 : 6000, true);
});
bridge.onNotification?.((payload) => window.showIslandNotification?.(payload));
bridge.onNotifTonePreview?.((tone) => {
  window.audioHaptics?.playNotificationSound?.(tone || 'chime', 0.22);
});

document.getElementById('notif-close')?.addEventListener('click', (e) => {
  e.stopPropagation();
  window.closeIslandNotification();
});
document.getElementById('island-notification')?.addEventListener('click', (e) => {
  if (e.target.closest('#notif-close')) return;
  if (activeNotifPayload) {
    const p = activeNotifPayload;
    window.closeIslandNotification();
    if (typeof p.onAction === 'function') {
      try { p.onAction(); } catch {}
    } else {
      bridge.activateNotification?.(p);
    }
  }
});
document.getElementById('island-notification')?.addEventListener('mouseenter', () => {
  if (!state.notificationActive) return;
  notifPausedRemaining = Math.max(1500, notifEndTime - Date.now());
  island.classList.add('notif-hover');
  positionIsland();
});
document.getElementById('island-notification')?.addEventListener('mouseleave', () => {
  if (!state.notificationActive) return;
  island.classList.remove('notif-hover');
  notifEndTime = Date.now() + (notifPausedRemaining || 2200);
  notifPausedRemaining = 0;
  positionIsland();
});

selectTab('media');
drawTimer();
render();
wake(1500);


// Universal pointerdown hook so any input in the island takes focus immediately
document.addEventListener('pointerdown', (e) => {
  const isInput = e.target.closest('input, textarea, [contenteditable="true"]');
  if (isInput) {
    bridge.focusInput?.(true);
    setTimeout(() => isInput.focus({ preventScroll: true }), 25);
  }
}, true);

// Universal Programmatic Dismiss / Close Functions (User requirement: أي حاجة بتظهر وتختفي تبقى function بتتقفل)
window.closeReminder = () => {
  if (typeof window.hideCard === 'function') window.hideCard();
  state.reminderUntil = 0;
  state.hover = false;
  render();
};
window.closeToast = () => {
  state.toast = null;
  state.toastUntil = 0;
  state.toastAction = null;
  render();
};
window.collapseIsland = () => {
  state.pinned = false;
  state.hover = false;
  state.focusMode = false;
  state.novaPreviewUntil = 0;
  render();
  bridge.focusInput?.(false);
};
window.closeQuranPopovers = () => {
  document.getElementById('qr-popover-reciters')?.remove();
  document.getElementById('qr-popover-surahs')?.remove();
};
window.closeActivePopup = () => {
  if (state.notificationActive) {
    window.closeIslandNotification();
    return true;
  }
  if (state.meeting?.drawer) {
    window.notchMeetings?.toggleDrawer?.(false);
    bridge.focusInput?.(false);
    return true;
  }
  if (document.getElementById('qr-popover-reciters') || document.getElementById('qr-popover-surahs')) {
    window.closeQuranPopovers();
    return true;
  }
  if (state.reminderUntil > Date.now()) {
    window.closeReminder();
    return true;
  }
  if (state.toast && state.toastUntil > Date.now()) {
    window.closeToast();
    return true;
  }
  if (window.neuroFocus?.isOpen?.() || state.focusMode) {
    window.neuroFocus?.hide();
    bridge.focusInput?.(false);
    return true;
  }
  if (state.pinned || state.hover || lastMode === 'expanded') {
    window.collapseIsland();
    return true;
  }
  return false;
};

bridge.onOpenSpotlight?.(() => {
  if (lastMode === 'expanded' && state.tab === 'apps' && state.pinned) {
    window.collapseIsland();
    return;
  }
  state.hover = false;
  state.pinned = true;
  state.focusMode = false;
  state.notificationActive = false;
  state.novaPreviewUntil = 0;
  const appsTabBtn = document.querySelector('.tab[data-tab="apps"]');
  if (appsTabBtn) appsTabBtn.hidden = false;
  selectTab('apps');
  render();
  positionIsland();
  window.dispatchEvent(new Event('island:spotlight'));
});

bridge.onTranslateSelection?.((selectedText) => {
  state.hover = false;
  state.pinned = true;
  state.focusMode = false;
  state.notificationActive = false;
  state.novaPreviewUntil = 0;
  const appsTabBtn = document.querySelector('.tab[data-tab="apps"]');
  if (appsTabBtn) appsTabBtn.hidden = false;
  selectTab('apps');
  render();
  positionIsland();
  window.openIslandTranslator?.(typeof selectedText === 'string' ? selectedText.trim() : '');
});
window.closeCard = window.closeReminder;
window.dismissReminder = window.closeReminder;
window.dismissToast = window.closeToast;
window.dismissActive = window.closeActivePopup;

// Universal Escape key listener
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (window.closeActivePopup()) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
});

bridge.onDistractionDetected?.((item) => {
  const isAr = document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl';
  if (typeof playScene === 'function') {
    playScene({
      who: 'nova',
      props: ['band', 'laptop'],
      arms: 'type',
      tone: 'focus',
      badge: isAr ? 'قوة قاهرة · DEEP FOCUS' : 'DEEP FOCUS · ACTIVE',
      title: isAr ? 'تنبيه التركيز العميق' : 'Focus Alert',
      sub: isAr
        ? `تم تصغير <bdi dir="ltr"><b>${item || 'التطبيق'}</b></bdi> تلقائياً لمنع التشتت.<br>ركّز في مهمتك يا بطل، خطوات صغيرة وتنجز!`
        : `Minimized <bdi dir="ltr"><b>${item || 'App'}</b></bdi> to eliminate distractions.<br>Keep going, you got this!`,
      ms: 7000,
      lang: isAr ? 'ar' : 'en'
    });
  }
});


bridge.onDeepFocusRecovered?.((info) => {
  const isAr = document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl';
  showToast(
    'done',
    isAr ? 'تمت استعادة إعدادات الجهاز' : 'Deep Focus Restored',
    isAr ? 'عادت إعدادات الشبكة وسطح المكتب لطبيعتها تلقائياً' : 'Proxy and desktop settings were safely restored',
    0,
    5500
  );
});

bridge.onShortcutConflict?.((conflicts) => {
  if (!Array.isArray(conflicts) || !conflicts.length) return;
  const isAr = document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl';
  const keys = conflicts.map(c => c.key || c).join(', ');
  showToast(
    'alert',
    isAr ? 'تعارض اختصار لوحة المفاتيح' : 'Shortcut Conflict',
    isAr ? `الاختصار ${keys} مستخدم من برنامج تاني` : `${keys} is already in use by another app`,
    0,
    6000
  );
});

window.state = state;
window.render = render;
window.selectTab = selectTab;
window.applyFeatures = applyFeatures;
window.showToast = showToast;
window.feat = feat;
