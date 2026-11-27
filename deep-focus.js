// deep-focus.js - PAC Server & Distraction Blocker for HyperNova
const http = require('http');

let pacServer = null;
const PAC_PORT = 28472;
const PAC_HOST = '127.0.0.1';
const PAC_URL = `http://${PAC_HOST}:${PAC_PORT}/blocker.pac`;

const BLOCKED_DOMAINS = [
  'youtube.com', 'facebook.com', 'instagram.com', 'tiktok.com',
  'twitter.com', 'x.com', 'reddit.com', 'netflix.com', 'twitch.tv',
  'discord.com', 'web.telegram.org'
];

let activeRules = [...BLOCKED_DOMAINS];
let currentPacBody = '';

function tryLoadShieldFromSettings() {
  try {
    if (!process.versions || !process.versions.electron) return null;
    const settings = require('./settings');
    const cfg = settings.load('focus-shield.json', null);
    if (cfg && Array.isArray(cfg.blacklist)) return cfg.blacklist;
  } catch {}
  return null;
}

function normalizeRules(rawList) {
  const source = Array.isArray(rawList) ? rawList : BLOCKED_DOMAINS;
  const domains = [];
  const labels = [];
  const seen = new Set();

  for (const raw of source) {
    let entry = String(raw || '').trim().toLowerCase();
    if (!entry) continue;
    entry = entry.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#:\s]/)[0];
    if (!entry || seen.has(entry)) continue;
    seen.add(entry);
    if (entry.includes('.')) {
      domains.push(entry);
    } else if (entry.length >= 3) {
      labels.push(entry);
    }
  }
  return { domains, labels };
}

function buildPac(rawList = activeRules) {
  const { domains, labels } = normalizeRules(rawList);
  return `function FindProxyForURL(url, host) {
  var h = (host || "").toLowerCase();
  if (!h || h === "127.0.0.1" || h === "localhost") return "DIRECT";
  var domains = ${JSON.stringify(domains)};
  for (var i = 0; i < domains.length; i++) {
    var d = domains[i];
    if (h === d || dnsDomainIs(h, "." + d) || shExpMatch(h, "*." + d)) {
      return "PROXY ${PAC_HOST}:${PAC_PORT}";
    }
  }
  var labels = ${JSON.stringify(labels)};
  for (var j = 0; j < labels.length; j++) {
    var lbl = labels[j];
    if (h === lbl || shExpMatch(h, lbl + ".*") || shExpMatch(h, "*." + lbl + ".*")) {
      return "PROXY ${PAC_HOST}:${PAC_PORT}";
    }
  }
  return "DIRECT";
}`;
}

function setBlockedDomains(list) {
  if (Array.isArray(list)) {
    activeRules = [...list];
  } else {
    const disk = tryLoadShieldFromSettings();
    activeRules = Array.isArray(disk) ? disk : [...BLOCKED_DOMAINS];
  }
  currentPacBody = buildPac(activeRules);
  return [...activeRules];
}

// Refresh initial list safely if Electron settings already initialized
currentPacBody = buildPac(activeRules);

function startPacServer(domainsOverride) {
  if (Array.isArray(domainsOverride)) {
    setBlockedDomains(domainsOverride);
  } else {
    setBlockedDomains(tryLoadShieldFromSettings());
  }

  if (pacServer && pacServer.listening) {
    return Promise.resolve({ ok: true, port: PAC_PORT, url: PAC_URL });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    try {
      const srv = http.createServer((req, res) => {
        if (req.url && !req.url.split('?')[0].endsWith('.pac')) {
          res.writeHead(403, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache, no-store'
          });
          res.end(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <title>وضع التركيز العميق مفعّل</title>
  <style>
    body { background: #0f0f14; color: #fff; font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; text-align: center; }
    .box { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 20px; padding: 36px 44px; max-width: 480px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
    .shield-ico { width: 42px; height: 42px; color: #38bdf8; margin: 0 auto 14px; display: block; }
    h1 { color: #38bdf8; font-size: 21px; margin: 0 0 12px; }
    p { color: rgba(255,255,255,0.75); font-size: 14px; line-height: 1.6; margin: 0; }
  </style>
</head>
<body>
  <div class="box">
    <svg class="shield-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><rect x="9" y="10.5" width="6" height="4.5" rx="1"/><path d="M10.2 10.5V9a1.8 1.8 0 0 1 3.6 0v1.5"/></svg>
    <h1>جلسة التركيز العميق نشطة</h1>
    <p>هذا الموقع ضمن قائمة التشتت المحجوبة حالياً حتى نهاية الجلسة. يمكنك إيقاف الحجب بنقرة واحدة من الجزيرة في أي وقت.</p>
  </div>
</body>
</html>`);
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'application/x-ns-proxy-autoconfig',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Access-Control-Allow-Origin': '*'
        });
        res.end(currentPacBody || buildPac(activeRules));
      });

      srv.on('connect', (_req, socket) => {
        try {
          socket.write('HTTP/1.1 403 Blocked by HyperNova Deep Focus\r\nConnection: close\r\n\r\n');
          socket.destroy();
        } catch {}
      });

      srv.on('error', (err) => {
        console.error('[deep-focus] PAC server error:', err.code || '', err.message);
        if (!settled) {
          try { srv.close(); } catch {}
          if (pacServer === srv) pacServer = null;
          finish({ ok: false, code: err.code || 'LISTEN_ERROR', error: err.message });
        }
      });

      srv.listen(PAC_PORT, PAC_HOST, () => {
        pacServer = srv;
        if (srv.unref) srv.unref();
        console.log(`[deep-focus] PAC blocker server listening on ${PAC_HOST}:${PAC_PORT}`);
        finish({ ok: true, port: PAC_PORT, url: PAC_URL });
      });
    } catch (err) {
      console.error('[deep-focus] PAC server init error:', err.message);
      pacServer = null;
      finish({ ok: false, code: err.code || 'INIT_ERROR', error: err.message });
    }
  });
}

function stopPacServer() {
  if (pacServer) {
    try { pacServer.closeAllConnections?.(); } catch {}
    try { pacServer.close(); } catch {}
    pacServer = null;
    console.log('[deep-focus] PAC server stopped.');
  }
}

module.exports = {
  startPacServer,
  stopPacServer,
  setBlockedDomains,
  buildPac,
  BLOCKED_DOMAINS,
  PAC_PORT,
  PAC_URL,
};
