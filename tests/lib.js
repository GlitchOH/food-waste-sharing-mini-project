// Shared helpers. N picks which local Firebase copy to use (see run.js).
const N = +(process.env.N || 0),
  AP = 9100 + N,
  FP = 8180 + N;
const { chromium } = require('playwright'),
  A = require('assert');
const path = require('path'),
  U = 'http://127.0.0.1:' + (process.env.WEB || 8123) + '/';
exports.A = A;
exports.U = U;
exports.T = Date.now().toString(36) + process.pid.toString(36);
const T = exports.T;
exports.errs = [];
exports.ok = m => console.log(process.argv[1].split('/').pop(), 'ok', m);
exports.open = async () => (exports.b = await chromium.launch());
exports.person = async (mobile, opt = {}) => {
  const c = await exports.b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1100, height: 850 }, ...opt });
  await c.route('https://www.gstatic.com/firebasejs/12.19.0/*', r =>
    r.fulfill({
      path: path.join(__dirname, 'node_modules/firebase') + '/' + r.request().url().split('/').pop(),
      contentType: 'text/javascript',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await c.route('**/config.js', r =>
    r.fulfill({
      contentType: 'text/javascript',
      body:
        "window.FIREBASE_CONFIG={apiKey:'demo',authDomain:'x',projectId:'demo-baakki',appId:'1'};window.BAAKKI_EMULATOR={auth:" +
        AP +
        ',store:' +
        FP +
        '};',
    }),
  );
  const p = await c.newPage();
  p.setDefaultTimeout(9000);
  p.on('pageerror', e => exports.errs.push(e.message));
  await p.goto(U);
  await p.waitForSelector('#v-home:not([hidden])');
  return p;
};
exports.go = async (p, v) => {
  await p.evaluate(v => (location.hash = v), v);
  await p.waitForSelector(`#v-${v}:not([hidden])`);
};
exports.signup = async (p, role, cat, name, geo = '', live = true) => {
  await exports.go(p, 'signup');
  await p.check({ donor: '#rdonor', volunteer: '#rvol', recipient: '#rrec' }[role]);
  await p.selectOption('#scat', cat);
  await p.fill('#sname', name);
  await p.fill('#sarea', 'Town');
  if (role !== 'volunteer') await p.fill('#splace', '12 Main Rd');
  await p.fill('#sphone', '9000000001');
  await p.fill('#sgeo', geo);
  if (live) {
    await p.fill('#semail', (name + T).replace(/\W/g, '') + '@example.com');
    await p.fill('#spass', 'secret12');
  }
  await p.click('#subtn');
  await p.waitForSelector(role === 'donor' ? '#v-give:not([hidden])' : '#v-collect:not([hidden])').catch(async () => {
    throw Error(
      'signup ' +
        name +
        ': ' +
        (await p.textContent('#signup .err')) +
        ' | ' +
        (await p.textContent('#toast')) +
        ' | ' +
        (await p.evaluate(() => location.hash + document.querySelector('#nav').textContent)),
    );
  });
};
exports.fill = async (p, food, o = {}) => {
  await p.fill('#food', food);
  await p.fill('#qty', o.qty || '40');
  await p.click('#now');
  await p.selectOption('#storage', o.storage || 'hot');
  await p.selectOption('#within', o.within || '60');
  await p.fill('#allergens', 'Dairy');
  await p.fill('#prep', 'Kitchen');
  for (const s of ['s1', 's2', 's3', 's4']) await p.check('#' + s);
  if (o.m) {
    for (const m of ['free', 'paid', 'self']) await p.setChecked('#m' + m, o.m.includes(m));
    if (o.fee) {
      await p.fill('#fee', o.fee);
      await p.selectOption('#payer', o.payer);
      if (o.km) await p.fill('#maxkm', o.km);
    }
  }
};
exports.post = async (p, food, o) => {
  await exports.fill(p, food, o);
  await p.click('#gbtn');
  await p
    .locator('#posts article', { hasText: food })
    .waitFor()
    .catch(async e => {
      throw Error(
        'post failed: ' + (await p.textContent('#give .err')) + ' | ' + (await p.textContent('#toast')) + ' | ' + (await p.textContent('#posts')),
      );
    });
  await p.waitForFunction(() => !document.querySelector('#gbtn').disabled && !document.querySelector('#food').value);
};
exports.twice = async l => {
  await l.click();
  await l.click();
};
exports.toast = (p, t) =>
  p
    .locator('#toast', { hasText: t })
    .waitFor()
    .catch(async () => {
      throw Error('toast wanted ' + t + ', got: ' + (await p.textContent('#toast')));
    });
exports.run = f =>
  exports
    .open()
    .then(f)
    .then(async () => {
      A.deepEqual(exports.errs, []);
      exports.ok('no script errors');
      await exports.b.close();
    })
    .catch(e => {
      console.error(
        process.argv[1].split('/').pop(),
        'FAIL',
        e.message.slice(0, 900),
        '\n',
        e.stack
          .split('\n')
          .filter(l => l.includes('/t_'))
          .join('\n'),
        exports.errs,
      );
      process.exit(1);
    });
const R = (exports.R = 'http://127.0.0.1:' + FP + '/v1/projects/demo-baakki/databases/(default)/documents/');
exports.own = { Authorization: 'Bearer owner', 'content-type': 'application/json' };
exports.tok = async n => {
  const j = await (
    await fetch('http://127.0.0.1:' + AP + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: (n + T).replace(/\W/g, '') + '@example.com', password: 'secret12', returnSecureToken: true }),
    })
  ).json();
  return { id: j.localId, h: { Authorization: 'Bearer ' + j.idToken, 'content-type': 'application/json' } };
};
const V = (exports.V = x =>
  x === null
    ? { nullValue: null }
    : Array.isArray(x)
      ? { arrayValue: { values: x.map(V) } }
      : typeof x === 'object'
        ? { mapValue: { fields: F(x) } }
        : typeof x === 'string'
          ? { stringValue: x }
          : typeof x === 'boolean'
            ? { booleanValue: x }
            : Number.isInteger(x)
              ? { integerValue: String(x) }
              : { doubleValue: x });
const F = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, V(v)]));
const D = v =>
  'mapValue' in v
    ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, D(x)]))
    : 'arrayValue' in v
      ? (v.arrayValue.values || []).map(D)
      : 'integerValue' in v
        ? +v.integerValue
        : Object.values(v)[0];
exports.get = (p, h = {}) => fetch(R + p, { headers: h }).then(r => r.status);
exports.read = async p => D({ mapValue: await (await fetch(R + p, { headers: exports.own })).json() });
exports.commit = (h, ws) =>
  fetch(R.replace(/documents\/$/, 'documents:commit'), {
    method: 'POST',
    headers: h,
    body: JSON.stringify({
      writes: ws.map(([p, o, m]) =>
        o === null
          ? { delete: 'projects/demo-baakki/databases/(default)/documents/' + p }
          : {
              update: { name: 'projects/demo-baakki/databases/(default)/documents/' + p, fields: F(o) },
              ...(m ? { updateMask: { fieldPaths: Object.keys(o) } } : {}),
            },
      ),
    }),
  }).then(r => r.status);

exports.AP = AP;
exports.fresh = async () => {
  const r = await fetch('http://127.0.0.1:' + FP + '/emulator/v1/projects/demo-baakki/databases/(default)/documents', { method: 'DELETE' });
  if (!r.ok) throw Error('no emulator');
};
const run = exports.run;
exports.run = f =>
  exports.fresh().then(
    () => run(f),
    e => {
      console.error(e);
      process.exit(1);
    },
  );

// one step on a post plus its ledger line, as the site writes it
exports.line = (kind, name, id, p, x = {}) => [
  'activity/' + kind + '-' + name,
  {
    kind,
    post: id,
    donorId: p.donorId,
    volunteerId: p.volunteerId || '',
    method: p.method || '',
    qty: p.qty,
    food: p.food,
    made: p.created,
    at: Date.now(),
    void: false,
    ...x,
  },
];
exports.ev = async (id, k, by, o, t = '') => {
  const p = await exports.read('posts/' + id),
    log = [...p.log, { k, by, at: Date.now(), t }],
    x = { ...o, log };
  if (k === 'handover' && !('confirmed' in o)) x.confirmed = true;
  const q = { ...p, ...x },
    w = [['posts/' + id, x, 1]];
  if (k === 'claim') w.push(exports.line('accept', id + '-' + log.length, id, q));
  if (k === 'release') w.push(exports.line('cancel', id + '-' + log.length, id, p));
  const fin = y => y.confirmed && (y.status === 'delivered' || (y.status === 'collected' && y.method === 'self'));
  if (fin(q) && !fin(p)) w.push(exports.line('done', id, id, q));
  return w;
};
exports.docs = async c =>
  ((await (await fetch(R + c + '?pageSize=300', { headers: exports.own })).json()).documents || []).map(d => ({
    id: d.name.split('/').pop(),
    ...D({ mapValue: d }),
  }));
