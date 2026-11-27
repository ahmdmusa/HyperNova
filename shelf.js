// File shelf: files dropped on the island, kept as paths (nothing is copied).
// Drop Shelf Pro: also includes a local Wi-Fi Phone Link HTTP server + SVG QR code generator
// so users can scan a code and transfer files both ways (PC <-> Phone) over Wi-Fi without cables.
const fs = require('fs');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const { app, shell, nativeImage, clipboard } = require('electron');
const settings = require('./settings');

const MAX_ITEMS = 24;
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico'];
let items = settings.load('shelf.json', []).filter((p) => typeof p === 'string' && fs.existsSync(p));
const icons = new Map();
let onShelfChangeCb = null;

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function iconFor(p) {
  if (!icons.has(p)) {
    let img = nativeImage.createEmpty();
    const ext = path.extname(p).toLowerCase();
    if (IMAGE_EXTS.includes(ext)) {
      try {
        const realImg = nativeImage.createFromPath(p);
        if (!realImg.isEmpty()) {
          img = realImg.resize({ width: 96, height: 96, quality: 'good' });
        }
      } catch (e) {}
    }
    if (img.isEmpty()) {
      try {
        img = await app.getFileIcon(p, { size: 'normal' });
      } catch {}
    }
    if (icons.size >= 30) {
      const first = icons.keys().next().value;
      if (first !== undefined) icons.delete(first);
    }
    icons.set(p, img);
  }
  return icons.get(p);
}

async function list() {
  items = items.filter((p) => fs.existsSync(p));
  return Promise.all(
    items.map(async (p) => {
      const img = await iconFor(p);
      const extRaw = path.extname(p).toLowerCase();
      const isImage = IMAGE_EXTS.includes(extRaw);
      let sizeBytes = 0;
      let mtimeMs = 0;
      try {
        const st = fs.statSync(p);
        sizeBytes = st.size || 0;
        mtimeMs = st.mtimeMs || 0;
      } catch {}
      const extLabel = (extRaw.replace(/^\./, '') || 'FILE').toUpperCase();
      return {
        path: p,
        name: path.basename(p) || p,
        icon: img.isEmpty() ? '' : img.toDataURL(),
        isImage,
        ext: extLabel,
        sizeBytes,
        sizeText: formatSize(sizeBytes),
        mtimeMs,
      };
    })
  );
}

function save() {
  settings.save('shelf.json', items);
  if (typeof onShelfChangeCb === 'function') {
    try { onShelfChangeCb(); } catch {}
  }
}

function add(paths) {
  for (const p of paths) {
    if (typeof p !== 'string' || !p || !fs.existsSync(p)) continue;
    items = [p, ...items.filter((x) => x !== p)];
  }
  items = items.slice(0, MAX_ITEMS);
  save();
}

function remove(p) {
  items = items.filter((x) => x !== p);
  icons.delete(p);
  save();
}

function clear() {
  items = [];
  icons.clear();
  save();
}

function open(p) {
  if (items.includes(p)) shell.openPath(p);
}

function reveal(p) {
  if (items.includes(p)) shell.showItemInFolder(p);
}

function copyFileToClipboard(filePaths) {
  const targets = (Array.isArray(filePaths) ? filePaths : [filePaths]).filter((p) => typeof p === 'string' && fs.existsSync(p));
  if (!targets.length) return { ok: false };
  try {
    if (targets.length === 1 && IMAGE_EXTS.includes(path.extname(targets[0]).toLowerCase())) {
      const img = nativeImage.createFromPath(targets[0]);
      if (!img.isEmpty()) {
        clipboard.writeImage(img);
        return { ok: true, count: 1, mode: 'image' };
      }
    }
    // Put CF_HDROP or file paths on Windows clipboard via PowerShell Set-Clipboard -Path / text fallback
    clipboard.writeText(targets.join('\r\n'));
    return { ok: true, count: targets.length, mode: 'paths' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function startDrag(webContents, p) {
  if (!items.includes(p)) return;
  let icon = icons.get(p);
  if (!icon || icon.isEmpty()) icon = nativeImage.createFromBitmap(Buffer.alloc(16 * 16 * 4, 255), { width: 16, height: 16 });
  webContents.startDrag({ file: p, icon });
}

// ============================================================================
// Minimal Dependency-Free QR Code Generator (Version 1-4 Byte Mode, ECC L)
// Produces a crisp SVG data URL for any local Wi-Fi URL up to 78 characters.
// ============================================================================
const QR_GF_EXP = new Uint8Array(512);
const QR_GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    QR_GF_EXP[i] = x;
    QR_GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) QR_GF_EXP[i] = QR_GF_EXP[i - 255];
})();
function gfMul(a, b) {
  return (a === 0 || b === 0) ? 0 : QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
}
function rsEncode(data, ecLen) {
  let gen = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], QR_GF_EXP[i]);
    }
    gen = next;
  }
  const msg = new Uint8Array(data.length + ecLen);
  msg.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return msg.slice(data.length);
}
const QR_VERSIONS = [
  null,
  { size: 21, dataCw: 19, ecCw: 7, align: [] },
  { size: 25, dataCw: 34, ecCw: 10, align: [6, 18] },
  { size: 29, dataCw: 55, ecCw: 15, align: [6, 22] },
  { size: 33, dataCw: 80, ecCw: 20, align: [6, 26] },
];
function generateQrSvg(text) {
  const bytes = Buffer.from(String(text || ''), 'utf8');
  let ver = 2;
  while (ver <= 4 && bytes.length + 2 > QR_VERSIONS[ver].dataCw) ver++;
  if (ver > 4) ver = 4;
  const info = QR_VERSIONS[ver];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(Math.min(bytes.length, info.dataCw - 2), 8);
  for (let i = 0; i < Math.min(bytes.length, info.dataCw - 2); i++) pushBits(bytes[i], 8);
  const maxBits = info.dataCw * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < maxBits) {
    pushBits(pads[padIdx++ % 2], 8);
  }
  const dataCw = new Uint8Array(info.dataCw);
  for (let i = 0; i < info.dataCw; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    dataCw[i] = b;
  }
  const ecCw = rsEncode(dataCw, info.ecCw);
  const allCw = new Uint8Array(dataCw.length + ecCw.length);
  allCw.set(dataCw, 0);
  allCw.set(ecCw, dataCw.length);

  const N = info.size;
  const grid = Array.from({ length: N }, () => new Int8Array(N).fill(-1));
  const reserved = Array.from({ length: N }, () => new Uint8Array(N));

  const placeFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r, cc = c0 + c;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6);
        const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[rr][cc] = (inOuter || inInner) ? 1 : 0;
        reserved[rr][cc] = 1;
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, N - 7);
  placeFinder(N - 7, 0);

  if (info.align.length) {
    for (const ar of info.align) {
      for (const ac of info.align) {
        if (reserved[ar][ac]) continue;
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            const on = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
            grid[ar + r][ac + c] = on ? 1 : 0;
            reserved[ar + r][ac + c] = 1;
          }
        }
      }
    }
  }

  for (let i = 8; i < N - 8; i++) {
    if (!reserved[6][i]) { grid[6][i] = (i % 2 === 0) ? 1 : 0; reserved[6][i] = 1; }
    if (!reserved[i][6]) { grid[i][6] = (i % 2 === 0) ? 1 : 0; reserved[i][6] = 1; }
  }
  grid[N - 8][8] = 1;
  reserved[N - 8][8] = 1;

  for (let i = 0; i < 9; i++) {
    if (i < N) { reserved[8][i] = 1; reserved[i][8] = 1; }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][N - 1 - i] = 1;
    reserved[N - 1 - i][8] = 1;
  }

  // Place data bits with mask 0 ((r + c) % 2 === 0)
  let bitIdx = 0;
  const totalBits = allCw.length * 8;
  let upward = true;
  for (let col = N - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < N; step++) {
      const r = upward ? (N - 1 - step) : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (allCw[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        if ((r + c) % 2 === 0) bit ^= 1;
        grid[r][c] = bit;
      }
    }
    upward = !upward;
  }

  // Format info for ECC L (01) + Mask 0 (000) -> precomputed BCH & XOR mask: 0x77c4 (111011111000100)
  const fmt = 0x77c4;
  const fmtCoords1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
  const fmtCoords2 = [[N-1,8],[N-2,8],[N-3,8],[N-4,8],[N-5,8],[N-6,8],[N-7,8],[8,N-8],[8,N-7],[8,N-6],[8,N-5],[8,N-4],[8,N-3],[8,N-2],[8,N-1]];
  for (let i = 0; i < 15; i++) {
    const b = (fmt >> i) & 1;
    grid[fmtCoords1[i][0]][fmtCoords1[i][1]] = b;
    grid[fmtCoords2[i][0]][fmtCoords2[i][1]] = b;
  }

  let paths = '';
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (grid[r][c] === 1) paths += `M${c + 2},${r + 2}h1v1h-1z`;
    }
  }
  const V = N + 4;
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${V} ${V}" shape-rendering="crispEdges"><rect width="${V}" height="${V}" rx="2.5" fill="#ffffff"/><path d="${paths}" fill="#0c0e14"/></svg>`)}`;
}

// ============================================================================
// Local Wi-Fi Phone Bridge Server (Send files PC <-> Phone over Wi-Fi)
// ============================================================================
let phoneServer = null;
let phonePort = 0;
let phoneToken = '';

function getLocalWifiIp() {
  try {
    const nets = os.networkInterfaces();
    let fallback = '';
    for (const [name, addrs] of Object.entries(nets || {})) {
      if (/vethernet|wsl|docker|vmware|vbox|loopback|tailscale/i.test(name)) continue;
      for (const a of addrs || []) {
        if (a.family === 'IPv4' && !a.internal) {
          if (/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(a.address)) return a.address;
          fallback = fallback || a.address;
        }
      }
    }
    return fallback || '127.0.0.1';
  } catch {
    return '127.0.0.1';
  }
}

function renderMobilePortalHtml(token) {
  const validItems = items.filter((p) => fs.existsSync(p));
  const rowsHtml = validItems.length
    ? validItems.map((p, idx) => {
        let sz = 0;
        try { sz = fs.statSync(p).size; } catch {}
        const name = path.basename(p).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const ext = (path.extname(p).replace(/^\./, '') || 'FILE').toUpperCase();
        return `<a class="item" href="/dl/${idx}?t=${token}" download>
          <div class="ico">${ext}</div>
          <div class="meta"><div class="name">${name}</div><div class="sub">${ext} · ${formatSize(sz)}</div></div>
          <div class="btn">Download ↓</div>
        </a>`;
      }).join('')
    : `<div class="empty">No files on the PC Drop Shelf right now. Upload a file from your phone below!</div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>HyperNova · Drop Shelf Pro</title>
  <style>
    *{box-sizing:border-box}body{margin:0;padding:18px;background:#0b0d14;color:#f4f4f6;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
    .card{max-width:480px;margin:0 auto;background:#131724;border:1px solid rgba(255,255,255,.1);border-radius:20px;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,.6)}
    h1{margin:0 0 4px;font-size:19px;display:flex;align-items:center;gap:8px}
    .badge{font-size:10px;background:#3b82f6;color:#fff;padding:2px 7px;border-radius:99px;text-transform:uppercase}
    p.sub{margin:0 0 16px;font-size:12.5px;color:#9ca3af}
    .up-box{display:block;border:1.5px dashed rgba(59,130,246,.5);background:rgba(59,130,246,.08);border-radius:14px;padding:14px;text-align:center;margin-bottom:16px;cursor:pointer}
    .up-box b{color:#60a5fa;font-size:14px;display:block;margin-bottom:4px}
    .up-box span{font-size:11.5px;color:#9ca3af}
    .item{display:flex;align-items:center;gap:12px;padding:11px 12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:13px;margin-bottom:8px;text-decoration:none;color:inherit}
    .ico{width:38px;height:38px;border-radius:10px;background:rgba(56,189,248,.15);color:#38bdf8;display:grid;place-items:center;font-size:10px;font-weight:800;flex:none}
    .meta{flex:1;min-width:0}.name{font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.meta .sub{font-size:11px;color:#9ca3af;margin-top:2px}
    .btn{background:#2563eb;color:#fff;font-size:11.5px;font-weight:600;padding:6px 11px;border-radius:8px;flex:none}
    .empty{text-align:center;padding:20px;color:#9ca3af;font-size:13px}
  </style></head><body><div class="card">
    <h1>HyperNova Drop Shelf <span class="badge">PRO</span></h1>
    <p class="sub">Wi-Fi Direct Bridge · Tap any file to save to your phone, or send files from your phone to PC.</p>
    <label class="up-box">
      <b id="up-lbl">+ Send File from Phone to PC Shelf</b>
      <span>Instant Wi-Fi transfer · No cable or cloud</span>
      <input type="file" id="f" multiple hidden>
    </label>
    <div id="list">${rowsHtml}</div>
  </div>
  <script>
    document.getElementById('f').addEventListener('change', async (e) => {
      const files = e.target.files;
      if (!files || !files.length) return;
      const lbl = document.getElementById('up-lbl');
      for (const file of files) {
        lbl.textContent = 'Sending ' + file.name + '...';
        await fetch('/upload?t=${token}&name=' + encodeURIComponent(file.name), { method: 'POST', body: file });
      }
      lbl.textContent = '✓ Sent to PC Drop Shelf!';
      setTimeout(() => location.reload(), 700);
    });
  </script></body></html>`;
}

async function startPhoneBridge() {
  if (phoneServer && phonePort > 0) {
    const ip = getLocalWifiIp();
    const url = `http://${ip}:${phonePort}/?t=${phoneToken}`;
    return { ok: true, active: true, url, ip, port: phonePort, qrSvg: generateQrSvg(url) };
  }
  phoneToken = crypto.randomBytes(3).toString('hex');
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://localhost');
        if (u.searchParams.get('t') !== phoneToken) {
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          return res.end('Forbidden');
        }
        if (req.method === 'GET' && u.pathname === '/') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          return res.end(renderMobilePortalHtml(phoneToken));
        }
        if (req.method === 'GET' && u.pathname.startsWith('/dl/')) {
          const idx = parseInt(u.pathname.slice(4), 10);
          const valid = items.filter((p) => fs.existsSync(p));
          const filePath = valid[idx];
          if (!filePath || !fs.existsSync(filePath)) {
            res.writeHead(404);
            return res.end('Not found');
          }
          const stat = fs.statSync(filePath);
          const filename = path.basename(filePath);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': stat.size,
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
          });
          return fs.createReadStream(filePath).pipe(res);
        }
        if (req.method === 'POST' && u.pathname === '/upload') {
          const rawName = path.basename(u.searchParams.get('name') || `PhoneUpload-${Date.now()}.bin`).replace(/[<>:"/\\|?*]/g, '_');
          const destDir = path.join(app.getPath('downloads'), 'HyperNova Phone Drop');
          fs.mkdirSync(destDir, { recursive: true });
          const destPath = path.join(destDir, rawName);
          const ws = fs.createWriteStream(destPath);
          req.pipe(ws);
          ws.on('finish', () => {
            add([destPath]);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{"ok":true}');
          });
          ws.on('error', () => {
            res.writeHead(500);
            res.end('{"ok":false}');
          });
          return;
        }
        res.writeHead(404);
        res.end();
      } catch {
        res.writeHead(500);
        res.end();
      }
    });
    srv.on('error', (err) => {
      resolve({ ok: false, error: err.message });
    });
    srv.listen(0, '0.0.0.0', () => {
      phoneServer = srv;
      phonePort = srv.address().port;
      const ip = getLocalWifiIp();
      const url = `http://${ip}:${phonePort}/?t=${phoneToken}`;
      resolve({ ok: true, active: true, url, ip, port: phonePort, qrSvg: generateQrSvg(url) });
    });
  });
}

function stopPhoneBridge() {
  if (phoneServer) {
    try { phoneServer.close(); } catch {}
    phoneServer = null;
    phonePort = 0;
  }
  return { ok: true, active: false };
}

function setOnChange(cb) {
  onShelfChangeCb = cb;
}

module.exports = {
  list,
  add,
  remove,
  clear,
  open,
  reveal,
  startDrag,
  copyFileToClipboard,
  startPhoneBridge,
  stopPhoneBridge,
  setOnChange,
};
