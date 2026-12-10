// Runs every prototype check one after another and adds up the results.
//   npm run prototype:check            the prototype (start it first: npm run prototype)
// Names pick suites: npm run prototype:check -- share find
const path = require('path');
const { spawnSync } = require('child_process');

const SUITES = ['more', 'editing', 'connect', 'stickers', 'find', 'share', 'motion-touch'];
const only = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));

let passed = 0;
let failed = 0;
for (const suite of only.length ? only : SUITES) {
  const run = spawnSync(process.execPath, [path.join(__dirname, `${suite}.cjs`)], { encoding: 'utf8' });
  const lines = (run.stdout || '').split('\n').filter(Boolean);
  const pass = lines.filter((line) => line.startsWith('PASS')).length;
  const fail = lines.filter((line) => line.startsWith('FAIL'));
  passed += pass;
  failed += fail.length + (run.status === 0 ? 0 : 1);
  console.log(`${suite}: ${pass} passed${fail.length ? `, ${fail.length} failed` : ''}${run.status === 0 ? '' : ', stopped early'}`);
  for (const line of fail) console.log(`  ${line}`);
  if (run.status !== 0) console.log((run.stderr || '').trim().split('\n').slice(0, 6).map((line) => `  ${line}`).join('\n'));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
