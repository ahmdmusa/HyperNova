let focusInputActive = false;
const {
  app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, globalShortcut, desktopCapturer, shell, dialog, powerMonitor,
} = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// One data folder for the installed app ("Dynamic Nova") and dev runs ("dynamic-nova"), so
// settings, apps and caches carry over, and the single-instance lock covers both. Must run
// before any module below reads app.getPath('userData').
app.setPath('userData', process.env.NOVA_TEST_USERDATA || path.join(app.getPath('appData'), 'dynamic-nova'));
const log = require('./log');
log.init();

const settings = require('./settings');
const apps = require('./apps');
const shelf = require('./shelf');
const system = require('./system');
const mini = require('./mini');
const prayer = require('./prayer');
const downloads = require('./downloads');
const features = require('./features');
const privacy = require('./privacy');
const calendar = require('./calendar');
const network = require('./network');
const prefsWindow = require('./prefs-window');
const updater = require('./updater');
const ai = require('./ai');
ai.register(ipcMain);

// Keep our own windows (the mini player) out of Windows' media sessions, so the island and
// the per-app commands keep targeting the browser tab rather than the mini player.
// AppContainer ACL is applied during installation in build/installer.nsh (avoid heavy boot-time icacls /T scan)

app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,AudioServiceSandbox,AudioServiceOutOfProcess,CalculateNativeWinOcclusion,SpareRendererForSitePerProcess,BackForwardCache,Translate,OptimizationHints,MediaRouter');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('log-level', '3'); // Suppress noisy internal Chromium WebRTC warnings
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=64 --optimize-for-size --lite-mode');
app.commandLine.appendSwitch('renderer-process-limit', '1');
app.commandLine.appendSwitch('process-per-site');
app.commandLine.appendSwitch('gpu-rasterization-msaa-sample-count', '0');
app.commandLine.appendSwitch('num-raster-threads', '1');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-http-cache');
app.commandLine.appendSwitch('disable-extensions');
app.commandLine.appendSwitch('disable-spell-checking');
app.commandLine.appendSwitch('disable-pdf-extension');
app.commandLine.appendSwitch('disable-site-isolation-trials');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');

const WIN_W = 860;
const WIN_H = 540;
let focusModeActive = true;
const HOVER_INTENT_MS = 35;
let cachedWinBounds = null;
let pollCursorTimer = null;

let win = null;
let tray = null;
let media = null;
let quitting = false;
let userHidden = false;
let fullscreenHidden = false;
let prefs = Object.assign(
  { ax: null, ay: null, docked: false, vertical: false, side: 'right' },
  settings.load('settings.json', {})
);

// The island's position is an "anchor": the top-center of the collapsed pill, in screen
// coordinates. The window (always fully on screen) follows it, and the renderer places the
// island inside the window so it expands toward the free space near screen edges.
const PILL_HALF_W = 135;   // half of the widest collapsed pill (keep in sync with style.css)
const PILL_H = 30;
const FLOAT_TOP = 8;       // gap above a floating island inside the window
const SNAP_PX = 28;        // distance from the top edge that docks the island
const CENTER_SNAP_PX = 40; // horizontal magnet to the screen center while docked
// In vertical mode the anchor is the middle of the pill on the left or right screen edge.
const V_PILL_HALF_H = 124;

let anchor = null;
let lastLayout = '';

function revealIsland(focusInput = false) {
  if (userHidden) {
    userHidden = false;
    updateVisibility();
    notifyGeneral();
  }
  if (win && !win.isDestroyed()) {
    if (!win.isVisible()) win.show();
    if (focusInput) {
      focusInputActive = true;
      win.setFocusable(true);
      try { app.focus({ steal: true }); } catch {}
    } else if (!win.isFocusable()) {
      win.setFocusable(true);
    }
    win.focus();
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    revealIsland(false);
    send('toggle');
  });
}

// Pages never open windows or navigate inside the app; web links go to the default browser.
function lockNavigation(contents, isOwnPage) {
  const external = (url) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
  };
  contents.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (e, url) => {
    if (isOwnPage(url)) return;
    e.preventDefault();
    external(url);
  });
}

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

function defaultAnchor() {
  const { bounds, workArea } = screen.getPrimaryDisplay();
  const topBarH = workArea.y - bounds.y;
  const topY = topBarH >= 24 ? bounds.y + Math.max(1, Math.round((topBarH - PILL_H) / 2)) : bounds.y + FLOAT_TOP;
  return { x: bounds.x + bounds.width / 2, y: topY };
}

function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), hi);
}

// Clamp the anchor to the display, position the window around it and tell the renderer
// where the pill sits inside the window.
// --- the address bar slot ---
// While a Chromium browser is in front the island takes the right third of its address bar
// (the user's split: two thirds for the address, one third for the island); it shrinks to a
// thin line while the user types there. The user's own position is untouched and comes back
// as soon as the browser isn't in front.
let omni = null;
let omniKey = '';
function onOmni(o) {
  const next = o && features.get().addrIsland && !prefs.vertical ? o : null;
  const key = next ? `${next.x},${next.y},${next.w},${next.h},${next.focus}` : '';
  if (key === omniKey) return;
  omniKey = key;
  omni = next;
  layout();
}

function layoutAddressBar() {
  // the helper reports physical pixels; Electron places windows in DIPs
  const r = screen.screenToDipRect(null, { x: omni.x, y: omni.y, width: omni.w, height: omni.h });
  const b = screen.getDisplayMatching(r).bounds;
  const third = r.width / 3;
  const sh = Math.round(Math.min(30, Math.max(22, r.height + 6)));
  const sw = Math.round(Math.min(third - 12, 380));
  const cx = r.x + r.width - third / 2; // centre of the right third
  const top = Math.round(r.y + r.height / 2 - sh / 2);
  const wx = Math.round(clamp(cx - WIN_W / 2, b.x, b.x + b.width - WIN_W));
  const wy = Math.round(clamp(top - FLOAT_TOP, b.y, b.y + b.height - WIN_H));
  const cur = cachedWinBounds || win.getBounds();
  if (cur.x !== wx || cur.y !== wy || cur.width !== WIN_W || cur.height !== WIN_H) {
    win.setBounds({ x: wx, y: wy, width: WIN_W, height: WIN_H });
  }
  cachedWinBounds = { x: wx, y: wy, width: WIN_W, height: WIN_H };
  const msg = {
    x: Math.round(cx - wx), y: top - wy, docked: false, vertical: false, side: prefs.side,
    addr: omni.focus ? 'line' : 'slim', sw, sh,
  };
  const key = JSON.stringify(msg);
  if (key !== lastLayout) {
    lastLayout = key;
    send('anchor', msg);
  }
}

function topBarTrayReserve(bounds) {
  return clamp(Math.round(bounds.width * 0.175), 245, 315);
}

let lastAnchorOnTopBar = false;
let lastSkipTaskbar = features.get().skipTaskbar !== false;

function computeTopBarSlotY(display) {
  const b = display.bounds;
  const wa = display.workArea;
  const topBarH = wa.y - b.y;
  return topBarH >= 24 ? b.y + Math.max(1, Math.round((topBarH - PILL_H) / 2)) : b.y + FLOAT_TOP;
}

function layout() {
  if (!win || !anchor) return;
  const fNow = features.get();
  const slot = !drag ? (fNow.topBarSlot || 'auto') : 'auto';
  // not while the user drags the island somewhere else
  if (omni && !drag && slot === 'auto') {
    layoutAddressBar();
    return;
  }
  const display = screen.getDisplayNearestPoint({ x: Math.round(anchor.x), y: Math.round(anchor.y) });
  const b = display.bounds;
  const wa = display.workArea;
  const waTopGap = wa.y - b.y >= 24 ? wa.y - b.y : 0;
  let wx;
  let wy;
  let rightEdge = null;
  if (prefs.vertical) {
    anchor.x = prefs.side === 'left' ? b.x : b.x + b.width;
    anchor.y = clamp(anchor.y, wa.y + V_PILL_HALF_H, wa.y + wa.height - V_PILL_HALF_H);
    wx = prefs.side === 'left' ? b.x : b.x + b.width - WIN_W;
    wy = Math.round(clamp(anchor.y - WIN_H / 2, wa.y, wa.y + wa.height - WIN_H));
  } else if (slot === 'top-center') {
    anchor.x = b.x + b.width / 2;
    anchor.y = computeTopBarSlotY(display);
    prefs.docked = false;
    wx = Math.round(clamp(anchor.x - WIN_W / 2, b.x, b.x + b.width - WIN_W));
    wy = Math.round(b.y);
  } else if (slot === 'top-right') {
    rightEdge = b.x + b.width - topBarTrayReserve(b);
    anchor.x = rightEdge - PILL_HALF_W;
    anchor.y = computeTopBarSlotY(display);
    prefs.docked = false;
    wx = Math.round(clamp(rightEdge + 16 - WIN_W, b.x, b.x + b.width - WIN_W));
    wy = Math.round(b.y);
  } else {
    const ceilingTop = b.y;
    const minTopY = ceilingTop + (prefs.docked ? 0 : (waTopGap > 0 ? 0 : FLOAT_TOP));
    anchor.x = clamp(anchor.x, b.x + PILL_HALF_W, b.x + b.width - PILL_HALF_W);
    anchor.y = prefs.docked ? ceilingTop : clamp(anchor.y, minTopY, wa.y + wa.height - PILL_H - 6);
    wx = Math.round(clamp(anchor.x - WIN_W / 2, b.x, b.x + b.width - WIN_W));
    if (prefs.docked || (waTopGap > 0 && anchor.y < wa.y)) {
      wy = Math.round(ceilingTop);
    } else {
      const minWinY = waTopGap > 0 ? wa.y : b.y;
      wy = Math.round(clamp(anchor.y - FLOAT_TOP, minWinY, wa.y + wa.height - WIN_H));
    }
  }
  const cur = cachedWinBounds || win.getBounds();
  if (cur.x !== wx || cur.y !== wy || cur.width !== WIN_W || cur.height !== WIN_H) {
    win.setBounds({ x: wx, y: wy, width: WIN_W, height: WIN_H });
    ensureIslandTopmost();
  }
  cachedWinBounds = { x: wx, y: wy, width: WIN_W, height: WIN_H };
  const inTopSlot = !prefs.vertical && (slot === 'top-center' || slot === 'top-right');
  const placedOverTopBar = !prefs.vertical && ((waTopGap > 0 && anchor.y < wa.y) || inTopSlot);
  lastAnchorOnTopBar = placedOverTopBar;
  const overlayOnTaskbar = fNow.topBarOverlay !== false;
  const topBarH = waTopGap || (inTopSlot ? 36 : 0);
  const topBarInset = overlayOnTaskbar
    ? 0
    : (inTopSlot ? Math.max(waTopGap, 36) : (waTopGap ? Math.max(0, wa.y - wy) : 0));
  const msg = {
    x: Math.round(anchor.x - wx),
    y: Math.round(anchor.y - wy),
    docked: !prefs.vertical && slot === 'auto' && prefs.docked,
    vertical: prefs.vertical,
    side: prefs.side,
    slot: prefs.vertical ? 'auto' : slot,
    rightEdge: rightEdge !== null ? Math.round(rightEdge - wx) : null,
    topBarH,
    topBarInset,
    onTopTaskbar: placedOverTopBar,
    topBarOverlay: overlayOnTaskbar,
  };
  const key = JSON.stringify(msg);
  if (key !== lastLayout) {
    lastLayout = key;
    send('anchor', msg);
  }
}

function placeWindow() {
  if (!win) return;
  anchor = Number.isFinite(prefs.ax) && Number.isFinite(prefs.ay) ? { x: prefs.ax, y: prefs.ay } : defaultAnchor();
  layout();
}

function savePosition() {
  prefs.ax = Math.round(anchor.x);
  prefs.ay = Math.round(anchor.y);
  settings.save('settings.json', prefs);
}

function resetPosition() {
  prefs.docked = false;
  prefs.vertical = false;
  if ((features.get().topBarSlot || 'auto') !== 'auto') features.set({ topBarSlot: 'auto' });
  anchor = defaultAnchor();
  layout();
  savePosition();
  notifyGeneral();
}

// Switch between the horizontal island and a vertical one docked to the nearest side.
function setVertical(on) {
  if (!anchor || on === prefs.vertical) return;
  const b = screen.getDisplayNearestPoint({ x: Math.round(anchor.x), y: Math.round(anchor.y) }).bounds;
  if (on) {
    if ((features.get().topBarSlot || 'auto') !== 'auto') features.set({ topBarSlot: 'auto' });
    prefs.side = anchor.x < b.x + b.width / 2 ? 'left' : 'right';
    anchor = { x: anchor.x, y: anchor.y + V_PILL_HALF_H };
  } else {
    prefs.docked = false;
    const x = prefs.side === 'left' ? b.x + 260 : b.x + b.width - 260;
    anchor = { x, y: anchor.y - V_PILL_HALF_H };
  }
  prefs.vertical = on;
  layout();
  savePosition();
  notifyGeneral();
}

// --- dragging ---
// The renderer reports drag start/end; while dragging the window follows the cursor.
let drag = null;
ipcMain.on('drag-start', () => {
  if (!win || drag || !anchor) return;
  const p = screen.getCursorScreenPoint();
  // grab the (shrinking) pill near where it was pressed so it stays under the cursor
  const ox = clamp(p.x - anchor.x, -PILL_HALF_W + 16, PILL_HALF_W - 16);
  const oy = prefs.vertical
    ? clamp(p.y - anchor.y, -V_PILL_HALF_H + 20, V_PILL_HALF_H - 20)
    : clamp(p.y - anchor.y, 4, PILL_H - 6);
  drag = { ox, oy, timer: setInterval(followCursor, 8) };
});

function followCursor() {
  if (!drag || !win || win.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  if (drag.lx === p.x && drag.ly === p.y) return;
  drag.lx = p.x;
  drag.ly = p.y;
  const disp = screen.getDisplayNearestPoint(p);
  const b = disp.bounds;
  const wa = disp.workArea;
  if (prefs.vertical) {
    // slides along the edge; crossing the middle of the screen moves it to the other side
    prefs.side = p.x < b.x + b.width / 2 ? 'left' : 'right';
    anchor = { x: p.x, y: p.y - drag.oy };
    layout();
    return;
  }
  const next = { x: p.x - drag.ox, y: p.y - drag.oy };
  const waTopGap = wa.y - b.y >= 24 ? wa.y - b.y : 0;
  const topSnapBand = waTopGap > 0 ? Math.max(SNAP_PX, waTopGap) : SNAP_PX;
  const inTopZone = next.y - b.y < topSnapBand;
  let docked = false;
  if (inTopZone) {
    const center = b.x + b.width / 2;
    const traySpotX = b.x + b.width - topBarTrayReserve(b) - PILL_HALF_W;
    if (Math.abs(next.x - center) < CENTER_SNAP_PX) next.x = center;
    else if (Math.abs(next.x - traySpotX) < CENTER_SNAP_PX) next.x = traySpotX;
    if (waTopGap > 0 && features.get().islandStyle !== 'notch' && next.y - b.y > 3) {
      docked = false;
      next.y = computeTopBarSlotY(disp);
    } else {
      docked = true;
      next.y = b.y;
    }
  }
  prefs.docked = docked;
  anchor = next;
  layout();
}

ipcMain.on('drag-end', () => {
  if (!drag) return;
  clearInterval(drag.timer);
  drag = null;
  if ((features.get().topBarSlot || 'auto') !== 'auto') features.set({ topBarSlot: 'auto' });
  savePosition();
  captureBackdrop(); // refresh the glass for the new spot right away
  // don't pop the island open right after a move; re-arm when the cursor leaves
  suppressUntilLeave = true;
  send('hover', false);
});

function updateVisibility() {
  if (!win || win.isDestroyed()) return;
  const f = features.get();
  const shouldShow = !userHidden && !(fullscreenHidden && f.hideFullscreen);
  if (shouldShow && !win.isVisible()) {
    win.show();
    win.setSkipTaskbar(f.skipTaskbar !== false);
    ensureIslandTopmost();
  }
  if (!shouldShow && win.isVisible()) win.hide();
  send('visibility', shouldShow);
}

function getIslandNativeHwnd() {
  if (!win || win.isDestroyed()) return '';
  try {
    const hBuf = win.getNativeWindowHandle();
    return process.arch === 'x64' ? hBuf.readBigInt64LE(0).toString() : hBuf.readInt32LE(0).toString();
  } catch (e) {
    return '';
  }
}

function sendIslandHwnd() {
  const hwnd = getIslandNativeHwnd();
  if (hwnd) mediaWrite(`island-hwnd ${hwnd}`);
}

function ensureIslandTopmost() {
  if (win && !win.isDestroyed()) {
    try {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.moveTop();
      mediaWrite('pin-topmost');
    } catch {}
  }
}

function createWindow() {
  win = new BrowserWindow({
    type: 'toolbar',
    width: WIN_W,
    height: WIN_H,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: features.get().skipTaskbar !== false,
    focusable: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      enableWebSQL: false,
      v8CacheOptions: 'none',
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  win.setContentProtection(false);
  placeWindow();

  win.on('blur', ensureIslandTopmost);
  win.on('focus', ensureIslandTopmost);
  win.on('move', () => {
    if (win && !win.isDestroyed()) cachedWinBounds = win.getBounds();
  });
  win.on('show', () => {
    ensureIslandTopmost();
    sendIslandHwnd();
  });

  win.webContents.on('preload-error', (_e, p, err) => console.error('[preload-error]', p, err));
  win.webContents.on('console-message', (e) => {
    const lv = e?.level;
    const msg = e?.message || '';
    const src = e?.sourceId || '';
    const ln = e?.lineNumber ?? 0;
    if (lv === 'warning' || lv === 'error' || lv >= 2) console.error('[renderer]', msg, src ? `(${path.basename(src)}:${ln})` : '');
  });
  // absolute: when started through the resources/app stub the app root isn't this folder
  lockNavigation(win.webContents, (url) => url.startsWith('file:'));
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => {
    try { win.webContents.setAudioMuted(false); } catch {}
    lastLayout = '';
    layout();
  });
  win.once('ready-to-show', () => {
    win.show();
    ensureIslandTopmost();
    sendIslandHwnd();
    log.info('Window shown via ready-to-show');
    setTimeout(() => {
      try { win.webContents.session.clearCache(); } catch {}
      mediaWrite(`trim-ram ${process.pid}`);
    }, 2500);
  });
}

// --- system bridge: helper/nova-helper.exe (SMTC media, volume, brightness, fullscreen,
// window in front, keyboard, clipboard sequence, idle time). Compiled C#, no PowerShell. ---
function scriptPath(name) {
  return path.join(__dirname, name).replace('app.asar', 'app.asar.unpacked');
}
const HELPER = () => scriptPath(path.join('helper', 'nova-helper.exe'));

// Health of the bridge, shown in Settings (antivirus may block the helper).
const bridge = { state: 'starting', detail: '', lastLine: 0, engine: 'helper' };
function bridgeStatus() {
  const fresh = Date.now() - bridge.lastLine < 10000;
  return { state: fresh ? 'ok' : bridge.state === 'starting' ? 'starting' : 'failed', detail: bridge.detail, engine: bridge.engine };
}

let lastNotifPolicyKey = '';
let lastOmniSent = null;
function syncHelperNotificationPolicy(force = false) {
  const f = features.get();
  const islandOn = f.islandNotifications !== false;
  const replaceOn = islandOn && f.replaceWindowsNotifications !== false;
  const silentOn = islandOn && f.notifSilentMode === true;
  const key = `${islandOn ? 1 : 0}|${replaceOn ? 1 : 0}|${silentOn ? 1 : 0}`;
  if (force || key !== lastNotifPolicyKey) {
    lastNotifPolicyKey = key;
    if (!islandOn) {
      mediaWrite('notif-capture-off');
    } else {
      if (replaceOn) mediaWrite('notif-replace-on');
      else {
        mediaWrite('notif-replace-off');
        mediaWrite('notif-capture-on');
      }
      mediaWrite(silentOn ? 'notif-silent-on' : 'notif-silent-off');
    }
  }
  const omniOn = !!f.addrIsland || !!deepFocusActive;
  if (force || omniOn !== lastOmniSent) {
    lastOmniSent = omniOn;
    mediaWrite(omniOn ? 'omni-on' : 'omni-off');
  }
}

const recentNotifs = new Map();

let mediaRestartTimer = null;
function scheduleMediaRestart() {
  if (quitting || mediaRestartTimer) return;
  mediaRestartTimer = setTimeout(() => {
    mediaRestartTimer = null;
    startMedia();
  }, 3000);
}

let lastIdleMediaKey = '';
function startMedia() {
  if (quitting || media) return;
  lastNotifPolicyKey = '';
  lastOmniSent = null;
  lastIdleMediaKey = '';
  media = spawn(HELPER(), [], { windowsHide: true });
  let syncedOnce = false;
  setTimeout(() => {
    if (!syncedOnce) {
      syncedOnce = true;
      syncHelperNotificationPolicy(true);
      sendIslandHwnd();
      if (deepFocusActive) {
        mediaWrite(`pac-on ${deepFocus.PAC_URL}`);
        mediaWrite('hide-desktop-icons');
      }
    }
  }, 400);
  let buffer = '';
  media.stdin?.on('error', () => {});
  media.on('error', (err) => {
    console.error('[media] failed to start:', err.message);
    bridge.state = 'failed';
    bridge.detail = err.message;
    media = null;
    scheduleMediaRestart();
  });
  media.stderr.setEncoding('utf8');
  media.stderr.on('data', (d) => {
    console.error('[media]', d.trim());
    bridge.detail = d.trim().split('\n')[0].slice(0, 200);
  });
  media.stdout.setEncoding('utf8');
  media.stdout.on('data', (chunk) => {
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i).replace(/^﻿/, '').trim();
      buffer = buffer.slice(i + 1);
      if (!line.startsWith('{')) continue;
      try {
        const data = JSON.parse(line);
        bridge.lastLine = Date.now();
        bridge.state = 'ok';
        if (!syncedOnce) {
          syncedOnce = true;
          syncHelperNotificationPolicy(true);
          sendIslandHwnd();
          if (deepFocusActive) {
            mediaWrite(`pac-on ${deepFocus.PAC_URL}`);
            mediaWrite('hide-desktop-icons');
          }
        }
        if (data.error) console.error('[media]', data.error);
        if (typeof data.selectionCopied === 'boolean' && pendingSelectionResolve) {
          const r = pendingSelectionResolve;
          pendingSelectionResolve = null;
          r(data.selectionCopied);
        }
        if (typeof data.clip === 'number') onClipboardSeq(data.clip, !!data.clipPriv);
        if ('omni' in data) onOmni(data.omni);
        if (data.notif && typeof data.notif === 'object') {
          const f = features.get();
          if (f.islandNotifications !== false) {
            const k = `${data.notif.app || ''}|${data.notif.title || ''}|${data.notif.message || ''}`;
            const now = Date.now();
            if (now - (recentNotifs.get(k) || 0) > 2000) {
              recentNotifs.set(k, now);
              if (recentNotifs.size > 40) recentNotifs.clear();
              ensureIslandTopmost();
              send('island-notification', {
                app: data.notif.app || 'Windows',
                title: data.notif.title || 'Notification',
                message: data.notif.message || '',
                icon: data.notif.icon || '',
                appColor: '#0A84FF',
                id: data.notif.id,
                aumid: data.notif.aumid || '',
              });
            }
          }
        }
        if (deepFocusActive && (data.fgTitle || data.omni || data.fgProc)) {
          const rawProc = (data.fgProc || '').replace(/\.exe$/i, '').trim();
          const proc = rawProc.toLowerCase();
          const title = (data.fgTitle || '').toLowerCase();
          const omniUrl = (data.omni && typeof data.omni === 'object' && data.omni.url ? data.omni.url : '').toLowerCase();
          const checkText = `${proc} ${title} ${omniUrl}`;

          // System exemptions: never minimize desktop shell or HyperNova itself
          const isSystem = /^(explorer|hypernova|taskmgr|dwm|searchhost|startmenuexperiencehost|shellexperiencehost|shellhost|lockapp|applicationframehost)$/i.test(proc);

          if (!isSystem && (proc || title)) {
            let shouldMinimize = false;
            let blockedReason = '';

            if (focusShieldConfig.mode === 'whitelist') {
              const allowedList = focusShieldConfig.whitelist || [];
              const isAllowed = allowedList.some((w) => {
                const target = (w || '').trim().toLowerCase();
                return target && (proc === target || proc.includes(target) || title.includes(target));
              });
              if (!isAllowed) {
                shouldMinimize = true;
                blockedReason = data.fgProc || data.fgTitle || 'Unapproved App';
              }
            } else {
              // Blacklist mode (default)
              const blockedList = focusShieldConfig.blacklist || [];
              for (const item of blockedList) {
                const target = (item || '').trim().toLowerCase();
                if (target && checkText.includes(target)) {
                  shouldMinimize = true;
                  blockedReason = item;
                  break;
                }
              }
            }

            if (shouldMinimize) {
              mediaWrite('minimize-fg');
              const now = Date.now();
              if (now - lastDistractionToast > 3500) {
                lastDistractionToast = now;
                send('distraction-detected', blockedReason);
              }
            }
          }
        }
        if (typeof data.fs === 'boolean' && data.fs !== fullscreenHidden) {
          fullscreenHidden = data.fs;
          updateVisibility();
        }
        if ('has' in data) {
          if (!data.has) {
            const idleKey = `${data.vol ?? ''}|${data.muted ? 1 : 0}|${data.bright ?? ''}|${data.fs ? 1 : 0}|${data.kl ?? ''}|${data.caps ? 1 : 0}|${data.fgProc || ''}|${Math.floor((data.idle || 0) / 30)}`;
            if (idleKey !== lastIdleMediaKey) {
              lastIdleMediaKey = idleKey;
              send('media', data);
            }
          } else {
            lastIdleMediaKey = '';
            send('media', data);
          }
        }
      } catch {}
    }
  });
  media.on('exit', (code) => {
    media = null;
    if (Date.now() - bridge.lastLine > 10000) {
      bridge.state = 'failed';
      bridge.detail ||= `helper exited (code ${code})`;
    }
    scheduleMediaRestart();
  });
}

// --- copied images (Win+Shift+S and friends) ---
// The bridge reports Windows' clipboard sequence number; the image is only read when it
// changes, so a big screenshot sitting on the clipboard costs nothing.
const { clipboard } = require('electron');
let clipSeq = null;
let lastShot = null; // nativeImage of the last copied image, until it is saved or replaced
let pendingSelectionResolve = null;
let registeredTranslateShortcut = '';
async function onClipboardSeq(seq, isPrivate) {
  if (clipSeq === null) { clipSeq = seq; return; } // whatever was there at startup is old news
  if (seq === clipSeq) return;
  clipSeq = seq;
  system.clipboardChanged(isPrivate); // text: history and smart actions
  if (isPrivate || !features.get().screenshotToast) return;
  // Electron 44: images come from clipboard.read() items as blobs
  let img = null;
  try {
    for (const item of await clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (!type) continue;
      const blob = await item.getType(type);
      img = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
      break;
    }
  } catch (err) {
    console.error('[screenshot] read', err.message);
  }
  if (!img || img.isEmpty()) return;
  lastShot = img;
  const { width, height } = img.getSize();
  send('screenshot', { thumb: img.resize({ height: 72, quality: 'good' }).toDataURL(), width, height });
}
ipcMain.on('shot-to-shelf', async () => {
  if (!lastShot) return;
  const dir = path.join(app.getPath('pictures'), 'Nova Island');
  const pad = (n) => String(n).padStart(2, '0');
  const d = new Date();
  const file = path.join(dir, `Screenshot ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, lastShot.toPNG());
    shelf.add([file]);
    send('shelf', await shelf.list());
    send('shot-saved', { name: path.basename(file), path: file });
  } catch (err) {
    console.error('[screenshot]', err.message);
  }
});

ipcMain.handle('capture-screenshot', async () => {
  if (process.platform !== 'win32') return { ok: false, error: 'unsupported' };
  const dir = path.join(app.getPath('pictures'), 'Nova Island');
  const pad = (n) => String(n).padStart(2, '0');
  const d = new Date();
  const file = path.join(dir, `Screenshot ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`);
  let hid = false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (win && !win.isDestroyed()) {
      win.setOpacity(0);
      hid = true;
      await new Promise((r) => setTimeout(r, 90));
    }
    const psCmd = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp=New-Object System.Drawing.Bitmap($b.Width,$b.Height); $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save('${file.replace(/'/g, "''")}',[System.Drawing.Imaging.ImageFormat]::Png); try { [System.Windows.Forms.Clipboard]::SetImage($bmp) } catch {}; $g.Dispose(); $bmp.Dispose();`;
    await new Promise((resolve, reject) => {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Sta', '-WindowStyle', 'Hidden', '-Command', psCmd], { windowsHide: true });
      ps.on('error', reject);
      ps.on('exit', (code) => (code === 0 && fs.existsSync(file) ? resolve() : reject(new Error(`exit ${code}`))));
    });
    const img = nativeImage.createFromPath(file);
    if (!img.isEmpty()) {
      lastShot = img;
    }
    shelf.add([file]);
    send('shelf', await shelf.list());
    send('shot-saved', { name: path.basename(file), path: file });
    return { ok: true, name: path.basename(file), path: file };
  } catch (err) {
    console.error('[capture-screenshot]', err.message);
    return { ok: false, error: err.message };
  } finally {
    if (hid && win && !win.isDestroyed()) win.setOpacity(1);
  }
});

const MEDIA_CMD = /^(toggle|next|prev|mute|seek \d+(\.\d+)?|vol [01](\.\d+)?|bright \d{1,3})$/;
ipcMain.on('media-cmd', (_e, cmd) => {
  if (typeof cmd === 'string' && MEDIA_CMD.test(cmd)) mediaWrite(cmd);
});

function mediaWrite(cmd) {
  if (media && !media.killed && media.stdin && !media.stdin.destroyed && media.stdin.writable) {
    try {
      media.stdin.write(cmd + '\n');
      return true;
    } catch {}
  }
  return false;
}

// --- mini player (pop a YouTube video out of the browser) ---
const BROWSER_PROCS = ['chrome', 'msedge', 'brave', 'vivaldi', 'opera'];
const APP_ID = /^[\w.!-]+$/;

function browserProc(appId) {
  const id = String(appId || '').toLowerCase();
  return BROWSER_PROCS.find((p) => id.includes(p)) || null;
}

function findTabUrl(proc, title) {
  return new Promise((resolve) => {
    const ps = spawn(HELPER(), ['yturl', proc, String(title || '').slice(0, 200)], { windowsHide: true });
    let out = '';
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => { try { ps.kill(); } catch {} finish(''); }, 10000);
    ps.on('error', () => finish(''));
    ps.stdout.setEncoding('utf8');
    ps.stdout.on('data', (d) => (out += d));
    ps.on('exit', () => {
      try {
        const r = JSON.parse(out.replace(/^﻿/, '').trim());
        finish(r.url || '');
      } catch {
        finish('');
      }
    });
  });
}

function youtubeId(url) {
  const m = String(url).match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/);
  return m ? m[1] : null;
}

ipcMain.handle('mini-open', async (_e, req) => {
  const appId = String(req?.app || '');
  const proc = browserProc(appId);
  if (!proc || !APP_ID.test(appId)) return { ok: false, error: 'not-browser' };
  const pos = Math.max(0, Number(req.pos) || 0);
  const wasPlaying = !!req.playing;

  // pause first so the tab stops exactly where the mini player will pick up
  mediaWrite(`pauseapp ${appId}`);
  const url = await findTabUrl(proc, req.title);
  const id = youtubeId(url);
  if (!id) {
    if (wasPlaying) mediaWrite(`playapp ${appId}`);
    return { ok: false, error: 'no-url' };
  }

  await mini.open({
    id,
    t: pos,
    appId,
    title: String(req.title || ''),
    onClose: (time, resume) => {
      // back in the tab at the second the mini player reached
      mediaWrite(`seekapp ${appId} ${Math.max(0, time).toFixed(2)}`);
      if (resume) setTimeout(() => mediaWrite(`playapp ${appId}`), 250);
    },
  });
  return { ok: true };
});

// --- glass backdrop ---
// CSS backdrop-filter cannot see other windows, so capture the screen area under the
// island at low resolution and let the renderer blur it.
// The backdrop is re-captured often while the island is open or changing shape, rarely while
// it sits collapsed, and not at all while hidden; an unchanged picture is not re-sent.
const CAPTURE_ACTIVE_MS = 700;
const CAPTURE_IDLE_MS = 3000;
let capturing = false;
let captureTimer = null;
let lastCaptureKey = '';
let busyUntil = 0;
function scheduleCapture(ms) {
  // Disabled: desktopCapturer blocks main thread and causes WebRTC error 170 on Windows
}
async function captureBackdrop() {
  return;
}

// --- hover detection with intent ---
// Forwarded mouse events are unreliable on transparent windows, so poll the cursor.
// The island only becomes interactive after the cursor rests on it, so a quick sweep
// to a browser tab underneath never gets caught.
let islandRect = { x: 0, y: 0, width: 0, height: 0 };
let inside = false;
let active = false;
let enteredAt = 0;
let suppressUntilLeave = false;
let interactiveMode = false;

ipcMain.on('interactive-mode', (_e, on) => {
  interactiveMode = !!on;
  if (interactiveMode && inside && !suppressUntilLeave) {
    setActive(true);
  }
});

let lastTopmostAt = 0;
ipcMain.on('island-rect', (_e, r) => {
  const resized = r.width !== islandRect.width || r.height !== islandRect.height;
  islandRect = r;
  if (resized) {
    busyUntil = Date.now() + 2000;
    scheduleCapture(120);
    const now = Date.now();
    if (r.settled !== false || now - lastTopmostAt > 300) {
      lastTopmostAt = now;
      ensureIslandTopmost();
    }
  }
});

function setActive(on) {
  if (on === active) return;
  active = on;
  win.setIgnoreMouseEvents(!on);
  if (on) {
    scheduleCapture(60);
    win.setFocusable(true);
    ensureIslandTopmost();
  } else {
    // Only drop focusable if no input is currently active
    if (!focusInputActive && win.isFocusable()) {
      win.setFocusable(false);
      ensureIslandTopmost();
    }
  }
  send('hover', on);
}

// Nova's eyes follow the cursor while it is near the island (sent only on real movement).
const NEAR_PX = 240;
let nearSent = null;
function sendNear(x, y) {
  if (!features.get().novaEyes || !islandRect.width) return;
  const dx = Math.round(x - (islandRect.x + islandRect.width / 2));
  const dy = Math.round(y - (islandRect.y + islandRect.height / 2));
  if (Math.abs(dx) >= NEAR_PX || Math.abs(dy) >= NEAR_PX || (dx * dx + dy * dy) >= NEAR_PX * NEAR_PX) {
    if (nearSent !== null) {
      nearSent = null;
      send('near', null);
    }
    return;
  }
  if (nearSent && Math.abs(nearSent.dx - dx) < 4 && Math.abs(nearSent.dy - dy) < 4) return;
  nearSent = { dx, dy };
  send('near', nearSent);
}

function pollCursor() {
  if (!win || win.isDestroyed() || !win.isVisible() || drag) return 120;
  const p = screen.getCursorScreenPoint();
  const b = cachedWinBounds || win.getBounds();
  if (!b) return 120;
  cachedWinBounds = b;
  const x = p.x - b.x;
  const y = p.y - b.y;
  sendNear(x, y);
  const pad = active ? 10 : 6;
  const minY = (!active && lastAnchorOnTopBar) ? Math.min(0, islandRect.y - pad) : (islandRect.y - pad);
  const now =
    islandRect.width > 0 &&
    x >= islandRect.x - pad &&
    x <= islandRect.x + islandRect.width + pad &&
    y >= minY &&
    y <= islandRect.y + islandRect.height + pad;
  if (now && !inside) enteredAt = Date.now();
  inside = now;
  if (!now) {
    suppressUntilLeave = false;
    setActive(false);
  } else if (!active && !suppressUntilLeave && (interactiveMode || Date.now() - enteredAt >= (lastAnchorOnTopBar ? 15 : HOVER_INTENT_MS))) {
    setActive(true);
  }
  const nearZone =
    islandRect.width > 0 &&
    x >= islandRect.x - 160 &&
    x <= islandRect.x + islandRect.width + 160 &&
    y >= islandRect.y - 110 &&
    y <= islandRect.y + islandRect.height + 110;
  return (inside || active || interactiveMode || nearZone) ? 14 : 54;
}

function schedulePollCursor() {
  if (pollCursorTimer) clearTimeout(pollCursorTimer);
  const delay = pollCursor();
  pollCursorTimer = setTimeout(schedulePollCursor, delay);
}

// Text inputs (app search) need keyboard focus; the window is otherwise non-focusable.
ipcMain.on('focus-input', (_e, on) => {
  if (!win) return;
  focusInputActive = !!on;
  win.setFocusable(true);
  if (on) {
    win.focus();
  }
});

// --- apps ---
ipcMain.handle('apps-list', () => apps.list());
ipcMain.handle('apps-all', () => apps.all());
ipcMain.on('apps-add', (_e, id) => apps.add(id));
ipcMain.on('apps-remove', (_e, id) => apps.remove(id));
ipcMain.on('apps-launch', (_e, id) => apps.launch(id));
ipcMain.on('apps-reorder', (_e, ids) => apps.reorder(ids));

// --- shelf ---
const shelfChanged = async () => send('shelf', await shelf.list());
shelf.setOnChange?.(() => { shelfChanged(); });
ipcMain.handle('shelf-list', () => shelf.list());
ipcMain.on('shelf-add', (_e, paths) => {
  if (Array.isArray(paths)) shelf.add(paths);
  shelfChanged();
});
ipcMain.on('shelf-remove', (_e, p) => { shelf.remove(p); shelfChanged(); });
ipcMain.on('shelf-clear', () => { shelf.clear(); shelfChanged(); });
ipcMain.on('shelf-open', (_e, p) => shelf.open(p));
ipcMain.on('shelf-reveal', (_e, p) => shelf.reveal(p));
ipcMain.on('shelf-drag', (e, p) => shelf.startDrag(e.sender, p));
ipcMain.handle('shelf-copy', (_e, paths) => shelf.copyFileToClipboard(paths));
ipcMain.handle('shelf-phone-start', () => shelf.startPhoneBridge());
ipcMain.handle('shelf-phone-stop', () => shelf.stopPhoneBridge());

// --- system ---
ipcMain.handle('system-snapshot', () => system.snapshot());
ipcMain.on('clip-copy', (_e, i) => system.copyClip(i));
ipcMain.on('copy-text', (_e, text) => {
  if (typeof text === 'string') {
    clipboard.writeText(text);
  }
});
ipcMain.on('clip-clear', () => system.clearClips());
ipcMain.handle('prayer-snapshot', () => prayer.snapshot());

// --- Instant Translator & Pronunciation (Google Translate + TTS via Main Process) ---
ipcMain.handle('translate-text', async (_e, payload) => {
  try {
    const text = String(payload?.text || '').trim();
    if (!text) return { ok: false, error: 'empty' };
    const sl = encodeURIComponent(String(payload?.sl || 'auto'));
    const tl = encodeURIComponent(String(payload?.tl || 'ar'));
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&dt=bd&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    const translated = Array.isArray(data?.[0])
      ? data[0].map((seg) => seg?.[0] || '').join('').trim()
      : '';
    let pos = '';
    let terms = '';
    if (Array.isArray(data?.[1]) && data[1].length > 0) {
      const dictEntry = data[1][0];
      pos = dictEntry?.[0] || '';
      terms = Array.isArray(dictEntry?.[1]) ? dictEntry[1].slice(0, 6).join(', ') : '';
    }
    return { ok: !!translated, translated, pos, terms, detectedLang: data?.[2] || '' };
  } catch (err) {
    return { ok: false, error: err?.message || 'network' };
  }
});

ipcMain.handle('translate-tts', async (_e, payload) => {
  try {
    const text = String(payload?.text || '').trim().slice(0, 200);
    if (!text) return { ok: false, error: 'empty' };
    const lang = encodeURIComponent(String(payload?.lang || 'en').split('-')[0]);
    const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) return { ok: false, error: 'empty-audio' };
    return { ok: true, dataUrl: `data:audio/mpeg;base64,${buf.toString('base64')}` };
  } catch (err) {
    return { ok: false, error: err?.message || 'tts-failed' };
  }
});

async function triggerTranslateSelectedText() {
  let selected = '';
  try {
    const waitCopy = new Promise((resolve) => {
      pendingSelectionResolve = resolve;
      setTimeout(() => {
        if (pendingSelectionResolve === resolve) {
          pendingSelectionResolve = null;
          resolve(false);
        }
      }, 240);
    });
    if (mediaWrite('copy-selection')) {
      await waitCopy;
    } else {
      pendingSelectionResolve = null;
    }
    selected = (clipboard.readText() || '').trim();
  } catch {
    selected = (clipboard.readText() || '').trim();
  }
  revealIsland(true);
  send('translate-selection', selected);
}

function syncTranslateShortcut() {
  const nextSc = String(features.get().translateShortcut || 'CommandOrControl+Alt+T').trim();
  if (registeredTranslateShortcut && registeredTranslateShortcut !== nextSc) {
    try { globalShortcut.unregister(registeredTranslateShortcut); } catch {}
    registeredTranslateShortcut = '';
  }
  if (!nextSc || nextSc === 'none') return true;
  if (registeredTranslateShortcut === nextSc && globalShortcut.isRegistered(nextSc)) return true;
  try {
    const ok = globalShortcut.register(nextSc, () => {
      triggerTranslateSelectedText();
    });
    if (ok) registeredTranslateShortcut = nextSc;
    return ok;
  } catch {
    return false;
  }
}

// --- IDM Nova downloads ---
ipcMain.handle('dl-snapshot', () => downloads.snapshot());
ipcMain.on('dl-control', (_e, id, action) => downloads.control(typeof id === 'string' ? id : '', String(action)));

// --- start with Windows / setup ---
// Start with Windows = a shortcut in the user's Startup folder (works for both the dev
// launch "electron.exe <folder>" and a packaged build).
function startupLink() {
  return path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Nova Island.lnk');
}

function shortcutOptions() {
  return {
    target: process.execPath,
    args: app.isPackaged ? '' : `"${__dirname}"`,
    cwd: __dirname,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    iconIndex: 0,
    description: 'Nova Island',
  };
}

// Installed builds use the system login item; a dev run ("electron.exe <folder>") keeps the
// shortcut in the Startup folder, since the login item would only start bare Electron.
function startsWithWindows() {
  return app.isPackaged ? app.getLoginItemSettings().openAtLogin : fs.existsSync(startupLink());
}

function setStartWithWindows(on) {
  if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: on });
    return on;
  }
  const link = startupLink();
  if (!on) {
    try { fs.unlinkSync(link); } catch {}
    return false;
  }
  return shell.writeShortcutLink(link, 'create', shortcutOptions());
}

// "Setup Nova Island.cmd" launches the app with --setup: create the desktop icon and the
// startup entry, and write what happened to setup-log.txt next to the app.
function runSetup() {
  const lines = [`Nova Island setup - ${new Date().toLocaleString()}`];
  const desktop = path.join(app.getPath('desktop'), 'Nova Island.lnk');
  try {
    const ok = shell.writeShortcutLink(desktop, 'create', shortcutOptions());
    lines.push(`${ok && fs.existsSync(desktop) ? 'OK  ' : 'FAIL'} desktop shortcut: ${desktop}`);
  } catch (err) {
    lines.push(`FAIL desktop shortcut: ${err.message}`);
  }
  try {
    const ok = setStartWithWindows(true);
    lines.push(`${ok && fs.existsSync(startupLink()) ? 'OK  ' : 'FAIL'} start with Windows: ${startupLink()}`);
  } catch (err) {
    lines.push(`FAIL start with Windows: ${err.message}`);
  }
  lines.push(`app: ${process.execPath} ${__dirname}`);
  const logDir = __dirname;
  try {
    fs.writeFileSync(path.join(logDir, 'setup-log.txt'), lines.join('\r\n') + '\r\n');
  } catch {}
  console.log(lines.join('\n'));
}

app.on('second-instance', (_e, argv) => {
  if (argv.includes('--setup')) runSetup();
  if (argv.includes('--prefs') || argv.includes('--settings')) prefsWindow.open();
});

// --- menus ---
function appMenu() {
  const isAr = (features.get().appLang || 'ar') === 'ar';
  return Menu.buildFromTemplate([
    { label: 'HyperNova — Dynamic Island for Desktop', enabled: false },
    { type: 'separator' },
    {
      label: isAr ? 'إظهار الجزيرة' : 'Show island',
      type: 'checkbox',
      checked: !userHidden,
      click: (item) => { userHidden = !item.checked; updateVisibility(); notifyGeneral(); },
    },
    {
      label: isAr ? 'نمط الجزيرة (Style)' : 'Island Style',
      submenu: [
        {
          label: isAr ? 'كبسولة عائمة (Pill)' : 'Floating Pill',
          type: 'radio',
          checked: (features.get().islandStyle || 'pill') === 'pill',
          click: () => features.set({ islandStyle: 'pill' }),
        },
        {
          label: isAr ? 'خط رفيع مدمج (Line / Inline)' : 'Inline Bar (Line)',
          type: 'radio',
          checked: features.get().islandStyle === 'line',
          click: () => features.set({ islandStyle: 'line' }),
        },
        {
          label: isAr ? 'نوتش علوي (Notch)' : 'Top Notch',
          type: 'radio',
          checked: features.get().islandStyle === 'notch',
          click: () => features.set({ islandStyle: 'notch' }),
        },
      ],
    },
    {
      label: isAr ? 'الموضع في الشريط العلوي (Taskbar)' : 'Top Taskbar Slot',
      submenu: [
        {
          label: isAr ? 'تلقائي / سحب حر (Auto)' : 'Auto / Free Drag',
          type: 'radio',
          checked: (features.get().topBarSlot || 'auto') === 'auto',
          click: () => features.set({ topBarSlot: 'auto' }),
        },
        {
          label: isAr ? 'مكان 1: المنتصف فوق الشريط' : 'Spot 1: Top Center',
          type: 'radio',
          checked: features.get().topBarSlot === 'top-center',
          click: () => features.set({ topBarSlot: 'top-center' }),
        },
        {
          label: isAr ? 'مكان 2: اليمين قبل الأيقونات' : 'Spot 2: Top Right (Before Tray)',
          type: 'radio',
          checked: features.get().topBarSlot === 'top-right',
          click: () => features.set({ topBarSlot: 'top-right' }),
        },
      ],
    },
    {
      label: isAr ? 'الوضع الرأسي (تثبيت جانبي)' : 'Vertical (dock left / right)',
      type: 'checkbox',
      checked: prefs.vertical,
      click: (item) => setVertical(item.checked),
    },
    { label: isAr ? 'إعادة ضبط الموضع' : 'Reset position', click: resetPosition },
    {
      label: isAr ? 'التشغيل مع بدء ويندوز' : 'Start with Windows',
      type: 'checkbox',
      checked: startsWithWindows(),
      click: (item) => { setStartWithWindows(item.checked); notifyGeneral(); },
    },
    { label: isAr ? 'توسيع / طي   Ctrl+Alt+I' : 'Expand / collapse   Ctrl+Alt+I', click: () => send('toggle') },
    {
      label: isAr ? 'البحث السريع (Spotlight)   Alt+Space' : 'Quick Search (Spotlight)   Alt+Space',
      click: () => {
        if (win && !win.isDestroyed()) {
          if (!win.isVisible()) win.show();
          focusInputActive = true;
          win.setFocusable(true);
          win.focus();
          send('open-spotlight');
        }
      },
    },
    { label: isAr ? 'الإعدادات…' : 'Settings…', click: () => prefsWindow.open() },
    { type: 'separator' },
    { label: isAr ? 'خروج' : 'Quit', click: () => app.quit() },
  ]);
}

ipcMain.on('context-menu', () => appMenu().popup({ window: win }));

// --- Settings window ---
// General options live in main (position, startup); feature switches live in features.js.
function generalState() {
  return { shown: !userHidden, vertical: !!prefs.vertical, startWithWindows: startsWithWindows(), version: app.getVersion() };
}
function notifyGeneral() {
  prefsWindow.send('general', generalState());
}
ipcMain.on('open-settings', () => prefsWindow.open());
ipcMain.on('prefs-closed-trim', () => {
  setTimeout(() => {
    try { win?.webContents?.session?.clearCache(); } catch {}
    mediaWrite(`trim-ram ${process.pid}`);
  }, 500);
});
// the island page reports once all its scripts ran (an early error would stop it before this)
ipcMain.on('island-ready', () => log.info('island ready'));
ipcMain.on('update-install', () => updater.install());
ipcMain.handle('features-get', () => features.get());

// --- Deep Focus (Force Majeure) & Focus Shield (Whitelist / Blacklist) ---
const deepFocus = require('./deep-focus');
const DEEPFOCUS_STATE_FILE = path.join(app.getPath('userData'), 'deepfocus.state');
let deepFocusActive = false;
let lastDistractionToast = 0;

const defaultFocusShield = {
  mode: 'blacklist',
  blacklist: [
    'facebook', 'youtube', 'instagram', 'tiktok', 'twitter', 'x.com', 'reddit', 'netflix', 'twitch', 'discord', 'steam', 'telegram', 'whatsapp', 'spotify', 'vlc', 'epicgames', 'battlenet'
  ],
  whitelist: [
    'code', 'devenv', 'cursor', 'terminal', 'wt', 'cmd', 'powershell', 'word', 'excel', 'powerpnt', 'notion', 'obsidian', 'slack'
  ]
};
let focusShieldConfig = Object.assign(
  {},
  defaultFocusShield,
  settings.load('focus-shield.json', {})
);
deepFocus.setBlockedDomains(focusShieldConfig.blacklist);

function loadDeepFocusStateFile() {
  try {
    if (!fs.existsSync(DEEPFOCUS_STATE_FILE)) return null;
    const raw = fs.readFileSync(DEEPFOCUS_STATE_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveDeepFocusStateFile(data) {
  try {
    fs.mkdirSync(path.dirname(DEEPFOCUS_STATE_FILE), { recursive: true });
    fs.writeFileSync(DEEPFOCUS_STATE_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.warn('[deep-focus] Failed to save state file:', err.message);
  }
}

function clearDeepFocusStateFile() {
  try {
    if (fs.existsSync(DEEPFOCUS_STATE_FILE)) fs.unlinkSync(DEEPFOCUS_STATE_FILE);
  } catch {}
}

function readDeepFocusBaselineSync() {
  try {
    const { execFileSync } = require('child_process');
    const exe = HELPER();
    if (!fs.existsSync(exe)) return { hasAutoConfig: false, autoConfigUrl: '', hasHideIcons: true, hideIcons: 0 };
    const out = execFileSync(exe, ['df-read'], { windowsHide: true, encoding: 'utf8', timeout: 3000 }).trim();
    const parsed = JSON.parse(out);
    // Guard against backing up our own leftover local PAC URL
    if (parsed.hasAutoConfig && String(parsed.autoConfigUrl || '').includes('127.0.0.1:28472')) {
      parsed.hasAutoConfig = false;
      parsed.autoConfigUrl = '';
    }
    return parsed;
  } catch {
    return { hasAutoConfig: false, autoConfigUrl: '', hasHideIcons: true, hideIcons: 0 };
  }
}

function buildRestoreTokens(snap) {
  const pacTok = (snap && snap.hasAutoConfig && snap.autoConfigUrl && !String(snap.autoConfigUrl).includes('127.0.0.1:28472'))
    ? Buffer.from(String(snap.autoConfigUrl), 'utf8').toString('base64')
    : '__NONE__';
  const iconsTok = (snap && snap.hasHideIcons && Number.isFinite(Number(snap.hideIcons)))
    ? String(Number(snap.hideIcons))
    : '0';
  return { pacTok, iconsTok };
}

function restoreDeepFocusRegistrySync(snap) {
  try {
    const { execFileSync } = require('child_process');
    const exe = HELPER();
    if (!fs.existsSync(exe)) return;
    const { pacTok, iconsTok } = buildRestoreTokens(snap);
    execFileSync(exe, ['df-restore', pacTok, iconsTok], { windowsHide: true, timeout: 4000 });
  } catch (err) {
    console.warn('[deep-focus] Sync restore failed:', err.message);
  }
}

function cleanupDeepFocus(reason = 'cleanup', syncRestore = false) {
  const existingState = loadDeepFocusStateFile();
  const wasDirty = deepFocusActive || !!(existingState && existingState.active);
  deepFocusActive = false;
  syncHelperNotificationPolicy();

  if (wasDirty) {
    const { pacTok, iconsTok } = buildRestoreTokens(existingState);
    if (!syncRestore && media && !media.killed && media.stdin && media.stdin.writable) {
      mediaWrite(`df-restore ${pacTok} ${iconsTok}`);
    } else {
      restoreDeepFocusRegistrySync(existingState);
    }
    clearDeepFocusStateFile();
    console.log(`[deep-focus] CLEANUP (${reason}): Registry, icons, and dirty flag restored.`);
  }

  deepFocus.stopPacServer();
  if (!quitting) {
    try { send('deep-focus-changed', false); } catch {}
    try { prefsWindow.send('deep-focus-changed', false); } catch {}
  }
}

function recoverDirtyDeepFocusOnBoot() {
  const stale = loadDeepFocusStateFile();
  if (stale && stale.active) {
    console.warn('[deep-focus] Dirty flag detected from previous session; restoring OS state...');
    restoreDeepFocusRegistrySync(stale);
    clearDeepFocusStateFile();
    try { features.set({ deepFocus: false }); } catch {}
    return true;
  }
  return false;
}

function getRunningApps() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    const { execFile } = require('child_process');
    execFile('tasklist.exe', ['/v', '/fo', 'csv'], { windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      try {
        const lines = stdout.split(/\r?\n/).filter(Boolean);
        const apps = new Map();
        const skipProc = /^(explorer|hypernova|tasklist|conhost|cmd|powershell|dwm|svchost|csrss|winlogon|sihost|fontdrvhost|lsass|services|smss|system|idle|atieclxx|nvdisplay|rtkauduservice64|searchhost|startmenuexperiencehost|shellexperiencehost|shellhost|textinputhost|crossdeviceservice|crossdeviceresume|messagingplugin|lockapp|lenovo|powertoys)$/i;
        const skipTitle = /^(n\/a|olemainthreadwndname|desktopwindowxaml|default ime|msctfime|olechannelwnd|\.net-broadcasteventwnd|traymessagewindow|hardwaremonitorwindow|dwm notification window|smartdc|uxdservice|task host window|crossdeviceresumewindow|notification center|quick settings|windows default lock screen|windows input experience)$/i;

        for (let i = 1; i < lines.length; i++) {
          const m = lines[i].match(/"([^"]*)"/g);
          if (!m || m.length < 9) continue;
          const cols = m.map((s) => s.slice(1, -1));
          const procName = cols[0].replace(/\.exe$/i, '').trim();
          const title = cols[8].trim();
          if (!procName || skipProc.test(procName)) continue;
          if (!title || skipTitle.test(title)) continue;
          if (!apps.has(procName.toLowerCase())) {
            apps.set(procName.toLowerCase(), {
              name: procName,
              title: title,
            });
          }
        }
        resolve([...apps.values()]);
      } catch {
        resolve([]);
      }
    });
  });
}

ipcMain.handle('focus-shield-get', () => focusShieldConfig);
ipcMain.handle('focus-shield-set', (_e, cfg) => {
  focusShieldConfig = Object.assign(focusShieldConfig, cfg);
  settings.save('focus-shield.json', focusShieldConfig);
  deepFocus.setBlockedDomains(focusShieldConfig.blacklist);
  return focusShieldConfig;
});
ipcMain.handle('running-apps-get', () => getRunningApps());

let deepFocusBusy = false;
ipcMain.handle('set-deep-focus', async (_e, enabled) => {
  const target = !!enabled;
  if (!target) {
    cleanupDeepFocus('user-disable', false);
    return { ok: true, active: false };
  }
  if (deepFocusActive) {
    return { ok: true, active: true };
  }
  if (deepFocusBusy) {
    return { ok: false, active: false, code: 'BUSY', error: 'Deep Focus activation already in progress' };
  }
  deepFocusBusy = true;
  try {
    // Capture clean baseline BEFORE touching registry or listening
    const existing = loadDeepFocusStateFile();
    const baseline = (existing && existing.active) ? existing : readDeepFocusBaselineSync();

    const listenRes = await deepFocus.startPacServer(focusShieldConfig.blacklist);
    if (!listenRes || !listenRes.ok) {
      deepFocusActive = false;
  syncHelperNotificationPolicy();
      console.error(`[deep-focus] Activation aborted: PAC port ${deepFocus.PAC_PORT} unavailable (${listenRes?.code || 'ERR'}): ${listenRes?.error || ''}`);
      return {
        ok: false,
        active: false,
        code: listenRes?.code || 'PAC_LISTEN_FAILED',
        error: listenRes?.error || `Port ${deepFocus.PAC_PORT} busy`,
      };
    }

    const helperOk = mediaWrite(`pac-on ${deepFocus.PAC_URL}`);
    if (!helperOk) {
      deepFocus.stopPacServer();
      clearDeepFocusStateFile();
      deepFocusActive = false;
  syncHelperNotificationPolicy();
      return { ok: false, active: false, code: 'HELPER_UNAVAILABLE', error: 'Helper bridge unavailable' };
    }
    mediaWrite('hide-desktop-icons');

    saveDeepFocusStateFile({
      active: true,
      pacPort: deepFocus.PAC_PORT,
      pacUrl: deepFocus.PAC_URL,
      hasAutoConfig: !!baseline.hasAutoConfig,
      autoConfigUrl: baseline.autoConfigUrl || '',
      hasHideIcons: !!baseline.hasHideIcons,
      hideIcons: Number.isFinite(Number(baseline.hideIcons)) ? Number(baseline.hideIcons) : 0,
      startedAt: Date.now(),
    });

    deepFocusActive = true;
    syncHelperNotificationPolicy();
    console.log('[deep-focus] ACTIVATED: Verified PAC listener active, dirty-flag written, icons hidden.');
    try { send('deep-focus-changed', true); } catch {}
    try { prefsWindow.send('deep-focus-changed', true); } catch {}
    return { ok: true, active: true };
  } finally {
    deepFocusBusy = false;
  }
});
ipcMain.handle('get-deep-focus', () => deepFocusActive);

ipcMain.on('features-set', (_e, patch) => features.set(patch));
ipcMain.on('features-reset', () => features.reset());
ipcMain.on('reminder-preview', () => send('reminder-now'));
ipcMain.on('adhan-preview', (_e, voice) => send('adhan-preview', voice));
ipcMain.on('focus-mode-active', (_e, active) => {
  if (!active && focusInputActive) {
    focusInputActive = false;
    if (win && !win.isDestroyed() && win.isFocusable()) win.setFocusable(false);
  }
});
ipcMain.on('system-view-state', (_e, st) => {
  try { system.setViewState?.(st); } catch {}
});
ipcMain.on('test-nova-state', (_e, st) => {
  if (typeof st !== 'string' || st.length >= 40) return;
  if (userHidden) {
    userHidden = false;
    updateVisibility();
    notifyGeneral();
  }
  if (win && !win.isDestroyed()) {
    if (!win.isVisible()) win.showInactive();
    ensureIslandTopmost();
  }
  send('nova-state', st);
});
ipcMain.on('test-island-notification', (_e, payload) => {
  if (payload && typeof payload === 'object') {
    ensureIslandTopmost();
    send('island-notification', payload);
  }
});
function tryFocusAppWindow(queries) {
  const args = (queries || []).map((q) => String(q || '').trim()).filter((q) => q.length >= 2).slice(0, 6);
  if (!args.length) return Promise.resolve(false);
  return new Promise((resolve) => {
    const ps = spawn(HELPER(), ['focus', ...args], { windowsHide: true });
    let out = '';
    const t = setTimeout(() => { try { ps.kill(); } catch {} resolve(false); }, 1800);
    ps.on('error', () => { clearTimeout(t); resolve(false); });
    ps.stdout.setEncoding('utf8');
    ps.stdout.on('data', (d) => { out += d; });
    ps.on('exit', () => {
      clearTimeout(t);
      try {
        const parsed = JSON.parse(out.replace(/^﻿/, '').trim());
        resolve(!!parsed.ok);
      } catch {
        resolve(false);
      }
    });
  });
}

ipcMain.on('activate-notification', async (_e, payload) => {
  if (!payload || typeof payload !== 'object') return;
  interactiveMode = false;
  suppressUntilLeave = true;
  setActive(false);
  if (!focusInputActive && win && !win.isDestroyed() && win.isFocusable()) {
    win.setFocusable(false);
  }
  const aumid = typeof payload.aumid === 'string' ? payload.aumid.trim() : '';
  const appName = typeof payload.app === 'string' ? payload.app.trim() : '';
  const msgTitle = typeof payload.title === 'string' ? payload.title.trim() : '';
  const aumidBase = aumid
    .split('!')[0]
    .split(/[\\/]/)
    .pop()
    .replace(/\.exe$/i, '')
    .split('_')[0]
    .split('.')
    .pop();
  const focusCandidates = [appName, aumidBase, msgTitle].filter(Boolean);
  try {
    if (typeof payload.filePath === 'string' && payload.filePath.trim() && fs.existsSync(payload.filePath.trim())) {
      await shell.openPath(payload.filePath.trim());
      return;
    }
    const combinedNotifText = `${appName} ${aumid} ${msgTitle} ${payload.message || ''}`;
    if (/snipping tool|screensketch|screenshot|لقطة شاشة|أداة القصاصة/i.test(combinedNotifText)) {
      const candidateDirs = [
        path.join(app.getPath('pictures'), 'Screenshots'),
        path.join(app.getPath('pictures'), 'Nova Island'),
      ];
      let newestFile = '';
      let newestMtime = 0;
      for (const d of candidateDirs) {
        if (!fs.existsSync(d)) continue;
        try {
          for (const f of fs.readdirSync(d)) {
            if (!/\.(png|jpe?g|webp|bmp)$/i.test(f)) continue;
            const full = path.join(d, f);
            const st = fs.statSync(full);
            if (st.isFile() && st.mtimeMs > newestMtime) {
              newestMtime = st.mtimeMs;
              newestFile = full;
            }
          }
        } catch {}
      }
      if (newestFile) {
        await shell.openPath(newestFile);
        return;
      }
      const shotsDir = path.join(app.getPath('pictures'), 'Screenshots');
      if (fs.existsSync(shotsDir)) {
        await shell.openPath(shotsDir);
        return;
      }
    }
    if (appName.toLowerCase() === 'hypernova' || (payload.test && !aumid)) {
      prefsWindow.open?.();
      return;
    }
    const focused = await tryFocusAppWindow(focusCandidates);
    if (focused) return;

    if (aumid) {
      if (/\.exe$/i.test(aumid) || aumid.includes('\\') || aumid.includes('/')) {
        await shell.openPath(aumid);
        return;
      }
      if (aumid.includes('!') || /^[A-Za-z0-9._-]+$/.test(aumid)) {
        spawn('explorer.exe', [`shell:AppsFolder\\${aumid}`], { detached: true, stdio: 'ignore' }).unref();
        return;
      }
    }
    if (appName || aumidBase) {
      const catalog = apps && typeof apps.all === 'function' ? await apps.all() : [];
      const low = (appName || aumidBase).toLowerCase();
      const found = catalog.find((a) => (a.name || '').toLowerCase() === low || (a.id || '').toLowerCase() === (aumid || '').toLowerCase())
        || catalog.find((a) => {
          const n = (a.name || '').toLowerCase();
          return n && (n.includes(low) || low.includes(n));
        });
      if (found && typeof apps.launch === 'function') {
        apps.launch(found.id);
        return;
      }
    }
    if (aumid) {
      spawn('explorer.exe', [`shell:AppsFolder\\${aumid}`], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch (err) {
    console.warn('activate-notification error:', err);
  }
});

function recordingsDir() {
  const custom = features.get()?.recordingsDir;
  const dir = (typeof custom === 'string' && custom.trim())
    ? custom.trim()
    : path.join(app.getPath('documents'), 'HyperNova Recordings');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

ipcMain.handle('save-recording', (_e, payload) => {
  try {
    const p = payload && typeof payload === 'object' ? payload : {};
    const dir = recordingsDir();
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    const files = [];
    let audioPath = '';
    let notesPath = '';
    if (typeof p.audioBase64 === 'string' && p.audioBase64.length > 0) {
      const ext = p.ext === 'wav' ? 'wav' : 'webm';
      audioPath = path.join(dir, `hypernova-${stamp}.${ext}`);
      fs.writeFileSync(audioPath, Buffer.from(p.audioBase64, 'base64'));
      files.push(audioPath);
    }
    if (typeof p.notes === 'string' && p.notes.trim().length > 0) {
      notesPath = path.join(dir, `hypernova-${stamp}-notes.md`);
      const hdr = (p.title ? `# ${p.title}\n\n` : `# Recording Notes (${stamp})\n\n`);
      fs.writeFileSync(notesPath, hdr + p.notes.trim() + '\n', 'utf8');
      files.push(notesPath);
    }
    if (files.length > 0) shelf.add(files);
    return { ok: files.length > 0, dir, audioPath, notesPath, files };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.on('open-recordings-dir', () => {
  try { shell.openPath(recordingsDir()); } catch {}
});
ipcMain.handle('get-recordings-dir', () => recordingsDir());
ipcMain.handle('select-recordings-dir', async () => {
  try {
    const res = await dialog.showOpenDialog({
      title: 'اختر مجلد حفظ التسجيلات الصوتية',
      defaultPath: recordingsDir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths?.[0]) return { ok: false };
    const dir = res.filePaths[0];
    fs.mkdirSync(dir, { recursive: true });
    features.set({ recordingsDir: dir });
    send('features', features.get());
    prefsWindow.send?.('features', features.get());
    return { ok: true, dir };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.on('open-file-path', (_e, filePath) => {
  if (typeof filePath === 'string' && filePath.trim() && fs.existsSync(filePath.trim())) {
    shell.openPath(filePath.trim());
  }
});
ipcMain.on('notif-tone-preview', (_e, tone) => {
  send('notif-tone-preview', tone || 'chime');
});

function getNotifHistoryFilePath() {
  return path.join(app.getPath('userData'), 'notifications-history.txt');
}

function formatNotifLogLine(item) {
  const ts = Number(item?.ts) || Date.now();
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const appName = String(item?.app || 'Windows').replace(/[\r\n]+/g, ' ').trim();
  const title = String(item?.title || '').replace(/[\r\n]+/g, ' ').trim();
  const message = String(item?.message || '').replace(/[\r\n]+/g, ' ').trim();
  const body = [title, message].filter(Boolean).join(' — ') || 'Notification';
  return `[${stamp}] [${appName}] ${body}`;
}

function ensureNotifHistoryFileHeader(filePath) {
  if (fs.existsSync(filePath)) return;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, '\uFEFF# HyperNova Notifications History\r\n# Automatically archived locally\r\n\r\n', 'utf8');
}

let lastLoggedNotifSig = '';
ipcMain.on('notif-history-append', (_e, item) => {
  if (!item || typeof item !== 'object') return;
  try {
    const line = formatNotifLogLine(item);
    const sig = `${item.app || ''}|${item.title || ''}|${item.message || ''}|${Math.floor((Number(item.ts) || Date.now()) / 2000)}`;
    if (sig === lastLoggedNotifSig) return;
    lastLoggedNotifSig = sig;
    const filePath = getNotifHistoryFilePath();
    ensureNotifHistoryFileHeader(filePath);
    fs.appendFileSync(filePath, `${line}\r\n`, 'utf8');
  } catch (err) {
    console.error('[notif-history-append]', err.message);
  }
});

ipcMain.on('notif-history-seed', (_e, items) => {
  if (!Array.isArray(items) || !items.length) return;
  try {
    const filePath = getNotifHistoryFilePath();
    if (fs.existsSync(filePath)) return;
    ensureNotifHistoryFileHeader(filePath);
    const lines = [...items].reverse().map(formatNotifLogLine).join('\r\n');
    if (lines) fs.appendFileSync(filePath, `${lines}\r\n`, 'utf8');
  } catch (err) {
    console.error('[notif-history-seed]', err.message);
  }
});

ipcMain.handle('notif-history-open', async (_e, currentItems) => {
  try {
    const filePath = getNotifHistoryFilePath();
    ensureNotifHistoryFileHeader(filePath);
    if (Array.isArray(currentItems) && currentItems.length) {
      const existing = fs.readFileSync(filePath, 'utf8');
      if (!existing.includes('] [')) {
        const lines = [...currentItems].reverse().map(formatNotifLogLine).join('\r\n');
        if (lines) fs.appendFileSync(filePath, `${lines}\r\n`, 'utf8');
      }
    }
    const err = await shell.openPath(filePath);
    return { ok: !err, path: filePath, error: err || '' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('notif-history-clear-file', async () => {
  try {
    const filePath = getNotifHistoryFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, '\uFEFF# HyperNova Notifications History\r\n# Cleared by user\r\n\r\n', 'utf8');
    lastLoggedNotifSig = '';
    return { ok: true, path: filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

let pickerWin = null;
ipcMain.handle('pick-color', async () => {
  if (process.platform !== 'win32') return { ok: false, error: 'unsupported' };
  if (pickerWin && !pickerWin.isDestroyed()) {
    pickerWin.focus();
    return { ok: false, error: 'busy' };
  }
  const tmpFile = path.join(os.tmpdir(), `hypernova-picker-${Date.now()}.png`);
  let hid = false;
  try {
    if (win && !win.isDestroyed()) {
      win.setOpacity(0);
      hid = true;
      await new Promise((r) => setTimeout(r, 80));
    }
    const psCmd = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp=New-Object System.Drawing.Bitmap($b.Width,$b.Height); $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save('${tmpFile.replace(/'/g, "''")}',[System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose();`;
    await new Promise((resolve, reject) => {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psCmd], { windowsHide: true });
      ps.on('error', reject);
      ps.on('exit', (code) => (code === 0 && fs.existsSync(tmpFile) ? resolve() : reject(new Error(`exit ${code}`))));
    });
    const dataUrl = `data:image/png;base64,${fs.readFileSync(tmpFile).toString('base64')}`;
    try { fs.unlinkSync(tmpFile); } catch {}
    if (hid && win && !win.isDestroyed()) {
      win.setOpacity(1);
      hid = false;
    }
    const disp = screen.getPrimaryDisplay();
    const { x, y, width, height } = disp.bounds;
    return await new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        ipcMain.removeListener('color-picker-done', onDone);
        ipcMain.removeListener('color-picker-cancel', onCancel);
        if (pickerWin && !pickerWin.isDestroyed()) {
          try { pickerWin.close(); } catch {}
        }
        pickerWin = null;
        resolve(val);
      };
      const onDone = (_ev, res) => {
        if (res?.hex) {
          try { clipboard.writeText(res.hex); } catch {}
          finish({ ok: true, hex: res.hex, rgb: res.rgb || '' });
        } else {
          finish({ ok: false, canceled: true });
        }
      };
      const onCancel = () => finish({ ok: false, canceled: true });
      ipcMain.on('color-picker-done', onDone);
      ipcMain.on('color-picker-cancel', onCancel);
      pickerWin = new BrowserWindow({
        x, y, width, height,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        fullscreenable: false,
        hasShadow: false,
        webPreferences: {
          preload: path.join(__dirname, 'picker-preload.js'),
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      pickerWin.setAlwaysOnTop(true, 'screen-saver');
      pickerWin.loadFile(path.join(__dirname, 'color-picker.html'));
      pickerWin.webContents.once('did-finish-load', () => {
        if (pickerWin && !pickerWin.isDestroyed()) {
          pickerWin.webContents.send('picker-init', { dataUrl, lang: features.get().appLang });
          pickerWin.focus();
        }
      });
      pickerWin.on('closed', () => finish({ ok: false, canceled: true }));
    });
  } catch (err) {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
    return { ok: false, error: err.message };
  } finally {
    if (hid && win && !win.isDestroyed()) win.setOpacity(1);
  }
});
ipcMain.on('launch-system-tool', (_e, tool) => {
  if (process.platform !== 'win32') return;
  try {
    if (tool === 'calc') {
      spawn('calc.exe', [], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
    } else if (tool === 'terminal') {
      const wt = spawn('wt.exe', [], { detached: true, stdio: 'ignore', windowsHide: false });
      wt.on('error', () => {
        try {
          spawn('cmd.exe', ['/c', 'start', '""', 'powershell.exe'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        } catch {}
      });
      wt.unref();
    }
  } catch (err) {
    console.error('[launch-system-tool]', err.message);
  }
});
ipcMain.handle('general-get', () => generalState());
// Settings > Support: the page names a link, main holds the addresses
const SUPPORT_LINKS = {
  kofi: 'https://www.paypal.com/ncp/payment/4SWPEP8Q3YF78',
  paypal: 'https://www.paypal.com/ncp/payment/4SWPEP8Q3YF78',
  instapay: 'https://ipn.eg/S/ahmdmusa/instapay/2yqQQN',
  github: 'https://github.com/ahmdmusa/HyperNova',
};
ipcMain.on('open-support', (_e, key) => {
  if (Object.hasOwn(SUPPORT_LINKS, key)) shell.openExternal(SUPPORT_LINKS[key]);
});
ipcMain.on('open-mailto', (_e, mailtoUrl) => {
  const s = String(mailtoUrl || '');
  if (/^mailto:/i.test(s)) shell.openExternal(s).catch(() => {});
});
ipcMain.handle('device-info', () => {
  const ver = typeof os.version === 'function' ? os.version() : `${os.type()} ${os.release()}`;
  return {
    appVersion: app.getVersion(),
    os: `${ver} (${os.release()})`,
    arch: os.arch(),
    cpu: os.cpus()?.[0]?.model || '',
    memGb: Math.round(os.totalmem() / (1024 ** 3)),
    host: os.hostname(),
  };
});
ipcMain.handle('bridge-status', () => bridgeStatus());
ipcMain.on('open-log', () => {
  if (log.logPath() && fs.existsSync(log.logPath())) shell.openPath(log.logPath());
});
ipcMain.handle('copy-report', async () => {
  const f = features.get();
  const on = Object.keys(f).filter((k) => f[k] === true).length;
  const report = log.report({
    bridge: bridgeStatus(),
    location: system.locationInfo().mode,
    features: `${on} on`,
    vertical: !!prefs.vertical,
    calendar: calendar.hasUrl() ? 'linked' : 'none',
  });
  await clipboard.writeText(report);
  return true;
});
ipcMain.handle('loc-get', () => system.locationInfo());
ipcMain.handle('net-get', () => network.snapshot());
// smart clipboard: act on what main itself recognised, never on data from the page
const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|x\.com|twitter\.com|facebook\.com|fb\.watch|vimeo\.com|reddit\.com|soundcloud\.com|dailymotion\.com)$/i;
ipcMain.on('clip-action', async (_e, action) => {
  const s = system.lastSmart();
  if (!s) return;
  if (s.type === 'url' && action === 'open' && /^https?:\/\//i.test(s.url)) shell.openExternal(s.url);
  else if (s.type === 'url' && action === 'download') {
    try {
      const r = await fetch('http://127.0.0.1:17890/add', {
        method: 'POST',
        headers: downloads.novaHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({ url: s.url, media: VIDEO_HOSTS.test(new URL(s.url).hostname) }),
        signal: AbortSignal.timeout(4000),
      });
      if (r.status === 403) downloads.forgetToken();
      if (!r.ok) throw new Error(`IDM Nova answered ${r.status}`);
    } catch {
      shell.openExternal(s.url);
    }
  } else if (s.type === 'math' && action === 'copy') system.writeQuiet(s.result);
});
ipcMain.handle('cal-get', () => ({ ...calendar.snapshot(), hasUrl: calendar.hasUrl() }));
ipcMain.handle('cal-set', (_e, url) => calendar.setUrl(url));
// only meeting links the calendar itself produced (Meet / Teams / Zoom / Webex, https)
ipcMain.on('open-meeting', (_e, link) => {
  if (calendar.isJoinLink(link)) shell.openExternal(link);
});
ipcMain.handle('loc-search', async (_e, q) => {
  try {
    return await system.searchCity(q);
  } catch {
    return null;
  }
});
ipcMain.on('loc-set', (_e, loc) => system.setLocation(loc));
system.onLocationChange((info) => {
  prayer.refresh();
  prefsWindow.send('location', info);
});
ipcMain.on('general-set', (_e, key, value) => {
  const on = !!value;
  if (key === 'shown') {
    userHidden = !on;
    updateVisibility();
  } else if (key === 'vertical') setVertical(on);
  else if (key === 'startWithWindows') setStartWithWindows(on);
  else if (key === 'skipTaskbar') features.set({ skipTaskbar: on });
  else if (key === 'resetPosition') resetPosition();
  notifyGeneral();
});
let prayerCalc = `${features.get().asrHanafi}|${features.get().hijriAdjust}`;
let autoUpdate = features.get().autoUpdate;
let currentTopBarSlot = features.get().topBarSlot || 'auto';
features.onChange((f) => {
  if (!f.addrIsland && omni) {
    omni = null;
    omniKey = '';
    layout();
  }
  const nextSlot = f.topBarSlot || 'auto';
  if (nextSlot !== currentTopBarSlot) {
    currentTopBarSlot = nextSlot;
    if (nextSlot !== 'auto' && prefs.vertical) {
      prefs.vertical = false;
      notifyGeneral();
    }
    layout();
    savePosition();
    if (win && !win.isDestroyed()) {
      ensureIslandTopmost();
      sendIslandHwnd();
    }
  }
  const calc = `${f.asrHanafi}|${f.hijriAdjust}`;
  if (calc !== prayerCalc) {
    prayerCalc = calc;
    prayer.refresh();
  }
  send('features', f);
  prefsWindow.send('features', f);
  const nextSkip = f.skipTaskbar !== false;
  if (win && !win.isDestroyed() && nextSkip !== lastSkipTaskbar) {
    lastSkipTaskbar = nextSkip;
    win.setSkipTaskbar(nextSkip);
    ensureIslandTopmost();
  }
  layout();
  syncHelperNotificationPolicy();
  downloads.setEnabled(f.downloads);
  privacy.setEnabled(f.privacyDots);
  network.setEnabled(f.netToasts);
  if (f.autoUpdate !== autoUpdate) {
    autoUpdate = f.autoUpdate;
    updater.setEnabled(autoUpdate);
  }
  if (!f.clipboardHistory) system.clearClips();
  syncTranslateShortcut();
  updateVisibility();
});

function trayIcon() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
  if (!img.isEmpty()) return img.resize({ width: 16, height: 16, quality: 'best' });
  // fallback: white pill
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = Math.min(Math.max(x + 0.5, 4), 12);
      const inPill = Math.hypot(x + 0.5 - cx, y + 0.5 - 8) <= 3.2;
      const o = (y * size + x) * 4;
      buf[o] = buf[o + 1] = buf[o + 2] = 255;
      buf[o + 3] = inPill ? 255 : 0;
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function buildTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip('HyperNova — Dynamic Island for Desktop');
  tray.on('click', () => tray.popUpContextMenu(appMenu()));
  tray.on('right-click', () => tray.popUpContextMenu(appMenu()));
}

// The installed app replaces a dev setup's Startup-folder shortcut with the system login item.
// Builds from before the rename ("Dynamic Nova") left their own login item and shortcuts.
function migrateStartup() {
  const startup = path.dirname(startupLink());
  const oldLinks = [path.join(startup, 'Dynamic Nova.lnk'), path.join(app.getPath('desktop'), 'Dynamic Nova.lnk')];
  let wasOn = fs.existsSync(oldLinks[0]);
  for (const f of oldLinks) {
    try { fs.unlinkSync(f); } catch {}
  }
  if (!app.isPackaged) {
    if (wasOn) setStartWithWindows(true);
    return;
  }
  const link = startupLink();
  if (fs.existsSync(link)) {
    wasOn = true;
    try { fs.unlinkSync(link); } catch {}
  }
  // The old login item runs the removed "Dynamic Nova.exe", which Electron can't see once that
  // file is gone, so the first run after the rename removes it blind. An existing data folder
  // means the old build was installed with start-with-Windows on, so the new item takes over.
  const renamed = path.join(app.getPath('userData'), 'renamed');
  if (!fs.existsSync(renamed)) {
    if (fs.existsSync(path.join(app.getPath('userData'), 'settings.json'))) wasOn = true;
    app.setLoginItemSettings({ name: 'electron.app.Dynamic Nova', openAtLogin: false });
    try { fs.writeFileSync(renamed, ''); } catch {}
  }
  if (wasOn) app.setLoginItemSettings({ openAtLogin: true });
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  const recoveredDirtyFocus = recoverDirtyDeepFocusOnBoot();
  migrateStartup();
  if (process.argv.includes('--setup')) runSetup();
  if (process.argv.includes('--prefs') || process.argv.includes('--settings')) prefsWindow.open();
  createWindow();
  buildTray();
  startMedia();
  if (recoveredDirtyFocus) {
    setTimeout(() => {
      try {
        send('deep-focus-recovered', true);
      } catch {}
    }, 1800);
  }
  system.start(send);
  prayer.start(send, system.getLocation);
  downloads.start(send, features.get().downloads);
  privacy.start(send, features.get().privacyDots);
  network.start(send, features.get().netToasts);
  updater.start(send, autoUpdate);
  calendar.start((ch, data) => {
    send(ch, data);
    prefsWindow.send(ch, data);
  });
  apps.init(async () => send('apps', await apps.list()));
  schedulePollCursor();
  scheduleCapture(300);
  const okI = globalShortcut.register('CommandOrControl+Alt+I', () => {
    console.log('[shortcut] Ctrl+Alt+I fired');
    revealIsland(false);
    send('toggle');
  });
  const okS = globalShortcut.register('CommandOrControl+Alt+S', () => {
    prefsWindow.open();
  });
  const okF = globalShortcut.register('CommandOrControl+Alt+F', () => {
    console.log('[shortcut] Ctrl+Alt+F fired');
    revealIsland(false);
    send('focus-toggle');
  });
  const openSpotlightFromShortcut = () => {
    revealIsland(true);
    send('open-spotlight');
  };
  const okSpot = globalShortcut.register('Alt+Space', () => {
    console.log('[shortcut] Alt+Space fired');
    openSpotlightFromShortcut();
  });
  if (!okSpot) {
    log.info('[shortcut] Alt+Space taken by another app; registering Ctrl+Alt+Space fallback');
    globalShortcut.register('CommandOrControl+Alt+Space', openSpotlightFromShortcut);
  }
  const okTr = syncTranslateShortcut();
  console.log(`[shortcut] Registration results - Ctrl+Alt+I: ${okI}, Ctrl+Alt+S: ${okS}, Ctrl+Alt+F: ${okF}, Alt+Space: ${okSpot}, Translate: ${okTr}`);
  const shortcutConflicts = [];
  if (!okI) shortcutConflicts.push('Ctrl+Alt+I');
  if (!okS) shortcutConflicts.push('Ctrl+Alt+S');
  if (!okF) shortcutConflicts.push('Ctrl+Alt+F');
  if (!okSpot && !globalShortcut.isRegistered('CommandOrControl+Alt+Space')) shortcutConflicts.push('Alt+Space');
  if (shortcutConflicts.length) {
    console.warn('[shortcut] Conflict detected for:', shortcutConflicts.join(', '));
    setTimeout(() => {
      try { send('shortcut-conflict', shortcutConflicts); } catch {}
    }, 2500);
  }
  screen.on('display-metrics-changed', () => layout());
  screen.on('display-added', () => layout());
  screen.on('display-removed', () => layout());

  try {
    powerMonitor.on('shutdown', () => {
      quitting = true;
      cleanupDeepFocus('session-end', true);
    });
  } catch {}
});

function handleProcessExitCleanup(reason) {
  quitting = true;
  try { globalShortcut.unregisterAll(); } catch {}
  cleanupDeepFocus(reason, true);
  if (media && !media.killed) {
    try { mediaWrite('notif-capture-off'); } catch {}
    try { if (media.stdin && media.stdin.writable) media.stdin.end(); } catch {}
    const k = setTimeout(() => { try { media.kill(); } catch {} }, 350);
    if (k.unref) k.unref();
  }
}

app.on('before-quit', () => {
  handleProcessExitCleanup('before-quit');
});

app.on('will-quit', () => {
  cleanupDeepFocus('will-quit', true);
});

app.on('window-all-closed', (e) => {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
});

process.on('SIGINT', () => {
  handleProcessExitCleanup('SIGINT');
  try { app.quit(); } catch { process.exit(0); }
});

process.on('SIGTERM', () => {
  handleProcessExitCleanup('SIGTERM');
  try { app.quit(); } catch { process.exit(0); }
});

process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT_EXCEPTION]', err);
  cleanupDeepFocus('uncaughtException', true);
});

process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED_REJECTION]', reason);
});
