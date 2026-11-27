// ==========================================================================
// NeuroFocus Engine for Nova Island
// Executive Focus & Single-Step Execution Companion
// ==========================================================================
(() => {
  const bridge = window.nova;
  const STORAGE_KEY = 'neurofocus_state';
  const SETTINGS_KEY = 'neurofocus_settings';
  const IDEAS_STORAGE_KEY = 'hypernova_ideas';
  const PLAY_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" stroke="none"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
  const PAUSE_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
  const CLOCK_SVG = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>';
  const COFFEE_SVG = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/></svg>';

  // Fallback heuristic database for Egyptian Arabic task decomposition
  const HEURISTIC_TEMPLATES = [
    {
      keywords: ['مذاكر', 'محاضر', 'درس', 'امتحان', 'كتاب', 'اقرأ', 'شابتر'],
      steps: [
        {
          title: 'افتح المحاضرة أو الكتاب على الصفحة الأولى فقط واقرأ الفهرس دقيقتين',
          duration: 5,
          subSteps: ['افتح الملف وضع المؤشر على أول سطر', 'اقرأ العناوين الرئيسية فقط']
        },
        {
          title: 'حدد أول نقطتين أو عنوانين رئيسيين بالقلم أو الهايلايتر',
          duration: 10,
          subSteps: ['علم على النقطة الأولى', 'علم على النقطة الثانية']
        },
        {
          title: 'لخص النقطة الأولى في سطرين بفهمك بدون أي تعقيد',
          duration: 15,
          subSteps: ['اكتب جملة تلخيص واحدة', 'اقرأها للتأكد من المعنى']
        },
        {
          title: 'حل مسألة أو سؤالاً واحداً للتأكد من استيعاب الجزء الأول',
          duration: 10,
          subSteps: ['اختر سؤالاً بسيطاً', 'اكتب حله فوراً']
        }
      ]
    },
    {
      keywords: ['كود', 'برمج', 'مشروع', 'bug', 'feature', 'fix', 'تطبيق', 'كتابة كود', 'electron', 'python', 'react', 'js'],
      steps: [
        {
          title: 'افتح محرر الأكواد والملف المطلوب وتأكد من عمل بيئة التشغيل',
          duration: 3,
          subSteps: ['افتح محرر الأكواد', 'تأكد أن المشروع يعمل بدون خطأ']
        },
        {
          title: 'حدد السطر والدالة المحددة المراد تعديلها فقط وضع تعليق توضيحي',
          duration: 7,
          subSteps: ['ضع تعليق TODO توضيحي', 'حدد المدخلات والمخرجات المطلوبة']
        },
        {
          title: 'اكتب الكود الأساسي البسيط المباشر بدون تعقيد',
          duration: 15,
          subSteps: ['اكتب المنطق المباشر في دالة', 'اطبع النتيجة للتأكد']
        },
        {
          title: 'شغل الاختبار أو البرنامج وتأكد من عدم وجود أخطاء',
          duration: 5,
          subSteps: ['شغل الاختبار', 'تأكد من اختفاء الخطأ']
        }
      ]
    },
    {
      keywords: ['تقرير', 'كتابة', 'ايميل', 'بحث', 'مقال', 'عرض', 'بوربوينت', 'doc', 'word'],
      steps: [
        {
          title: 'افتح مستنداً جديداً فارغاً واكتب العنوان الرئيسي فقط',
          duration: 2,
          subSteps: ['افتح مستند Word أو Docs جديد', 'اكتب العنوان في المنتصف']
        },
        {
          title: 'اكتب 3 عناوين فرعية أساسية بدون الدخول في أي تفاصيل',
          duration: 8,
          subSteps: ['العنوان الأول: المقدمة', 'العنوان الثاني: صلب الموضوع', 'العنوان الثالث: الخلاصة']
        },
        {
          title: 'اكتب أول فقرة تحت العنوان الأول بحرية وبدون تدقيق',
          duration: 15,
          subSteps: ['اكتب 3 أسطر متواصلة', 'لا تقلق بشأن الصياغة حالياً']
        },
        {
          title: 'راجع المسودة سريعاً واحفظ المستند كنسخة مبدئية',
          duration: 5,
          subSteps: ['قراءة سريعة في دقيقتين', 'حفظ الملف باسم واضح']
        }
      ]
    },
    {
      keywords: ['تنظيف', 'ترتيب', 'غرفة', 'مكتب', 'سرير', 'ملابس', 'حاجة', 'شقة'],
      steps: [
        {
          title: 'ارمي أي مناديل أو أوراق أو قمامة ظاهرة فوراً في السلة',
          duration: 2,
          subSteps: ['امسك كيس القمامة', 'اجمع كل ما هو مهمل فوراً']
        },
        {
          title: 'انقل الأكواب أو الأطباق إلى المطبخ مباشرة',
          duration: 5,
          subSteps: ['اجمع الأكواب والأطباق', 'ضعها في حوض المطبخ']
        },
        {
          title: 'رتب سطح المكتب وضع الأغراض الأساسية في أماكنها',
          duration: 10,
          subSteps: ['رتب الأسلاك والأقلام', 'امسح السطح سريعاً']
        }
      ]
    }
  ];

  const UNSTICK_ICEBREAKERS = [
    'فقط افتح المستند أو الملف واكتب سطر العنوان دون أي التزام بالإكمال',
    'اقرأ أول سطرين فقط دون أن تحاول حفظ أو تلخيص أي شيء',
    'قوم اشرب بق مايه وافتح الشباك وخلي البرنامج المطلوب قدامك بس',
    'اكتب كلمة واحدة تصف الخطوة الحالية على ورقة بجانبك',
    'اضبط مؤقتاً لدقيقتين وابدأ بأسهل حركة فيزيائية ممكنة'
  ];

  // Distraction keywords for Deep Focus
  const DISTRACTION_PATTERNS = [
    'youtube', 'facebook', 'twitter', 'x.com', 'instagram', 'tiktok',
    'reddit', 'netflix', 'twitch', 'steam', 'discord'
  ];

  // Default state
  let focusState = {
    task: null, // { id, title, deadline, steps, activeStepIndex, createdAt }
    active: false,
    deepFocus: false,
    pomodoro: {
      running: false,
      mode: 'work', // 'work' | 'break'
      secondsLeft: 25 * 60,
      workDuration: 25 * 60,
      breakDuration: 5 * 60
    },
    unstick: {
      active: false,
      secondsLeft: 120
    },
    history: []
  };

  let focusSettings = {
    pomodoroWork: 25,
    pomodoroBreak: 5,
    deepFocusBlockDistractions: true
  };

  let pomoTimerInterval = null;
  let unstickTimerInterval = null;

  const BACKUP_KEY = STORAGE_KEY + '_bak';
  function loadState() {
    try {
      let s = localStorage.getItem(STORAGE_KEY);
      if (!s) s = localStorage.getItem(BACKUP_KEY);
      if (s) {
        const parsed = JSON.parse(s);
        focusState = { ...focusState, ...parsed };
        // Reset volatile runtime timers
        focusState.unstick = { active: false, secondsLeft: 120 };
        if (focusState.pomodoro) {
          focusState.pomodoro.running = false;
          if (!focusState.pomodoro.secondsLeft) focusState.pomodoro.secondsLeft = 25 * 60;
        }
      }
      const cfg = localStorage.getItem(SETTINGS_KEY);
      if (cfg) {
        const parsedCfg = JSON.parse(cfg);
        delete parsedCfg.geminiApiKey; // purge legacy key
        focusSettings = { ...focusSettings, ...parsedCfg };
      }
    } catch (e) {
      console.warn('[Focus] Failed to load local storage, attempting backup:', e);
      try {
        const bak = localStorage.getItem(BACKUP_KEY);
        if (bak) focusState = { ...focusState, ...JSON.parse(bak) };
      } catch {}
    }
  }

  function saveState() {
    try {
      const prev = localStorage.getItem(STORAGE_KEY);
      if (prev) localStorage.setItem(BACKUP_KEY, prev);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(focusState));
      // Never store API keys in localStorage
      const safeCfg = { ...focusSettings };
      delete safeCfg.geminiApiKey;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(safeCfg));
    } catch (e) {
      console.warn('[Focus] Failed to save state:', e);
    }
  }

  function normalizeStepCategory(rawCat) {
    const c = String(rawCat || '').trim().toLowerCase();
    if (!c) return 'work';
    if (c.includes('project') || c.includes('مشاريع') || c.includes('مشروع')) return 'project';
    if (c.includes('urgent') || c.includes('عاجل')) return 'urgent';
    if (c.includes('personal') || c.includes('شخصي')) return 'personal';
    return 'work';
  }

  // Deconstruction engine: Gemini AI with robust offline heuristics fallback
  async function deconstructTask(title, deadline = 'اليوم') {
    title = (title || '').trim();
    if (!title) return null;

    // 1. Try secure BYOK AI Bridge via Electron Main process
    if (bridge?.ai?.breakdown) {
      try {
        window.setNovaState?.('thinking');
        const res = await bridge.ai.breakdown(title);
        window.setNovaState?.(typeof window.getNovaDefaultState === 'function' ? window.getNovaDefaultState() : 'warrior');
        if (res && res.ok && Array.isArray(res.data) && res.data.length > 0) {
          return {
            id: 'task_' + Date.now(),
            title,
            deadline,
            steps: res.data.map((st, i) => ({
              id: st.id || (i + 1),
              title: st.title,
              category: normalizeStepCategory(st.category),
              duration: st.duration || 10,
              completed: false,
              subSteps: Array.isArray(st.subSteps) ? st.subSteps.map((sub, si) => ({
                id: si + 1,
                text: typeof sub === 'string' ? sub : (sub?.text || ''),
                done: !!(sub && sub.done),
              })).filter((sub) => sub.text) : []
            })),
            activeStepIndex: 0,
            createdAt: Date.now()
          };
        } else if (res && !res.ok) {
          console.warn('[Focus] AI breakdown returned error, degrading gracefully:', res.error?.message);
          if (res.error?.code !== 'NO_KEY' && typeof showToast === 'function') {
            showToast('ai-err', 'Gemini AI', res.error?.message || 'تعذر تفكيك المهمة عبر Gemini', 0, 4500);
          }
        }
      } catch (aiErr) {
        console.warn('[Focus] AI bridge breakdown error, falling back to heuristics:', aiErr);
      }
    }

    // 2. Offline Heuristics Engine
    const lower = title.toLowerCase();
    let matchedSteps = null;
    for (const tpl of HEURISTIC_TEMPLATES) {
      if (tpl.keywords.some((k) => lower.includes(k))) {
        matchedSteps = tpl.steps;
        break;
      }
    }

    if (!matchedSteps) {
      matchedSteps = [
        {
          title: `افتح الأدوات أو الملفات الخاصة بمهمة "${title}" وضعها أمامك`,
          duration: 3,
          subSteps: ['افتح النافذة أو الملف المطلوب', 'ضع المؤشر جاهزاً للبدء']
        },
        {
          title: 'ابدأ بأول جزء بسيط ومباشر لمدة 10 دقائق بدون أي تشتيت',
          duration: 10,
          subSteps: ['اعمل على الجزئية الأولى فقط', 'تجاهل أي تفكير في الخطوات التالية']
        },
        {
          title: 'راجع ما تم إنجازه وسجل النتيجة لإنهاء المهمة',
          duration: 7,
          subSteps: ['تأكد من حفظ العمل', 'دون النتيجة لتوثيق الإنجاز']
        }
      ];
    }

    return {
      id: 'task_' + Date.now(),
      title,
      deadline,
      steps: matchedSteps.map((s, idx) => ({
        id: idx + 1,
        title: s.title,
        duration: s.duration || 10,
        completed: false,
        subSteps: (s.subSteps || ['ابدأ بالتحضير', 'نفذ المطلوب']).map((sub, sIdx) => ({
          id: sIdx + 1,
          text: sub,
          done: false
        }))
      })),
      activeStepIndex: 0,
      createdAt: Date.now()
    };
  }

  // Audio chimes (always honor features.focusSound)
  function isFocusSoundEnabled() {
    return window.state?.features?.focusSound !== false;
  }

  function playSuccessChime() {
    if (!isFocusSoundEnabled()) return;
    try {
      if (typeof playTones === 'function') {
        playTones([[0, 523.25], [0.15, 659.25], [0.3, 783.99], [0.45, 1046.50]], { peak: 0.3, decay: 0.4 });
      }
    } catch {}
  }

  function playUnstickChime() {
    if (!isFocusSoundEnabled()) return;
    try {
      if (typeof playTones === 'function') {
        playTones([[0, 440], [0.18, 554.37]], { peak: 0.25, decay: 0.35 });
      }
    } catch {}
  }

  function playSubstepTick() {
    if (!isFocusSoundEnabled()) return;
    try {
      if (typeof playTones === 'function') {
        playTones([[0, 880]], { peak: 0.15, decay: 0.08 });
      }
    } catch {}
  }

  // UI elements
  let inputBar = null;
  let activeCard = null;
  let omniboxInput = null;
  let heroText = null;
  let progressText = null;
  let deadlineText = null;
  let pomoBadge = null;
  let pomoTime = null;
  let btnPomoToggle = null;
  let substepsContainer = null;
  let btnUnstick = null;
  let unstickText = null;
  let btnCancel = null;
  let btnDone = null;

  function initUI() {
    inputBar = $('#nf-input-bar');
    activeCard = $('#nf-active-card');
    omniboxInput = $('#nf-task-input');
    heroText = $('#nf-step-hero');
    progressText = $('#nf-step-progress');
    deadlineText = $('#nf-step-deadline');
    pomoBadge = $('#nf-pomo-badge');
    pomoTime = $('#nf-pomo-time');
    btnPomoToggle = $('#nf-btn-pomo-toggle');
    substepsContainer = $('#nf-substeps-container');
    btnUnstick = $('#nf-btn-unstick');
    unstickText = $('#nf-unstick-text');
    btnCancel = $('#nf-btn-cancel');
    btnDone = $('#nf-btn-done');

    // Input events
    if (omniboxInput) {
      omniboxInput.addEventListener('focus', () => {
        bridge.focusInput(true);
      });
      omniboxInput.addEventListener('blur', () => {
        bridge.focusInput(false);
      });
      omniboxInput.addEventListener('keydown', async (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = omniboxInput.value.trim();
          if (!val) return;
          omniboxInput.value = '';
          const task = await deconstructTask(val);
          if (task) {
            focusState.task = task;
            focusState.active = true;
            const firstStep = task.steps?.[0];
            if (firstStep) {
              startFocusSession(firstStep, { isTwoMin: false, keepClosed: true });
            } else {
              startPomodoro();
            }
            saveState();
            updateUI();
            if (typeof render === 'function') render();
            if (typeof celebrate === 'function') celebrate(['#30d158', '#8ab4ff', '#ffd479']);
          }
        } else if (e.key === 'Escape') {
          omniboxInput.blur();
          hideFocusMode();
        }
      });
    }

    // Done button event
    if (btnDone) {
      btnDone.addEventListener('click', (e) => {
        e.stopPropagation();
        completeCurrentStep();
      });
    }

    // Unstick button event
    if (btnUnstick) {
      btnUnstick.addEventListener('click', (e) => {
        e.stopPropagation();
        unstickCurrentStep();
      });
    }

    // Cancel button event
    if (btnCancel) {
      btnCancel.addEventListener('click', (e) => {
        e.stopPropagation();
        cancelCurrentTask();
      });
    }

    // Pomodoro toggle event
    if (btnPomoToggle) {
      btnPomoToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        togglePomodoro();
      });
    }

    // Footer Esc click
    $$('.nf-shortcut-hint').forEach((el) => {
      el.style.cursor = 'pointer';
      el.title = 'اضغط هنا للإخفاء أو مفتاح Esc';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        hideFocusMode();
      });
    });

    if (bridge?.onDistractionDetected) {
      bridge.onDistractionDetected((appTitle) => {
        triggerDistractionAlert(appTitle);
      });
    }

    // Distraction Blocker via Media events
    if (bridge?.onMedia) {
      bridge.onMedia((data) => {
        if (!focusState.deepFocus) return;
        const text = `${data?.title || ''} ${data?.app || ''}`.toLowerCase();
        for (const pattern of DISTRACTION_PATTERNS) {
          if (text.includes(pattern)) {
            triggerDistractionAlert(data.title || pattern);
            break;
          }
        }
      });
    }

    // Focus dashboard & Deep Focus controls are wired in initUI below once elements initialize.

    if (omniboxInput) {
      omniboxInput.addEventListener('pointerdown', () => {
        bridge?.focusInput?.(true);
        setTimeout(() => omniboxInput.focus(), 25);
      });
    }

// API Key configuration moved to Settings > Focus (BYOK Architecture)


    // ==========================================
    // NEUROFOCUS ROADMAP SUITE IMPLEMENTATION
    // ==========================================

    // 1. Audio Soundscape Synthesizer (Web Audio API - stereo 10s crossfaded organic naturescapes)
    let audioCtx = null;
    let currentNoiseNode = null;
    let birdInterval = null;
    let activeAudioNodes = [];

    function stopFocusAudio() {
      if (birdInterval) {
        clearInterval(birdInterval);
        birdInterval = null;
      }
      if (currentNoiseNode) {
        try { currentNoiseNode.stop(); } catch {}
        try { currentNoiseNode.disconnect(); } catch {}
        currentNoiseNode = null;
      }
      while (activeAudioNodes.length) {
        const node = activeAudioNodes.pop();
        try { if (typeof node.stop === 'function') node.stop(); } catch {}
        try { node.disconnect(); } catch {}
      }
    }

    function applySeamlessLoopFade(data, fadeSamples) {
      const len = data.length - fadeSamples;
      if (len <= fadeSamples || fadeSamples <= 0) return data.subarray(0, Math.max(1, len));
      for (let i = 0; i < fadeSamples; i++) {
        const a = i / fadeSamples;
        data[i] = data[i] * a + data[len + i] * (1 - a);
      }
      return data.subarray(0, len);
    }

    function makePinkGenerator() {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      return () => {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const p = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
        return p;
      };
    }

    function playFocusAudio(type) {
      stopFocusAudio();
      if (!type || type === 'none') return;

      try {
        if (!audioCtx || audioCtx.state === 'closed') {
          audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (audioCtx.state === 'suspended') {
          audioCtx.resume();
        }

        const sr = audioCtx.sampleRate;
        const seconds = 10;
        const bufferSize = sr * seconds;
        const fadeSamples = Math.min(Math.floor(sr * 0.28), Math.floor(bufferSize / 6));
        const rawL = new Float32Array(bufferSize + fadeSamples);
        const rawR = new Float32Array(bufferSize + fadeSamples);

        const pinkL = makePinkGenerator();
        const pinkR = makePinkGenerator();

        if (type === 'brown') {
          let lastL = 0, lastR = 0;
          for (let i = 0; i < rawL.length; i++) {
            lastL = lastL * 0.995 + (Math.random() * 2 - 1) * 0.032;
            lastR = lastR * 0.995 + (Math.random() * 2 - 1) * 0.032;
            rawL[i] = Math.max(-0.9, Math.min(0.9, lastL * 1.45));
            rawR[i] = Math.max(-0.9, Math.min(0.9, lastR * 1.45));
          }
        } else if (type === 'rain') {
          let brL = 0, brR = 0;
          for (let i = 0; i < rawL.length; i++) {
            const wL = Math.random() * 2 - 1;
            const wR = Math.random() * 2 - 1;
            brL = brL * 0.992 + wL * 0.04;
            brR = brR * 0.992 + wR * 0.04;
            rawL[i] = pinkL() * 0.52 + brL * 0.35;
            rawR[i] = pinkR() * 0.52 + brR * 0.35;
          }
          // Add subtle natural stereo raindrop foliage taps across the 10s bed
          const dropCount = 150;
          for (let d = 0; d < dropCount; d++) {
            const start = Math.floor(Math.random() * rawL.length);
            const freq = 750 + Math.random() * 1150;
            const decaySec = 0.014 + Math.random() * 0.024;
            const dropLen = Math.floor(sr * decaySec * 3.5);
            const amp = 0.022 + Math.random() * 0.045;
            const pan = Math.random();
            const gL = amp * (1 - pan * 0.65);
            const gR = amp * (0.35 + pan * 0.65);
            for (let k = 0; k < dropLen; k++) {
              const idx = (start + k) % rawL.length;
              const env = Math.exp(-k / (sr * decaySec));
              const sample = Math.sin((2 * Math.PI * freq * k) / sr) * env * (0.7 + 0.3 * Math.cos(k * 0.03));
              rawL[idx] += sample * gL;
              rawR[idx] += sample * gR;
            }
          }
        } else if (type === 'nature' || type === 'fajr') {
          // Stereo forest brook + organically breathing canopy leaf breeze
          let streamL = 0, streamR = 0;
          let midL = 0, midR = 0;
          const totalLen = rawL.length;
          for (let i = 0; i < totalLen; i++) {
            const tNorm = i / totalLen;
            const breezeEnv = 0.62 + 0.24 * Math.sin(2 * Math.PI * tNorm * 1) + 0.14 * Math.sin(2 * Math.PI * tNorm * 2 + 1.1);
            const pL = pinkL();
            const pR = pinkR();
            streamL = streamL * 0.97 + pL * 0.12;
            streamR = streamR * 0.97 + pR * 0.12;
            midL = midL * 0.65 + (pL - streamL) * 0.35;
            midR = midR * 0.65 + (pR - streamR) * 0.35;
            const waterBed = type === 'fajr' ? 0.55 : 0.72;
            rawL[i] = streamL * waterBed + midL * breezeEnv * 0.42;
            rawR[i] = streamR * waterBed + midR * breezeEnv * 0.42;
          }
        } else if (type === 'night') {
          let brL = 0, brR = 0;
          for (let i = 0; i < rawL.length; i++) {
            brL = brL * 0.996 + (Math.random() * 2 - 1) * 0.024;
            brR = brR * 0.996 + (Math.random() * 2 - 1) * 0.024;
            rawL[i] = brL * 0.9 + pinkL() * 0.18;
            rawR[i] = brR * 0.9 + pinkR() * 0.18;
          }
        } else if (type === 'library') {
          let rL = 0, rR = 0;
          for (let i = 0; i < rawL.length; i++) {
            rL = rL * 0.985 + pinkL() * 0.08;
            rR = rR * 0.985 + pinkR() * 0.08;
            rawL[i] = rL * 0.65;
            rawR[i] = rR * 0.65;
          }
        }

        const loopedL = applySeamlessLoopFade(rawL, fadeSamples);
        const loopedR = applySeamlessLoopFade(rawR, fadeSamples);
        const buffer = audioCtx.createBuffer(2, loopedL.length, sr);
        buffer.getChannelData(0).set(loopedL);
        buffer.getChannelData(1).set(loopedR);

        const noiseSource = audioCtx.createBufferSource();
        noiseSource.buffer = buffer;
        noiseSource.loop = true;

        const hipass = audioCtx.createBiquadFilter();
        hipass.type = 'highpass';
        hipass.frequency.value = type === 'brown' ? 36 : type === 'night' ? 45 : 70;

        const filter = audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 0.5;
        filter.frequency.value =
          type === 'brown' ? 380 :
          type === 'night' ? 260 :
          type === 'library' ? 360 :
          type === 'fajr' ? 680 :
          type === 'nature' ? 920 : 1450;

        // Subtle slow organic cutoff modulation for living air movement
        const lfo = audioCtx.createOscillator();
        const lfoGain = audioCtx.createGain();
        lfo.frequency.value = type === 'fajr' ? 0.06 : 0.09;
        lfoGain.gain.value = type === 'nature' ? 220 : type === 'rain' ? 180 : 60;
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start();
        activeAudioNodes.push(lfo, lfoGain, hipass, filter);

        const masterGain = audioCtx.createGain();
        const targetVol = type === 'fajr' ? 0.14 : type === 'nature' ? 0.16 : type === 'rain' ? 0.18 : 0.16;
        masterGain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
        masterGain.gain.exponentialRampToValueAtTime(targetVol, audioCtx.currentTime + 0.48);

        noiseSource.connect(hipass);
        hipass.connect(filter);
        filter.connect(masterGain);
        masterGain.connect(audioCtx.destination);
        activeAudioNodes.push(masterGain);

        noiseSource.start();
        currentNoiseNode = noiseSource;

        // Delicate distant forest ambience bus + spatial filtered songbirds for Nature & Dawn
        if (type === 'nature' || type === 'fajr') {
          const verbDelay = audioCtx.createDelay(0.5);
          verbDelay.delayTime.value = 0.17;
          const verbTone = audioCtx.createBiquadFilter();
          verbTone.type = 'lowpass';
          verbTone.frequency.value = 1650;
          const verbFb = audioCtx.createGain();
          verbFb.gain.value = 0.24;
          const verbOut = audioCtx.createGain();
          verbOut.gain.value = 0.38;
          verbDelay.connect(verbTone);
          verbTone.connect(verbFb);
          verbFb.connect(verbDelay);
          verbTone.connect(verbOut);
          verbOut.connect(audioCtx.destination);
          activeAudioNodes.push(verbDelay, verbTone, verbFb, verbOut);

          birdInterval = setInterval(() => {
            if (!audioCtx || audioCtx.state !== 'running') return;
            try {
              const now = audioCtx.currentTime;
              const notes = type === 'fajr' ? (Math.random() < 0.5 ? 2 : 1) : (Math.random() < 0.65 ? 3 : 2);
              const base = type === 'fajr' ? (920 + Math.random() * 420) : (1280 + Math.random() * 580);
              const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
              if (panner) {
                panner.pan.value = (Math.random() * 1.4) - 0.7;
                panner.connect(audioCtx.destination);
                panner.connect(verbDelay);
              }
              const birdFilter = audioCtx.createBiquadFilter();
              birdFilter.type = 'lowpass';
              birdFilter.frequency.value = 2300;
              birdFilter.connect(panner || verbDelay);
              if (!panner) birdFilter.connect(audioCtx.destination);

              for (let n = 0; n < notes; n++) {
                const startT = now + n * (0.14 + Math.random() * 0.08);
                const dur = type === 'fajr' ? 0.24 : 0.15;
                const osc = audioCtx.createOscillator();
                const harm = audioCtx.createOscillator();
                const nGain = audioCtx.createGain();
                const hGain = audioCtx.createGain();
                osc.type = 'sine';
                harm.type = 'sine';
                const f0 = base + (Math.random() - 0.4) * 260;
                const f1 = f0 * (0.88 + Math.random() * 0.34);
                osc.frequency.setValueAtTime(f0, startT);
                osc.frequency.exponentialRampToValueAtTime(f1, startT + dur);
                harm.frequency.setValueAtTime(f0 * 2, startT);
                harm.frequency.exponentialRampToValueAtTime(f1 * 2, startT + dur);

                const peak = type === 'fajr' ? 0.011 : 0.014;
                nGain.gain.setValueAtTime(0.0001, startT);
                nGain.gain.linearRampToValueAtTime(peak, startT + 0.028);
                nGain.gain.exponentialRampToValueAtTime(0.0001, startT + dur);
                hGain.gain.value = 0.16;

                osc.connect(nGain);
                harm.connect(hGain);
                hGain.connect(nGain);
                nGain.connect(birdFilter);

                osc.start(startT);
                harm.start(startT);
                osc.stop(startT + dur + 0.02);
                harm.stop(startT + dur + 0.02);
              }
            } catch {}
          }, type === 'fajr' ? (5200 + Math.random() * 4800) : (4200 + Math.random() * 4500));
        }
      } catch (err) {
        console.error('[focus] Audio synth error:', err);
      }
    }

    // Bind Sound Picker dropdown & options
    const soundPickerBtn = $('#nf-sound-picker-btn');
    const soundMenu = $('#nf-sound-menu');
    const activeSoundNameEl = $('#nf-active-sound-name');

    if (soundPickerBtn && soundMenu) {
      soundPickerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        soundMenu.hidden = !soundMenu.hidden;
      });
      document.addEventListener('click', (e) => {
        if (!e.target.closest('.nf-sound-picker-wrap')) {
          soundMenu.hidden = true;
        }
      });
    }

    const soundOptions = document.querySelectorAll('.nf-sound-option');
    soundOptions.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        soundOptions.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        if (soundMenu) soundMenu.hidden = true;
        const span = btn.querySelector('span');
        if (activeSoundNameEl && span) {
          activeSoundNameEl.textContent = span.textContent;
        }
        playFocusAudio(btn.dataset.sound);
      });
    });

    // Bind Category Filter Dropdown
    const catFilterSelect = $('#nf-cat-filter-select');
    if (catFilterSelect) {
      catFilterSelect.addEventListener('change', (e) => {
        currentCategoryFilter = e.target.value || 'all';
        renderDashboardSteps();
      });
    }

    // 2. The 2-Minute Unstick Rule Button handled in initUI

    // 3. Task Management, Ideas Inbox, Session View, Post-Session, & Smart Todo in #v-focus
    const dashTaskInput = $('#nf-dash-task-input');
    const btnDecompose = $('#nf-btn-decompose');
    const btnAddTask = $('#nf-btn-add-task');
    const btnDashUnstickEl = $('#nf-dash-btn-unstick');
    const dashViewEl = $('#nf-dashboard-view');
    const sessionViewEl = $('#nf-session-view');
    const postSessionEl = $('#nf-post-session');
    const ideasPanelEl = $('#nf-ideas-panel');
    const ideasToggleBtn = $('#nf-ideas-toggle-btn');
    const ideasCountEl = $('#nf-ideas-count');
    const ideasCloseBtn = $('#nf-ideas-close');
    const ideasListEl = $('#nf-ideas-list');
    const ideaQuickInput = $('#nf-idea-quick-input');
    const ideaQuickAddBtn = $('#nf-idea-quick-add');
    const prayerResumeBar = $('#nf-prayer-resume-bar');
    const conflictBar = $('#nf-conflict-bar');

    const BREAK_SUGGESTIONS_AR = [
      { id: 'water', label: 'ماء أو وضوء' },
      { id: 'walk', label: 'مشي قصير' },
      { id: 'stretch', label: 'تمدد بسيط' },
      { id: 'tea', label: 'شاي أو قهوة' },
      { id: 'friend', label: 'رسالة لصديق' },
      { id: 'dhikr', label: 'ذكر قصير اختياري' },
    ];
    const BREAK_SUGGESTIONS_EN = [
      { id: 'water', label: 'Water or Wudu' },
      { id: 'walk', label: 'Short walk' },
      { id: 'stretch', label: 'Light stretch' },
      { id: 'tea', label: 'Tea or coffee' },
      { id: 'friend', label: 'Message a friend' },
      { id: 'dhikr', label: 'Optional short dhikr' },
    ];

    let focusSubMode = 'tasks'; // 'tasks' | 'pomodoro'
    let ideasDrawerOpen = false;
    let pendingStart = null; // { step, isTwoMin }
    let prayerPausedState = { session: false, deepFocus: false };
    let sessionViewState = {
      active: false,
      awaitingTwoMinConfirm: false,
      stepId: null,
      stepTitle: '',
      phase: 'focus',
      startedAt: 0,
      hintText: '',
      ideasAtStart: 0,
    };
    let postSessionSummary = null; // { stepId, stepTitle, minutesSpent, ideasCaptured, completed, showBreakMenu }

    function isArLang() {
      return (window.state?.features?.appLang || 'ar') === 'ar';
    }

    function getFocusMinSetting() {
      return Math.max(5, Math.min(90, Number(window.state?.features?.focusMin) || focusSettings.pomodoroWork || 25));
    }

    function getBreakMinSetting() {
      return Math.max(1, Math.min(30, Number(window.state?.features?.breakMin) || focusSettings.pomodoroBreak || 5));
    }

    // ---- Ideas Inbox Helpers (Local-only via localStorage) ----
    function getIdeas() {
      try {
        const raw = localStorage.getItem(IDEAS_STORAGE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
      } catch {
        return [];
      }
    }

    function saveIdeas(list) {
      try {
        localStorage.setItem(IDEAS_STORAGE_KEY, JSON.stringify((list || []).slice(0, 50)));
      } catch {}
      renderIdeasUI();
      try {
        window.dispatchEvent(new CustomEvent('hypernova:ideas-changed'));
      } catch {}
    }

    function addIdea(text) {
      const clean = String(text || '').trim();
      if (!clean) return null;
      const list = getIdeas();
      const item = { id: 'idea-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5), text: clean, createdAt: Date.now() };
      list.unshift(item);
      saveIdeas(list);
      return item;
    }

    function removeIdea(id) {
      const list = getIdeas().filter((i) => i.id !== id);
      saveIdeas(list);
    }

    function convertIdeaToTask(id) {
      const list = getIdeas();
      const target = list.find((i) => i.id === id);
      if (!target) return false;
      addTaskDirectly(target.text);
      saveIdeas(list.filter((i) => i.id !== id));
      return true;
    }

    let focusModeHoverTimer = 0;
    let focusPaneAnim = null;

    function placeFocusModeThumb(instant = false) {
      const wrap = $('#nf-mode-switch');
      const thumb = $('#nf-mode-thumb');
      const activeBtn = focusSubMode === 'pomodoro' ? $('#nf-subtab-pomo') : $('#nf-subtab-tasks');
      if (!wrap || !thumb || !activeBtn || !activeBtn.offsetWidth) return;
      wrap.classList.add('has-thumb');
      if (instant) thumb.style.setProperty('transition', 'none', 'important');
      thumb.style.width = `${activeBtn.offsetWidth}px`;
      thumb.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
      if (instant) {
        void thumb.offsetWidth;
        thumb.style.removeProperty('transition');
      }
    }

    function animateFocusSubPane(el) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduced || !el || typeof el.animate !== 'function') return;
      try { focusPaneAnim?.cancel(); } catch {}
      focusPaneAnim = el.animate(
        [
          { opacity: 0.45, transform: 'translate3d(0, 5px, 0)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' }
        ],
        { duration: 190, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'none' }
      );
    }

    function setFocusSubMode(mode, { animate = true, instantThumb = false } = {}) {
      const next = mode === 'pomodoro' ? 'pomodoro' : 'tasks';
      const changed = next !== focusSubMode;
      focusSubMode = next;
      const tasksBtn = $('#nf-subtab-tasks');
      const pomoBtn = $('#nf-subtab-pomo');
      const pomoPane = $('#v-timer');
      const inputCardEl = $('#nf-input-card');
      const statsEl = $('#nf-dash-completed-steps');
      const isPomo = focusSubMode === 'pomodoro';
      if (tasksBtn) {
        tasksBtn.classList.toggle('active', !isPomo);
        tasksBtn.setAttribute('aria-selected', !isPomo ? 'true' : 'false');
      }
      if (pomoBtn) {
        pomoBtn.classList.toggle('active', isPomo);
        pomoBtn.setAttribute('aria-selected', isPomo ? 'true' : 'false');
      }
      if (pomoPane) pomoPane.hidden = !isPomo;
      if (ideasToggleBtn) ideasToggleBtn.hidden = isPomo;
      if (statsEl) statsEl.hidden = isPomo;
      if (isPomo) {
        ideasDrawerOpen = false;
        if (ideasPanelEl) ideasPanelEl.hidden = true;
        if (inputCardEl) inputCardEl.hidden = true;
      } else {
        renderIdeasUI();
      }
      placeFocusModeThumb(instantThumb);
      if (animate && changed) {
        animateFocusSubPane(isPomo ? pomoPane : (ideasDrawerOpen ? ideasPanelEl : inputCardEl));
      }
    }
    window.setFocusSubMode = setFocusSubMode;

    const subTasksBtn = $('#nf-subtab-tasks');
    const subPomoBtn = $('#nf-subtab-pomo');
    const modeSwitchWrap = $('#nf-mode-switch');
    [
      [subTasksBtn, 'tasks'],
      [subPomoBtn, 'pomodoro'],
    ].forEach(([btn, targetMode]) => {
      if (!btn) return;
      btn.addEventListener('pointerenter', () => {
        if (focusSubMode === targetMode) return;
        clearTimeout(focusModeHoverTimer);
        focusModeHoverTimer = setTimeout(() => {
          setFocusSubMode(targetMode, { animate: true });
        }, 28);
      });
      btn.addEventListener('pointerleave', () => {
        clearTimeout(focusModeHoverTimer);
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        clearTimeout(focusModeHoverTimer);
        setFocusSubMode(targetMode, { animate: focusSubMode !== targetMode });
        btn.blur();
      });
    });
    modeSwitchWrap?.addEventListener('pointerleave', () => {
      clearTimeout(focusModeHoverTimer);
    });
    window.addEventListener('island:tab', (e) => {
      if (e.detail?.tab === 'focus') requestAnimationFrame(() => placeFocusModeThumb(true));
    });
    window.addEventListener('island:mode', (e) => {
      if (e.detail?.mode === 'expanded') requestAnimationFrame(() => placeFocusModeThumb(true));
    });

    function renderIdeasUI() {
      const list = getIdeas();
      const inputCardEl = $('#nf-input-card');
      if (ideasCountEl) ideasCountEl.textContent = String(list.length);
      if (ideasToggleBtn) ideasToggleBtn.classList.toggle('has-ideas', list.length > 0);
      if (ideasPanelEl) ideasPanelEl.hidden = focusSubMode === 'pomodoro' || !ideasDrawerOpen;
      if (inputCardEl) inputCardEl.hidden = focusSubMode === 'pomodoro' || ideasDrawerOpen;

      if (ideasListEl) {
        ideasListEl.innerHTML = '';
        if (!list.length) {
          const ar = isArLang();
          ideasListEl.innerHTML = `<div style="font-size:11.5px; color:var(--text-3); text-align:center; padding:16px 0;">${ar ? 'لا توجد أفكار محفوظة بعد — اكتب هنا أو من البحث السريع (فكرة: ...)' : 'No captured ideas yet — write here or in Spotlight (idea: ...)'}</div>`;
        } else {
          const ar = isArLang();
          list.forEach((idea) => {
            const row = document.createElement('div');
            row.className = 'nf-idea-row';
            const txt = document.createElement('span');
            txt.className = 'nf-idea-text';
            txt.textContent = idea.text;
            const actions = document.createElement('div');
            actions.style.display = 'flex';
            actions.style.gap = '4px';
            const conv = document.createElement('button');
            conv.type = 'button';
            conv.className = 'nf-pill-btn primary';
            conv.textContent = ar ? '+ مهمة' : '+ Task';
            conv.addEventListener('click', (e) => {
              e.stopPropagation();
              convertIdeaToTask(idea.id);
              renderPostSessionView();
            });
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'nf-todo-del';
            del.textContent = '×';
            del.addEventListener('click', (e) => {
              e.stopPropagation();
              removeIdea(idea.id);
              renderPostSessionView();
            });
            actions.appendChild(conv);
            actions.appendChild(del);
            row.appendChild(txt);
            row.appendChild(actions);
            ideasListEl.appendChild(row);
          });
        }
      }
    }

    if (ideasToggleBtn) {
      ideasToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ideasDrawerOpen = !ideasDrawerOpen;
        renderIdeasUI();
      });
    }
    if (ideasCloseBtn) {
      ideasCloseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ideasDrawerOpen = false;
        renderIdeasUI();
      });
    }
    if (ideaQuickAddBtn && ideaQuickInput) {
      const submitQuickIdea = () => {
        const val = ideaQuickInput.value.trim();
        if (!val) return;
        addIdea(val);
        ideaQuickInput.value = '';
      };
      ideaQuickAddBtn.addEventListener('click', (e) => { e.stopPropagation(); submitQuickIdea(); });
      ideaQuickInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitQuickIdea(); }
      });
    }
    window.addEventListener('hypernova:ideas-changed', () => {
      renderIdeasUI();
      if (postSessionSummary) renderPostSessionView();
    });

    if (btnDashUnstickEl) {
      btnDashUnstickEl.addEventListener('click', (e) => {
        e.stopPropagation();
        const typed = dashTaskInput?.value.trim();
        let targetStep = null;
        if (typed) {
          addTaskDirectly(typed);
          dashTaskInput.value = '';
          const steps = focusState.task?.steps || [];
          targetStep = steps[steps.length - 1];
        } else {
          targetStep = focusState.task?.steps?.find((s) => !s.completed) || focusState.task?.steps?.[0];
        }
        if (targetStep) {
          startFocusSession(targetStep, { isTwoMin: true });
        } else {
          dashTaskInput?.focus();
          if (typeof showToast === 'function') {
            const ar = isArLang();
            showToast('calc', ar ? 'اكتب خطوة واحدة' : 'Write one step', ar ? 'اكتب مهمتك الأول عشان نبدأ دقيقتين' : 'Type a step first to start 2 minutes', 0, 3200);
          }
        }
      });
    }

    function addTaskDirectly(title, categoryOverride = null) {
      if (!title) return null;
      if (!focusState.task) {
        focusState.task = {
          title: title,
          steps: [],
          activeStepIndex: 0
        };
      }
      const cat = categoryOverride || $('#nf-task-cat-select')?.value || 'work';
      const period = currentPeriodTab === 'weekly' ? 'weekly' : 'daily';
      const newStep = {
        id: 's-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        title: title,
        category: cat,
        period,
        duration: getFocusMinSetting(),
        completed: false
      };
      focusState.task.steps.push(newStep);
      saveState();
      updateUI();
      renderDashboardSteps();
      return newStep;
    }
    window.addFocusTask = addTaskDirectly;
    window.getFocusTasks = () => (focusState.task?.steps?.filter(s => !s.completed) || []);

    async function handleDashboardTaskSubmit(isDecompose = false) {
      const text = dashTaskInput ? dashTaskInput.value.trim() : '';
      if (!text) return;

      if (isDecompose) {
        if (btnDecompose) {
          const sp = btnDecompose.querySelector('span');
          if (sp) sp.textContent = '...'; else btnDecompose.textContent = '...';
          btnDecompose.disabled = true;
        }
        let firstAdded = null;
        try {
          const deconstructed = await deconstructTask(text);
          if (!focusState.task) {
            focusState.task = { title: text, steps: [], activeStepIndex: 0 };
          }
          const catFallback = $('#nf-task-cat-select')?.value || 'work';
          const period = currentPeriodTab === 'weekly' ? 'weekly' : 'daily';
          if (deconstructed && Array.isArray(deconstructed.steps)) {
            deconstructed.steps.forEach((step, idx) => {
              const item = {
                id: 's-' + Date.now() + '-' + idx + '-' + Math.random().toString(36).slice(2, 5),
                title: step.title,
                category: step.category || catFallback,
                period,
                duration: step.duration || 10,
                completed: false,
                subSteps: step.subSteps || []
              };
              if (!firstAdded) firstAdded = item;
              focusState.task.steps.push(item);
            });
            saveState();
            updateUI();
          }
        } catch (err) {
          console.error('[focus] Decompose error:', err);
          firstAdded = addTaskDirectly(text);
        }
        if (btnDecompose) {
          const isAr = isArLang();
          const sp = btnDecompose.querySelector('span');
          if (sp) sp.textContent = isAr ? 'فكك' : 'Break Down'; else btnDecompose.textContent = isAr ? 'فكك' : 'Break Down';
          btnDecompose.disabled = false;
        }
        if (firstAdded && focusState.task?.steps) {
          const idx = focusState.task.steps.findIndex((s) => s.id === firstAdded.id);
          if (idx >= 0) focusState.task.activeStepIndex = idx;
          saveState();
        }
      } else {
        addTaskDirectly(text);
      }

      if (dashTaskInput) dashTaskInput.value = '';
      renderDashboardSteps();
    }

    if (btnAddTask) {
      btnAddTask.addEventListener('click', (e) => {
        e.stopPropagation();
        handleDashboardTaskSubmit(false);
      });
    }

    if (btnDecompose) {
      btnDecompose.addEventListener('click', (e) => {
        e.stopPropagation();
        handleDashboardTaskSubmit(true);
      });
    }

    if (dashTaskInput) {
      dashTaskInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleDashboardTaskSubmit(false);
        }
      });
    }

    // 4. Render Smart Interactive Todo List in Dashboard with Categories
    let currentCategoryFilter = 'all';
    let currentPeriodTab = 'daily';

    const CAT_SVGS = {
      work: '<svg class="nf-cat-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
      personal: '<svg class="nf-cat-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
      urgent: '<svg class="nf-cat-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
      project: '<svg class="nf-cat-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>'
    };

    const CAT_LABELS_AR = {
      work: 'عمل',
      personal: 'شخصي',
      urgent: 'عاجل',
      project: 'مشاريع'
    };
    const CAT_LABELS_EN = {
      work: 'Work',
      personal: 'Personal',
      urgent: 'Urgent',
      project: 'Projects'
    };

    function renderActiveViewMode() {
      const hasSession = !!sessionViewState.active;
      const hasPost = !hasSession && !!postSessionSummary;
      if (dashViewEl) dashViewEl.hidden = hasSession || hasPost;
      if (sessionViewEl) sessionViewEl.hidden = !hasSession;
      if (postSessionEl) postSessionEl.hidden = !hasPost;
      if (hasSession) renderSessionView();
      if (hasPost) renderPostSessionView();
    }

    function renderSessionView() {
      if (!sessionViewEl || !sessionViewState.active) return;
      const ar = isArLang();
      const snap = window.timerService?.getSnapshot?.() || {};
      const badgeEl = $('#nf-sess-badge');
      const deepIndEl = $('#nf-sess-deep-ind');
      const titleEl = $('#nf-sess-title');
      const hintEl = $('#nf-sess-hint');
      const timeEl = $('#nf-sess-time');
      const toggleBtn = $('#nf-sess-toggle');
      const controlsBox = $('#nf-sess-controls');
      const twoMinBox = $('#nf-two-min-confirm');

      if (badgeEl) {
        badgeEl.textContent = sessionViewState.phase === 'unstick'
          ? (ar ? 'بداية سريعة · 2د' : 'Quick Start · 2m')
          : (ar ? 'جلسة تركيز' : 'Focus Session');
      }
      if (deepIndEl) {
        deepIndEl.hidden = !focusState.deepFocus;
        deepIndEl.textContent = ar ? 'التركيز العميق نشط' : 'Deep Focus Active';
      }
      if (titleEl) {
        titleEl.textContent = sessionViewState.stepTitle || (ar ? 'خطوة حالية' : 'Current step');
      }
      if (hintEl) {
        hintEl.hidden = !sessionViewState.hintText;
        if (sessionViewState.hintText) {
          hintEl.textContent = (ar ? 'خطوة أبسط: ' : 'Smaller step: ') + sessionViewState.hintText;
        }
      }
      if (timeEl) {
        timeEl.textContent = formatTime(Math.ceil(snap.remainingSec || 0));
      }
      if (toggleBtn) {
        toggleBtn.innerHTML = snap.running ? PAUSE_SVG : PLAY_SVG;
        toggleBtn.title = ar ? (snap.running ? 'إيقاف مؤقت' : 'استئناف') : (snap.running ? 'Pause' : 'Resume');
      }
      if (controlsBox) controlsBox.hidden = !!sessionViewState.awaitingTwoMinConfirm;
      if (twoMinBox) twoMinBox.hidden = !sessionViewState.awaitingTwoMinConfirm;
    }

    function renderPostSessionView() {
      if (!postSessionEl || !postSessionSummary) return;
      const ar = isArLang();
      const lineEl = $('#nf-post-line');
      const breaksEl = $('#nf-post-break-picks');
      const ideasBox = $('#nf-post-ideas');
      const breakBtn = $('#nf-post-break-btn');
      const nextBtn = $('#nf-post-next-btn');

      const totalIdeas = getIdeas().length;
      const mins = Math.max(1, Number(postSessionSummary.minutesSpent) || 1);
      if (lineEl) {
        lineEl.textContent = ar
          ? `الخطوة: ${postSessionSummary.stepTitle} · المدة: ${mins} د · أفكار ملتقطة: ${totalIdeas}`
          : `Step: ${postSessionSummary.stepTitle} · Duration: ${mins}m · Ideas captured: ${totalIdeas}`;
      }
      if (breakBtn) {
        breakBtn.textContent = postSessionSummary.showBreakMenu
          ? (ar ? `ابدأ استراحة ${getBreakMinSetting()} د` : `Start ${getBreakMinSetting()}m break`)
          : (ar ? 'استراحة' : 'Break');
      }
      if (nextBtn) {
        const hasMore = (focusState.task?.steps || []).some((s) => !s.completed);
        nextBtn.textContent = hasMore ? (ar ? 'الخطوة التالية' : 'Next step') : (ar ? 'رجوع للمهام' : 'Back to tasks');
      }

      if (breaksEl) {
        breaksEl.hidden = !postSessionSummary.showBreakMenu;
        breaksEl.innerHTML = '';
        if (postSessionSummary.showBreakMenu) {
          const list = ar ? BREAK_SUGGESTIONS_AR : BREAK_SUGGESTIONS_EN;
          list.forEach((opt) => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'nf-break-chip' + (postSessionSummary.selectedBreak === opt.id ? ' sel' : '');
            chip.textContent = opt.label;
            chip.addEventListener('click', (e) => {
              e.stopPropagation();
              postSessionSummary.selectedBreak = opt.id;
              renderPostSessionView();
            });
            breaksEl.appendChild(chip);
          });
        }
      }

      if (ideasBox) {
        const ideas = getIdeas().slice(0, 6);
        ideasBox.hidden = ideas.length === 0;
        ideasBox.innerHTML = '';
        ideas.forEach((idea) => {
          const row = document.createElement('div');
          row.className = 'nf-idea-row';
          const txt = document.createElement('span');
          txt.className = 'nf-idea-text';
          txt.textContent = idea.text;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'nf-pill-btn primary';
          btn.textContent = ar ? '+ مهمة' : '+ Task';
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            convertIdeaToTask(idea.id);
            renderPostSessionView();
          });
          row.appendChild(txt);
          row.appendChild(btn);
          ideasBox.appendChild(row);
        });
      }
    }

    function startFocusSession(step, { isTwoMin = false, force = false, keepClosed = false } = {}) {
      if (!step) return false;
      const mins = isTwoMin ? 2 : getFocusMinSetting();
      const phase = isTwoMin ? 'unstick' : 'focus';

      if (focusState.task?.steps) {
        const foundIdx = focusState.task.steps.findIndex((s) => s.id === step.id);
        if (foundIdx >= 0) focusState.task.activeStepIndex = foundIdx;
      }

      const startRes = window.timerService?.startSession?.({
        source: 'neurofocus',
        phase,
        minutes: mins,
        stepId: step.id,
        stepTitle: step.title,
        paused: false,
        force,
      });

      if (startRes && startRes.conflict) {
        pendingStart = { step, isTwoMin };
        if (conflictBar) conflictBar.hidden = false;
        return false;
      }

      if (conflictBar) conflictBar.hidden = true;
      if (prayerResumeBar) prayerResumeBar.hidden = true;
      pendingStart = null;
      postSessionSummary = null;
      sessionViewState = {
        active: !keepClosed,
        awaitingTwoMinConfirm: false,
        stepId: step.id,
        stepTitle: step.title,
        phase,
        startedAt: Date.now(),
        hintText: isTwoMin ? (UNSTICK_ICEBREAKERS[Math.floor(Math.random() * UNSTICK_ICEBREAKERS.length)]) : '',
        ideasAtStart: getIdeas().length,
      };
      if (keepClosed) {
        // Still allow session tracking if started from .l-focus omnibox
        sessionViewState.active = true;
      }
      focusState.active = true;
      focusState.unstick.hintText = sessionViewState.hintText;
      saveState();
      updateUI();
      renderActiveViewMode();
      return true;
    }

    function finishFocusSession({ completed = false } = {}) {
      const elapsedMin = sessionViewState.startedAt
        ? Math.max(1, Math.round((Date.now() - sessionViewState.startedAt) / 60000))
        : (sessionViewState.phase === 'unstick' ? 2 : getFocusMinSetting());

      const stepId = sessionViewState.stepId;
      const stepTitle = sessionViewState.stepTitle || (isArLang() ? 'خطوة مركّزة' : 'Focused step');

      if (completed && stepId && focusState.task?.steps) {
        const st = focusState.task.steps.find((s) => s.id === stepId);
        if (st) st.completed = true;
      }

      if (completed) {
        playSuccessChime();
        if (typeof celebrate === 'function') celebrate(['#30d158', '#ffd479', '#0a84ff']);
      }

      window.timerService?.stop?.(completed ? 'focus-step-done' : 'focus-exit');

      postSessionSummary = {
        stepId,
        stepTitle,
        minutesSpent: elapsedMin,
        completed,
        showBreakMenu: false,
        selectedBreak: 'water',
      };
      sessionViewState.active = false;
      sessionViewState.awaitingTwoMinConfirm = false;
      sessionViewState.hintText = '';
      focusState.active = false;
      saveState();
      updateUI();
      renderDashboardSteps();
      updateDashboardStats();
      renderActiveViewMode();
    }

    // Conflict bar actions
    $('#nf-conflict-switch-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (pendingStart) {
        const req = pendingStart;
        pendingStart = null;
        startFocusSession(req.step, { isTwoMin: req.isTwoMin, force: true });
      }
      if (conflictBar) conflictBar.hidden = true;
    });
    $('#nf-conflict-keep-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      pendingStart = null;
      if (conflictBar) conflictBar.hidden = true;
    });

    // Session view button wiring
    $('#nf-sess-toggle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const snap = window.timerService?.getSnapshot?.();
      if (!snap) return;
      if (snap.running) window.timerService.pause('focus-session');
      else window.timerService.resume();
      renderSessionView();
    });

    $('#nf-sess-unstick')?.addEventListener('click', (e) => {
      e.stopPropagation();
      playUnstickChime();
      const current = sessionViewState.hintText;
      let next = UNSTICK_ICEBREAKERS[Math.floor(Math.random() * UNSTICK_ICEBREAKERS.length)];
      if (UNSTICK_ICEBREAKERS.length > 1 && next === current) {
        next = UNSTICK_ICEBREAKERS[(UNSTICK_ICEBREAKERS.indexOf(next) + 1) % UNSTICK_ICEBREAKERS.length];
      }
      sessionViewState.hintText = next;
      renderSessionView();
    });

    $('#nf-sess-done')?.addEventListener('click', (e) => {
      e.stopPropagation();
      finishFocusSession({ completed: true });
    });

    $('#nf-sess-exit')?.addEventListener('click', (e) => {
      e.stopPropagation();
      finishFocusSession({ completed: false });
    });

    $('#nf-2m-continue')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const st = focusState.task?.steps?.find((s) => s.id === sessionViewState.stepId) || {
        id: sessionViewState.stepId || ('s-' + Date.now()),
        title: sessionViewState.stepTitle,
      };
      sessionViewState.awaitingTwoMinConfirm = false;
      startFocusSession(st, { isTwoMin: false, force: true });
    });

    $('#nf-2m-finish')?.addEventListener('click', (e) => {
      e.stopPropagation();
      sessionViewState.awaitingTwoMinConfirm = false;
      finishFocusSession({ completed: false });
    });

    // Post-session wiring
    $('#nf-post-break-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!postSessionSummary) return;
      if (!postSessionSummary.showBreakMenu) {
        postSessionSummary.showBreakMenu = true;
        renderPostSessionView();
        return;
      }
      // Explicit break timer start after user reviewed suggestions
      const mins = getBreakMinSetting();
      const ar = isArLang();
      window.timerService?.startSession?.({
        source: 'classic',
        phase: 'break',
        minutes: mins,
        paused: false,
        force: true,
      });
      postSessionSummary = null;
      renderActiveViewMode();
      if (typeof showToast === 'function') {
        showToast('done', ar ? `استراحة ${mins} دقائق` : `${mins}m break started`, ar ? 'خذ وقتك وارجع براحتك' : 'Enjoy your break', 0, 3500);
      }
    });

    $('#nf-post-next-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      postSessionSummary = null;
      renderActiveViewMode();
      renderDashboardSteps();
      updateDashboardStats();
    });

    // Adhan Pause / Resume Banner actions
    $('#nf-prayer-resume-btn')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (prayerResumeBar) prayerResumeBar.hidden = true;
      if (prayerPausedState.deepFocus && window.nova?.setDeepFocus) {
        await window.nova.setDeepFocus(true);
      }
      if (prayerPausedState.session) {
        window.timerService?.resume?.();
        const snap = window.timerService?.getSnapshot?.();
        if (snap && snap.activeSource === 'neurofocus') {
          sessionViewState.active = true;
          sessionViewState.stepId = snap.stepId;
          sessionViewState.stepTitle = snap.stepTitle;
          sessionViewState.phase = snap.phase || 'focus';
        }
      }
      prayerPausedState = { session: false, deepFocus: false };
      renderActiveViewMode();
    });

    $('#nf-prayer-dismiss-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (prayerResumeBar) prayerResumeBar.hidden = true;
      if (prayerPausedState.session) {
        window.timerService?.stop?.('prayer-dismiss');
      }
      prayerPausedState = { session: false, deepFocus: false };
      renderActiveViewMode();
    });

    function applyFocusLang(lang) {
      const resolved = lang || window.state?.features?.appLang || (document.documentElement.lang === 'en' ? 'en' : 'ar');
      const isAr = resolved === 'ar';
      const vFocus = $('#v-focus');
      if (vFocus) {
        vFocus.dir = isAr ? 'rtl' : 'ltr';
        vFocus.lang = isAr ? 'ar' : 'en';
      }
      const lFocus = $('.l-focus');
      if (lFocus) {
        lFocus.dir = isAr ? 'rtl' : 'ltr';
        lFocus.lang = isAr ? 'ar' : 'en';
      }
      if (omniboxInput) {
        omniboxInput.placeholder = isAr ? 'اكتب خطوة أو مهمة جديدة...' : 'Write one step or task...';
      }

      const uiTitle = $('#nf-ui-title');
      if (uiTitle) uiTitle.textContent = isAr ? 'ركّز' : 'Focus';
      const subTasks = $('#nf-subtab-tasks');
      if (subTasks) subTasks.textContent = isAr ? 'المهام' : 'Tasks';
      const subPomo = $('#nf-subtab-pomo');
      if (subPomo) subPomo.textContent = isAr ? 'بومودورو' : 'Pomodoro';
      if (soundPickerBtn) {
        soundPickerBtn.title = isAr ? 'اختيار صوت التركيز المحيطي' : 'Ambient focus sound';
        soundPickerBtn.setAttribute('aria-label', isAr ? 'أصوات التركيز' : 'Focus sounds');
      }
      if (ideasToggleBtn) ideasToggleBtn.title = isAr ? 'صندوق الأفكار الملتقطة' : 'Captured Ideas Inbox';
      const tmMinus = $('#tm-minus');
      if (tmMinus) {
        tmMinus.textContent = isAr ? '-1د' : '-1m';
        tmMinus.title = isAr ? '-1 دقيقة' : '-1 min';
      }
      const tmPlus = $('#tm-plus');
      if (tmPlus) {
        tmPlus.textContent = isAr ? '+1د' : '+1m';
        tmPlus.title = isAr ? '+1 دقيقة' : '+1 min';
      }

      const deepTxt = $('#nf-ui-deep-txt');
      if (deepTxt) deepTxt.textContent = isAr ? 'التركيز العميق' : 'Deep Focus';

      const deepSwitch = $('#nf-dash-deep-toggle');
      if (deepSwitch) deepSwitch.title = isAr ? 'تفعيل وضع التركيز العميق لحظر المشتتات' : 'Toggle Deep Focus distraction blocker';

      const ideasTitle = $('#nf-ideas-title');
      if (ideasTitle) ideasTitle.textContent = isAr ? 'صندوق الأفكار الملتقطة' : 'Ideas Inbox';
      if (ideasCloseBtn) ideasCloseBtn.textContent = isAr ? 'رجوع للمهام' : 'Back to tasks';
      if (ideaQuickInput) {
        ideaQuickInput.dir = isAr ? 'rtl' : 'ltr';
        ideaQuickInput.placeholder = isAr ? 'اكتب فكرة سريعة تحفظها لبعد الجلسة...' : 'Save a quick idea for after your session...';
      }

      const select = $('#nf-task-cat-select');
      if (select && select.options.length >= 4) {
        select.title = isAr ? 'فئة المهمة' : 'Task category';
        select.setAttribute('aria-label', isAr ? 'فئة المهمة' : 'Task category');
        select.options[0].text = isAr ? 'عمل' : 'Work';
        select.options[1].text = isAr ? 'شخصي' : 'Personal';
        select.options[2].text = isAr ? 'عاجل' : 'Urgent';
        select.options[3].text = isAr ? 'مشاريع' : 'Projects';
      }

      const filterSelect = $('#nf-cat-filter-select');
      if (filterSelect && filterSelect.options.length >= 5) {
        filterSelect.title = isAr ? 'تصفية حسب الفئة' : 'Filter by category';
        filterSelect.setAttribute('aria-label', isAr ? 'تصفية الفئة' : 'Filter category');
        filterSelect.options[0].text = isAr ? 'الفئة: الكل' : 'Filter: All';
        filterSelect.options[1].text = isAr ? 'عمل' : 'Work';
        filterSelect.options[2].text = isAr ? 'شخصي' : 'Personal';
        filterSelect.options[3].text = isAr ? 'عاجل' : 'Urgent';
        filterSelect.options[4].text = isAr ? 'مشاريع' : 'Projects';
      }

      const input = $('#nf-dash-task-input');
      if (input) {
        input.dir = isAr ? 'rtl' : 'ltr';
        input.placeholder = isAr ? 'اكتب خطوة واحدة أو مهمة...' : 'Write one step or task...';
      }

      const btnAdd = $('#nf-btn-add-task'); if (btnAdd) btnAdd.title = isAr ? 'إضافة مهمة' : 'Add task';
      const btnDecomp = $('#nf-btn-decompose');
      if (btnDecomp) {
        const sp = btnDecomp.querySelector('span');
        if (sp) sp.textContent = isAr ? 'فكك' : 'Break Down'; else btnDecomp.textContent = isAr ? 'فكك' : 'Break Down';
        btnDecomp.title = isAr ? 'تفكيك المهمة لخطوات صغيرة بالذكاء الاصطناعي' : 'Break task into smaller steps with AI';
      }
      const btnDashUnstick = $('#nf-dash-btn-unstick');
      if (btnDashUnstick) {
        const span = btnDashUnstick.querySelector('span');
        if (span) span.textContent = isAr ? '2د' : '2m';
        btnDashUnstick.title = isAr ? 'ابدأ دقيقتين فقط كبداية هادئة' : 'Start a gentle 2-minute session';
      }
      const btnUnstickEl = $('#nf-btn-unstick');
      if (btnUnstickEl) {
        const span = btnUnstickEl.querySelector('span');
        if (span) span.textContent = isAr ? 'بداية سريعة (دقيقتين)' : '2-Min Quick Start';
        btnUnstickEl.title = isAr ? 'ابدأ دقيقتين فقط كبداية هادئة' : 'Start a gentle 2-minute session';
      }

      const sessUnstickBtn = $('#nf-sess-unstick');
      if (sessUnstickBtn) sessUnstickBtn.textContent = isAr ? 'عالق؟ صغّر الخطوة' : 'Stuck? Smaller step';
      const sessExitBtn = $('#nf-sess-exit');
      if (sessExitBtn) sessExitBtn.textContent = isAr ? 'خروج' : 'Exit';
      const sessDoneBtn = $('#nf-sess-done');
      if (sessDoneBtn) sessDoneBtn.textContent = isAr ? 'تمت' : 'Done';
      const q2m = $('#nf-2m-question');
      if (q2m) q2m.textContent = isAr ? 'خلصت الدقيقتين! نكمّل في جلسة كاملة بنفس الخطوة؟' : '2 minutes done! Continue this step in a full session?';
      const c2m = $('#nf-2m-continue');
      if (c2m) c2m.textContent = isAr ? 'نعم، كمّل جلسة كاملة' : 'Yes, full session';
      const f2m = $('#nf-2m-finish');
      if (f2m) f2m.textContent = isAr ? 'كفاية كده' : 'Enough for now';

      const tabDaily = $('#nf-tab-daily'); if (tabDaily) tabDaily.textContent = isAr ? 'مهام اليوم' : 'Daily Tasks';
      const tabWeekly = $('#nf-tab-weekly'); if (tabWeekly) tabWeekly.textContent = isAr ? 'مهام الأسبوع' : 'Weekly Tasks';
      const tabDone = $('#nf-tab-done'); if (tabDone) tabDone.textContent = isAr ? 'المكتملة' : 'Completed';

      const sndNone = $('#snd-none'); if (sndNone) sndNone.textContent = isAr ? 'صامت' : 'Mute';
      const sndNature = $('#snd-nature'); if (sndNature) sndNature.textContent = isAr ? 'طبيعة' : 'Nature';
      const sndFajr = $('#snd-fajr'); if (sndFajr) sndFajr.textContent = isAr ? 'الفجر' : 'Dawn';
      const sndNight = $('#snd-night'); if (sndNight) sndNight.textContent = isAr ? 'سكون الليل' : 'Night Quiet';
      const sndLib = $('#snd-library'); if (sndLib) sndLib.textContent = isAr ? 'مكتبة' : 'Library';
      const sndRain = $('#snd-rain'); if (sndRain) sndRain.textContent = isAr ? 'مطر' : 'Rain';
      const sndBrown = $('#snd-brown'); if (sndBrown) sndBrown.textContent = isAr ? 'بنية' : 'Brown Noise';

      const activeOption = document.querySelector('.nf-sound-option.active span');
      const activeDisplay = $('#nf-active-sound-name');
      if (activeDisplay && activeOption) {
        activeDisplay.textContent = activeOption.textContent;
      }

      const prTxt = $('#nf-prayer-resume-txt');
      if (prTxt) prTxt.textContent = isAr ? 'توقف التركيز مؤقتاً عشان الأذان — جاهز تكمل؟' : 'Focus paused for Adhan — ready to resume?';
      const prResBtn = $('#nf-prayer-resume-btn'); if (prResBtn) prResBtn.textContent = isAr ? 'استئناف' : 'Resume';
      const prDisBtn = $('#nf-prayer-dismiss-btn'); if (prDisBtn) prDisBtn.textContent = isAr ? 'إنهاء' : 'End';

      const cfTxt = $('#nf-conflict-txt');
      if (cfTxt) cfTxt.textContent = isAr ? 'في مؤقت شغال حالياً — نبدّله بالجلسة دي؟' : 'Another timer is running — switch to this session?';
      const cfSwBtn = $('#nf-conflict-switch-btn'); if (cfSwBtn) cfSwBtn.textContent = isAr ? 'تبديل' : 'Switch';
      const cfKpBtn = $('#nf-conflict-keep-btn'); if (cfKpBtn) cfKpBtn.textContent = isAr ? 'إلغاء' : 'Cancel';

      renderDashboardSteps();
      updateDashboardStats();
      renderIdeasUI();
      renderActiveViewMode();
      requestAnimationFrame(() => placeFocusModeThumb(true));
    }

    function renderDashboardSteps() {
      const container = $('#nf-dash-steps-list');
      if (!container) return;
      container.innerHTML = '';
      const isAr = isArLang();

      if (!focusState.task || !focusState.task.steps || !focusState.task.steps.length) {
        focusState.task = {
          title: 'مهام التركيز والإنتاجية',
          activeStepIndex: 0,
          steps: [
            { id: '1', title: 'مراجعة أولويات اليوم وأهداف العمل', category: 'work', period: 'daily', completed: false },
            { id: '2', title: 'إنجاز خطوة عملية من مشروعك الحالي', category: 'work', period: 'daily', completed: false },
            { id: '3', title: 'جلسة تركيز هادئة لمدة 25 دقيقة', category: 'urgent', period: 'daily', completed: false },
            { id: '4', title: 'شرب كوب ماء والراحة دقيقتين', category: 'personal', period: 'daily', completed: false },
            { id: '5', title: 'تنظيم خطة الأسبوع القادم', category: 'project', period: 'weekly', completed: false },
          ]
        };
        saveState();
      }

      const visibleSteps = focusState.task.steps
        .map((st, idx) => ({ ...st, originalIdx: idx }))
        .filter(st => {
          if (currentCategoryFilter !== 'all' && (st.category || 'work') !== currentCategoryFilter) return false;
          if (currentPeriodTab === 'done') return !!st.completed;
          if (currentPeriodTab === 'weekly') return !st.completed && st.period === 'weekly';
          return !st.completed && (st.period === 'daily' || !st.period);
        });

      if (!visibleSteps.length) {
        const emptyMsg = currentPeriodTab === 'done'
          ? (isAr ? 'لا توجد مهام مكتملة بعد. أنجز خطوة لتراها هنا' : 'No completed tasks yet. Finish a task to see it here')
          : (isAr ? 'لا توجد مهام في هذه القائمة. اكتب مهمتك وأضفها بالزر (+)' : 'No tasks here. Write a step and click (+)');
        container.innerHTML = `<div style="font-size:11.5px; color:var(--text-3); text-align:center; padding:18px 0;">${emptyMsg}</div>`;
      } else {
        visibleSteps.forEach((st) => {
          const item = document.createElement('div');
          item.className = 'nf-todo-item' + (st.completed ? ' done' : '') + ' cat-' + (st.category || 'work');

          const check = document.createElement('div');
          check.className = 'nf-todo-check';
          check.title = st.completed ? (isAr ? 'إلغاء الإنجاز' : 'Unmark') : (isAr ? 'تم الإنجاز' : 'Mark done');
          check.addEventListener('click', (e) => {
            e.stopPropagation();
            const original = focusState.task.steps[st.originalIdx];
            if (original) {
              original.completed = !original.completed;
              if (original.completed && isFocusSoundEnabled() && typeof playTones === 'function') {
                playTones([[0, 587], [0.12, 880]], { peak: 0.12, attack: 0.02, decay: 0.3 });
              }
              saveState();
              updateUI();
              renderDashboardSteps();
              updateDashboardStats();
            }
          });

          const catPill = document.createElement('span');
          catPill.className = 'nf-todo-cat-badge ' + (st.category || 'work');
          const catDict = isAr ? CAT_LABELS_AR : CAT_LABELS_EN;
          const catKey = st.category || 'work';
          catPill.innerHTML = `${CAT_SVGS[catKey] || ''} <span>${catDict[catKey] || (isAr ? 'عمل' : 'Work')}</span>`;

          const titleSpan = document.createElement('span');
          titleSpan.className = 'nf-todo-text';
          titleSpan.textContent = st.title;

          const startBtn = document.createElement('button');
          startBtn.type = 'button';
          startBtn.className = 'nf-todo-start';
          startBtn.innerHTML = `<svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>${isAr ? 'ابدأ' : 'Start'}</span>`;
          startBtn.title = isAr ? 'ابدأ جلسة تركيز على هذه الخطوة' : 'Start focus session on this step';
          startBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const original = focusState.task.steps[st.originalIdx] || st;
            startFocusSession(original, { isTwoMin: false });
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'nf-todo-del';
          delBtn.textContent = '×';
          delBtn.title = isAr ? 'حذف المهمة' : 'Delete task';
          delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            focusState.task.steps.splice(st.originalIdx, 1);
            if (focusState.task.activeStepIndex >= focusState.task.steps.length) {
              focusState.task.activeStepIndex = Math.max(0, focusState.task.steps.length - 1);
            }
            saveState();
            updateUI();
            renderDashboardSteps();
            updateDashboardStats();
          });

          item.appendChild(check);
          item.appendChild(catPill);
          item.appendChild(titleSpan);
          if (!st.completed) item.appendChild(startBtn);
          item.appendChild(delBtn);
          container.appendChild(item);
        });
      }
    }

    function updateDashboardStats() {
      const isAr = isArLang();
      const stepsEl = $('#nf-dash-completed-steps');
      if (stepsEl && focusState.task && focusState.task.steps) {
        const done = focusState.task.steps.filter(s => s.completed).length;
        stepsEl.textContent = isAr ? `${done} منجزة` : `${done} done`;
      }
    }

    const periodTabs = document.querySelectorAll('.nf-period-tab');
    periodTabs.forEach(tab => {
      tab.addEventListener('click', (e) => {
        e.stopPropagation();
        periodTabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        currentPeriodTab = tab.dataset.period || 'daily';
        renderDashboardSteps();
      });
    });

    const catChips = document.querySelectorAll('.nf-cat-chip');
    catChips.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        catChips.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentCategoryFilter = btn.dataset.cat || 'all';
        renderDashboardSteps();
      });
    });

    const deepBanner = $('#nf-dash-deep-toggle');
    function syncDeepBanner(active) {
      focusState.deepFocus = !!active;
      if (deepBanner) {
        deepBanner.classList.toggle('active', !!active);
        deepBanner.setAttribute('aria-checked', active ? 'true' : 'false');
      }
      renderSessionView();
    }

    if (deepBanner) {
      if (window.nova?.getDeepFocus) {
        window.nova.getDeepFocus().then((res) => {
          const active = typeof res === 'boolean' ? res : !!res?.active;
          syncDeepBanner(active);
        }).catch(() => {});
      }

      deepBanner.addEventListener('click', async (e) => {
        e.stopPropagation();
        const currentlyActive = deepBanner.classList.contains('active');
        const nextState = !currentlyActive;

        // Require an active step or text before enabling Deep Focus from the Focus tab
        if (nextState) {
          const hasTyped = !!(dashTaskInput && dashTaskInput.value.trim());
          const hasPending = !!(focusState.task?.steps?.some((s) => !s.completed)) || !!sessionViewState.active;
          if (!hasTyped && !hasPending) {
            dashTaskInput?.focus();
            if (typeof showToast === 'function') {
              const ar = isArLang();
              showToast('lock', ar ? 'حدد خطوتك الأول' : 'Add one step first', ar ? 'اكتب خطوة أو اختار مهمة قبل تفعيل التركيز العميق' : 'Write a step or add a task before enabling Deep Focus', 0, 3500);
            }
            return;
          }
          if (hasTyped) {
            addTaskDirectly(dashTaskInput.value.trim());
            dashTaskInput.value = '';
          }
        }

        const result = await setDeepFocus(nextState);
        if (!result?.ok) {
          syncDeepBanner(currentlyActive);
          return;
        }
        if (bridge?.setFeatures) {
          bridge.setFeatures({ deepFocus: nextState });
        }
        if (typeof celebrate === 'function' && nextState) {
          celebrate(['#ef4444', '#f87171', '#38bdf8']);
        }
      });
    }

    bridge?.onDeepFocusChanged?.((info) => {
      const active = typeof info === 'boolean' ? info : !!info?.active;
      syncDeepBanner(active);
    });

    window.addEventListener('island:features', (e) => {
      if (typeof e.detail?.deepFocus === 'boolean') {
        syncDeepBanner(e.detail.deepFocus);
      }
      if (e.detail?.appLang) {
        applyFocusLang(e.detail.appLang);
      }
    });

    const origUpdateUI = updateUI;
    updateUI = function() {
      origUpdateUI();
      renderDashboardSteps();
      updateDashboardStats();
      renderIdeasUI();
      renderActiveViewMode();
      requestAnimationFrame(() => placeFocusModeThumb(true));
    };

    // Expose inner actions cleanly onto window.neuroFocus hooks
    _focusActions = {
      startFocusSession,
      finishFocusSession,
      addIdea,
      getIdeas,
      convertIdeaToTask,
      applyFocusLang,
      onPrayerTime: async () => {
        // Adhan never muted/delayed: pause active Deep Focus & running Focus session, offer post-Adhan resume
        const snap = window.timerService?.getSnapshot?.();
        const hadRunningSession = !!(snap && snap.activeSource === 'neurofocus' && snap.running);
        const hadDeep = !!focusState.deepFocus;

        if (!hadRunningSession && !hadDeep) {
          stopFocusAudio();
          return;
        }

        prayerPausedState = { session: hadRunningSession, deepFocus: hadDeep };
        stopFocusAudio();
        if (hadRunningSession) {
          window.timerService.pause('prayer');
        }
        if (hadDeep) {
          await setDeepFocus(false, { silent: true });
        }
        sessionViewState.active = false;
        if (prayerResumeBar) prayerResumeBar.hidden = false;
        renderActiveViewMode();
      },
      syncTimerEvent: (detail) => {
        if (!detail) return;
        const snap = detail.snapshot || {};
        if (detail.type === 'tick' || detail.type === 'start' || detail.type === 'pause' || detail.type === 'resume') {
          if (sessionViewState.active) renderSessionView();
          updatePomoUI();
        } else if (detail.type === 'stop') {
          if (detail.prevSource === 'neurofocus' && detail.reason !== 'focus-step-done' && detail.reason !== 'focus-exit') {
            sessionViewState.active = false;
            sessionViewState.awaitingTwoMinConfirm = false;
            renderActiveViewMode();
          }
          updatePomoUI();
        } else if (detail.type === 'complete' && detail.source === 'neurofocus') {
          if (detail.phase === 'unstick') {
            sessionViewState.active = true;
            sessionViewState.awaitingTwoMinConfirm = true;
            renderActiveViewMode();
            const ar = isArLang();
            if (typeof window.playScene === 'function') {
              window.playScene({
                who: 'nova',
                tone: 'gold',
                badge: ar ? 'دقيقتين عدوا' : '2 Minutes Done',
                title: ar ? 'بداية هادئة موفقة' : 'Smooth start!',
                sub: ar ? 'نكمّل في جلسة كاملة؟ قرارك في إيدك' : 'Continue in a full session?',
                ms: 6000,
              });
            }
          } else {
            finishFocusSession({ completed: false });
          }
        }
      },
    };

    // Sync any session restored across restart from localStorage
    const restored = window.timerService?.getSnapshot?.();
    if (restored && restored.active && restored.activeSource === 'neurofocus') {
      sessionViewState = {
        active: true,
        awaitingTwoMinConfirm: false,
        stepId: restored.stepId,
        stepTitle: restored.stepTitle,
        phase: restored.phase || 'focus',
        startedAt: Date.now() - Math.max(0, (restored.totalSec - restored.remainingSec) * 1000),
        hintText: '',
        ideasAtStart: getIdeas().length,
      };
    }

    applyFocusLang(window.state?.features?.appLang || 'ar');
    updateUI();
  }

  let _focusActions = null;

  window.addEventListener('hypernova:timer', (e) => {
    _focusActions?.syncTimerEvent?.(e.detail);
  });

  // Pomodoro & Shared Timer Helpers (delegates to window.timerService — 0 private intervals)
  function formatTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function startPomodoro() {
    const t = focusState.task;
    const step = t?.steps?.[t.activeStepIndex || 0];
    if (step && _focusActions?.startFocusSession) {
      _focusActions.startFocusSession(step, { isTwoMin: false, force: false });
      return;
    }
    const workMin = Math.max(5, Number(window.state?.features?.focusMin) || focusSettings.pomodoroWork || 25);
    window.timerService?.startSession?.({
      source: 'neurofocus',
      phase: 'focus',
      minutes: workMin,
      stepId: step?.id || null,
      stepTitle: step?.title || '',
      paused: false,
      force: false,
    });
    updatePomoUI();
  }

  function pausePomodoro() {
    window.timerService?.pause?.('neurofocus-pause');
    updatePomoUI();
  }

  function togglePomodoro() {
    const snap = window.timerService?.getSnapshot?.();
    if (snap && snap.active && snap.activeSource === 'neurofocus') {
      if (snap.running) pausePomodoro();
      else window.timerService.resume();
    } else {
      startPomodoro();
    }
    updatePomoUI();
  }

  function updatePomoUI() {
    const snap = window.timerService?.getSnapshot?.() || {};
    const rem = snap.activeSource === 'neurofocus' ? snap.remainingSec : (Math.max(5, Number(window.state?.features?.focusMin) || 25) * 60);
    const phase = snap.phase || 'focus';
    const running = snap.activeSource === 'neurofocus' && !!snap.running;

    if (pomoTime) {
      pomoTime.textContent = formatTime(Math.ceil(rem));
    }
    if (pomoBadge) {
      pomoBadge.classList.toggle('break', phase === 'break');
      const ico = pomoBadge.querySelector('.nf-pomo-ico');
      if (ico) ico.innerHTML = phase === 'break' ? COFFEE_SVG : CLOCK_SVG;
    }
    if (btnPomoToggle) {
      btnPomoToggle.innerHTML = running ? PAUSE_SVG : PLAY_SVG;
      btnPomoToggle.title = running ? 'إيقاف مؤقت' : 'تشغيل المؤقت';
    }
    if (unstickText && btnUnstick) {
      const isTwoMin = snap.activeSource === 'neurofocus' && phase === 'unstick' && snap.active;
      btnUnstick.classList.toggle('running', isTwoMin);
      const isAr = (window.state?.features?.appLang || 'ar') === 'ar';
      unstickText.textContent = isTwoMin
        ? formatTime(Math.ceil(rem))
        : (isAr ? 'بداية سريعة (دقيقتين)' : '2-Min Quick Start');
    }
  }

  // Update complete UI
  function updateUI() {
    const hasActiveTask = !!(focusState.task && focusState.task.steps && focusState.task.steps.length > 0 && focusState.active);
    const island = $('#island');

    if (island) {
      island.classList.toggle('has-task', hasActiveTask);
    }

    if (!hasActiveTask) {
      if (inputBar) inputBar.hidden = false;
      if (activeCard) activeCard.hidden = true;
      if (island) island.classList.remove('has-substeps');
    } else {
      if (inputBar) inputBar.hidden = true;
      if (activeCard) activeCard.hidden = false;

      const t = focusState.task;
      const idx = t.activeStepIndex || 0;
      const step = t.steps[idx] || t.steps[0];
      const total = t.steps.length;

      if (progressText) {
        progressText.textContent = `الخطوة ${idx + 1} من ${total} · حوالي ${step.duration || 10} دقائق`;
      }
      if (deadlineText) {
        deadlineText.textContent = t.deadline || 'اليوم';
      }
      if (heroText) {
        heroText.textContent = step.title;
      }
      const stepHintEl = $('#nf-step-hint');
      if (stepHintEl) {
        const hint = focusState.unstick?.hintText || '';
        stepHintEl.hidden = !hint;
        if (hint) stepHintEl.textContent = hint;
      }

      if (substepsContainer) {
        substepsContainer.innerHTML = '';
        const subs = step.subSteps || [];
        if (subs.length > 0) {
          if (island) island.classList.add('has-substeps');
          let allDone = true;
          subs.forEach((sub) => {
            if (!sub.done) allDone = false;
            const item = document.createElement('div');
            item.className = 'nf-substep-item' + (sub.done ? ' done' : '');
            item.innerHTML = `
              <span class="nf-substep-check">${sub.done ? '<svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>' : ''}</span>
              <span class="nf-substep-label">${esc(sub.text)}</span>
            `;
            item.addEventListener('click', (e) => {
              e.stopPropagation();
              sub.done = !sub.done;
              playSubstepTick();
              saveState();
              updateUI();
            });
            substepsContainer.appendChild(item);
          });
          if (btnDone) btnDone.classList.toggle('ready', allDone);
        } else {
          if (island) island.classList.remove('has-substeps');
          if (btnDone) btnDone.classList.remove('ready');
        }
      }

      updatePomoUI();
    }
  }

  function completeCurrentStep() {
    if (!focusState.task) return;
    const t = focusState.task;
    const curIdx = t.activeStepIndex || 0;

    if (t.steps[curIdx]) {
      t.steps[curIdx].completed = true;
    }

    playSuccessChime();
    window.setNovaMood?.('celebrate', 4000);
    window.audioHaptics?.playCrystalChime?.(0.22);
    if (typeof celebrate === 'function') celebrate(['#30d158', '#ffd479', '#0a84ff']);

    if (curIdx + 1 < t.steps.length) {
      t.activeStepIndex = curIdx + 1;
      focusState.unstick.hintText = '';
      saveState();
      updateUI();
      if (typeof positionIsland === 'function') positionIsland();
    } else {
      const completedTask = { ...t, completedAt: Date.now() };
      focusState.history.unshift(completedTask);
      focusState.active = false;
      focusState.unstick.hintText = '';
      window.timerService?.stop?.('capsule-complete');
      saveState();
      updateUI();
      if (typeof positionIsland === 'function') positionIsland();

      if (typeof window.playScene === 'function') {
        window.playScene({
          who: 'nova',
          props: ['band'],
          arms: 'up',
          tone: 'gold',
          badge: 'خطوة منجزة',
          title: 'أنهيت كل الخطوات',
          sub: `أتممت: <b>${esc(completedTask.title)}</b>`,
          ms: 6500
        });
      }
    }
  }

  // Non-destructive 2-Minute Unstick: preserves original step.title & step.duration
  function unstickCurrentStep() {
    if (!focusState.task) return;
    const t = focusState.task;
    const curIdx = t.activeStepIndex || 0;
    const step = t.steps[curIdx];
    if (!step) return;

    playUnstickChime();
    const icebreaker = UNSTICK_ICEBREAKERS[Math.floor(Math.random() * UNSTICK_ICEBREAKERS.length)];
    focusState.unstick.active = true;
    focusState.unstick.hintText = icebreaker;

    window.timerService?.startSession?.({
      source: 'neurofocus',
      phase: 'unstick',
      minutes: 2,
      stepId: step.id,
      stepTitle: step.title,
      paused: false,
      force: true,
    });

    saveState();
    updateUI();

    if (typeof showToast === 'function') {
      const isAr = (window.state?.features?.appLang || 'ar') === 'ar';
      showToast('calc', isAr ? 'بداية سريعة (دقيقتين)' : '2-Min Quick Start', icebreaker, 0, 4000);
    }
  }

  function cancelCurrentTask() {
    if (!focusState.task) return;
    focusState.active = false;
    focusState.unstick.active = false;
    focusState.unstick.hintText = '';
    window.timerService?.stop?.('capsule-cancel');
    saveState();
    updateUI();
    if (typeof positionIsland === 'function') positionIsland();
    if (typeof render === 'function') render();
  }

  function showFocusMode() {
    if (typeof state !== 'undefined') state.focusMode = true;
    bridge?.setFocusMode?.(true);
    bridge?.focusInput?.(true);
    window.setNovaMood?.('warrior');
    window.audioHaptics?.playWoodTap?.();
    if (typeof render === 'function') render();
    if (typeof positionIsland === 'function') positionIsland();
    window.dispatchEvent(new CustomEvent('island:focus', { detail: { active: true } }));
    setTimeout(() => {
      if (!focusState.active && omniboxInput) {
        omniboxInput.focus();
      }
    }, 60);
  }

  function hideFocusMode() {
    if (typeof state !== 'undefined') state.focusMode = false;
    bridge?.setFocusMode?.(false);
    bridge?.focusInput?.(false);
    window.setNovaMood?.(typeof window.getNovaDefaultState === 'function' ? window.getNovaDefaultState() : 'idle');
    if (typeof render === 'function') render();
    if (typeof positionIsland === 'function') positionIsland();
    window.dispatchEvent(new CustomEvent('island:focus', { detail: { active: false } }));
  }

  function toggleFocusMode() {
    if (state.focusMode) {
      hideFocusMode();
    } else {
      showFocusMode();
    }
  }

  // Toggle Deep Focus via single IPC call with real OS status verification
  async function setDeepFocus(enabled, { silent = false } = {}) {
    const desired = !!enabled;
    const isAr = (window.state?.features?.appLang || 'ar') === 'ar';
    if (bridge?.setDeepFocus) {
      try {
        const res = await bridge.setDeepFocus(desired);
        const ok = (typeof res === 'boolean') ? (res === desired || !desired) : !!res?.ok;
        if (!ok) {
          const errMsg = res?.error || (isAr ? 'تعذّر تفعيل التركيز العميق على هذا المنفذ' : 'Failed to toggle Deep Focus');
          focusState.deepFocus = false;
          saveState();
          if (typeof showToast === 'function') {
            showToast('alert', isAr ? 'تعذر التفعيل' : 'Deep Focus Failed', errMsg, 0, 5000);
          }
          return { ok: false, error: errMsg };
        }
        focusState.deepFocus = typeof res?.active === 'boolean' ? res.active : desired;
      } catch (err) {
        focusState.deepFocus = false;
        saveState();
        return { ok: false, error: err?.message || String(err) };
      }
    } else {
      focusState.deepFocus = desired;
    }

    saveState();
    const banner = $('#nf-dash-deep-toggle');
    if (banner) {
      banner.classList.toggle('active', focusState.deepFocus);
      banner.setAttribute('aria-checked', focusState.deepFocus ? 'true' : 'false');
    }

    if (!silent) {
      if (focusState.deepFocus) {
        if (typeof window.playScene === 'function') {
          window.playScene({
            who: 'nova',
            props: ['band'],
            arms: 'fold',
            tone: 'coral',
            badge: isAr ? 'التركيز العميق' : 'Deep Focus',
            title: isAr ? 'التركيز العميق مفعّل' : 'Deep Focus Enabled',
            sub: isAr ? 'تم تفعيل حماية المشتتات أثناء هذه الجلسة' : 'Distraction blocking is active',
            ms: 4000
          });
        } else if (typeof showToast === 'function') {
          showToast('lock', isAr ? 'التركيز العميق' : 'Deep Focus', isAr ? 'تم تفعيل حماية المشتتات' : 'Distraction blocking active', 0, 3500);
        }
      } else if (typeof showToast === 'function') {
        showToast('done', isAr ? 'تم إيقاف التركيز العميق' : 'Deep Focus Off', isAr ? 'تمت استعادة الوصول المعتاد' : 'Normal access restored', 0, 2500);
      }
    }
    return { ok: true, active: focusState.deepFocus };
  }

  let lastDistractionToast = 0;
  function triggerDistractionAlert(appTitle) {
    const now = Date.now();
    if (now - lastDistractionToast < 8000) return;
    lastDistractionToast = now;
    const isAr = (window.state?.features?.appLang || 'ar') === 'ar';
    if (typeof window.playScene === 'function') {
      window.playScene({
        who: 'nova',
        tone: 'coral',
        badge: isAr ? 'تشتت ملحوظ' : 'Distraction Paused',
        title: isAr ? 'التركيز العميق نشط' : 'Deep Focus Active',
        sub: isAr
          ? `تم تصغير <bdi dir="ltr"><b>${esc(appTitle.slice(0, 30))}</b></bdi>.. يمكنك المتابعة على خطوتك الآن`
          : `Minimized <bdi dir="ltr"><b>${esc(appTitle.slice(0, 30))}</b></bdi>.. ready to return to your step`,
        ms: 5000,
        lang: isAr ? 'ar' : 'en'
      });
    } else if (typeof showToast === 'function') {
      showToast('lock', isAr ? 'التركيز العميق نشط' : 'Deep Focus Active', isAr ? 'تم إرجاع نافذة المشتت لتسهيل الرجوع لخطوتك' : 'Minimized distracting app', 0, 3500);
    }
  }

  window.neuroFocus = {
    show: showFocusMode,
    hide: hideFocusMode,
    toggle: toggleFocusMode,
    isOpen: () => (typeof state !== 'undefined' ? !!state.focusMode : false),
    completeStep: completeCurrentStep,
    unstick: unstickCurrentStep,
    cancel: cancelCurrentTask,
    togglePomodoro,
    setDeepFocus,
    startStep: (step, opts) => _focusActions?.startFocusSession?.(step, opts),
    onPrayerTime: () => _focusActions?.onPrayerTime?.(),
    addIdea: (text) => _focusActions?.addIdea?.(text),
    getIdeas: () => (_focusActions?.getIdeas?.() || []),
    convertIdeaToTask: (id) => _focusActions?.convertIdeaToTask?.(id),
    applyLang: (lang) => _focusActions?.applyFocusLang?.(lang),
    get state() { return focusState; },
    get settings() { return focusSettings; },
    updateSettings(cfg) {
      focusSettings = { ...focusSettings, ...cfg };
      saveState();
    }
  };

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.focusMode) {
      hideFocusMode();
    }
  });

  loadState();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initUI();
    });
  } else {
    initUI();
  }
})();
