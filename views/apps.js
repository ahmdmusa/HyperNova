// Apps tab: pinned launcher grid. Add opens the Start menu picker; Edit (or right-click)
// enters edit mode where tiles can be removed (×) and dragged to a new position.
(() => {
  const grid = $('#apps-grid');
  const picker = $('#apps-picker');
  const listEl = $('#apps-list');
  const search = $('#apps-search');
  const addBtn = $('#apps-add');
  const editBtn = $('#apps-edit');
  const hint = $('#apps-hint');
  const MAX_PINNED = 12;
  const SPRING = 'transform .32s cubic-bezier(.3, 1.3, .42, 1)';

  let pinned = [];
  let catalog = null;
  let editing = false;
  let drag = null;

  const isAr = () => (window.state?.features?.appLang || 'ar') === 'ar';

  const APP_SVGS = {
    terminal: '<svg viewBox="0 0 24 24" class="app-svg" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
    explorer: '<svg viewBox="0 0 24 24" class="app-svg" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/></svg>',
    code: '<svg viewBox="0 0 24 24" class="app-svg" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
    browser: '<svg viewBox="0 0 24 24" class="app-svg" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    chat: '<svg viewBox="0 0 24 24" class="app-svg" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    music: '<svg viewBox="0 0 24 24" class="app-svg" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>'
  };

  function applyFallback(container, name) {
    const n = (name || '').toLowerCase();
    container.classList.add('letter');
    if (n.includes('cmd') || n.includes('terminal') || n.includes('bash') || n.includes('powershell')) {
      container.innerHTML = APP_SVGS.terminal;
    } else if (n.includes('explorer') || n.includes('file') || n.includes('folder')) {
      container.innerHTML = APP_SVGS.explorer;
    } else if (n.includes('code') || n.includes('studio') || n.includes('cursor')) {
      container.innerHTML = APP_SVGS.code;
    } else if (n.includes('chrome') || n.includes('edge') || n.includes('firefox') || n.includes('browser') || n.includes('brave')) {
      container.innerHTML = APP_SVGS.browser;
    } else if (n.includes('whatsapp') || n.includes('telegram') || n.includes('discord') || n.includes('chat') || n.includes('slack')) {
      container.innerHTML = APP_SVGS.chat;
    } else if (n.includes('spotify') || n.includes('music') || n.includes('vlc') || n.includes('player')) {
      container.innerHTML = APP_SVGS.music;
    } else {
      const letter = (name || '?').trim()[0] || '?';
      container.innerHTML = `<span class="letter-badge">${esc(letter)}</span>`;
    }
  }

  function updateBar() {
    const ar = isAr();
    editBtn.textContent = editing ? (ar ? 'تم' : 'Done') : (ar ? 'تعديل' : 'Edit');
    editBtn.classList.toggle('on', editing);
    editBtn.disabled = !pinned.length && !editing;
    addBtn.disabled = pinned.length >= MAX_PINNED;
    addBtn.textContent = ar ? 'إضافة +' : 'Add +';
    hint.textContent = editing
      ? (ar ? 'اسحب للترتيب · × للحذف' : 'Drag to reorder · × to remove')
      : (ar ? `${pinned.length}/${MAX_PINNED} · انقر للفتح` : `${pinned.length}/${MAX_PINNED} · Click to open`);
  }

  function setEditing(on) {
    editing = on;
    grid.classList.toggle('editing', on);
    updateBar();
  }

  function renderGrid() {
    grid.innerHTML = '';
    const ar = isAr();
    if (!pinned.length) {
      grid.innerHTML = `<div class="apps-empty">${ar ? 'لا توجد تطبيقات بعد. انقر على إضافة لتثبيت تطبيقاتك.' : 'No apps yet. Use Add to pin your favourites.'}</div>`;
      grid.classList.toggle('editing', editing);
      updateBar();
      return;
    }
    for (const a of pinned) {
      const b = document.createElement('button');
      b.className = 'app' + (a.isPinned ? ' is-pinned' : '');
      b.dataset.id = a.id;
      b.title = a.name + (a.weeklyCount ? ` (${a.weeklyCount} ${ar ? 'مرات هذا الأسبوع' : 'times this week'})` : '');

      const icoSpan = document.createElement('span');
      icoSpan.className = 'app-ico';

      if (a.icon) {
        const img = document.createElement('img');
        img.src = a.icon;
        img.alt = '';
        img.draggable = false;
        img.onerror = () => {
          img.remove();
          applyFallback(icoSpan, a.name);
        };
        icoSpan.appendChild(img);
      } else {
        applyFallback(icoSpan, a.name);
      }

      if (a.isPinned) {
        const pinSpan = document.createElement('span');
        pinSpan.className = 'app-pin-ico';
        pinSpan.title = ar ? 'مثبت' : 'Pinned';
        pinSpan.innerHTML = '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
        icoSpan.appendChild(pinSpan);
      }

      const nameSpan = document.createElement('span');
      nameSpan.className = 'app-name';
      nameSpan.textContent = a.name;

      const xSpan = document.createElement('span');
      xSpan.className = 'x';
      xSpan.setAttribute('role', 'button');
      xSpan.setAttribute('aria-label', `Remove ${a.name}`);
      xSpan.innerHTML = ICON_X;

      b.appendChild(icoSpan);
      b.appendChild(nameSpan);
      b.appendChild(xSpan);

      b.addEventListener('click', (e) => {
        if (editing) {
          if (e.target.closest('.x')) bridge.apps.remove(a.id);
          return;
        }
        bridge.apps.launch(a.id);
      });
      grid.append(b);
    }
    grid.classList.toggle('editing', editing);
    updateBar();
  }

  // ---------- drag to reorder (edit mode) ----------
  grid.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.app');
    if (!editing || !el || e.button !== 0 || e.target.closest('.x')) return;
    drag = { el, id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
    el.setPointerCapture(e.pointerId);
  });

  grid.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const { el } = drag;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
      drag.moved = true;
      el.classList.add('lifted');
    }
    el.style.transform = `translate(${e.clientX - drag.sx}px, ${e.clientY - drag.sy}px)`;

    const tiles = [...grid.querySelectorAll('.app')];
    const target = tiles.find((t) => {
      if (t === el) return false;
      const r = t.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    });
    if (!target) return;

    // FLIP: remember where everything was, move the tile in the DOM, animate the others
    const others = tiles.filter((t) => t !== el);
    const first = new Map(others.map((t) => [t, t.getBoundingClientRect()]));
    const before = { x: el.offsetLeft, y: el.offsetTop };
    const forward = tiles.indexOf(el) < tiles.indexOf(target);
    grid.insertBefore(el, forward ? target.nextSibling : target);
    drag.sx += el.offsetLeft - before.x;
    drag.sy += el.offsetTop - before.y;
    el.style.transform = `translate(${e.clientX - drag.sx}px, ${e.clientY - drag.sy}px)`;
    for (const t of others) {
      const f = first.get(t);
      const r = t.getBoundingClientRect();
      const dx = f.left - r.left;
      const dy = f.top - r.top;
      if (!dx && !dy) continue;
      t.style.transition = 'none';
      t.style.transform = `translate(${dx}px, ${dy}px)`;
      requestAnimationFrame(() => {
        t.style.transition = SPRING;
        t.style.transform = '';
      });
    }
  });

  function endDrag() {
    if (!drag) return;
    const { el, moved } = drag;
    drag = null;
    if (!moved) return;
    el.classList.remove('lifted');
    el.style.transition = SPRING;
    el.style.transform = '';
    setTimeout(() => (el.style.transition = ''), 350);
    const ids = [...grid.querySelectorAll('.app')].map((t) => t.dataset.id);
    pinned = ids.map((id) => pinned.find((p) => p.id === id)).filter(Boolean);
    bridge.apps.reorder(ids);
  }
  grid.addEventListener('pointerup', endDrag);
  grid.addEventListener('pointercancel', endDrag);

  // ---------- picker ----------
  function renderList() {
    if (!catalog) {
      listEl.innerHTML = '<div class="clip-empty">Loading apps…</div>';
      return;
    }
    const q = search.value.trim().toLowerCase();
    const ids = new Set(pinned.map((p) => p.id));
    const items = catalog.filter((a) => !q || a.name.toLowerCase().includes(q)).slice(0, 150);
    listEl.innerHTML = '';
    if (!items.length) listEl.innerHTML = '<div class="clip-empty">No apps found</div>';
    for (const a of items) {
      const b = document.createElement('button');
      const on = ids.has(a.id);
      b.className = `pick${on ? ' on' : ''}`;
      b.title = on ? `Remove ${a.name}` : `Add ${a.name}`;

      const iconWrap = document.createElement('span');
      iconWrap.className = 'ph';
      if (a.icon) {
        const img = document.createElement('img');
        img.src = a.icon;
        img.alt = '';
        img.onerror = () => {
          img.remove();
          applyFallback(iconWrap, a.name);
        };
        iconWrap.appendChild(img);
      } else {
        applyFallback(iconWrap, a.name);
      }

      const label = document.createElement('span');
      label.textContent = a.name;

      b.appendChild(iconWrap);
      b.appendChild(label);
      b.disabled = !on && pinned.length >= MAX_PINNED;
      b.addEventListener('click', () => (on ? bridge.apps.remove(a.id) : bridge.apps.add(a.id)));
      listEl.append(b);
    }
  }

  async function openPicker() {
    setEditing(false);
    picker.hidden = false;
    search.value = '';
    renderList();
    if (!catalog) {
      catalog = await bridge.apps.all();
      renderList();
    }
  }

  function closePicker() {
    if (picker.hidden) return;
    picker.hidden = true;
    search.blur();
    bridge.focusInput(false);
  }

  // the window is not focusable by default; ask for focus only while typing
  search.addEventListener('pointerdown', () => {
    bridge.focusInput(true);
    setTimeout(() => search.focus(), 60);
  });
  search.addEventListener('input', renderList);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePicker();
  });
  $('#apps-done').addEventListener('click', closePicker);

  addBtn.addEventListener('click', openPicker);
  editBtn.addEventListener('click', () => setEditing(!editing));
  grid.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (pinned.length) setEditing(!editing);
  });

  window.addEventListener('island:mode', (e) => {
    if (e.detail.mode !== 'expanded') {
      closePicker();
      setEditing(false);
    }
  });

  window.addEventListener('island:features', (e) => {
    if (e.detail?.appLang) {
      updateBar();
      renderGrid();
    }
  });

  const apply = (list) => {
    pinned = list;
    if (!pinned.length && editing) editing = false;
    if (!drag) renderGrid();
    if (!picker.hidden) renderList();
  };
  bridge.onApps(apply);
  if (bridge.apps?.list) bridge.apps.list().then(apply);

  // ---------- Modern Live Spotlight Search (Image 586d5a6b.jpg reference) ----------
  const liveSearch = $('#apps-live-search');
  const liveClear = $('#apps-live-clear');
  const searchResults = $('#apps-search-results');
  const toolsSection = $('#apps-tools-section');
  const colorHistoryEl = $('#apps-color-history');
  let selectedIdx = 0;
  let pickedColors = [];

  async function ensureCatalog() {
    if (!catalog && bridge.apps?.all) {
      catalog = await bridge.apps.all();
    }
    return catalog || [];
  }

  const TOOL_SVGS = {
    record: '<svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/></svg>',
    screenshot: '<svg viewBox="0 0 24 24"><path d="M4 7h3l2-2h6l2 2h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    snip_delay: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9.5 3h5"/></svg>',
    color: '<svg viewBox="0 0 24 24"><path d="m19 5-4-4-2 2 4 4 2-2ZM15 7 5 17v4h4L19 11"/></svg>',
    calc: '<svg viewBox="0 0 24 24"><rect x="5" y="2" width="14" height="20" rx="3"/><path d="M8 6h8v4H8zM9 14h.01M12 14h.01M15 14h.01M9 18h.01M12 18h.01M15 18h.01"/></svg>',
    translate: '<svg viewBox="0 0 24 24"><path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/></svg>',
  };

  const QUICK_TOOLS = [
    { id: 'record', btnId: '#tool-btn-record', shortAr: 'مسجل', shortEn: 'Rec', nameAr: 'مسجل الصوت والملاحظات', nameEn: 'Voice & Notes Recorder', keys: 'record notes voice mic recorder تسجيل صوت ملاحظات ريكوردر' },
    { id: 'screenshot', btnId: '#tool-btn-screenshot', shortAr: 'لقطة', shortEn: 'Shot', nameAr: 'لقطة شاشة فورية', nameEn: 'Instant Screenshot', keys: 'screenshot capture snip screen لقطة شاشة تصوير' },
    { id: 'snip_delay', btnId: '#tool-btn-snip-delay', shortAr: 'مؤجل 3ث', shortEn: '3s Snip', nameAr: 'لقطة شاشة مؤجلة (3ث)', nameEn: 'Delayed Snip (3s)', keys: 'delay timer snip 3s screenshot لقطة مؤجلة مؤقت' },
    { id: 'color', btnId: '#tool-btn-color', shortAr: 'ألوان', shortEn: 'Color', nameAr: 'لاقط الألوان', nameEn: 'Color Picker', keys: 'color picker hex rgb eyedropper الوان لون قطارة' },
    { id: 'calc', btnId: '#tool-btn-calc', shortAr: 'حاسبة', shortEn: 'Calc', nameAr: 'الحاسبة', nameEn: 'Calculator', keys: 'calc calculator math حاسبة حساب' },
    { id: 'translate', btnId: '#tool-btn-translate', shortAr: 'ترجمة', shortEn: 'Trans', nameAr: 'مترجم فوري وقاموس أوفلاين (WordWeb)', nameEn: 'Instant Translator & Offline WordWeb', keys: 'translate dictionary wordweb google ترجمة قاموس معنى كلمه' },
  ];

  // Safe recursive-descent arithmetic evaluator (no eval / no Function)
  function evalSafeMath(raw) {
    const cleaned = String(raw || '').trim().replace(/^=\s*/, '').replace(/[,_\s]+/g, '');
    if (!cleaned || cleaned.length > 80 || !/[+\-*/%^()]/.test(cleaned)) return null;
    if (!/^[0-9.+\-*/%^()]+$/.test(cleaned)) return null;
    let pos = 0;
    const peek = () => cleaned[pos];
    const eat = (c) => (cleaned[pos] === c ? (pos++, true) : false);
    function parseExpr() {
      let left = parseTerm();
      while (peek() === '+' || peek() === '-') {
        const op = cleaned[pos++];
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }
    function parseTerm() {
      let left = parsePower();
      while (peek() === '*' || peek() === '/' || peek() === '%') {
        const op = cleaned[pos++];
        const right = parsePower();
        if ((op === '/' || op === '%') && right === 0) throw new Error('div0');
        left = op === '*' ? left * right : op === '/' ? left / right : left % right;
      }
      return left;
    }
    function parsePower() {
      const base = parseFactor();
      if (eat('^')) return Math.pow(base, parsePower());
      return base;
    }
    function parseFactor() {
      if (eat('+')) return parseFactor();
      if (eat('-')) return -parseFactor();
      if (eat('(')) {
        const v = parseExpr();
        if (!eat(')')) throw new Error('paren');
        return v;
      }
      const start = pos;
      let dots = 0;
      while (pos < cleaned.length && ((cleaned[pos] >= '0' && cleaned[pos] <= '9') || cleaned[pos] === '.')) {
        if (cleaned[pos] === '.') dots++;
        pos++;
      }
      if (pos === start || dots > 1) throw new Error('num');
      const num = parseFloat(cleaned.slice(start, pos));
      if (!Number.isFinite(num)) throw new Error('nan');
      return num;
    }
    try {
      const val = parseExpr();
      if (pos !== cleaned.length || !Number.isFinite(val)) return null;
      return Math.round(val * 1e8) / 1e8;
    } catch {
      return null;
    }
  }

  function applyToolsLocale() {
    const ar = isAr();
    if (liveSearch) {
      liveSearch.placeholder = ar
        ? 'ابحث عن تطبيق، أداة، أو اكتب عملية حسابية (مثال: 250*1.14)...'
        : 'Search apps, quick tools, or calculate math (e.g. 250*1.14)...';
    }
    const tEl = $('#apps-tools-title');
    const sEl = $('#apps-tools-sub');
    if (tEl) tEl.textContent = ar ? 'أدوات سريعة · Tools' : 'Quick Tools';
    if (sEl) sEl.textContent = ar ? 'Alt+Space بحث فوري' : 'Alt+Space Spotlight';
    QUICK_TOOLS.forEach((t) => {
      const lbl = document.querySelector(`[data-tool-lbl="${t.id}"]`);
      if (lbl) lbl.textContent = ar ? t.shortAr : t.shortEn;
      const btn = $(t.btnId);
      if (btn) btn.title = ar ? t.nameAr : t.nameEn;
    });
  }
  applyToolsLocale();
  window.addEventListener('island:features', applyToolsLocale);

  function updateResultHighlight() {
    const items = [...(searchResults?.querySelectorAll('.live-app-item') || [])];
    if (!items.length) { selectedIdx = 0; return; }
    selectedIdx = Math.max(0, Math.min(selectedIdx, items.length - 1));
    items.forEach((el, idx) => el.classList.toggle('selected', idx === selectedIdx));
    items[selectedIdx]?.scrollIntoView?.({ block: 'nearest' });
  }

  let searchSeq = 0;

  async function onLiveSearch() {
    const seq = ++searchSeq;
    const raw = liveSearch?.value || '';
    const q = raw.trim().toLowerCase();
    if (!liveSearch) return;
    liveClear.hidden = !q;
    selectedIdx = 0;

    if (!q) {
      searchResults.hidden = true;
      searchResults.innerHTML = '';
      toolsSection.hidden = false;
      grid.hidden = false;
      return;
    }

    toolsSection.hidden = true;
    grid.hidden = true;
    searchResults.hidden = false;

    const mathVal = evalSafeMath(raw);
    const trMatch = raw.trim().match(/^(?:tr|trans|translate|ترجم|ترجمه|معنى)\s+(.+)$/i);
    if (trMatch) {
      const trQuery = trMatch[1].trim();
      liveSearch.value = '';
      liveClear.hidden = true;
      searchResults.hidden = true;
      toolsSection.hidden = false;
      grid.hidden = false;
      window.openIslandTranslator?.(trQuery);
      return;
    }
    const ideaMatch = raw.trim().match(/^(?:فكرة|فكره|ملاحظة|idea|note)\s*[:：\-]?\s*(.+)$/i);
    const prefixedIdeaText = ideaMatch ? ideaMatch[1].trim() : '';
    const matchedTools = QUICK_TOOLS.filter((t) => t.keys.includes(q) || t.nameAr.toLowerCase().includes(q) || t.nameEn.toLowerCase().includes(q));
    const ar = isAr();

    function saveSpotlightIdea(text) {
      const clean = String(text || '').trim();
      if (!clean) return;
      if (window.neuroFocus?.addIdea) {
        window.neuroFocus.addIdea(clean);
      } else {
        try {
          const list = JSON.parse(localStorage.getItem('hypernova_ideas') || '[]');
          list.unshift({ id: 'idea-' + Date.now(), text: clean, createdAt: Date.now() });
          localStorage.setItem('hypernova_ideas', JSON.stringify(list.slice(0, 50)));
          window.dispatchEvent(new CustomEvent('hypernova:ideas-changed'));
        } catch {}
      }
      window.audioHaptics?.playWoodTap?.();
      if (typeof showToast === 'function') {
        showToast('done', ar ? 'تم حفظ الفكرة' : 'Idea Captured', clean, 0, 2600);
      }
      liveSearch.value = '';
      onLiveSearch();
      window.collapseIsland?.();
    }

    function appendIdeaCard(text, labelPrefix = '') {
      const card = document.createElement('div');
      card.className = 'live-app-item live-idea-item';
      card.innerHTML = `
        <span class="live-app-ico live-tool-svg"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/></svg></span>
        <div class="live-app-info">
          <div class="live-app-name">${esc(labelPrefix ? `${labelPrefix} ${text}` : text)}</div>
          <div class="live-app-sub">${ar ? 'حفظ في صندوق الأفكار (محلياً) لبعد الجلسة' : 'Capture locally to Ideas Inbox for after focus'}</div>
        </div>
        <span class="live-app-arrow">↵</span>
      `;
      card.addEventListener('click', () => saveSpotlightIdea(text));
      searchResults.appendChild(card);
    }

    searchResults.innerHTML = '';

    if (prefixedIdeaText) {
      appendIdeaCard(prefixedIdeaText, ar ? 'حفظ فكرة:' : 'Save idea:');
    }

    if (mathVal !== null) {
      const card = document.createElement('div');
      card.id = 'spotlight-math-card';
      card.className = 'live-app-item live-math-item';
      const valStr = String(mathVal);
      card.innerHTML = `
        <span class="live-app-ico live-math-ico">=</span>
        <div class="live-app-info">
          <div class="live-app-name" dir="ltr">= ${esc(valStr)}</div>
          <div class="live-app-sub">${ar ? 'اضغط Enter أو انقر لنسخ الناتج' : 'Press Enter or click to copy result'}</div>
        </div>
        <span class="live-app-arrow">⌘C</span>
      `;
      card.addEventListener('click', () => {
        bridge.copyText?.(valStr);
        window.audioHaptics?.playWoodTap?.();
        if (typeof showToast === 'function') {
          showToast('copied', ar ? 'تم نسخ الناتج' : 'Result Copied', valStr, 0, 2000);
        }
        window.collapseIsland?.();
      });
      searchResults.appendChild(card);
    }

    matchedTools.forEach((t) => {
      const item = document.createElement('div');
      item.className = 'live-app-item';
      item.innerHTML = `
        <span class="live-app-ico live-tool-svg">${TOOL_SVGS[t.id] || ''}</span>
        <div class="live-app-info">
          <div class="live-app-name">${esc(ar ? t.nameAr : t.nameEn)}</div>
          <div class="live-app-sub">${ar ? 'أداة سريعة' : 'Quick Tool'}</div>
        </div>
        <span class="live-app-arrow">→</span>
      `;
      item.addEventListener('click', () => {
        liveSearch.value = '';
        onLiveSearch();
        $(t.btnId)?.click();
      });
      searchResults.appendChild(item);
    });

    if (prefixedIdeaText || mathVal !== null || matchedTools.length) {
      updateResultHighlight();
    }

    const allApps = await ensureCatalog();
    if (seq !== searchSeq) return;
    const matched = allApps.filter((a) => a.name.toLowerCase().includes(q)).slice(0, 30);

    // Instant Spotlight Translation card when user types an offline dictionary word or foreign phrase
    const spotWordHit = lookupOfflineWord(raw.trim());
    if (spotWordHit || (!matched.length && !matchedTools.length && mathVal === null && raw.trim().length >= 2)) {
      const trCard = document.createElement('div');
      trCard.className = 'live-app-item live-tr-item';
      const previewTitle = spotWordHit
        ? (spotWordHit.dir === 'en-ar' ? `${spotWordHit.word} → ${spotWordHit.ar}` : `${ raw.trim() } → ${spotWordHit.word}`)
        : (ar ? `ترجمة فورية: «${raw.trim()}»` : `Instant Translate: "${raw.trim()}"`);
      const previewSub = spotWordHit
        ? `[${spotWordHit.pos}] ${spotWordHit.def} · Syn: ${spotWordHit.syn}`
        : (ar ? 'اضغط لفتح المترجم والقاموس ونطق النص' : 'Click to open translator, dictionary & audio');
      trCard.innerHTML = `
        <span class="live-app-ico live-tool-svg">${TOOL_SVGS.translate}</span>
        <div class="live-app-info">
          <div class="live-app-name" dir="auto">${esc(previewTitle)}</div>
          <div class="live-app-sub" dir="auto">${esc(previewSub)}</div>
        </div>
        <span class="live-app-arrow">🔊</span>
      `;
      trCard.addEventListener('click', () => {
        const queryText = raw.trim();
        liveSearch.value = '';
        liveClear.hidden = true;
        searchResults.hidden = true;
        toolsSection.hidden = false;
        grid.hidden = false;
        window.openIslandTranslator?.(queryText);
      });
      searchResults.appendChild(trCard);
    }

    if (!prefixedIdeaText && mathVal === null && !matchedTools.length && !matched.length) {
      if (raw.trim().length >= 2) {
        appendIdeaCard(raw.trim(), ar ? 'حفظ كفكرة:' : 'Save as idea:');
        updateResultHighlight();
      } else if (!spotWordHit) {
        searchResults.innerHTML = `<div class="apps-empty">${ar ? 'لا توجد نتائج مطابقة' : 'No matching applications found'}</div>`;
      }
      return;
    }

    matched.forEach((a) => {
      const item = document.createElement('div');
      item.className = 'live-app-item';
      item.innerHTML = `
        <span class="live-app-ico"></span>
        <div class="live-app-info">
          <div class="live-app-name">${esc(a.name)}</div>
          <div class="live-app-sub">${ar ? 'تطبيق نظام' : 'Application'}</div>
        </div>
        <span class="live-app-arrow">→</span>
      `;
      const icoSpan = item.querySelector('.live-app-ico');
      if (a.icon) {
        const img = document.createElement('img');
        img.src = a.icon;
        img.alt = '';
        img.onerror = () => {
          icoSpan.textContent = '';
          applyFallback(icoSpan, a.name);
        };
        icoSpan.appendChild(img);
      } else {
        applyFallback(icoSpan, a.name);
      }

      item.addEventListener('click', () => {
        bridge.apps.launch(a.id);
        liveSearch.value = '';
        onLiveSearch();
        window.collapseIsland?.();
      });
      searchResults.appendChild(item);
    });

    if (!prefixedIdeaText && raw.trim().length >= 3 && (matched.length > 0 || matchedTools.length > 0)) {
      appendIdeaCard(raw.trim(), ar ? 'حفظ كفكرة:' : 'Save as idea:');
    }

    updateResultHighlight();
  }

  let spotlightIdleTimer = null;
  let spotlightOpenedAt = 0;

  function cancelSpotlightAutoDismiss() {
    if (spotlightIdleTimer) {
      clearTimeout(spotlightIdleTimer);
      spotlightIdleTimer = null;
    }
  }

  function scheduleSpotlightAutoDismiss() {
    cancelSpotlightAutoDismiss();
    spotlightOpenedAt = Date.now();
    spotlightIdleTimer = setTimeout(() => {
      spotlightIdleTimer = null;
      const appsActive = $('#island')?.classList.contains('expanded') && $('#v-apps')?.classList.contains('active');
      if (appsActive && (!liveSearch || !liveSearch.value.trim())) {
        window.collapseIsland?.();
      }
    }, 5000);
  }

  liveSearch?.addEventListener('input', () => {
    cancelSpotlightAutoDismiss();
    onLiveSearch();
  });
  liveSearch?.addEventListener('keydown', (e) => {
    const items = searchResults?.querySelectorAll('.live-app-item');
    if (e.key === 'ArrowDown' && items?.length) {
      e.preventDefault();
      selectedIdx = (selectedIdx + 1) % items.length;
      updateResultHighlight();
    } else if (e.key === 'ArrowUp' && items?.length) {
      e.preventDefault();
      selectedIdx = (selectedIdx - 1 + items.length) % items.length;
      updateResultHighlight();
    } else if (e.key === 'Enter') {
      const active = items?.[selectedIdx] || items?.[0];
      if (active) {
        e.preventDefault();
        active.click();
      }
    } else if (e.key === 'Escape') {
      if (liveSearch.value) {
        e.preventDefault();
        e.stopPropagation();
        liveSearch.value = '';
        onLiveSearch();
      } else {
        window.collapseIsland?.();
      }
    }
  });
  liveSearch?.addEventListener('pointerdown', () => {
    cancelSpotlightAutoDismiss();
    bridge.focusInput?.(true);
    setTimeout(() => liveSearch.focus({ preventScroll: true }), 40);
  });
  liveClear?.addEventListener('click', () => {
    cancelSpotlightAutoDismiss();
    liveSearch.value = '';
    onLiveSearch();
    liveSearch.focus({ preventScroll: true });
  });

  const appsViewEl = $('#v-apps');
  appsViewEl?.addEventListener('pointerdown', cancelSpotlightAutoDismiss);
  appsViewEl?.addEventListener('keydown', cancelSpotlightAutoDismiss);
  appsViewEl?.addEventListener('wheel', cancelSpotlightAutoDismiss, { passive: true });
  appsViewEl?.addEventListener('pointermove', () => {
    if (Date.now() - spotlightOpenedAt > 350) cancelSpotlightAutoDismiss();
  });
  window.addEventListener('island:tab', (e) => {
    if (e.detail?.tab !== 'apps') cancelSpotlightAutoDismiss();
  });
  window.addEventListener('island:mode', (e) => {
    if (e.detail?.mode !== 'expanded') cancelSpotlightAutoDismiss();
  });

  window.addEventListener('island:spotlight', () => {
    applyToolsLocale();
    if (liveSearch) {
      liveSearch.value = '';
      onLiveSearch();
      setTimeout(() => {
        bridge.focusInput?.(true);
        liveSearch.focus({ preventScroll: true });
        liveSearch.select?.();
      }, 45);
    }
    scheduleSpotlightAutoDismiss();
  });

  function renderColorSwatches() {
    if (!colorHistoryEl) return;
    if (!pickedColors.length) { colorHistoryEl.hidden = true; return; }
    colorHistoryEl.hidden = false;
    colorHistoryEl.innerHTML = pickedColors.map((hex) => (
      `<button type="button" class="color-swatch-chip" data-hex="${esc(hex)}" title="Copy ${esc(hex)}">` +
      `<i style="background:${esc(hex)}"></i><span dir="ltr">${esc(hex)}</span></button>`
    )).join('');
    colorHistoryEl.querySelectorAll('.color-swatch-chip').forEach((b) => {
      b.addEventListener('click', () => {
        bridge.copyText?.(b.dataset.hex);
        window.audioHaptics?.playWoodTap?.();
        if (typeof showToast === 'function') {
          showToast('copied', isAr() ? 'تم نسخ اللون' : 'Color Copied', b.dataset.hex, 0, 2000);
        }
      });
    });
  }

  // ---------- Quick Tools ----------
  $('#tool-btn-record')?.addEventListener('click', () => {
    window.collapseIsland?.();
    if (window.notchMeetings) {
      window.notchMeetings.start(isAr() ? 'تسجيل ملاحظات' : 'Voice Note');
      window.notchMeetings.toggleDrawer(true);
    }
  });
  $('#tool-btn-screenshot')?.addEventListener('click', async () => {
    window.collapseIsland?.();
    try {
      const res = await bridge.captureScreenshot?.();
      if (res && res.ok) {
        window.showIslandNotification?.({
          app: 'Screenshot',
          title: isAr() ? 'تم التقاط الشاشة وحفظها' : 'Screenshot Captured',
          message: res.name || (isAr() ? 'تمت الإضافة للرف الذكي والحافظة' : 'Saved to Shelf & Clipboard'),
          filePath: res.path || '',
          ms: 4500,
        });
        return;
      }
    } catch {}
    bridge.shotToShelf?.();
  });
  $('#tool-btn-snip-delay')?.addEventListener('click', async () => {
    window.collapseIsland?.();
    const ar = isAr();
    for (let s = 3; s >= 1; s--) {
      if (typeof showToast === 'function') {
        showToast('snip', ar ? 'تصوير بعد...' : 'Capturing in...', `${s}s`, 0, 950);
      }
      await new Promise((r) => setTimeout(r, 950));
    }
    window.closeToast?.();
    await new Promise((r) => setTimeout(r, 150));
    try {
      const res = await bridge.captureScreenshot?.();
      if (res && res.ok) {
        window.showIslandNotification?.({
          app: 'Screenshot',
          title: ar ? 'تم التقاط اللقطة المؤجلة' : 'Delayed Snip Captured',
          message: res.name || (ar ? 'تمت الإضافة للرف الذكي والحافظة' : 'Saved to Shelf & Clipboard'),
          filePath: res.path || '',
          ms: 4500,
        });
        return;
      }
    } catch {}
    bridge.shotToShelf?.();
  });
  $('#tool-btn-color')?.addEventListener('click', async () => {
    window.collapseIsland?.();
    await new Promise((r) => setTimeout(r, 90));
    try {
      if (typeof bridge.pickColor === 'function') {
        const res = await bridge.pickColor();
        if (res?.ok && res.hex) {
          const hex = res.hex.toUpperCase();
          bridge.copyText?.(hex);
          pickedColors = [hex, ...pickedColors.filter((c) => c !== hex)].slice(0, 5);
          renderColorSwatches();
          window.showIslandNotification?.({
            app: 'Color Picker',
            title: isAr() ? `تم نسخ اللون ${hex}` : `Copied ${hex}`,
            message: isAr() ? 'تم حفظ كود اللون HEX في الحافظة والأدوات' : 'HEX color copied to clipboard & recent swatches',
            ms: 4000,
          });
          return;
        }
        if (res?.canceled) return;
      }
      if (typeof window.EyeDropper === 'function') {
        const res = await new window.EyeDropper().open();
        if (res?.sRGBHex) {
          const hex = res.sRGBHex.toUpperCase();
          bridge.copyText?.(hex);
          pickedColors = [hex, ...pickedColors.filter((c) => c !== hex)].slice(0, 5);
          renderColorSwatches();
          window.showIslandNotification?.({
            app: 'Color Picker',
            title: isAr() ? `تم نسخ اللون ${hex}` : `Copied ${hex}`,
            message: isAr() ? 'تم حفظ كود اللون HEX في الحافظة والأدوات' : 'HEX color copied to clipboard & recent swatches',
            ms: 4000,
          });
          return;
        }
      }
    } catch {}
  });
  $('#tool-btn-calc')?.addEventListener('click', () => {
    bridge.launchTool?.('calc');
    window.collapseIsland?.();
  });

  // ---------- Inline Google Translate + Offline EN <-> AR WordWeb Dictionary ----------
  const trPanel = $('#apps-translate-panel');
  const trInput = $('#tr-input');
  const trClose = $('#tr-close');
  const trBadge = $('#tr-badge');
  const trSrc = $('#tr-src');
  const trTgt = $('#tr-tgt');
  const trSwap = $('#tr-swap');
  const trCopy = $('#tr-copy');
  const trSpeakSrc = $('#tr-speak-src');
  const trSpeakOut = $('#tr-speak-out');
  const trResult = $('#tr-result');
  const trWordWeb = $('#tr-wordweb');

  // Compact Offline EN <-> AR WordWeb Lexicon (POS, definition, synonyms, Arabic meanings)
  const OFFLINE_DICT = {
    hello: { ar: 'مرحباً / أهلاً', pos: 'interj', def: 'An expression of greeting', syn: 'hi, greetings, welcome' },
    welcome: { ar: 'أهلاً وسهلاً / ترحيب', pos: 'noun/verb', def: 'Greet gladly or receive with warmth', syn: 'greet, embrace, reception' },
    world: { ar: 'العالم / الدنيا', pos: 'noun', def: 'The earth, together with all of its countries and peoples', syn: 'earth, globe, planet' },
    time: { ar: 'الوقت / الزمن', pos: 'noun', def: 'Indefinite continued progress of existence and events', syn: 'duration, moment, era' },
    day: { ar: 'يوم / نهار', pos: 'noun', def: 'A period of twenty-four hours', syn: 'date, daytime, period' },
    today: { ar: 'اليوم', pos: 'adv/noun', def: 'On or in the course of this present day', syn: 'now, currently' },
    tomorrow: { ar: 'غداً', pos: 'adv/noun', def: 'On the day after today', syn: 'next day, future' },
    yesterday: { ar: 'أمس / البارحة', pos: 'adv/noun', def: 'On the day before today', syn: 'past, previous day' },
    morning: { ar: 'الصباح', pos: 'noun', def: 'The period of time between midnight and noon', syn: 'dawn, sunrise, forenoon' },
    night: { ar: 'الليل / المساء', pos: 'noun', def: 'The period of darkness in each twenty-four hours', syn: 'evening, darkness, dusk' },
    work: { ar: 'عمل / يعمل', pos: 'noun/verb', def: 'Activity involving mental or physical effort done to achieve a purpose', syn: 'labor, task, job, effort' },
    focus: { ar: 'تركيز / يركّز', pos: 'noun/verb', def: 'The center of interest or activity; pay particular attention to', syn: 'concentration, attention, center' },
    study: { ar: 'دراسة / يدرس', pos: 'noun/verb', def: 'Devote time and attention to acquiring knowledge', syn: 'learn, research, examine' },
    book: { ar: 'كتاب', pos: 'noun', def: 'A written or printed work consisting of pages', syn: 'volume, publication, tome' },
    knowledge: { ar: 'معرفة / علم', pos: 'noun', def: 'Facts, information, and skills acquired by a person', syn: 'wisdom, learning, understanding' },
    science: { ar: 'علم / علوم', pos: 'noun', def: 'Systematic study of the structure and behavior of the physical world', syn: 'research, discipline, knowledge' },
    code: { ar: 'كود / شيفرة برمجية', pos: 'noun/verb', def: 'Program instructions or system of symbols', syn: 'program, script, cipher' },
    software: { ar: 'برمجيات / برنامج', pos: 'noun', def: 'The programs and other operating information used by a computer', syn: 'application, program, system' },
    system: { ar: 'نظام', pos: 'noun', def: 'A set of things working together as parts of a mechanism or network', syn: 'structure, framework, network' },
    data: { ar: 'بيانات / معلومات', pos: 'noun', def: 'Facts and statistics collected together for reference or analysis', syn: 'information, facts, figures' },
    network: { ar: 'شبكة', pos: 'noun', def: 'A group or system of interconnected people or things', syn: 'grid, web, system' },
    fast: { ar: 'سريع', pos: 'adj/adv', def: 'Moving or capable of moving at high speed', syn: 'quick, rapid, swift, speedy' },
    slow: { ar: 'بطيء', pos: 'adj', def: 'Moving or operating at a low speed', syn: 'unhurried, gradual, sluggish' },
    smart: { ar: 'ذكي / أنيق', pos: 'adj', def: 'Having or showing a quick-witted intelligence', syn: 'intelligent, clever, bright, sharp' },
    clean: { ar: 'نظيف / نقي', pos: 'adj/verb', def: 'Free from dirt, marks, or unwanted matter', syn: 'pure, tidy, spotless, clear' },
    clear: { ar: 'واضح / صافٍ', pos: 'adj/verb', def: 'Easy to perceive, understand, or interpret', syn: 'transparent, obvious, lucid' },
    light: { ar: 'ضوء / خفيف / فاتح', pos: 'noun/adj', def: 'Natural agent that stimulates sight and makes things visible', syn: 'brightness, glow, illumination' },
    dark: { ar: 'داكن / ظلام', pos: 'adj/noun', def: 'With little or no light', syn: 'dim, shadowy, gloomy, night' },
    water: { ar: 'ماء / مياه', pos: 'noun', def: 'A transparent, odorless, tasteless liquid essential for life', syn: 'aqua, liquid, H2O' },
    coffee: { ar: 'قهوة', pos: 'noun', def: 'A hot drink made from the roasted and ground seeds of a tropical shrub', syn: 'espresso, brew, java' },
    prayer: { ar: 'صلاة / دعاء', pos: 'noun', def: 'A solemn request for help or expression of thanks addressed to God', syn: 'worship, devotion, supplication' },
    peace: { ar: 'سلام / سكينة', pos: 'noun', def: 'Freedom from disturbance; tranquility', syn: 'harmony, calm, serenity' },
    heart: { ar: 'قلب / فؤاد', pos: 'noun', def: 'The central or innermost part; organ pumping blood', syn: 'core, soul, spirit, center' },
    mind: { ar: 'عقل / ذهن', pos: 'noun', def: 'The element of a person that enables them to be aware and think', syn: 'intellect, brain, reason' },
    idea: { ar: 'فكرة', pos: 'noun', def: 'A thought or suggestion as to a possible course of action', syn: 'concept, thought, notion, plan' },
    plan: { ar: 'خطة / يخطط', pos: 'noun/verb', def: 'A detailed proposal for doing or achieving something', syn: 'strategy, scheme, design, project' },
    goal: { ar: 'هدف / غاية', pos: 'noun', def: 'The object of a person\'s ambition or effort; an aim or desired result', syn: 'objective, target, purpose, aim' },
    success: { ar: 'نجاح / توفيق', pos: 'noun', def: 'The accomplishment of an aim or purpose', syn: 'triumph, achievement, victory' },
    build: { ar: 'يبني / بناء', pos: 'verb/noun', def: 'Construct by putting parts or material together', syn: 'construct, create, assemble' },
    create: { ar: 'ينشئ / يبتكر', pos: 'verb', def: 'Bring something into existence', syn: 'produce, design, invent, make' },
    update: { ar: 'تحديث / يحدّث', pos: 'noun/verb', def: 'Make something more modern or up to date', syn: 'upgrade, refresh, modernize' },
    search: { ar: 'بحث / يبحث', pos: 'noun/verb', def: 'Try to find something by looking or otherwise seeking carefully', syn: 'seek, explore, query, hunt' },
    file: { ar: 'ملف', pos: 'noun', def: 'A folder or box for holding loose papers or digital data', syn: 'document, record, archive' },
    folder: { ar: 'مجلد', pos: 'noun', def: 'A folding cover or digital directory for storing files', syn: 'directory, binder, portfolio' },
    window: { ar: 'نافذة', pos: 'noun', def: 'An opening in a wall or a framed area on a display screen', syn: 'pane, viewport, frame' },
    screen: { ar: 'شاشة', pos: 'noun', def: 'A flat panel or area on an electronic device on which images appear', syn: 'display, monitor, panel' },
    sound: { ar: 'صوت', pos: 'noun/adj', def: 'Vibrations that travel through the air and can be heard', syn: 'audio, tone, noise, voice' },
    silent: { ar: 'صامت / هادئ', pos: 'adj', def: 'Not making or accompanied by any sound', syn: 'quiet, mute, still, hushed' },
    weather: { ar: 'الطقس / الجو', pos: 'noun', def: 'The state of the atmosphere at a place and time', syn: 'climate, forecast, conditions' },
    rain: { ar: 'مطر / تمطر', pos: 'noun/verb', def: 'Moisture condensed from the atmosphere that falls visibly in drops', syn: 'shower, downpour, precipitation' },
    sun: { ar: 'شمس', pos: 'noun', def: 'The star around which the earth orbits', syn: 'daystar, sunlight, sunshine' },
    moon: { ar: 'قمر', pos: 'noun', def: 'The natural satellite of the earth', syn: 'lunar orb, crescent, satellite' },
    friend: { ar: 'صديق / رفيق', pos: 'noun', def: 'A person whom one knows and with whom one has a bond of mutual affection', syn: 'companion, ally, buddy, mate' },
    help: { ar: 'مساعدة / يساعد', pos: 'noun/verb', def: 'Make it easier for someone to do something by offering aid', syn: 'assist, support, aid, guide' },
    good: { ar: 'جيد / طيب / خير', pos: 'adj/noun', def: 'To be desired or approved of; having required qualities', syn: 'fine, excellent, great, worthy' },
    great: { ar: 'عظيم / رائع', pos: 'adj', def: 'Of an extent, amount, or intensity considerably above the normal', syn: 'grand, remarkable, awesome' },
    beautiful: { ar: 'جميل / بديع', pos: 'adj', def: 'Pleasing the senses or mind aesthetically', syn: 'lovely, graceful, stunning, elegant' },
    strong: { ar: 'قوي / متين', pos: 'adj', def: 'Having the power to move heavy weights or perform demanding tasks', syn: 'powerful, sturdy, mighty, resilient' },
    easy: { ar: 'سهل / يسير', pos: 'adj', def: 'Achieved without great effort; presenting few difficulties', syn: 'simple, effortless, smooth' },
    hard: { ar: 'صعب / صلب', pos: 'adj', def: 'Requiring a great deal of endurance or effort; solid and firm', syn: 'difficult, tough, firm, challenging' },
    new: { ar: 'جديد / حديث', pos: 'adj', def: 'Not existing before; made, introduced, or discovered recently', syn: 'fresh, modern, novel, recent' },
    old: { ar: 'قديم / عتيق', pos: 'adj', def: 'Having lived for a long time; no longer young', syn: 'ancient, vintage, aged, classic' },
    open: { ar: 'مفتوح / يفتح', pos: 'adj/verb', def: 'Allowing access, passage, or a view through an empty space', syn: 'unlock, unseal, accessible' },
    close: { ar: 'يغلق / قريب', pos: 'verb/adj', def: 'Move so as to cover an opening; only a short distance away', syn: 'shut, seal, near, adjacent' },
    start: { ar: 'يبدأ / بداية', pos: 'verb/noun', def: 'Come into being; begin or be reckoned from a particular point', syn: 'begin, launch, initiate, outset' },
    stop: { ar: 'يتوقف / إيقاف', pos: 'verb/noun', def: 'Come to an end; cease to happen', syn: 'halt, pause, cease, finish' },
    change: { ar: 'تغيير / يغيّر', pos: 'noun/verb', def: 'Make or become different', syn: 'modify, alter, transform, shift' },
    translate: { ar: 'يترجم / ترجمة', pos: 'verb', def: 'Express the sense of words or text in another language', syn: 'interpret, render, convert' },
    language: { ar: 'لغة / لسان', pos: 'noun', def: 'The method of human communication, either spoken or written', syn: 'tongue, speech, dialect' },
    word: { ar: 'كلمة / لفظ', pos: 'noun', def: 'A single distinct meaningful element of speech or writing', syn: 'term, expression, vocable' },
    meaning: { ar: 'معنى / دلالة', pos: 'noun', def: 'What is meant by a word, text, concept, or action', syn: 'definition, sense, significance' },
    question: { ar: 'سؤال / مسألة', pos: 'noun/verb', def: 'A sentence worded or expressed so as to elicit information', syn: 'inquiry, query, issue' },
    answer: { ar: 'إجابة / جواب', pos: 'noun/verb', def: 'A thing said, written, or done to deal with or as a reaction to a question', syn: 'reply, response, solution' },
    truth: { ar: 'حقيقة / صدق', pos: 'noun', def: 'The quality or state of being true', syn: 'fact, reality, veracity' },
    hope: { ar: 'أمل / رجاء', pos: 'noun/verb', def: 'A feeling of expectation and desire for a certain thing to happen', syn: 'aspiration, optimism, faith' },
    love: { ar: 'حب / مودة', pos: 'noun/verb', def: 'An intense feeling of deep affection', syn: 'affection, warmth, devotion' },
    home: { ar: 'منزل / وطن', pos: 'noun', def: 'The place where one lives permanently', syn: 'house, residence, dwelling' },
    road: { ar: 'طريق / سبيل', pos: 'noun', def: 'A wide way leading from one place to another', syn: 'path, route, street, way' },
    island: { ar: 'جزيرة', pos: 'noun', def: 'A piece of land surrounded by water', syn: 'isle, atoll, sanctuary' },
    computer: { ar: 'حاسوب / كمبيوتر', pos: 'noun', def: 'An electronic device for storing and processing data', syn: 'PC, machine, workstation' },
    phone: { ar: 'هاتف / جوال', pos: 'noun', def: 'A system or device for transmitting voices over a distance', syn: 'mobile, handset, telephone' },
    message: { ar: 'رسالة', pos: 'noun', def: 'A verbal, written, or recorded communication sent to a recipient', syn: 'note, letter, dispatch, text' },
    notification: { ar: 'إشعار / تنبيه', pos: 'noun', def: 'The action of notifying someone or a formal alert', syn: 'alert, notice, reminder' },
    setting: { ar: 'إعداد / ضبط', pos: 'noun', def: 'A level or configuration at which a device or app is adjusted', syn: 'preference, option, config' },
    shortcut: { ar: 'اختصار', pos: 'noun', def: 'A quicker way of doing something or a key combination', syn: 'hotkey, accelerator, bypass' },
    voice: { ar: 'صوت بشري / نطق', pos: 'noun', def: 'Sound produced in a person\'s larynx and uttered through the mouth', syn: 'speech, vocal, tone' },
    music: { ar: 'موسيقى / صوتيات', pos: 'noun', def: 'Vocal or instrumental sounds combined to produce harmony', syn: 'melody, tune, harmony' },
    memory: { ar: 'ذاكرة / رام', pos: 'noun', def: 'The faculty by which the mind or computer stores information', syn: 'recall, RAM, storage, retention' },
    power: { ar: 'طاقة / قوة', pos: 'noun', def: 'The ability to do something or electrical energy supplied', syn: 'energy, force, strength, authority' },
    life: { ar: 'حياة / عُمر', pos: 'noun', def: 'The existence of an individual human being or animal', syn: 'existence, being, vitality' },
    happy: { ar: 'سعيد / مسرور', pos: 'adj', def: 'Feeling or showing pleasure or contentment', syn: 'joyful, cheerful, glad, delighted' },
    calm: { ar: 'هادئ / مطمئن', pos: 'adj/noun', def: 'Not showing or feeling nervousness, anger, or other strong emotions', syn: 'serene, peaceful, tranquil' },
    important: { ar: 'مهم / ضروري', pos: 'adj', def: 'Of great significance or value', syn: 'vital, crucial, essential, key' },
    example: { ar: 'مثال / نموذج', pos: 'noun', def: 'A thing characteristic of its kind or illustrating a general rule', syn: 'sample, instance, model, case' },
    problem: { ar: 'مشكلة / مسألة', pos: 'noun', def: 'A matter or situation regarded as unwelcome or needing to be dealt with', syn: 'issue, difficulty, challenge' },
    solution: { ar: 'حل / معالجة', pos: 'noun', def: 'A means of solving a problem or dealing with a difficult situation', syn: 'answer, resolution, fix, remedy' }
  };

  // Build reverse AR -> EN lookup index automatically
  const OFFLINE_AR_TO_EN = {};
  for (const [enWord, entry] of Object.entries(OFFLINE_DICT)) {
    const parts = entry.ar.split(/[\/،,]+/).map((s) => s.trim());
    for (const p of parts) {
      if (!p) continue;
      const norm = p.replace(/^ال/, '');
      if (!OFFLINE_AR_TO_EN[p]) OFFLINE_AR_TO_EN[p] = { en: enWord, ...entry };
      if (norm && !OFFLINE_AR_TO_EN[norm]) OFFLINE_AR_TO_EN[norm] = { en: enWord, ...entry };
    }
  }

  function lookupOfflineWord(rawText) {
    const clean = String(rawText || '').trim().toLowerCase().replace(/^[.,!?;:"'()[\]{}]+|[.,!?;:"'()[\]{}]+$/g, '');
    if (!clean || /\s/.test(clean)) return null;
    if (OFFLINE_DICT[clean]) return { dir: 'en-ar', word: clean, ...OFFLINE_DICT[clean] };
    // Simple English stemming (-s, -es, -ing, -ed)
    const stems = [
      clean.replace(/s$/, ''),
      clean.replace(/es$/, ''),
      clean.replace(/ing$/, ''),
      clean.replace(/ing$/, 'e'),
      clean.replace(/ed$/, ''),
      clean.replace(/ed$/, 'e'),
    ];
    for (const st of stems) {
      if (st && st.length >= 3 && OFFLINE_DICT[st]) {
        return { dir: 'en-ar', word: st, ...OFFLINE_DICT[st] };
      }
    }
    const arClean = clean.replace(/[ًٌٍَُِّْ]/g, '');
    const arNoAl = arClean.replace(/^ال/, '');
    if (OFFLINE_AR_TO_EN[arClean]) return { dir: 'ar-en', word: OFFLINE_AR_TO_EN[arClean].en, ...OFFLINE_AR_TO_EN[arClean] };
    if (OFFLINE_AR_TO_EN[arNoAl]) return { dir: 'ar-en', word: OFFLINE_AR_TO_EN[arNoAl].en, ...OFFLINE_AR_TO_EN[arNoAl] };
    return null;
  }

  function isArabicScript(str) {
    return /[\u0600-\u06FF]/.test(str || '');
  }

  const LANG_LABELS = {
    ar: 'العربية', en: 'English', fr: 'Français', de: 'Deutsch',
    es: 'Español', tr: 'Türkçe', ru: 'Русский', zh: '中文', ja: '日本語',
  };

  function syncAutoTargetLabel() {
    const autoOpt = trTgt?.querySelector('option[value="auto"]');
    if (!autoOpt) return;
    const pref = window.state?.features?.translateTargetLang || 'ar';
    const lbl = LANG_LABELS[pref] || pref.toUpperCase();
    autoOpt.textContent = isAr() ? `تلقائي (${lbl})` : `Auto (${lbl})`;
  }
  syncAutoTargetLabel();
  window.addEventListener('island:features', syncAutoTargetLabel);

  function resolveTargetLang(text) {
    const selTgt = trTgt?.value || 'auto';
    if (selTgt !== 'auto') return selTgt;
    const prefTgt = window.state?.features?.translateTargetLang || 'ar';
    const inputIsAr = isArabicScript(text);
    if (prefTgt === 'ar' && inputIsAr) return 'en';
    if (prefTgt === 'en' && !inputIsAr && /^[a-zA-Z\s.,!?'-]+$/.test(text)) return 'ar';
    return prefTgt;
  }

  // ---------- TTS Pronunciation (Online Google TTS stream + Offline Web Speech API fallback) ----------
  let activeTtsAudio = null;
  let activeTtsBtn = null;

  function stopTtsPlayback() {
    if (activeTtsAudio) {
      try { activeTtsAudio.pause(); activeTtsAudio.src = ''; } catch {}
      activeTtsAudio = null;
    }
    try { window.speechSynthesis?.cancel(); } catch {}
    if (activeTtsBtn) {
      activeTtsBtn.classList.remove('is-speaking');
      activeTtsBtn = null;
    }
  }

  async function speakText(rawText, langHint, btnEl) {
    const clean = String(rawText || '').replace(/·\s*\([^)]+\)/g, '').trim();
    if (!clean || clean === '—' || clean.includes('...')) return;
    if (activeTtsBtn === btnEl && (activeTtsAudio || window.speechSynthesis?.speaking)) {
      stopTtsPlayback();
      return;
    }
    stopTtsPlayback();
    const lang = (!langHint || langHint === 'auto')
      ? (isArabicScript(clean) ? 'ar' : 'en')
      : langHint;
    if (btnEl) {
      activeTtsBtn = btnEl;
      btnEl.classList.add('is-speaking');
    }

    // Try high-quality main-process Google TTS first (works even when Windows lacks Arabic/French/etc. SAPI voices)
    if (typeof bridge.translateTts === 'function') {
      try {
        const res = await bridge.translateTts({ text: clean, lang });
        if (res?.ok && res.dataUrl && activeTtsBtn === btnEl) {
          const audio = new Audio(res.dataUrl);
          activeTtsAudio = audio;
          audio.onended = () => stopTtsPlayback();
          audio.onerror = () => stopTtsPlayback();
          await audio.play();
          return;
        }
      } catch {}
    }

    // Offline fallback: Web Speech API (window.speechSynthesis)
    if (typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance === 'function') {
      try {
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = lang === 'ar' ? 'ar-SA' : (lang === 'en' ? 'en-US' : lang);
        const voices = window.speechSynthesis.getVoices?.() || [];
        const v = voices.find((x) => x.lang && x.lang.toLowerCase().startsWith(lang.toLowerCase()));
        if (v) u.voice = v;
        u.onend = () => stopTtsPlayback();
        u.onerror = () => stopTtsPlayback();
        window.speechSynthesis.speak(u);
        return;
      } catch {}
    }
    stopTtsPlayback();
  }

  let trTimer = null;
  let trSeq = 0;
  let lastDetectedSrcLang = 'en';
  let lastTargetLang = 'ar';

  async function fetchOnlineTranslate(text, sl, tl) {
    if (typeof bridge.translateText === 'function') {
      const r = await bridge.translateText({ text, sl, tl });
      if (r && r.ok && r.translated) return r;
    }
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&dt=bd&q=${encodeURIComponent(text)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const translated = Array.isArray(data?.[0])
      ? data[0].map((seg) => seg?.[0] || '').join('').trim()
      : '';
    let pos = '';
    let terms = '';
    if (Array.isArray(data?.[1]) && data[1].length > 0) {
      const dictEntry = data[1][0];
      pos = dictEntry?.[0] || 'word';
      terms = Array.isArray(dictEntry?.[1]) ? dictEntry[1].slice(0, 5).join(', ') : '';
    }
    return { ok: !!translated, translated, pos, terms, detectedLang: data?.[2] || '' };
  }

  function translateSentenceOffline(text, tl) {
    const words = text.split(/\s+/);
    let hits = 0;
    const mapped = words.map((w) => {
      const h = lookupOfflineWord(w);
      if (!h) return w;
      hits++;
      if (tl === 'ar' && h.dir === 'en-ar') return h.ar.split('/')[0].trim();
      if (tl === 'en' && h.dir === 'ar-en') return h.word;
      return h.dir === 'en-ar' ? h.ar.split('/')[0].trim() : h.word;
    });
    return { text: mapped.join(' '), hits };
  }

  async function runTranslate(immediate = false) {
    if (!trInput || !trResult) return;
    syncAutoTargetLabel();
    const text = trInput.value.trim();
    if (!text) {
      trResult.textContent = isAr() ? 'اكتب كلمة أو جملة للترجمة الفورية...' : 'Type a word or sentence to translate...';
      if (trWordWeb) trWordWeb.hidden = true;
      if (trBadge) { trBadge.textContent = 'WordWeb'; trBadge.classList.remove('is-online'); }
      return;
    }

    const tl = resolveTargetLang(text);
    const sl = trSrc?.value || 'auto';
    lastTargetLang = tl;
    lastDetectedSrcLang = sl !== 'auto' ? sl : (isArabicScript(text) ? 'ar' : 'en');
    const isSentence = /\s/.test(text);
    const hit = !isSentence ? lookupOfflineWord(text) : null;
    const mySeq = ++trSeq;
    clearTimeout(trTimer);

    // RULE 1: Single Word -> Offline WordWeb FIRST (0ms instant), THEN Google Translate enrichment
    if (!isSentence) {
      if (hit && ((hit.dir === 'en-ar' && tl === 'ar') || (hit.dir === 'ar-en' && tl === 'en') || tl === 'ar' || tl === 'en')) {
        trResult.textContent = hit.dir === 'en-ar' ? hit.ar : `${hit.word} (${hit.ar})`;
        if (trBadge) { trBadge.textContent = 'Offline · WordWeb'; trBadge.classList.remove('is-online'); }
        if (trWordWeb) {
          trWordWeb.hidden = false;
          trWordWeb.innerHTML = `<span class="tr-pos-tag">${esc(hit.pos)}</span><span class="tr-ww-def" title="${esc(hit.def)} · Syn: ${esc(hit.syn)}">${esc(hit.def)} · <b>Syn:</b> ${esc(hit.syn)}</span>`;
        }
      } else {
        trResult.textContent = isAr() ? 'جارٍ الترجمة...' : 'Translating...';
      }

      trTimer = setTimeout(async () => {
        try {
          const res = await fetchOnlineTranslate(text, sl, tl);
          if (mySeq !== trSeq || !res?.ok) return;
          if (res.detectedLang) lastDetectedSrcLang = res.detectedLang;
          const translated = res.translated;
          if (translated) {
            trResult.textContent = hit && hit.dir === 'en-ar' && tl === 'ar' && !hit.ar.includes(translated)
              ? `${hit.ar} · (${translated})`
              : translated;
            if (trBadge) {
              trBadge.textContent = hit ? 'WordWeb → Google' : 'Google Translate';
              trBadge.classList.add('is-online');
            }
          }
          if (!hit && res.terms && trWordWeb) {
            trWordWeb.hidden = false;
            trWordWeb.innerHTML = `<span class="tr-pos-tag">${esc(res.pos || 'word')}</span><span class="tr-ww-def">${esc(res.terms)}</span>`;
          } else if (!hit && trWordWeb) {
            trWordWeb.hidden = true;
          }
        } catch {
          if (mySeq !== trSeq) return;
          if (!hit) {
            trResult.textContent = text;
            if (trBadge) { trBadge.textContent = 'Offline'; trBadge.classList.remove('is-online'); }
          }
        }
      }, immediate ? 8 : 160);
      return;
    }

    // RULE 2: Sentence / Phrase -> Google Translate FIRST, THEN Offline Dictionary Fallback
    trResult.textContent = isAr() ? 'جارٍ ترجمة الجملة (Google)...' : 'Translating sentence (Google)...';
    if (trWordWeb) trWordWeb.hidden = true;
    if (trBadge) { trBadge.textContent = 'Google Translate'; trBadge.classList.add('is-online'); }

    trTimer = setTimeout(async () => {
      try {
        const res = await fetchOnlineTranslate(text, sl, tl);
        if (mySeq !== trSeq) return;
        if (!res?.ok || !res.translated) throw new Error('online-failed');
        if (res.detectedLang) lastDetectedSrcLang = res.detectedLang;
        trResult.textContent = res.translated;
        if (trBadge) {
          trBadge.textContent = 'Google Translate';
          trBadge.classList.add('is-online');
        }
      } catch {
        // Offline Fallback for sentences
        if (mySeq !== trSeq) return;
        const off = translateSentenceOffline(text, tl);
        trResult.textContent = off.text;
        if (trBadge) {
          trBadge.textContent = 'Google → Offline Dict';
          trBadge.classList.remove('is-online');
        }
      }
    }, immediate ? 8 : 160);
  }

  function setTranslatorOpen(open) {
    if (!trPanel) return;
    trPanel.hidden = !open;
    $('#v-apps')?.classList.toggle('tr-open', !!open);
    if (!open) stopTtsPlayback();
  }

  function openTranslatorPanel(initialText = '') {
    if (!trPanel) return;
    setTranslatorOpen(true);
    if (initialText && trInput) trInput.value = initialText;
    runTranslate(true);
    bridge.focusInput?.(true);
    setTimeout(() => {
      trInput?.focus({ preventScroll: true });
      if (initialText) trInput?.select?.();
    }, 40);
  }

  $('#tool-btn-translate')?.addEventListener('click', () => {
    if (!trPanel) return;
    const nextOpen = trPanel.hidden;
    setTranslatorOpen(nextOpen);
    if (nextOpen) {
      runTranslate(true);
      bridge.focusInput?.(true);
      setTimeout(() => trInput?.focus({ preventScroll: true }), 40);
    }
  });
  trClose?.addEventListener('click', () => {
    setTranslatorOpen(false);
  });
  trSpeakSrc?.addEventListener('click', () => {
    const srcText = trInput?.value?.trim() || '';
    speakText(srcText, lastDetectedSrcLang, trSpeakSrc);
  });
  trSpeakOut?.addEventListener('click', () => {
    const outText = trResult?.textContent?.trim() || '';
    speakText(outText, lastTargetLang, trSpeakOut);
  });
  trInput?.addEventListener('pointerdown', () => {
    cancelSpotlightAutoDismiss();
    bridge.focusInput?.(true);
    setTimeout(() => trInput.focus({ preventScroll: true }), 30);
  });
  trInput?.addEventListener('input', () => runTranslate(false));
  trSrc?.addEventListener('change', () => runTranslate(true));
  trTgt?.addEventListener('change', () => runTranslate(true));
  trSwap?.addEventListener('click', () => {
    if (!trSrc || !trTgt) return;
    const curText = trInput?.value?.trim() || '';
    let s = trSrc.value;
    let t = trTgt.value;
    if (s === 'auto') s = isArabicScript(curText) ? 'ar' : 'en';
    if (t === 'auto') t = resolveTargetLang(curText);
    trSrc.value = t;
    trTgt.value = s;
    const prevOut = trResult?.textContent?.trim();
    if (prevOut && prevOut !== '—' && !prevOut.includes('...') && trInput) {
      trInput.value = prevOut.split(' · ')[0].trim();
    }
    runTranslate(true);
  });
  trCopy?.addEventListener('click', () => {
    const out = trResult?.textContent?.trim() || '';
    if (!out || out === '—') return;
    bridge.copyText?.(out);
    window.audioHaptics?.playWoodTap?.();
    if (typeof showToast === 'function') {
      showToast('copied', isAr() ? 'تم نسخ الترجمة' : 'Translation Copied', out, 0, 2200);
    }
  });
  window.openIslandTranslator = openTranslatorPanel;
})();
