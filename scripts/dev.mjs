// Development: the app on port 3200 and its sync server on 3210, sharing a development secret. Live sync
// then works on this machine with no accounts: open the same surface in two browsers to see it.
import { spawn } from 'node:child_process';

const SYNC_PORT = 3210;
// For this machine only; a deployed site has its own secret, set on Vercel and on the Worker.
const DEV_SECRET = 'xdocs-development-sync-secret-not-for-deployed-sites';
const env = { ...process.env, SYNC_URL: `ws://127.0.0.1:${SYNC_PORT}`, SYNC_SECRET: DEV_SECRET };

const run = (name, command) => {
  const child = spawn(command, { env, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = (data) => String(data).split(/\r?\n/).filter(Boolean).map((line) => `${name} ${line}`).join('\n');
  child.stdout.on('data', (data) => console.log(prefix(data)));
  child.stderr.on('data', (data) => console.error(prefix(data)));
  child.on('exit', (code) => {
    console.log(`${name} stopped${code ? ` (${code})` : ''}`);
    stop(code ?? 0);
  });
  return child;
};

const children = [
  run('[sync]', `npx wrangler dev --config sync/wrangler.toml --port ${SYNC_PORT} --ip 127.0.0.1 --persist-to .data/sync --var SYNC_SECRET:${DEV_SECRET} --show-interactive-dev-session=false`),
  run('[app] ', 'npx next dev --port 3200'),
];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    // Windows keeps a shell's children alive unless the whole tree goes.
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 500);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
