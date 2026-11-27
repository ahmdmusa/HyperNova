// Drop Shelf Pro: vertical file rows with drag handle, size/type metadata, quick actions
// (Open, Reveal in folder, Copy, Delete), and bidirectional Wi-Fi Phone Link with instant QR code.
(() => {
  const view = $('#v-shelf');
  const itemsEl = $('#shelf-items');
  const count = $('#shelf-count');
  const badge = $('#shelf-badge');
  const clearBtn = $('#shelf-clear');
  const clearLbl = $('#shelf-clear-lbl');
  const copyAllBtn = $('#shelf-copy-all');
  const copyAllLbl = $('#shelf-copy-all-lbl');
  const sendPhoneBtn = $('#shelf-send-phone');
  const sendPhoneLbl = $('#shelf-send-phone-lbl');
  const phoneBanner = $('#shelf-phone-banner');
  const phoneTitle = $('#shelf-phone-title');
  const phoneSub = $('#shelf-phone-sub');
  const connectPhoneBtn = $('#shelf-connect-phone');
  const phoneDismissBtn = $('#shelf-phone-dismiss');
  const qrImg = $('#shelf-qr-img');
  const dragHint = $('#shelf-drag-hint');
  const proTitle = $('#shelf-pro-title');
  const dropTitle = $('#shelf-drop-title');
  const dropSub = $('#shelf-drop-sub');

  let currentItems = [];
  let phoneState = { active: false, url: '', qrSvg: '' };

  const isAr = () => (window.state?.features?.appLang || 'ar') === 'ar';

  const ACTION_ICONS = {
    open: '<svg class="s" viewBox="0 0 24 24" width="13" height="13"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
    folder: '<svg class="s" viewBox="0 0 24 24" width="13" height="13"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/></svg>',
    copy: '<svg class="s" viewBox="0 0 24 24" width="13" height="13"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    del: '<svg class="s" viewBox="0 0 24 24" width="13" height="13"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
    file: '<svg class="s" viewBox="0 0 24 24" width="15" height="15"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  };

  function updateShelfLang() {
    const ar = isAr();
    if (proTitle) proTitle.textContent = ar ? 'الرف الذكي · Drop Shelf' : 'Drop Shelf';
    if (sendPhoneLbl) sendPhoneLbl.textContent = ar ? 'إرسال للهاتف' : 'Send to phone';
    if (copyAllLbl) copyAllLbl.textContent = ar ? 'نسخ الكل' : 'Copy all';
    if (clearLbl) clearLbl.textContent = ar ? 'مسح' : 'Clear';
    if (dragHint) {
      dragHint.textContent = ar
        ? 'اسحب أي ملف إلى سطح المكتب أو أي مجلد أو تطبيق يقبل الملفات.'
        : 'Drag a file out to your desktop, a folder, or an app that accepts files.';
    }
    if (dropTitle) dropTitle.textContent = ar ? 'إفلات الملفات هنا · Drop Shelf Pro' : 'Drop files here · Drop Shelf Pro';
    if (dropSub) {
      dropSub.textContent = ar
        ? 'اسحب الملفات إلى الجزيرة للاحتفاظ بها أو إرسالها لهاتفك فوراً عبر Wi-Fi.'
        : 'Park files on the notch, drag them out anywhere, or send them to your phone over Wi-Fi.';
    }
    syncPhoneBannerUI();
  }

  function syncPhoneBannerUI() {
    const ar = isAr();
    if (!phoneBanner) return;
    phoneBanner.classList.toggle('is-active', !!phoneState.active);
    if (phoneState.active && phoneState.url) {
      if (phoneTitle) phoneTitle.textContent = ar ? 'امسح الكود بكاميرا هاتفك (Wi-Fi Direct)' : 'Scan with your phone camera (Wi-Fi Direct)';
      if (phoneSub) {
        phoneSub.innerHTML = `${ar ? 'الرابط المباشر:' : 'Direct link:'} <b dir="ltr" class="shelf-phone-url">${esc(phoneState.url)}</b>`;
      }
      if (qrImg && phoneState.qrSvg) {
        qrImg.src = phoneState.qrSvg;
        qrImg.hidden = false;
      }
      if (connectPhoneBtn) connectPhoneBtn.textContent = ar ? 'نسخ الرابط' : 'Copy link';
    } else {
      if (phoneTitle) phoneTitle.textContent = ar ? 'أرسل هذه الملفات إلى هاتفك' : 'Send these files to your phone';
      if (phoneSub) {
        phoneSub.textContent = ar
          ? 'امسح رمز QR وانقل الملفات بالاتجاهين عبر Wi-Fi. بدون تطبيق أو كابل.'
          : 'Scan a code and move files both ways over Wi-Fi. No app or cable.';
      }
      if (qrImg) qrImg.hidden = true;
      if (connectPhoneBtn) connectPhoneBtn.textContent = ar ? 'ربط الهاتف' : 'Connect phone';
    }
  }

  async function togglePhoneLink(forceOpen = false) {
    if (phoneBanner && phoneBanner.hidden) phoneBanner.hidden = false;
    if (phoneState.active && !forceOpen) {
      await bridge.shelf?.stopPhoneBridge?.();
      phoneState = { active: false, url: '', qrSvg: '' };
      syncPhoneBannerUI();
      return;
    }
    const res = await bridge.shelf?.startPhoneBridge?.();
    if (res && res.ok) {
      phoneState = { active: true, url: res.url, qrSvg: res.qrSvg };
      syncPhoneBannerUI();
      window.audioHaptics?.playWoodTap?.();
    }
  }

  sendPhoneBtn?.addEventListener('click', () => {
    if (phoneBanner) phoneBanner.hidden = false;
    togglePhoneLink(true);
  });

  connectPhoneBtn?.addEventListener('click', () => {
    if (phoneState.active && phoneState.url) {
      bridge.copyText?.(phoneState.url);
      window.audioHaptics?.playWoodTap?.();
      if (typeof showToast === 'function') {
        showToast('copied', isAr() ? 'تم نسخ رابط الهاتف' : 'Phone Link Copied', phoneState.url, 0, 2200);
      }
      return;
    }
    togglePhoneLink(true);
  });

  phoneDismissBtn?.addEventListener('click', async () => {
    if (phoneState.active) {
      await bridge.shelf?.stopPhoneBridge?.();
      phoneState = { active: false, url: '', qrSvg: '' };
      syncPhoneBannerUI();
    } else if (phoneBanner) {
      phoneBanner.hidden = true;
    }
  });

  copyAllBtn?.addEventListener('click', async () => {
    if (!currentItems.length) return;
    const paths = currentItems.map((x) => x.path);
    await bridge.shelf?.copyFiles?.(paths);
    window.audioHaptics?.playWoodTap?.();
    if (typeof showToast === 'function') {
      showToast('copied', isAr() ? 'تم نسخ جميع الملفات' : 'All Files Copied', `${paths.length} ${isAr() ? 'ملفات' : 'files'}`, 0, 2200);
    }
  });

  function renderItems(items) {
    items = Array.isArray(items) ? items : [];
    currentItems = items;
    const ar = isAr();
    updateShelfLang();
    view.classList.toggle('empty-shelf', !items.length);
    badge.classList.toggle('on', items.length > 0);
    if (count) count.textContent = `(${items.length})`;
    if (copyAllBtn) copyAllBtn.disabled = items.length === 0;
    if (clearBtn) clearBtn.disabled = items.length === 0;
    itemsEl.innerHTML = '';

    for (const f of items) {
      const row = document.createElement('div');
      row.className = `file shelf-row ${f.isImage ? 'is-img' : ''}`;
      row.draggable = true;
      row.title = ar
        ? `${f.path}\nانقر للفتح · اسحب الملف خارج الجزيرة للاستخدام`
        : `${f.path}\nClick to open · Drag out to desktop or any app`;

      const extLabel = f.ext || 'FILE';
      const sizeLabel = f.sizeText || '';
      const metaText = sizeLabel ? `FILE • ${sizeLabel}` : extLabel;

      row.innerHTML = `
        <span class="shelf-grip" aria-hidden="true">⋮⋮</span>
        <div class="shelf-file-ico">
          ${f.icon && f.isImage ? `<img src="${f.icon}" alt="">` : ACTION_ICONS.file}
        </div>
        <div class="shelf-file-main">
          <div class="fname" dir="auto">${esc(f.name)}</div>
          <div class="shelf-file-sub" dir="ltr">${esc(metaText)}</div>
        </div>
        <div class="shelf-row-acts">
          <button type="button" class="shelf-act-btn" data-act="open" title="${ar ? 'فتح الملف' : 'Open file'}">${ACTION_ICONS.open}</button>
          <button type="button" class="shelf-act-btn" data-act="folder" title="${ar ? 'إظهار في المجلد' : 'Show in folder'}">${ACTION_ICONS.folder}</button>
          <button type="button" class="shelf-act-btn" data-act="copy" title="${ar ? 'نسخ' : 'Copy'}">${ACTION_ICONS.copy}</button>
          <button type="button" class="shelf-act-btn x" data-act="del" aria-label="Remove ${esc(f.name)}" title="${ar ? 'حذف من الرف' : 'Remove'}">${ACTION_ICONS.del}</button>
        </div>
      `;

      row.addEventListener('click', async (e) => {
        const actBtn = e.target.closest('[data-act]');
        const act = actBtn?.dataset?.act;
        if (act === 'del' || e.target.closest('.x')) {
          bridge.shelf.remove(f.path);
        } else if (act === 'folder') {
          bridge.shelf.reveal(f.path);
        } else if (act === 'copy') {
          await bridge.shelf?.copyFiles?.([f.path]);
          window.audioHaptics?.playWoodTap?.();
          if (typeof showToast === 'function') {
            showToast('copied', ar ? 'تم نسخ الملف' : 'File Copied', f.name, 0, 2000);
          }
        } else {
          bridge.shelf.open(f.path);
        }
      });

      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        bridge.shelf.reveal(f.path);
      });

      row.addEventListener('dragstart', (e) => {
        e.preventDefault();
        internalDrag = true;
        bridge.shelf.startDrag(f.path);
      });

      itemsEl.append(row);
    }
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', () => bridge.shelf.clear());
  }

  window.addEventListener('island:features', (e) => {
    if (e.detail?.appLang) {
      updateShelfLang();
      renderItems(currentItems);
    }
  });

  updateShelfLang();
  bridge.onShelf(renderItems);
  if (bridge.shelf?.list) bridge.shelf.list().then(renderItems);
})();
