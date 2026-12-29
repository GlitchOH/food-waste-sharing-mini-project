// Runs every *.test.js file. Nothing here touches a real Firebase project.
//   npm test                 all tests
//   npm test -- rules flow   only these
//   JOBS=4 npm test          more local Firebase copies at once (faster, needs more memory)
const { spawn } = require('child_process');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');

const ALONE = ['demo', 'access']; // these need no Firebase
const run = (args, env = {}, opt = {}) => new Promise(done => {
  const p = spawn(process.execPath, args, { cwd: __dirname, env: { ...process.env, ...env }, ...opt }); let out = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', d => { out += d; });
  p.on('close', code => done({ code, out }));
});
const test = async (name, env) => { const r = await run([name + '.test.js'], env); process.stdout.write(r.out); return r.code; };

// Started by "emulators:exec" below, once its local Firebase is ready.
async function worker(names) { let bad = 0; for (const n of names) if (await test(n)) bad++; process.exit(bad ? 1 : 0); }

async function main() {
  const all = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).map(f => f.replace('.test.js', '')), asked = process.argv.slice(2);
  const unknown = asked.filter(n => !all.includes(n)); if (unknown.length) { console.error(`No test called ${unknown.join(', ')}. Choose from: ${all.join(', ')}`); process.exit(1); }
  const names = asked.length ? asked : all, live = names.filter(n => !ALONE.includes(n)), jobs = Math.min(live.length, Math.max(1, +process.env.JOBS || 2));

  const root = path.join(__dirname, '../public'), type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
  const web = http.createServer((q, r) => {
    const f = path.join(root, path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/[\\/]$/, '/index.html'));
    fs.readFile(f, (e, d) => { r.writeHead(e || !f.startsWith(root) ? 404 : 200, { 'content-type': type[path.extname(f)] || 'text/plain' }); r.end(e || !f.startsWith(root) ? '' : d); });
  });
  await new Promise((ok, no) => web.once('error', no).listen(0, '127.0.0.1', ok));
  const env = { WEB: String(web.address().port) }, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baakki-')), cli = require.resolve('firebase-tools/lib/bin/firebase.js');

  const groups = Array.from({ length: jobs }, (_, n) => live.filter((_, i) => i % jobs === n));
  const work = groups.map(async (group, n) => {
    const at = path.join(dir, String(n)); fs.mkdirSync(at); fs.copyFileSync(path.join(__dirname, '../firestore.rules'), path.join(at, 'firestore.rules'));
    fs.writeFileSync(path.join(at, 'firebase.json'), JSON.stringify({ firestore: { rules: 'firestore.rules' }, emulators: { auth: { port: 9100 + n }, firestore: { port: 8180 + n, websocketPort: 9250 + n }, hub: { port: 4410 + n }, logging: { port: 4510 + n }, ui: { enabled: false } } }));
    const r = await run([cli, 'emulators:exec', '--project', 'demo-baakki', '--only', 'auth,firestore', `node "${__filename}" --worker ${group.join(' ')}`], { ...env, N: String(n) }, { cwd: at });
    const lines = r.out.split('\n'), shown = r.out.includes('.test.js ') ? lines.filter(l => !/^\W*(i|✔|⚠)\s/.test(l)) : lines; // the emulator's own messages only if no test ran
    console.log(shown.join('\n').trim()); return r.code;
  });
  const codes = await Promise.all([...work, ...names.filter(n => ALONE.includes(n)).map(n => test(n, env))]);
  web.close(); fs.rmSync(dir, { recursive: true, force: true });
  const failed = codes.some(Boolean); console.log(failed ? '\nSome tests FAILED.' : `\nAll tests passed: ${names.join(', ')}.`); process.exit(failed ? 1 : 0);
}
if (process.argv[2] === '--worker') worker(process.argv.slice(3)); else main().catch(e => { console.error(e.message); process.exit(1); });
