// Updates from the GitHub releases (latest.yml): checked a minute after start and every 6 hours,
// downloaded in the background, then offered on the island ("Update ready · Restart"). An
// update that is never accepted is installed when the app quits. Only the installed app updates.
const { app } = require('electron');
const log = require('./log');

const FIRST_CHECK_MS = 60 * 1000;
const EVERY_MS = 6 * 60 * 60 * 1000;

let updater = null;
let enabled = false;
let ready = null; // version downloaded and waiting for a restart
let timer = null;
let send = () => {};

let lastErrKey = '';
let lastErrAt = 0;

function formatUpdateError(err) {
  const raw = String(err?.message || err || 'unknown error').split(/\r?\n/)[0].trim();
  if (/Cannot find latest\.yml|HttpError:\s*404/i.test(raw)) {
    return 'no published update manifest (404 latest.yml)';
  }
  return raw.slice(0, 180);
}

function logUpdateIssue(prefix, err) {
  const msg = formatUpdateError(err);
  if (msg === 'no published update manifest (404 latest.yml)') return;
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_IO_SUSPENDED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_TIMED_OUT/i.test(msg)) return;
  const now = Date.now();
  if (msg === lastErrKey && now - lastErrAt < 30 * 60 * 1000) return;
  lastErrKey = msg;
  lastErrAt = now;
  log.info(`${prefix}: ${msg}`);
}

function check() {
  if (!enabled || !updater) return;
  // a ready update is offered again on every check until it is installed
  if (ready) {
    send('update', { version: ready });
    return;
  }
  updater.checkForUpdates().catch((err) => logUpdateIssue('update check failed', err));
}

function start(sendFn, on) {
  send = sendFn;
  if (!app.isPackaged) return;
  ({ autoUpdater: updater } = require('electron-updater'));
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.logger = null;
  updater.on('update-available', (i) => log.info(`update ${i.version} available, downloading`));
  updater.on('update-downloaded', (i) => {
    ready = i.version;
    log.info(`update ${i.version} ready`);
    send('update', { version: ready });
  });
  updater.on('error', (err) => logUpdateIssue('update error', err));
  setEnabled(on);
}

function setEnabled(on) {
  enabled = !!on;
  if (updater) updater.autoInstallOnAppQuit = enabled;
  clearTimeout(timer);
  clearInterval(timer);
  if (!enabled || !updater) return;
  timer = setTimeout(() => {
    check();
    timer = setInterval(check, EVERY_MS);
  }, FIRST_CHECK_MS);
}

// restart into the downloaded version (silent install, then the app starts again)
function install() {
  if (ready && updater) updater.quitAndInstall(true, true);
}

module.exports = { start, setEnabled, install };
