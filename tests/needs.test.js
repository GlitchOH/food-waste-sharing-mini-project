// "Food needed": recipients say what they need, donors nearby see it without a name.
const L = require('./lib'),
  { A, ok, go } = L;
L.run(async () => {
  const [r, near, far, v] = await Promise.all([L.person(true), L.person(), L.person(), L.person()]);
  await Promise.all([
    L.signup(r, 'recipient', 'home', 'Secret Shelter', '10.52761, 76.21441'),
    L.signup(near, 'donor', 'hostel', 'Near', '10.53, 76.22'),
    L.signup(far, 'donor', 'hostel', 'Far', '11.5, 76.2'),
    L.signup(v, 'volunteer', 'person', 'Anu'),
  ]);
  const [rt, nt, vt] = await Promise.all(['Secret Shelter', 'Near', 'Anu'].map(L.tok));
  await r.click('#need button');
  A.match(await r.textContent('#need .err'), /whole number/);
  await r.fill('#nqty', '30');
  await r.selectOption('#ntype', 'veg');
  await r.click('#need button');
  await r.locator('#myneed', { hasText: '30 veg servings' }).waitFor();
  await near.locator('#needlist', { hasText: '30 veg servings' }).waitFor();
  await near.waitForFunction(() => /Alerts \(1\)/.test(document.querySelector('#nav').textContent));
  A.equal(await far.locator('#needed').isVisible(), false);
  const saved = await L.read('needs/' + rt.id);
  A.deepEqual(Object.keys(saved).sort(), ['area', 'created', 'lat', 'lng', 'qty', 'type', 'until']);
  A.deepEqual([saved.lat, saved.lng], [10.53, 76.21]);
  A.doesNotMatch(await near.textContent('body'), /Secret/);
  await near.locator('[data-fill]').click();
  A.equal(await near.inputValue('#qty'), '30');
  ok('nearby donors see and are alerted, others are not; no name is saved');

  const n = Date.now(), good = { area: 'Town', lat: null, lng: null, qty: 5, type: 'any', created: n, until: n + 36e5 }, put = (t, id, o) => L.commit(t.h, [['needs/' + id, { ...good, ...o }]]);
  A.equal(await put(rt, rt.id, {}), 200);
  for (const [why, t, id, o] of [['for someone else', nt, rt.id, {}], ['a donor asking', nt, nt.id, {}], ['a name', rt, rt.id, { name: 'x' }], ['too many', rt, rt.id, { qty: 1001 }], ['two days', rt, rt.id, { until: n + 2 * 864e5 }], ['another area', rt, rt.id, { area: 'Else' }]]) A.equal(await put(t, id, o), 403, why);
  A.deepEqual([await L.get('needs/' + rt.id, vt.h), await L.get('needs/' + rt.id), await L.get('needs/' + rt.id, nt.h)], [403, 403, 200]);
  ok('the server refuses false, long or named needs, and hides them from visitors and volunteers');

  await r.click('[data-unneed]');
  await near.locator('#needed').waitFor({ state: 'hidden' });
  A.equal(await L.get('needs/' + rt.id, L.own), 404);
  await r.locator('#need').waitFor();
  A.equal(await r.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  ok('it can be taken back');
});
