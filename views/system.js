// System tab: weather (also in the header), CPU / memory meters, clipboard history.
(() => {
  const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const CLOUD_BACK = '<path class="wx-cloud-back" d="M16.5 18H9a5.8 5.8 0 0 1-.8-11.54A6.2 6.2 0 0 1 19.6 8.6a3.8 3.8 0 0 1-3.1 9.4Z"/>';
  const CLOUD_MAIN = '<path class="wx-cloud-main" d="M17.2 18.6H8.6a5.4 5.4 0 0 1-.7-10.75A5.9 5.9 0 0 1 19.1 9.8a3.6 3.6 0 0 1-1.9 8.8Z"/>';
  const CLOUD_PRECIP = '<path class="wx-cloud-main" d="M17.2 14.8H8.4a4.9 4.9 0 0 1-.6-9.76 5.4 5.4 0 0 1 10.3 1.78 3.3 3.3 0 0 1-.9 7.98Z"/>';
  const WX = {
    sun: {
      label: 'Clear',
      labelAr: 'مشمس وصافٍ',
      svg:
        '<g class="wx-scene wx-scene-sun">' +
          '<g class="wx-sun-rays"><path d="M12 2.2v2.1M12 19.7v2.1M4.9 4.9l1.5 1.5M17.6 17.6l1.5 1.5M2.2 12h2.1M19.7 12h2.1M6.4 17.6l-1.5 1.5M19.1 4.9l-1.5 1.5"/></g>' +
          '<circle class="wx-sun-halo" cx="12" cy="12" r="6.3"/>' +
          '<circle class="wx-sun-core" cx="12" cy="12" r="4.3"/>' +
        '</g>',
    },
    moon: {
      label: 'Clear Night',
      labelAr: 'سماء صافية',
      svg:
        '<g class="wx-scene wx-scene-moon">' +
          '<path class="wx-moon-body" d="M17.8 14.2A6.9 6.9 0 0 1 8.8 5.2a7.1 7.1 0 1 0 9 9Z"/>' +
          '<path class="wx-star s1" d="M17.5 4.2l.45 1.15 1.15.45-1.15.45-.45 1.15-.45-1.15-1.15-.45 1.15-.45Z"/>' +
          '<circle class="wx-star s2" cx="20.2" cy="9.2" r="0.85"/>' +
          '<circle class="wx-star s3" cx="13.8" cy="3.8" r="0.7"/>' +
        '</g>',
    },
    partly: {
      label: 'Partly Cloudy',
      labelAr: 'غائم جزئياً',
      svg:
        '<g class="wx-scene wx-scene-partly">' +
          '<g class="wx-sun-peek">' +
            '<g class="wx-sun-rays"><path d="M14.8 2.4v1.7M19.6 4.4l-1.2 1.2M21.4 9.2h-1.7M10.1 4.3l1.1 1.1"/></g>' +
            '<circle class="wx-sun-core" cx="15.2" cy="9" r="3.4"/>' +
          '</g>' +
          '<path class="wx-cloud-main" d="M15.4 19.6H7.6a4.4 4.4 0 0 1-.4-8.78 4.8 4.8 0 0 1 9.1 1.48 3.2 3.2 0 0 1-.9 7.3Z"/>' +
        '</g>',
    },
    cloud: {
      label: 'Cloudy',
      labelAr: 'غائم',
      svg: `<g class="wx-scene wx-scene-cloud">${CLOUD_BACK}${CLOUD_MAIN}</g>`,
    },
    fog: {
      label: 'Foggy',
      labelAr: 'ضباب خفيف',
      svg:
        `<g class="wx-scene wx-scene-fog">${CLOUD_PRECIP}` +
          '<path class="wx-mist m1" d="M5 17.5h14"/>' +
          '<path class="wx-mist m2" d="M6.8 20.5h10.4"/>' +
        '</g>',
    },
    rain: {
      label: 'Rain',
      labelAr: 'أمطار',
      svg:
        `<g class="wx-scene wx-scene-rain">${CLOUD_PRECIP}` +
          '<line class="wx-drop d1" x1="9" y1="16.4" x2="7.7" y2="20.4"/>' +
          '<line class="wx-drop d2" x1="13" y1="16.4" x2="11.7" y2="21"/>' +
          '<line class="wx-drop d3" x1="16.8" y1="16.4" x2="15.5" y2="20.2"/>' +
        '</g>',
    },
    snow: {
      label: 'Snow',
      labelAr: 'ثلوج',
      svg:
        `<g class="wx-scene wx-scene-snow">${CLOUD_PRECIP}` +
          '<circle class="wx-flake f1" cx="8.5" cy="17.8" r="1.05"/>' +
          '<circle class="wx-flake f2" cx="12.5" cy="19.6" r="1.15"/>' +
          '<circle class="wx-flake f3" cx="16.4" cy="17.5" r="1"/>' +
        '</g>',
    },
    storm: {
      label: 'Thunderstorm',
      labelAr: 'عاصفة رعدية',
      svg:
        `<g class="wx-scene wx-scene-storm">${CLOUD_PRECIP}` +
          '<path class="wx-bolt" d="m13 13.8-2.4 4.1h2.7l-1.4 3.7 4-4.7h-2.8Z"/>' +
          '<line class="wx-drop d1" x1="7.8" y1="16.6" x2="6.8" y2="19.8"/>' +
        '</g>',
    },
  };

  let lastWeather = null;

  function wxKind(code, isDay) {
    if (code === 0) return isDay ? 'sun' : 'moon';
    if (code <= 2) return isDay ? 'partly' : 'cloud';
    if (code === 3) return 'cloud';
    if (code === 45 || code === 48) return 'fog';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 95) return 'storm';
    return 'rain';
  }

  function formatWxHour(h24, idx, isAr, longFmt = false) {
    if (idx === 0) return isAr ? 'الآن' : 'Now';
    const n = ((Number(h24) || 0) % 24 + 24) % 24;
    const h12 = n % 12 || 12;
    const isPm = n >= 12;
    if (longFmt) {
      return isAr ? `${h12}:00 ${isPm ? 'م' : 'ص'}` : `${h12}:00 ${isPm ? 'PM' : 'AM'}`;
    }
    return isAr ? `${h12}${isPm ? 'م' : 'ص'}` : `${h12}${isPm ? 'p' : 'a'}`;
  }

  function renderWeatherDetail(w = lastWeather) {
    const overlay = $('#wx-detail-overlay');
    const grid = $('#wx-detail-grid');
    if (!overlay || !grid || !w) return;
    const isAr = (window.state?.features?.appLang || 'ar') === 'ar';
    const kind = wxKind(w.code, w.isDay);
    const info = WX[kind] || WX.sun;
    const descText = isAr ? (info.labelAr || info.label) : info.label;
    overlay.dataset.wx = kind;
    const ico = $('#wx-detail-ico');
    if (ico) ico.innerHTML = info.svg;
    const heading = $('#wx-detail-heading');
    if (heading) heading.textContent = isAr ? 'توقعات الـ 12 ساعة القادمة' : '12-Hour Detailed Forecast';
    const cityEl = $('#wx-detail-city');
    if (cityEl) cityEl.textContent = w.city || '';
    const summaryEl = $('#wx-detail-summary');
    if (summaryEl) {
      const feels = w.feelsLike ?? w.temp;
      const rh = w.humidity ?? 0;
      const wind = w.wind ?? 0;
      summaryEl.textContent = isAr
        ? `${w.temp}° ${descText} · المحسوسة ${feels}° · رطوبة ${rh}% · رياح ${wind} كم/س`
        : `${w.temp}° ${descText} · Feels ${feels}° · RH ${rh}% · ${wind} km/h`;
    }
    const items = Array.isArray(w.hourly) ? w.hourly.slice(0, 12) : [];
    if (!items.length) {
      grid.innerHTML = `<div class="wx-detail-empty">${isAr ? 'جاري جلب توقعات الـ 12 ساعة القادمة…' : 'Hourly forecast will appear once synced…'}</div>`;
      return;
    }
    grid.innerHTML = items.map((h, idx) => {
      const hk = wxKind(h.code, h.isDay);
      const hi = WX[hk] || WX.sun;
      const hDesc = isAr ? (hi.labelAr || hi.label) : hi.label;
      return `
        <div class="wx-d-card${idx === 0 ? ' now' : ''}" data-wx="${hk}">
          <div class="wx-d-time">${formatWxHour(h.hour24, idx, isAr, true)}</div>
          <div class="wx-d-main">
            <svg class="s wx-svg" viewBox="0 0 24 24">${hi.svg}</svg>
            <b class="wx-d-temp">${h.temp}°</b>
          </div>
          <div class="wx-d-desc" title="${escHtml(hDesc)}">${escHtml(hDesc)}</div>
          <div class="wx-d-stats">
            <span title="${isAr ? 'احتمال الأمطار' : 'Precipitation'}"><svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>${h.pop}%</span>
            <span title="${isAr ? 'الرطوبة' : 'Humidity'}">${isAr ? 'ر' : 'H'} ${h.humidity}%</span>
            <span title="${isAr ? 'الرياح' : 'Wind'}">${h.wind}${isAr ? 'كم' : 'k'}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderWeather(w) {
    if (!w) return;
    lastWeather = w;
    const isAr = (window.state?.features?.appLang || 'ar') === 'ar';
    const kind = wxKind(w.code, w.isDay);
    const info = WX[kind] || WX.sun;
    const descText = isAr ? (info.labelAr || info.label) : info.label;
    const card = $('#wx-card');
    card.dataset.wx = kind;
    card.classList.toggle('night', !w.isDay);
    card.classList.toggle('cloudy', ['cloud', 'fog', 'rain', 'snow', 'storm'].includes(kind));
    $('#wx-ico').innerHTML = info.svg;
    $('#wx-temp').textContent = `${w.temp}°`;
    $('#wx-desc').textContent = descText;
    const metaEl = $('#wx-meta');
    if (metaEl) {
      metaEl.innerHTML =
        (w.city ? `<span class="wx-city-pill" title="${escHtml(w.city)}"><svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg><span>${escHtml(w.city)}</span></span>` : '') +
        `<span class="wx-hl-pill" dir="ltr"><b class="wx-hi">↑${w.hi}°</b><b class="wx-lo">↓${w.lo}°</b></span>`;
    }
    const expandLbl = $('#wx-expand-lbl');
    if (expandLbl) expandLbl.textContent = isAr ? '12 ساعة' : '12h';
    const expandBtn = $('#wx-expand-btn');
    if (expandBtn) expandBtn.title = isAr ? 'عرض تفاصيل الطقس للـ 12 ساعة القادمة' : 'View 12-Hour Detailed Forecast';
    const metricsEl = $('#wx-metrics');
    if (metricsEl) {
      if (w.feelsLike !== undefined || w.humidity !== undefined || w.wind !== undefined) {
        metricsEl.hidden = false;
        const feelsVal = w.feelsLike ?? w.temp;
        metricsEl.innerHTML =
          `<span class="wx-metric-pill" title="${isAr ? 'الإحساس الحراري' : 'Feels like'}">${isAr ? 'شعور' : 'Feels'} <b>${feelsVal}°</b></span>` +
          `<span class="wx-metric-pill wx-metric-hum" title="${isAr ? 'الرطوبة' : 'Humidity'}"><svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg><b>${w.humidity ?? 0}%</b></span>` +
          `<span class="wx-metric-pill wx-metric-wind" title="${isAr ? 'سرعة الرياح' : 'Wind speed'}"><svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2"/><path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/></svg><b>${w.wind ?? 0}</b></span>`;
      } else {
        metricsEl.hidden = true;
      }
    }
    const stripEl = $('#wx-hourly-strip');
    if (stripEl) {
      // Fit 5 hourly forecast slots cleanly inside the 5-column grid (zero half-clipped tail item)
      const items = Array.isArray(w.hourly) ? w.hourly.slice(0, 5) : [];
      if (items.length) {
        stripEl.hidden = false;
        stripEl.innerHTML = items.map((h, idx) => {
          const hk = wxKind(h.code, h.isDay);
          const hi = WX[hk] || WX.sun;
          const hDesc = isAr ? (hi.labelAr || hi.label) : hi.label;
          return (
            `<div class="wx-h-item${idx === 0 ? ' now' : ''}" data-wx="${hk}" title="${formatWxHour(h.hour24, idx, isAr, true)} · ${h.temp}° · ${escHtml(hDesc)} · ${h.pop}%">` +
            `<span class="wx-h-t">${formatWxHour(h.hour24, idx, isAr, false)}</span>` +
            `<svg class="s wx-svg" viewBox="0 0 24 24">${hi.svg}</svg>` +
            `<b class="wx-h-v">${h.temp}°</b>` +
            `${h.pop > 0 ? `<em class="wx-h-p">${h.pop}%</em>` : ''}` +
            `</div>`
          );
        }).join('');
      } else {
        stripEl.hidden = true;
        stripEl.innerHTML = '';
      }
    }
    if (!$('#wx-detail-overlay')?.hidden) renderWeatherDetail(w);
    for (const pill of [$('#i-wx'), $('#v-wx')]) {
      if (!pill) continue;
      pill.hidden = false;
      const s = pill.querySelector('svg'); if (s) s.innerHTML = info.svg;
      const b = pill.querySelector('b'); if (b) b.textContent = `${w.temp}°`;
    }
    const isRainy = kind === 'rain' || kind === 'storm';
    if (isRainy) {
      window.setNovaAmbientProp?.('umbrella');
      window.setNovaProp?.('umbrella');
    } else if (window.getNovaProp?.() === 'umbrella') {
      window.setNovaAmbientProp?.('none');
      window.setNovaProp?.('none');
    }
  }

  function meter(bar, val, v) {
    const pct = Math.round(v * 100);
    bar.style.width = `${pct}%`;
    bar.classList.toggle('warn', v >= 0.7 && v < 0.9);
    bar.classList.toggle('hot', v >= 0.9);
    val.textContent = `${pct}%`;
  }

  bridge.onStats((s) => {
    meter($('#cpu-bar'), $('#cpu-val'), s.cpu);
    meter($('#ram-bar'), $('#ram-val'), s.ram);
    $('#ram-val').title = `${(s.ramUsed / 2 ** 30).toFixed(1)} / ${(s.ramTotal / 2 ** 30).toFixed(1)} GB`;
    if (s.net) {
      const netBar = $('#net-bar');
      if (netBar) {
        netBar.style.width = `${Math.round((s.net.pct || 0) * 100)}%`;
      }
      const rxEl = $('#net-rx');
      const txEl = $('#net-tx');
      if (rxEl) rxEl.textContent = `↓ ${s.net.rxStr || '0 Kbps'}`;
      if (txEl) txEl.textContent = `↑ ${s.net.txStr || '0 Kbps'}`;
      const netVal = $('#net-val');
      if (netVal && (netVal.textContent === 'غير متصل' || netVal.textContent === 'Offline' || netVal.textContent === '…')) {
        const isAr = (window.state?.features?.appLang || 'ar') === 'ar';
        netVal.textContent = isAr ? 'متصل' : 'Connected';
      }
    }
  });

  const clipList = $('#clip-list');
  function renderClips(clips) {
    clips = Array.isArray(clips) ? clips : [];
    clipList.innerHTML = '';
    const isAr = (window.state?.features?.appLang || 'ar') === 'ar';
    if (!clips.length) {
      clipList.innerHTML = `<div class="clip-empty">${isAr ? 'النصوص المنسوخة تظهر هنا تلقائياً' : 'Copied text shows up here'}</div>`;
      return;
    }
    clips.forEach((text, i) => {
      const b = document.createElement('button');
      b.className = 'clip-item';
      b.dir = 'auto';
      b.title = 'Click to copy';
      b.textContent = text.replace(/\s+/g, ' ').trim();
      b.addEventListener('click', () => {
        bridge.system.copyClip(i);
        b.classList.add('copied');
      });
      clipList.append(b);
    });
  }
  $('#clip-clear').addEventListener('click', () => bridge.system.clearClips());

  bridge.onWeather(renderWeather);
  bridge.onClipboard(renderClips);
  bridge.system.snapshot().then((s) => {
    renderClips(s.clips);
    renderWeather(s.weather);
  });

  function updateSysLang() {
    const isAr = (window.state?.features?.appLang || 'ar') === 'ar';
    const txt = document.getElementById('clip-title-txt');
    if (txt) txt.textContent = isAr ? 'سجل الحافظة' : 'Clipboard';
    const btn = document.getElementById('clip-clear');
    if (btn) btn.title = isAr ? 'مسح سجل الحافظة' : 'Clear clipboard history';

    const lblCpu = document.getElementById('lbl-cpu');
    if (lblCpu) lblCpu.textContent = isAr ? 'المعالج' : 'CPU';
    const lblRam = document.getElementById('lbl-ram');
    if (lblRam) lblRam.textContent = isAr ? 'الذاكرة' : 'Memory';
    const lblNet = document.getElementById('lbl-net');
    if (lblNet) lblNet.textContent = isAr ? 'الشبكة' : 'Network';
    const wxDesc = document.getElementById('wx-desc');
    if (wxDesc && wxDesc.textContent.includes('weather')) {
      wxDesc.textContent = isAr ? 'جارٍ تحميل الطقس…' : 'Loading weather…';
    } else if (lastWeather) {
      renderWeather(lastWeather);
    }
    const emptyClip = document.querySelector('.clip-empty');
    if (emptyClip) {
      emptyClip.textContent = isAr ? 'النصوص المنسوخة تظهر هنا تلقائياً' : 'Copied text shows up here';
    }
    const expandLbl = $('#wx-expand-lbl');
    if (expandLbl) expandLbl.textContent = isAr ? '12 ساعة' : '12h';
    if (!$('#wx-detail-overlay')?.hidden) renderWeatherDetail(lastWeather);
  }

  function toggleWeatherOverlay(force) {
    const overlay = $('#wx-detail-overlay');
    if (!overlay) return;
    const nextOpen = typeof force === 'boolean' ? force : overlay.hidden;
    if (nextOpen) {
      renderWeatherDetail(lastWeather);
      overlay.hidden = false;
    } else {
      overlay.hidden = true;
    }
  }

  $('#wx-card')?.addEventListener('click', () => toggleWeatherOverlay(true));
  $('#wx-card')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleWeatherOverlay(true);
    }
  });
  $('#wx-expand-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleWeatherOverlay();
  });
  $('#wx-detail-close')?.addEventListener('click', () => toggleWeatherOverlay(false));
  $('#wx-hourly-strip')?.addEventListener('wheel', (e) => {
    const el = e.currentTarget;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      el.scrollLeft += e.deltaY * 0.85;
    }
  }, { passive: false });
  $('#wx-hourly-strip')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleWeatherOverlay(true);
  });
  window.addEventListener('island:tab', (e) => {
    if (e.detail?.tab !== 'system') toggleWeatherOverlay(false);
  });

  window.addEventListener('island:features', (e) => {
    if (e.detail?.appLang) updateSysLang();
  });
  setTimeout(updateSysLang, 200);
})();
