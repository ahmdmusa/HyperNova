// tests/e2e/focus-hardening.test.js
// Standalone & integrated verification suite for HyperNova Focus Hardening & Deep Focus P0
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}\n        ${err && err.stack ? err.stack : err}`);
  }
}

async function run() {
  console.log('\n[HyperNova Focus Hardening & Deep Focus Verification Suite]');

  const deepFocus = require(path.join(ROOT, 'deep-focus'));

  await test('deep-focus.js buildPac generates clean direct-block PAC without dead 127.0.0.1:9999 hop', () => {
    const pac = deepFocus.buildPac(['https://www.YouTube.com/watch?v=123', 'reddit', 'x.com']);
    assert(!pac.includes('9999'), 'Dead 127.0.0.1:9999 proxy hop must not exist');
    assert(pac.includes(`PROXY 127.0.0.1:${deepFocus.PAC_PORT}`), 'Should block matching domains via local PAC port');
    assert(pac.includes('"youtube.com"'), 'Should normalize URL down to youtube.com');
    assert(pac.includes('"reddit"'), 'Should preserve short label keyword reddit');
    assert(pac.includes('dnsDomainIs(h, "." + d)'), 'Should match subdomains');
    assert(pac.includes('localhost') && pac.includes('DIRECT'), 'Localhost must bypass blocking');
  });

  await test('deep-focus.js aborts cleanly with EADDRINUSE when PAC port is occupied', async () => {
    deepFocus.stopPacServer();
    const blocker = net.createServer();
    await new Promise((resolve, reject) => {
      blocker.once('error', reject);
      blocker.listen(deepFocus.PAC_PORT, '127.0.0.1', resolve);
    });
    try {
      const res = await deepFocus.startPacServer(['youtube.com']);
      assert.strictEqual(res.ok, false, 'startPacServer must report ok:false on port conflict');
      assert.strictEqual(res.code, 'EADDRINUSE', 'Expected EADDRINUSE error code');
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }
  });

  await test('deep-focus.js serves PAC, 403 block page, and 403 HTTPS CONNECT drop live', async () => {
    const res = await deepFocus.startPacServer(['example-distraction.com']);
    assert.strictEqual(res.ok, true, `Expected PAC server start ok:true, got ${JSON.stringify(res)}`);
    try {
      const pacResp = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${deepFocus.PAC_PORT}/blocker.pac`, (r) => {
          let body = '';
          r.on('data', (c) => body += c);
          r.on('end', () => resolve({ status: r.statusCode, ct: r.headers['content-type'], body }));
        }).on('error', reject);
      });
      assert.strictEqual(pacResp.status, 200);
      assert(pacResp.ct.includes('application/x-ns-proxy-autoconfig'));
      assert(pacResp.body.includes('example-distraction.com'));

      const pageResp = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${deepFocus.PAC_PORT}/`, (r) => {
          let body = '';
          r.on('data', (c) => body += c);
          r.on('end', () => resolve({ status: r.statusCode, body }));
        }).on('error', reject);
      });
      assert.strictEqual(pageResp.status, 403);
      assert(pageResp.body.includes('التركيز العميق'));

      const connectResp = await new Promise((resolve, reject) => {
        const sock = net.connect(deepFocus.PAC_PORT, '127.0.0.1', () => {
          sock.write('CONNECT youtube.com:443 HTTP/1.1\r\nHost: youtube.com:443\r\n\r\n');
        });
        let data = '';
        sock.on('data', (chunk) => { data += chunk.toString('utf8'); });
        sock.on('end', () => resolve(data));
        sock.on('close', () => resolve(data));
        sock.on('error', reject);
      });
      assert(connectResp.startsWith('HTTP/1.1 403'), `Expected 403 CONNECT drop, got ${connectResp}`);
    } finally {
      deepFocus.stopPacServer();
    }
  });

  await test('helper/nova-helper.exe df-read returns clean non-proxy OS baseline', () => {
    const helperExe = path.join(ROOT, 'helper', 'nova-helper.exe');
    assert(fs.existsSync(helperExe), 'nova-helper.exe must exist');
    const out = execFileSync(helperExe, ['df-read'], { encoding: 'utf8', windowsHide: true }).trim();
    const snap = JSON.parse(out);
    assert('hasAutoConfig' in snap && 'hasHideIcons' in snap && 'hideIcons' in snap, 'Baseline JSON fields missing');
    assert(!String(snap.autoConfigUrl || '').includes('127.0.0.1:28472'), 'Live Windows AutoConfigURL must not point to leftover HyperNova PAC URL');
  });

  await test('nova.js & NovaHelper.cs have ZERO low-level WH_KEYBOARD_LL / SetWindowsHookEx hooks', () => {
    const cs = read('helper/NovaHelper.cs');
    const main = read('nova.js');
    assert(!/SetWindowsHookEx|WH_KEYBOARD_LL/.test(cs), 'NovaHelper.cs must not contain low-level keyboard hooks');
    assert(!/SetWindowsHookEx|WH_KEYBOARD_LL/.test(main), 'nova.js must not contain low-level keyboard hooks');
    assert(main.includes('shortcut-conflict'), 'nova.js should surface globalShortcut conflicts');
  });

  await test('nova.js Stage 1 P0: dirty flag recovery, multi-hook cleanup, verified PAC bind before pac-on', () => {
    const main = read('nova.js');
    assert(main.includes('deepfocus.state'), 'Dirty flag file deepfocus.state must be used');
    assert(main.includes('recoverDirtyDeepFocusOnBoot'), 'Startup recovery hook missing');
    assert(main.includes("powerMonitor.on('shutdown'"), 'OS shutdown cleanup hook missing');
    assert(main.includes("app.on('before-quit'") && main.includes("app.on('will-quit'"), 'Quit cleanup hooks missing');
    assert(main.includes("process.on('SIGINT'") && main.includes("process.on('SIGTERM'") && main.includes("process.on('uncaughtException'"), 'Process signal/crash cleanup hooks missing');

    const startIdx = main.indexOf('const listenRes = await deepFocus.startPacServer');
    const pacOnIdx = main.indexOf('mediaWrite(`pac-on', startIdx);
    assert(startIdx > 0 && pacOnIdx > startIdx, 'set-deep-focus must verify startPacServer before writing pac-on');
  });

  await test('features.js defines documented Focus bounds including longBreakEvery [2, 8]', () => {
    const f = read('features.js');
    assert(f.includes('focusMin: [5, 120]'));
    assert(f.includes('breakMin: [1, 60]'));
    assert(f.includes('longBreakMin: [5, 60]'));
    assert(f.includes('longBreakEvery: [2, 8]'));
  });

  await test('renderer.js implements single timerService (Date.now vs endAt), focusSound gating, and compact step display', () => {
    const r = read('renderer.js');
    assert(r.includes('window.timerService = timerService'), 'renderer.js must expose window.timerService');
    assert(r.includes("localStorage.setItem(TIMER_STORE_KEY"), 'timerService must persist state locally');
    assert(r.includes('focusSoundsAllowed'), 'timerService must honor feat("focusSound")');
    assert(r.includes('timerStepTitle') && r.includes("kind === 'timer'"), 'Compact pill must display active Focus step title');
    assert(r.includes('bridge.onDeepFocusRecovered?.') && r.includes('bridge.onShortcutConflict?.'));
  });

  await test('Zero ADHD or medical diagnosis claims across UI, AI prompts, Preferences, and README', () => {
    const filesToCheck = ['index.html', 'views/focus.js', 'ai/providers.js', 'prefs/prefs.js', 'prefs/ai-settings.js', 'prefs/index.html', 'README.md'];
    for (const rel of filesToCheck) {
      const txt = read(rel);
      assert(!/\bADHD\b/i.test(txt), `Removed ADHD claim still found in ${rel}`);
      assert(!/Mayo Clinic|منظمة الصحة/.test(txt), `Unverified medical reference found in ${rel}`);
    }
  });

  await test('views/focus.js & index.html Phase 5 hardening: no fake streak, non-destructive 2m, session view, break list, Adhan pause, audio cleanup', () => {
    const html = read('index.html');
    const js = read('views/focus.js');
    assert(!html.includes('nf-dash-streak') && !js.includes('nf-dash-streak'), 'Hardcoded fake Days Streak must be removed');
    assert(!js.includes('secondsLeft--'), 'Relative secondsLeft-- drift loop must be eliminated');
    assert(!js.includes('Math.random() < 0.1'), 'Random localStorage save hack must be removed');
    assert(js.includes('window.timerService'), 'views/focus.js must delegate timers to window.timerService');
    assert(js.includes('stopFocusAudio') && /function stopFocusAudio\(\)\s*\{[\s\S]*clearInterval\(birdInterval\)/.test(js), 'stopFocusAudio must clear birdInterval cleanly');
    assert(js.includes('applySeamlessLoopFade'), 'Synthesized noise loop should crossfade cleanly at boundaries');
    assert(!js.includes("step.title = `[دقيقتين كسر جليد]"), 'unstickCurrentStep must not overwrite original step.title');
    assert(html.includes('id="nf-session-view"') && html.includes('id="nf-two-min-confirm"') && html.includes('id="nf-post-session"'), 'Session view, 2m confirmation, and post-session UI elements missing');
    assert(js.includes('ماء أو وضوء') && js.includes('ذكر قصير اختياري'), 'Curated local break list missing');
    assert(js.includes('onPrayerTime'), 'Focus engine must expose onPrayerTime pause handler');
    const deepCalls = (js.match(/bridge\.setDeepFocus\(/g) || []).length;
    assert.strictEqual(deepCalls, 1, `Expected single bridge.setDeepFocus call in setDeepFocus, found ${deepCalls}`);
    // Ensure Deep Focus switch listener is inside IIFE (no code after })();)
    const afterIife = js.slice(js.lastIndexOf('})();') + 5).trim();
    assert.strictEqual(afterIife, '', 'No detached listeners may remain outside the IIFE in views/focus.js');
  });

  await test('views/prayer.js pauses Focus on Adhan without muting/delaying Adhan', () => {
    const p = read('views/prayer.js');
    assert(p.includes('window.neuroFocus?.onPrayerTime?.()'), 'views/prayer.js must pause active Focus/Deep Focus at Adhan time');
    assert(p.includes('handleAdhanAudioWithDucking(voice)'), 'Adhan playback must remain unmuted and unblocked');
  });

  await test('views/apps.js Spotlight idea capture preserves contiguous evalSafeMath -> applyToolsLocale contract', () => {
    const appsJs = read('views/apps.js');
    const vm = require('vm');
    const start = appsJs.indexOf('function evalSafeMath(');
    const end = appsJs.indexOf('function applyToolsLocale()');
    assert(start > 0 && end > start, 'evalSafeMath must precede applyToolsLocale');
    const fnSrc = appsJs.slice(start, end).trim().replace(/^function evalSafeMath/, 'function');
    const fn = vm.runInNewContext(`(${fnSrc})`);
    assert.strictEqual(fn('250*1.14'), 285);
    assert(appsJs.includes('hypernova_ideas') && appsJs.includes('saveSpotlightIdea'), 'Spotlight must support saving local ideas');
  });

  await test('PRIVACY.md documents exact %APPDATA%/dynamic-nova path and local files', () => {
    const priv = read('PRIVACY.md');
    assert(priv.includes('dynamic-nova'), 'PRIVACY.md must document %APPDATA%/dynamic-nova/');
    assert(priv.includes('deepfocus.state') && priv.includes('hypernova_ideas'));
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
