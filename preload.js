const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (cb) => ipcRenderer.on(channel, (_e, data) => cb(data));

contextBridge.exposeInMainWorld('nova', {
  setDeepFocus: (on) => ipcRenderer.invoke('set-deep-focus', on),
  getDeepFocus: () => ipcRenderer.invoke('get-deep-focus'),
  onDeepFocusChanged: on('deep-focus-changed'),
  onDeepFocusRecovered: on('deep-focus-recovered'),
  onShortcutConflict: on('shortcut-conflict'),
  onDistractionDetected: (cb) => ipcRenderer.on('distraction-detected', (_e, title) => cb(title)),
  onMedia: on('media'),
  onToggle: on('toggle'),
  onFocusToggle: on('focus-toggle'),
  onHover: on('hover'),
  onBackdrop: on('backdrop'),
  onStats: on('stats'),
  onClipboard: on('clipboard'),
  onWeather: on('weather'),
  onApps: on('apps'),
  onShelf: on('shelf'),
  onAnchor: on('anchor'),
  onPrayer: on('prayer'),
  prayerSnapshot: () => ipcRenderer.invoke('prayer-snapshot'),
  onDownloads: on('downloads'),
  onDownloadThumb: on('dl-thumb'),
  onFeatures: on('features'),
  features: () => ipcRenderer.invoke('features-get'),
  setFeatures: (patch) => ipcRenderer.send('features-set', patch),
  openSettings: () => ipcRenderer.send('open-settings'),
  ready: () => ipcRenderer.send('island-ready'),
  onReminderNow: on('reminder-now'),
  onAdhanPreview: on('adhan-preview'),
  onNovaState: on('nova-state'),
  onNotification: on('island-notification'),
  activateNotification: (payload) => ipcRenderer.send('activate-notification', payload),
  setInteractiveMode: (on) => ipcRenderer.send('interactive-mode', !!on),
  onOpenSpotlight: on('open-spotlight'),
  onTranslateSelection: on('translate-selection'),
  translateText: (payload) => ipcRenderer.invoke('translate-text', payload),
  translateTts: (payload) => ipcRenderer.invoke('translate-tts', payload),
  onVisibility: on('visibility'),
  onPrivacy: on('privacy'),
  onCalendar: on('calendar'),
  onScreenshot: on('screenshot'),
  onNetwork: on('network'),
  onClipSmart: on('clip-smart'),
  onNear: on('near'),
  clipAction: (action) => ipcRenderer.send('clip-action', action),
  network: () => ipcRenderer.invoke('net-get'),
  onShotSaved: on('shot-saved'),
  shotToShelf: () => ipcRenderer.send('shot-to-shelf'),
  captureScreenshot: () => ipcRenderer.invoke('capture-screenshot'),
  saveRecording: (payload) => ipcRenderer.invoke('save-recording', payload),
  openRecordingsDir: () => ipcRenderer.send('open-recordings-dir'),
  getRecordingsDir: () => ipcRenderer.invoke('get-recordings-dir'),
  openFilePath: (p) => ipcRenderer.send('open-file-path', p),
  pickColor: () => ipcRenderer.invoke('pick-color'),
  onNotifTonePreview: on('notif-tone-preview'),
  launchTool: (tool) => ipcRenderer.send('launch-system-tool', tool),
  onUpdate: on('update'),
  installUpdate: () => ipcRenderer.send('update-install'),
  calendar: () => ipcRenderer.invoke('cal-get'),
  openMeeting: (link) => ipcRenderer.send('open-meeting', link),
  copyText: (t) => ipcRenderer.send('copy-text', t),
  downloads: {
    snapshot: () => ipcRenderer.invoke('dl-snapshot'),
    control: (id, action) => ipcRenderer.send('dl-control', id, action),
  },
  dragStart: () => ipcRenderer.send('drag-start'),
  dragEnd: () => ipcRenderer.send('drag-end'),

  setRect: (r) => ipcRenderer.send('island-rect', r),
  setViewState: (s) => ipcRenderer.send('system-view-state', s),
  setFocusMode: (v) => ipcRenderer.send('focus-mode-active', v),
  mediaCmd: (cmd) => ipcRenderer.send('media-cmd', cmd),
  focusInput: (v) => ipcRenderer.send('focus-input', v),
  contextMenu: () => ipcRenderer.send('context-menu'),
  miniOpen: (req) => ipcRenderer.invoke('mini-open', req),

  apps: {
    list: () => ipcRenderer.invoke('apps-list'),
    all: () => ipcRenderer.invoke('apps-all'),
    add: (id) => ipcRenderer.send('apps-add', id),
    remove: (id) => ipcRenderer.send('apps-remove', id),
    launch: (id) => ipcRenderer.send('apps-launch', id),
    reorder: (ids) => ipcRenderer.send('apps-reorder', ids),
  },

  shelf: {
    list: () => ipcRenderer.invoke('shelf-list'),
    // takes an array of File (a FileList doesn't survive the context bridge); returns how many had a path
    addFiles: (files) => {
      const paths = Array.from(files || []).map((f) => {
        try { return webUtils.getPathForFile(f); } catch { return ''; }
      }).filter(Boolean);
      if (paths.length) ipcRenderer.send('shelf-add', paths);
      return paths.length;
    },
    remove: (p) => ipcRenderer.send('shelf-remove', p),
    clear: () => ipcRenderer.send('shelf-clear'),
    open: (p) => ipcRenderer.send('shelf-open', p),
    reveal: (p) => ipcRenderer.send('shelf-reveal', p),
    startDrag: (p) => ipcRenderer.send('shelf-drag', p),
    copyFiles: (paths) => ipcRenderer.invoke('shelf-copy', paths),
    startPhoneBridge: () => ipcRenderer.invoke('shelf-phone-start'),
    stopPhoneBridge: () => ipcRenderer.invoke('shelf-phone-stop'),
  },

  system: {
    snapshot: () => ipcRenderer.invoke('system-snapshot'),
    copyClip: (i) => ipcRenderer.send('clip-copy', i),
    clearClips: () => ipcRenderer.send('clip-clear'),
  },

  focusShield: {
    get: () => ipcRenderer.invoke('focus-shield-get'),
  },

  ai: {
    breakdown: (goal) => ipcRenderer.invoke('ai-breakdown', goal),
    getConfig: () => ipcRenderer.invoke('ai-get-config'),
  },

  notifHistory: {
    append: (item) => ipcRenderer.send('notif-history-append', item),
    seed: (items) => ipcRenderer.send('notif-history-seed', items),
    openFile: (items) => ipcRenderer.invoke('notif-history-open', items),
    clearFile: () => ipcRenderer.invoke('notif-history-clear-file'),
  },
});
