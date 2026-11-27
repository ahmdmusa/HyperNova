// The Companion: notices when you come back, greets the day, minds your breaks,
// provides smart moments, and synchronizes with Nova Robot's emotional states.
(() => {
  const AWAY_S = 5 * 60; // 5 min without input = away
  const LONG_AWAY_MS = 25 * 60e3;
  const WORK_MS = 50 * 60e3; // 50 min work = break prompt
  const BRIEF_KEY = 'nova-brief-day';

  const isAr = () => (window.state?.features?.appLang || 'ar') === 'ar';

  const CARE_AR = [
    ['تمرين راحة العين 20-20-20', 'انظر إلى شيء يبعد 20 قدماً لمدة 20 ثانية لإراحة بصرك وإنعاش تركيزك.'],
    ['قم وتحرك دقيقتين', '50 دقيقة عمل متواصل. المشي الخفيف يجدد الدورة الدموية وينشط الذهن.'],
    ['تمرين التنفس المربع (4-4-4)', 'شهيق 4 ثوانٍ · حبس 4 ثوانٍ · زفير 4 ثوانٍ · راحة 4 ثوانٍ.'],
    ['شرب كوب من الماء', 'ترطيب الجسم يعيد صفاء الذهن ويمنحك طاقة متجددة لإتمام مهامك.'],
  ];

  const CARE_EN = [
    ['20-20-20 Eye Rest Rule', 'Look at something 20 feet away for 20 seconds to refresh your vision.'],
    ['Stand up & stretch', '50 minutes at the screen. A two-minute stroll re-energizes your brain.'],
    ['Box Breathing (4-4-4)', 'Inhale 4s · Hold 4s · Exhale 4s · Rest 4s. Repeat 3 times.'],
    ['Hydrate with water', 'Drinking water restores mental clarity and keeps your energy high.'],
  ];

  let awayFrom = 0;
  let activeSince = Date.now();
  let careIdx = 0;
  let pending = null;
  let preAdhanFired = new Set();

  const today = () => new Date().toDateString();
  const briefDone = () => { try { return localStorage.getItem(BRIEF_KEY) === today(); } catch { return false; } };
  const markBrief = () => { try { localStorage.setItem(BRIEF_KEY, today()); } catch {} };

  const mins = (ms) => {
    const m = Math.round(ms / 60000);
    const ar = isAr();
    if (ar) return m < 60 ? `${m} دقيقة` : `${Math.floor(m / 60)} س ${m % 60 ? `و ${m % 60} د` : ''}`;
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  };

  const line = (icon, html) => `<span class="ln">${icon} ${html}</span>`;
  const bdiAr = (t) => `<bdi lang="ar">${t}</bdi>`;

  const ICO = {
    cal: '<svg class="ln-ico" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    wx: '<svg class="ln-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2"/></svg>',
    moon: '<svg class="ln-ico" viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
    target: '<svg class="ln-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/></svg>',
    quiet: '<svg class="ln-ico" viewBox="0 0 24 24"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>',
    play: '<svg class="ln-ico" viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/></svg>',
    wind: '<svg class="ln-ico" viewBox="0 0 24 24"><path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2"/><path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/></svg>',
  };

  function greeting() {
    const h = new Date().getHours();
    const ar = isAr();
    if (ar) return h < 12 ? 'صباح الخير' : h < 17 ? 'طاب يومك' : 'مساء النور';
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  async function brief() {
    markBrief();
    const ar = isAr();
    const lines = [];
    const now = new Date();
    const locale = ar ? 'ar-EG' : 'en-US';
    const date = now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
    const hijri = ($('#pr-hijri') || $('#x-hijri'))?.textContent || '';

    lines.push(line(ICO.cal, `<b>${esc(date)}</b>${hijri ? ` · ${bdiAr(esc(hijri))}` : ''}`));

    try {
      const w = (await bridge.system.snapshot())?.weather;
      if (w) {
        const city = w.city || (ar ? 'مدينتك' : 'your city');
        lines.push(line(ICO.wx, ar ? `<b>${w.temp}°</b> في ${esc(city)} · أعلى ${w.hi}° أدنى ${w.lo}°` : `<b>${w.temp}°</b> in ${esc(city)} · H ${w.hi}° L ${w.lo}°`));
      }
    } catch {}

    const pr = window.nextPrayerText?.();
    if (pr && feat('tabPrayer')) {
      const [name, ...time] = pr.split(' ');
      lines.push(line(ICO.moon, ar ? `الصلاة القادمة: <b>${bdiAr(esc(name))}</b> ${esc(time.join(' '))}` : `Next prayer: <b>${bdiAr(esc(name))}</b> ${esc(time.join(' '))}`));
    }

    const meets = window.meetingsToday?.() || [];
    if (meets.length) {
      const first = meets[0];
      const t = new Date(first.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      lines.push(line(ICO.cal, ar ? `${meets.length} مواعيد اليوم · أولها: <b>${esc(first.title)}</b> ${t}` : `${meets.length} meeting(s) today · first: <b>${esc(first.title)}</b> ${t}`));
    }

    const tasks = typeof window.getFocusTasks === 'function' ? window.getFocusTasks() : [];
    if (tasks.length) {
      const topTask = tasks[0];
      lines.push(line(ICO.target, ar ? `أهم مهام اليوم: <b>${esc(topTask.title)}</b> (${tasks.length} متبقية)` : `Top focus task: <b>${esc(topTask.title)}</b> (${tasks.length} left)`));
    }

    const quranAction = `<div style="margin-top:6px;"><button id="btn-brief-quran" type="button" class="brief-action-btn" style="cursor:pointer; padding:4px 11px; border-radius:12px; background:rgba(56,189,248,0.18); border:1px solid rgba(56,189,248,0.4); color:#38bdf8; font-weight:700; font-size:11px; display:inline-flex; align-items:center; gap:5px;">${ICO.play}<span>${ar ? 'تشغيل ورد الصباح' : 'Play Morning Dhikr'}</span></button></div>`;

    window.audioHaptics?.playWoodTap();
    queue({
      kind: 'brief',
      badge: greeting(),
      html: `<span class="big">${ar ? `${greeting()} يا بطل` : greeting()}</span>${lines.join('')}${quranAction}`,
      ref: '',
      ms: 15000,
      onShow: () => {
        document.getElementById('btn-brief-quran')?.addEventListener('click', (e) => {
          e.stopPropagation();
          window.audioHaptics?.playCrystalChime?.(0.2);
          window.quranRadio?.playRecitation?.();
        });
      },
    });
  }

  function welcome(awayMs) {
    const ar = isAr();
    const since = Date.now() - awayMs;
    const news = happenings.filter((h) => h.at >= since);
    if (!news.length && awayMs < LONG_AWAY_MS) return;

    const lines = news.slice(-4).map((h) => line(h.icon, esc(h.text)));
    if (news.length > 4) lines.push(line('…', ar ? `و ${news.length - 4} أحداث أخرى` : `and ${news.length - 4} more`));
    if (!lines.length) lines.push(line(ICO.quiet, ar ? 'كل شيء هادئ ومنظم أثناء غيابك.' : 'You missed nothing. All quiet.'));

    window.setNovaMood?.('welcome', 5000);
    window.audioHaptics?.playCrystalChime(0.16);

    const title = ar ? 'مرحباً بعودتك' : 'Welcome back';
    const sub = ar ? `كنت بعيداً لمدة ${mins(awayMs)}` : `Away for ${mins(awayMs)}`;

    queue({
      kind: 'welcome',
      badge: ar ? 'عودة حميدة' : 'Welcome back',
      html: `<span class="big">${title}</span><span class="ln">${sub}</span>${lines.join('')}`,
      ref: '',
      ms: 12000
    });
  }

  function care() {
    const ar = isAr();
    const list = ar ? CARE_AR : CARE_EN;
    const [title, text] = list[careIdx++ % list.length];

    const isBreathing = title.includes('4-4-4') || title.includes('Breathing');
    window.setNovaMood?.(isBreathing ? 'breathing' : 'care', 15000);
    window.audioHaptics?.playWaterDrop(0.26);

    const rhythmHtml = isBreathing
      ? `<div class="bb-rhythm" style="margin-top:5px; font-size:10.5px; color:#38bdf8; font-weight:600; display:flex; align-items:center; gap:5px;">${ICO.wind}<span>${ar ? 'شهيق (4 ث) · حبس (4 ث) · زفير (4 ث) · راحة (4 ث)' : 'Inhale (4s) · Hold (4s) · Exhale (4s) · Rest (4s)'}</span></div>`
      : '';

    queue({
      kind: 'care',
      badge: ar ? 'استراحة صحية' : 'Mindful Break',
      html: `<span class="big">${title}</span><span class="ln">${text}</span>${rhythmHtml}`,
      ref: '',
      ms: 15000
    });
  }

  // Pre-Adhan mindful notification (10 minutes before next prayer)
  function checkPreAdhan() {
    if (!feat('prayerAlerts') || !feat('tabPrayer') || feat('novaPrayer') === false) return;
    const pr = window.nextPrayerObj?.();
    if (!pr || !pr.target) return;
    const diffMs = pr.target - Date.now();
    const diffMin = Math.round(diffMs / 60000);

    const todayDate = today();
    const key = `${todayDate}-${pr.name}-10m`;

    if (diffMin <= 10 && diffMin >= 9 && !preAdhanFired.has(key)) {
      preAdhanFired.add(key);
      const ar = isAr();
      const msg = ar
        ? `اقترب أذان ${pr.name} (متبقي ١٠ دقائق) — استعد وأرح عينيك.`
        : `Approaching ${pr.name} prayer in 10 minutes — prepare and rest your eyes.`;
      
      window.setNovaState?.('pre_prayer', 10000);
      window.audioHaptics?.playWoodTap();
      if (typeof showToast === 'function') {
        showToast('prayer', ar ? 'اقتربت الصلاة' : 'Prayer Approaching', msg, 0, 7000);
      }
    }
  }
  setInterval(checkPreAdhan, 30000);

  let flushTimer = null;
  function scheduleFlush(delay = 1000) {
    clearTimeout(flushTimer);
    if (!pending) return;
    flushTimer = setTimeout(flush, delay);
  }
  function queue(card) { pending = card; flush(); }
  function flush() {
    clearTimeout(flushTimer);
    if (!pending) return;
    const now = Date.now();
    if (!state.visible || lastMode === 'expanded' || cardShowing() || window.sceneShowing?.() || (state.toast && now < state.toastUntil)) {
      scheduleFlush(1000);
      return;
    }
    const c = pending;
    pending = null;
    showCard(c);
    if (typeof c.onShow === 'function') c.onShow();
  }
  window.addEventListener('island:mode', () => {
    if (pending && lastMode !== 'expanded') flush();
  });

  bridge.onMedia((m) => {
    if (typeof m.idle !== 'number') return;
    const now = Date.now();
    if (m.idle >= AWAY_S) {
      if (!awayFrom) awayFrom = now - m.idle * 1000;
      return;
    }
    if (awayFrom && m.idle < 5) {
      const awayMs = now - awayFrom;
      awayFrom = 0;
      activeSince = now;
      if (feat('morningBrief') && !briefDone() && new Date().getHours() >= 4) brief();
      else if (feat('welcomeBack')) welcome(awayMs);
      return;
    }
    if (feat('wellbeing') && now - activeSince >= WORK_MS && state.visible && !focusing()) {
      activeSince = now;
      care();
    }
  });

  setTimeout(() => {
    if (feat('morningBrief') && !briefDone() && new Date().getHours() >= 4) brief();
  }, 9000);
})();
