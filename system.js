// System status: CPU / RAM, network throughput, clipboard history (memory only), weather.
const os = require('os');
const { execFile } = require('child_process');
const { clipboard } = require('electron');
const features = require('./features');
const settings = require('./settings');
const smartclip = require('./smartclip');

let send = () => {};

// ---- CPU / RAM / Network Throughput ----
function cpuTimes() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) {
    for (const k of Object.keys(c.times)) total += c.times[k];
    idle += c.times.idle;
  }
  return { idle, total };
}
let lastCpu = cpuTimes();
let lastNetstat = null;
let netThroughput = { rxBps: 0, txBps: 0, rxStr: '0 Kbps', txStr: '0 Kbps', pct: 0 };

function sampleNetstat() {
  return new Promise((resolve) => {
    execFile('netstat.exe', ['-e'], { windowsHide: true, timeout: 1500 }, (_err, out) => {
      const m = (out || '').match(/Bytes\s+(\d+)\s+(\d+)/);
      resolve(m ? { rx: parseInt(m[1], 10), tx: parseInt(m[2], 10), t: Date.now() } : null);
    });
  });
}

function fmtBits(bps) {
  const bits = bps * 8;
  if (!bits || bits < 1000) return '0 Kbps';
  const kbps = bits / 1000;
  if (kbps < 1000) return `${kbps.toFixed(0)} Kbps`;
  const mbps = kbps / 1000;
  return `${mbps.toFixed(1)} Mbps`;
}

let viewState = { systemActive: false, idleStatsActive: false };
let statsTimer = null;
let statsBusy = false;
let idleStatTick = 0;

function setViewState(next) {
  const s = next && typeof next === 'object' ? next : {};
  const nextSys = !!s.systemActive;
  const nextIdle = !!s.idleStatsActive;
  const becameActive = (nextSys && !viewState.systemActive) || (nextIdle && !viewState.idleStatsActive);
  viewState = { systemActive: nextSys, idleStatsActive: nextIdle };
  if (becameActive) tickStats();
}

async function tickStats() {
  if (!send || statsBusy) return;
  if (!viewState.systemActive && !viewState.idleStatsActive) return;
  // When only idle pill rotates CPU/RAM (System tab is closed), update lightly at 4s and skip netstat.exe spawns
  if (!viewState.systemActive) {
    idleStatTick = (idleStatTick + 1) % 2;
    if (idleStatTick !== 1) return;
  }
  statsBusy = true;
  try {
    const now = cpuTimes();
    const dTotal = now.total - lastCpu.total;
    const cpu = dTotal > 0 ? 1 - (now.idle - lastCpu.idle) / dTotal : 0;
    lastCpu = now;
    const total = os.totalmem();
    const used = total - os.freemem();

    if (viewState.systemActive) {
      try {
        const ns = await sampleNetstat();
        if (ns && lastNetstat) {
          const dt = Math.max(0.5, (ns.t - lastNetstat.t) / 1000);
          const rxBps = Math.max(0, (ns.rx - lastNetstat.rx) / dt);
          const txBps = Math.max(0, (ns.tx - lastNetstat.tx) / dt);
          const totalBps = (rxBps + txBps) * 8;
          // Visual scale reference: 50 Mbps max for 100% bar fill
          const pct = Math.min(1, Math.max(0, totalBps / (50 * 1e6)));
          netThroughput = {
            rxBps,
            txBps,
            rxStr: fmtBits(rxBps),
            txStr: fmtBits(txBps),
            pct: pct > 0.02 ? pct : (totalBps > 0 ? 0.04 : 0)
          };
        }
        if (ns) lastNetstat = ns;
      } catch {}
    }

    send('stats', { cpu, ram: used / total, ramUsed: used, ramTotal: total, net: netThroughput });
  } finally {
    statsBusy = false;
  }
}

// ---- clipboard (kept in memory only; may contain sensitive text) ----
// Read only when Windows reports a new copy (the helper's clipboard sequence). The helper also
// says whether a password manager marked the copy as private; those are never read.
const MAX_CLIPS = 8;
let clips = [];
let lastClip = '';
async function seedLastClip() {
  try {
    const t = await clipboard.readText();
    if (typeof t === 'string' && !lastClip) lastClip = t;
  } catch {}
}
async function clipboardChanged(isPrivate) {
  if (isPrivate) return;
  let text = '';
  try { text = await clipboard.readText(); } catch { return; }
  if (typeof text !== 'string' || !text || text === lastClip) return;
  lastClip = text;
  if (!text.trim()) return;
  if (features.get().smartClipboard) {
    smart = smartclip.classify(text);
    if (smart) send('clip-smart', smart);
  }
  if (!features.get().clipboardHistory) return;
  clips = [text, ...clips.filter((c) => c !== text)].slice(0, MAX_CLIPS);
  send('clipboard', clips.map((c) => c.slice(0, 300)));
}
let smart = null; // what the last copy was recognised as (acted on by nova.js)
const lastSmart = () => smart;
// writing to the clipboard ourselves must not be announced again
function writeQuiet(text) {
  lastClip = text;
  clipboard.writeText(text).catch(() => {});
}

function copyClip(i) {
  const text = clips[i];
  if (typeof text !== 'string') return;
  lastClip = text;
  clipboard.writeText(text).catch(() => {});
  clips = [text, ...clips.filter((c) => c !== text)];
  send('clipboard', clips.map((c) => c.slice(0, 300)));
}
function clearClips() {
  clips = [];
  send('clipboard', []);
}

// ---- weather (Open-Meteo, location from IP, cached for instant offline boot) ----
let weather = settings.load('weather-cache.json', null);
const log = require('./log');
const network = require('./network');
let lastWeatherErrKey = '';
let lastWeatherErrAt = 0;

// IP geolocation with fallbacks (free services rate-limit often)
async function locate() {
  const services = [
    ['https://ipwho.is/', (j) => j.success !== false && { lat: j.latitude, lon: j.longitude, city: j.city }],
    ['https://get.geojs.io/v1/ip/geo.json', (j) => ({ lat: Number(j.latitude), lon: Number(j.longitude), city: j.city })],
    ['https://ipapi.co/json/', (j) => ({ lat: j.latitude, lon: j.longitude, city: j.city })],
  ];
  for (const [url, pick] of services) {
    try {
      const loc = pick(await (await fetch(url, { signal: AbortSignal.timeout(10000) })).json());
      if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) return loc;
    } catch {}
  }
  throw new Error('no location');
}

// A city picked in Settings wins; otherwise the IP location, looked up again once a day
// (a laptop travels). Shared with the prayer times.
const DAY = 24 * 60 * 60 * 1000;
let manual = settings.load('location.json', null);
let location = null;
let locatedAt = 0;
const changed = [];

async function getLocation() {
  if (manual) return { lat: manual.lat, lon: manual.lon, city: manual.name, timezone: manual.timezone };
  if (!location || Date.now() - locatedAt > DAY) {
    location = await locate();
    locatedAt = Date.now();
  }
  return location;
}

function locationInfo() {
  return manual ? { mode: 'manual', ...manual } : { mode: 'auto', name: location?.city || '' };
}

// city search for Settings (Open-Meteo geocoding, no key)
async function searchCity(query) {
  const q = String(query || '').trim().slice(0, 80);
  if (q.length < 2) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?count=6&language=ar&format=json&name=${encodeURIComponent(q)}`;
  const j = await (await fetch(url, { signal: AbortSignal.timeout(10000) })).json();
  return (j.results || []).map((r) => ({
    name: r.name, country: r.country || '', admin: r.admin1 || '', lat: r.latitude, lon: r.longitude, timezone: r.timezone || '',
  }));
}

// null = back to automatic
function setLocation(loc) {
  const ok = loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon) && typeof loc.name === 'string';
  manual = ok
    ? { name: loc.name.slice(0, 80), country: String(loc.country || '').slice(0, 80), lat: loc.lat, lon: loc.lon, timezone: String(loc.timezone || '').slice(0, 60) }
    : null;
  settings.save('location.json', manual);
  location = null;
  fetchWeather();
  changed.forEach((fn) => fn(locationInfo()));
}
const onLocationChange = (fn) => changed.push(fn);

let weatherTimer = null;
async function fetchWeather() {
  clearTimeout(weatherTimer);
  try {
    const { lat, lon, city } = await getLocation();
    const loc = { latitude: lat, longitude: lon, city };
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}` +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day' +
      '&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,wind_speed_10m,weather_code,is_day' +
      '&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=2';
    const w = await (await fetch(url, { signal: AbortSignal.timeout(10000) })).json();
    if (!w || !w.current) {
      weatherTimer = setTimeout(fetchWeather, 2 * 60 * 1000);
      return;
    }
    const times = Array.isArray(w.hourly?.time) ? w.hourly.time : [];
    const curPrefix = String(w.current.time || '').slice(0, 13);
    let startIdx = curPrefix ? times.findIndex((t) => String(t).slice(0, 13) >= curPrefix) : 0;
    if (startIdx < 0) startIdx = 0;
    const hourly = [];
    for (let i = startIdx; i < Math.min(times.length, startIdx + 12); i++) {
      const tStr = String(times[i] || '');
      const h24 = Number(tStr.slice(11, 13));
      const tVal = w.hourly.temperature_2m?.[i];
      hourly.push({
        time: tStr,
        hour24: Number.isFinite(h24) ? h24 : 0,
        temp: Number.isFinite(tVal) ? Math.round(tVal) : Math.round(w.current.temperature_2m),
        feels: Math.round(w.hourly.apparent_temperature?.[i] ?? tVal ?? w.current.temperature_2m),
        humidity: Math.round(w.hourly.relative_humidity_2m?.[i] ?? w.current.relative_humidity_2m ?? 0),
        wind: Math.round(w.hourly.wind_speed_10m?.[i] ?? w.current.wind_speed_10m ?? 0),
        pop: Math.round(w.hourly.precipitation_probability?.[i] ?? 0),
        code: Number(w.hourly.weather_code?.[i] ?? w.current.weather_code ?? 0),
        isDay: w.hourly.is_day ? !!w.hourly.is_day[i] : !!w.current.is_day,
      });
    }
    weather = {
      city: loc.city || '',
      temp: Math.round(w.current.temperature_2m),
      feelsLike: Math.round(w.current.apparent_temperature ?? w.current.temperature_2m),
      humidity: Math.round(w.current.relative_humidity_2m ?? 0),
      wind: Math.round(w.current.wind_speed_10m ?? 0),
      code: w.current.weather_code,
      isDay: !!w.current.is_day,
      hi: Math.round(w.daily.temperature_2m_max[0]),
      lo: Math.round(w.daily.temperature_2m_min[0]),
      hourly,
    };
    send('weather', weather);
    settings.save('weather-cache.json', weather);
    lastWeatherErrKey = '';
    weatherTimer = setTimeout(fetchWeather, 20 * 60 * 1000);
  } catch (err) {
    const msg = String(err?.message || err || 'unknown');
    const isNetErr = /fetch failed|aborted|timeout|no location|network|ENOTFOUND|ECONN|ETIMEDOUT/i.test(msg);
    const isOffline = network.snapshot?.()?.internet === false || network.snapshot?.()?.link === 'none';
    const now = Date.now();
    if (!isOffline && (msg !== lastWeatherErrKey || now - lastWeatherErrAt > 30 * 60 * 1000)) {
      lastWeatherErrKey = msg;
      lastWeatherErrAt = now;
      if (isNetErr) log.info(`[weather] transient network delay (${msg}); using cached weather`);
      else console.error('[weather]', msg);
    }
    weatherTimer = setTimeout(fetchWeather, 3 * 60 * 1000);
  }
}

function snapshot() {
  return { clips: clips.map((c) => c.slice(0, 300)), weather };
}

function start(sender) {
  send = sender;
  seedLastClip();
  if (!statsTimer) statsTimer = setInterval(tickStats, 2000);
  fetchWeather();
}

module.exports = { start, setViewState, copyClip, clearClips, snapshot, getLocation, locationInfo, searchCity, setLocation, onLocationChange, lastSmart, writeQuiet, clipboardChanged };
