// prefs/ai-settings.js - Frontend Component for Bring-Your-Own-Key (BYOK) AI Management
// Strictly interfaces via window.prefs.ai or window.nova.ai (never reads raw keys from disk).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AISettings = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function getBridge() {
    if (typeof window !== 'undefined') {
      if (window.prefs && window.prefs.ai) return window.prefs.ai;
      if (window.nova && window.nova.ai) return window.nova.ai;
    }
    return null;
  }

  function isEnglish() {
    return typeof document !== 'undefined' && document.documentElement?.lang === 'en';
  }

  const STR = {
    ar: {
      noBridge: 'جسر الأمان غير متاح.',
      title: 'محرك الذكاء الاصطناعي (Bring Your Own Key)',
      sub: 'استخدم مفتاحك الخاص مجاناً لتفكيك المهام إلى خطوات صغيرة واضحة دون مشاركة بياناتك.',
      badgeEncrypted: 'مفتاحك مشفر محلياً',
      badgeSession: 'جلسة مؤقتة (ذاكرة فقط)',
      badgeEmpty: 'لم يتم إدخال مفتاح',
      providerLbl: 'مزود الخدمة:',
      optGemini: 'Google Gemini (سريع ومجاني)',
      optOpenai: 'OpenAI (ChatGPT)',
      optOllama: 'Ollama (محلي على جهازك)',
      modelLbl: 'اسم النموذج (Model):',
      endpointLbl: 'عنوان الخادم المحلي:',
      keyLbl: 'مفتاح API الخاص بك:',
      keySavedPh: '•••••••••••••••• (محفوظ بأمان)',
      keySavedEncPh: '•••••••••••••••• (محفوظ ومُشفّر)',
      keyEmptyPh: 'أدخل مفتاحك (AIza... أو sk-...)',
      toggleKeyTitle: 'إظهار/إخفاء',
      saveBtn: 'حفظ الإعدادات',
      savingBtn: 'جاري الحفظ...',
      testBtn: 'اختبار الاتصال',
      testingBtn: 'جاري الاختبار...',
      testingMsg: 'جاري إرسال طلب اختبار خفيف للمزود...',
      delBtn: 'مسح المفتاح',
      delConfirm: 'هل أنت متأكد من حذف مفتاح الـ API المشفر نهائياً؟',
      delOk: 'تم مسح المفتاح بنجاح',
      delErr: 'فشل مسح المفتاح: ',
      saveOk: 'تم حفظ وتشفير إعدادات الذكاء الاصطناعي بنجاح',
      saveErr: 'حدث خطأ أثناء الحفظ',
      bridgeErr: 'فشل الاتصال بجسر الأمان',
      testOk: 'الاتصال ناجح تماماً مع',
      testFail: 'فشل الاختبار: ',
      testHint: 'تحقق من المفتاح أو الاتصال',
      secBadge: 'تشفير محلي (DPAPI)',
      secText: 'مفتاحك لا يغادر جهازك',
      geminiLink: 'مفتاح Gemini',
      openaiLink: 'مفتاح OpenAI',
      emptyGoal: 'الهدف فارغ',
      aiUnavail: 'جسر الذكاء الاصطناعي غير متوفر',
      aiFail: 'تعذر استجابة الذكاء الاصطناعي',
      defaultCat: 'مشاريع',
    },
    en: {
      noBridge: 'Security bridge unavailable.',
      title: 'AI Engine (Bring Your Own Key)',
      sub: 'Use your own API key free of charge to break down goals into clear micro-steps locally.',
      badgeEncrypted: 'Encrypted Locally',
      badgeSession: 'Session Only (Memory)',
      badgeEmpty: 'No Key Configured',
      providerLbl: 'Provider:',
      optGemini: 'Google Gemini (Fast & Free)',
      optOpenai: 'OpenAI (ChatGPT)',
      optOllama: 'Ollama (Local on Device)',
      modelLbl: 'Model Name:',
      endpointLbl: 'Local Endpoint URL:',
      keyLbl: 'Your API Key:',
      keySavedPh: '•••••••••••••••• (Safely Stored)',
      keySavedEncPh: '•••••••••••••••• (Encrypted & Saved)',
      keyEmptyPh: 'Enter your API key (AIza... or sk-...)',
      toggleKeyTitle: 'Show/Hide Key',
      saveBtn: 'Save Settings',
      savingBtn: 'Saving...',
      testBtn: 'Test Connection',
      testingBtn: 'Testing...',
      testingMsg: 'Sending lightweight test request to provider...',
      delBtn: 'Remove Key',
      delConfirm: 'Are you sure you want to permanently remove the encrypted API key?',
      delOk: 'API key removed successfully',
      delErr: 'Failed to remove key: ',
      saveOk: 'AI settings encrypted and saved successfully',
      saveErr: 'Failed to save settings',
      bridgeErr: 'Security bridge communication error',
      testOk: 'Connection verified with',
      testFail: 'Test failed: ',
      testHint: 'Check API key or network connection',
      secBadge: 'Local Encryption (DPAPI)',
      secText: 'Your key never leaves your device',
      geminiLink: 'Gemini Key',
      openaiLink: 'OpenAI Key',
      emptyGoal: 'Goal is empty',
      aiUnavail: 'AI bridge unavailable',
      aiFail: 'AI response failed',
      defaultCat: 'Projects',
    },
  };

  const PROVIDER_DEFAULTS = {
    gemini: { model: 'gemini-2.5-flash', label: 'Google Gemini', endpoint: '' },
    openai: { model: 'gpt-4o-mini', label: 'OpenAI (GPT-4o mini)', endpoint: '' },
    ollama: { model: 'llama3.2', label: 'Ollama (Local)', endpoint: 'http://127.0.0.1:11434' },
  };

  /**
   * Renders the complete BYOK settings card inside any container element.
   */
  async function renderAISettings(container) {
    if (!container) return;
    const t = STR[isEnglish() ? 'en' : 'ar'];

    const bridge = getBridge();
    if (!bridge) {
      container.innerHTML = `<p class="error">${t.noBridge}</p>`;
      return;
    }

    let currentConfig = {
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      customEndpoint: '',
      hasKey: false,
      isEncrypted: false,
      encryptionAvailable: true,
    };

    try {
      const res = await bridge.getConfig();
      if (res && res.ok && res.data) {
        currentConfig = { ...currentConfig, ...res.data };
      }
    } catch (e) {
      console.warn('[AI Settings] Could not load config:', e);
    }

    container.innerHTML = `
      <div class="ai-byok-card">
        <!-- Header & Status Badge -->
        <div class="ai-byok-head">
          <div>
            <b class="ai-byok-title">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/><line x1="8" y1="16" x2="8.01" y2="16"/><line x1="16" y1="16" x2="16.01" y2="16"/></svg>
              <span>${t.title}</span>
            </b>
            <small class="ai-byok-sub">${t.sub}</small>
          </div>
          <span id="ai-status-badge" class="ai-byok-badge">
            ${currentConfig.hasKey
              ? (currentConfig.isEncrypted ? t.badgeEncrypted : t.badgeSession)
              : t.badgeEmpty}
          </span>
        </div>

        <!-- Provider Selection -->
        <div class="ai-byok-grid-row">
          <label>${t.providerLbl}</label>
          <select id="ai-select-provider" class="ai-byok-input">
            <option value="gemini" ${currentConfig.provider === 'gemini' ? 'selected' : ''}>${t.optGemini}</option>
            <option value="openai" ${currentConfig.provider === 'openai' ? 'selected' : ''}>${t.optOpenai}</option>
            <option value="ollama" ${currentConfig.provider === 'ollama' ? 'selected' : ''}>${t.optOllama}</option>
          </select>
        </div>

        <!-- Model Name -->
        <div class="ai-byok-grid-row">
          <label>${t.modelLbl}</label>
          <input type="text" id="ai-input-model" class="ai-byok-input" value="${currentConfig.model || ''}" placeholder="gemini-2.5-flash" style="direction:ltr;">
        </div>

        <!-- Custom Endpoint (Ollama / Proxy) -->
        <div id="ai-endpoint-row" class="ai-byok-grid-row" style="display:${currentConfig.provider === 'ollama' ? 'grid' : 'none'};">
          <label>${t.endpointLbl}</label>
          <input type="text" id="ai-input-endpoint" class="ai-byok-input" value="${currentConfig.customEndpoint || ''}" placeholder="http://127.0.0.1:11434" style="direction:ltr;">
        </div>

        <!-- API Key Input -->
        <div id="ai-key-row" class="ai-byok-grid-row" style="display:${currentConfig.provider === 'ollama' ? 'none' : 'grid'};">
          <label>${t.keyLbl}</label>
          <div style="position:relative; display:flex; align-items:center;" dir="ltr">
            <input type="password" id="ai-input-key" class="ai-byok-input" placeholder="${currentConfig.hasKey ? t.keySavedPh : t.keyEmptyPh}" style="padding-right:36px; direction:ltr;">
            <button type="button" id="ai-btn-toggle-key" style="position:absolute; right:8px; background:none; border:none; color:var(--text-2); cursor:pointer; display:inline-flex; align-items:center;" title="${t.toggleKeyTitle}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg></button>
          </div>
        </div>

        <!-- Action Buttons -->
        <div class="ai-byok-actions">
          <button type="button" id="ai-btn-save" class="ai-byok-btn-save">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
            <span>${t.saveBtn}</span>
          </button>
          <button type="button" id="ai-btn-test" class="ai-byok-btn-test">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
            <span>${t.testBtn}</span>
          </button>
          <button type="button" id="ai-btn-delete" class="ai-byok-btn-del" ${currentConfig.hasKey ? '' : 'disabled'}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            <span>${t.delBtn}</span>
          </button>
        </div>

        <!-- Result / Feedback Banner -->
        <div id="ai-feedback-msg" style="display:none; font-size:12px; padding:8px 12px; border-radius:8px;"></div>

        <!-- Compact Security & Key Links -->
        <div class="ai-byok-sec">
          <span style="display:inline-flex; align-items:center; gap:5px;"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> <b>${t.secBadge}</b> · ${t.secText}</span>
          <div style="display:flex; gap:12px;">
            <a href="https://aistudio.google.com/app/apikey" target="_blank" style="color:var(--accent); text-decoration:none; font-size:10.5px;">${t.geminiLink}</a>
            <a href="https://platform.openai.com/api-keys" target="_blank" style="color:var(--accent); text-decoration:none; font-size:10.5px;">${t.openaiLink}</a>
          </div>
        </div>
      </div>
    `;

    // Elements
    const badge = container.querySelector('#ai-status-badge');
    const selectProvider = container.querySelector('#ai-select-provider');
    const inputModel = container.querySelector('#ai-input-model');
    const inputEndpoint = container.querySelector('#ai-input-endpoint');
    const inputKey = container.querySelector('#ai-input-key');
    const endpointRow = container.querySelector('#ai-endpoint-row');
    const keyRow = container.querySelector('#ai-key-row');
    const btnToggleKey = container.querySelector('#ai-btn-toggle-key');
    const btnSave = container.querySelector('#ai-btn-save');
    const btnTest = container.querySelector('#ai-btn-test');
    const btnDelete = container.querySelector('#ai-btn-delete');
    const feedback = container.querySelector('#ai-feedback-msg');

    const EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_OFF_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
    const SAVE_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>';
    const BOLT_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>';

    function updateBadgeStyle(cfg) {
      if (cfg.hasKey) {
        if (cfg.isEncrypted) {
          badge.style.background = 'rgba(16, 185, 129, 0.18)';
          badge.style.color = '#10b981';
          badge.style.border = '1px solid rgba(16, 185, 129, 0.4)';
          badge.textContent = t.badgeEncrypted;
        } else {
          badge.style.background = 'rgba(245, 158, 11, 0.18)';
          badge.style.color = '#d97706';
          badge.style.border = '1px solid rgba(245, 158, 11, 0.4)';
          badge.textContent = t.badgeSession;
        }
        btnDelete.disabled = false;
      } else {
        badge.style.background = 'rgba(255, 255, 255, 0.06)';
        badge.style.color = 'var(--text-3)';
        badge.style.border = '1px solid var(--stroke)';
        badge.textContent = t.badgeEmpty;
        btnDelete.disabled = true;
      }
    }

    updateBadgeStyle(currentConfig);

    selectProvider.addEventListener('change', () => {
      const p = selectProvider.value;
      const def = PROVIDER_DEFAULTS[p];
      if (def) {
        inputModel.value = def.model;
        inputModel.placeholder = def.model;
        if (def.endpoint) inputEndpoint.value = def.endpoint;
      }
      if (p === 'ollama') {
        endpointRow.style.display = 'grid';
        keyRow.style.display = 'none';
      } else {
        endpointRow.style.display = 'none';
        keyRow.style.display = 'grid';
      }
    });

    btnToggleKey.addEventListener('click', () => {
      if (inputKey.type === 'password') {
        inputKey.type = 'text';
        btnToggleKey.innerHTML = EYE_OFF_SVG;
      } else {
        inputKey.type = 'password';
        btnToggleKey.innerHTML = EYE_OPEN_SVG;
      }
    });

    function showFeedback(msg, type) {
      feedback.style.display = 'block';
      feedback.textContent = msg;
      if (type === 'success') {
        feedback.style.background = 'rgba(16, 185, 129, 0.15)';
        feedback.style.color = '#34d399';
        feedback.style.border = '1px solid rgba(16, 185, 129, 0.3)';
      } else if (type === 'error') {
        feedback.style.background = 'rgba(239, 68, 68, 0.15)';
        feedback.style.color = '#f87171';
        feedback.style.border = '1px solid rgba(239, 68, 68, 0.3)';
      } else {
        feedback.style.background = 'rgba(59, 130, 246, 0.15)';
        feedback.style.color = '#60a5fa';
        feedback.style.border = '1px solid rgba(59, 130, 246, 0.3)';
      }
    }

    btnSave.addEventListener('click', async () => {
      btnSave.disabled = true;
      btnSave.textContent = t.savingBtn;

      const payload = {
        provider: selectProvider.value,
        model: inputModel.value.trim(),
        customEndpoint: inputEndpoint.value.trim(),
      };

      if (inputKey.value.trim().length > 0) {
        payload.key = inputKey.value.trim();
      }

      try {
        const res = await bridge.saveConfig(payload);
        if (res && res.ok && res.data) {
          currentConfig = res.data;
          updateBadgeStyle(currentConfig);
          inputKey.value = '';
          inputKey.placeholder = t.keySavedEncPh;
          showFeedback(t.saveOk, 'success');
        } else {
          showFeedback(res?.error?.message || t.saveErr, 'error');
        }
      } catch (err) {
        showFeedback(err.message || t.bridgeErr, 'error');
      } finally {
        btnSave.disabled = false;
        btnSave.innerHTML = `${SAVE_SVG}<span>${t.saveBtn}</span>`;
      }
    });

    btnTest.addEventListener('click', async () => {
      btnTest.disabled = true;
      btnTest.textContent = t.testingBtn;
      showFeedback(t.testingMsg, 'info');

      const testPayload = {
        provider: selectProvider.value,
        model: inputModel.value.trim(),
        customEndpoint: inputEndpoint.value.trim(),
      };

      if (inputKey.value.trim().length > 0) {
        testPayload.key = inputKey.value.trim();
      }

      try {
        const res = await bridge.testKey(testPayload);
        if (res && res.ok) {
          showFeedback(`${t.testOk} ${testPayload.provider} (${res.data.model})`, 'success');
        } else {
          showFeedback(`${t.testFail}${res?.error?.message || t.testHint}`, 'error');
        }
      } catch (err) {
        showFeedback(`${t.testFail}${err.message}`, 'error');
      } finally {
        btnTest.disabled = false;
        btnTest.innerHTML = `${BOLT_SVG}<span>${t.testBtn}</span>`;
      }
    });

    btnDelete.addEventListener('click', async () => {
      if (!confirm(t.delConfirm)) return;
      btnDelete.disabled = true;
      try {
        const res = await bridge.deleteKey();
        if (res && res.ok && res.data) {
          currentConfig = res.data;
          updateBadgeStyle(currentConfig);
          inputKey.value = '';
          inputKey.placeholder = t.keyEmptyPh;
          showFeedback(t.delOk, 'info');
        }
      } catch (err) {
        showFeedback(t.delErr + err.message, 'error');
      } finally {
        btnDelete.disabled = false;
      }
    });
  }

  /**
   * Helper function for the Focus view to decompose a goal.
   * If AI fails or is not configured, automatically degrades gracefully to the offline heuristics engine.
   */
  async function breakdownGoal(goal, addTaskCallback, fallbackEngineCallback) {
    const t = STR[isEnglish() ? 'en' : 'ar'];
    if (!goal || typeof goal !== 'string' || !goal.trim()) {
      return { ok: false, error: t.emptyGoal };
    }

    const bridge = getBridge();
    if (!bridge || !bridge.breakdown) {
      if (typeof fallbackEngineCallback === 'function') {
        return fallbackEngineCallback(goal);
      }
      return { ok: false, error: t.aiUnavail };
    }

    try {
      const res = await bridge.breakdown(goal.trim());
      if (res && res.ok && Array.isArray(res.data) && res.data.length > 0) {
        if (typeof addTaskCallback === 'function') {
          for (const step of res.data) {
            addTaskCallback(step.title, step.category || t.defaultCat);
          }
        }
        return { ok: true, count: res.data.length, data: res.data };
      } else {
        const errMsg = res?.error?.message || t.aiFail;
        console.warn('[AI Breakdown] Degrading gracefully to offline heuristics:', errMsg);
        if (typeof fallbackEngineCallback === 'function') {
          return fallbackEngineCallback(goal);
        }
        return { ok: false, error: errMsg };
      }
    } catch (err) {
      console.warn('[AI Breakdown] Network/Execution error, using fallback:', err);
      if (typeof fallbackEngineCallback === 'function') {
        return fallbackEngineCallback(goal);
      }
      return { ok: false, error: err.message };
    }
  }

  return {
    renderAISettings,
    breakdownGoal,
    getBridge,
  };
});
