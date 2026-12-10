// Shared setup for the prototype checks: where the prototype is served, which browser runs it,
// and where screenshots go (captures/, which git ignores).
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = (process.env.PROTOTYPE_URL || 'http://127.0.0.1:8947').replace(/\/$/, '');
// Set by run.cjs --app: the same checks then run on a sample surface in the app, signed in.
const SURFACE = process.env.SURFACE_URL || `${BASE}/surface/`;
const session = () => (process.env.STORAGE_STATE ? { storageState: process.env.STORAGE_STATE } : {});
const CAPTURES = path.join(__dirname, '..', '..', 'captures', 'checks');

const SHELL_FILES = {
  win32: ['chrome-headless-shell-win64', 'chrome-headless-shell.exe'],
  linux: ['chrome-headless-shell-linux64', 'chrome-headless-shell'],
  darwin: [process.arch === 'arm64' ? 'chrome-headless-shell-mac-arm64' : 'chrome-headless-shell-mac-x64', 'chrome-headless-shell'],
};

/**
 * Playwright's headless shell. When the exact build this Playwright expects is missing,
 * the newest one already on the machine is used instead of downloading another.
 */
function executablePath() {
  if (process.env.CHECK_BROWSER) return process.env.CHECK_BROWSER;
  const store =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || '', 'ms-playwright')
      : process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
        : path.join(os.homedir(), '.cache', 'ms-playwright'));
  const files = SHELL_FILES[process.platform];
  if (!files || !fs.existsSync(store)) return undefined;
  const builds = fs
    .readdirSync(store)
    .filter((dir) => dir.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()));
  for (const dir of builds) {
    const exe = path.join(store, dir, ...files);
    if (fs.existsSync(exe)) return exe;
  }
  return undefined;
}

function outDir(name) {
  const dir = path.join(CAPTURES, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

module.exports = { BASE, SURFACE, executablePath, outDir, session };
