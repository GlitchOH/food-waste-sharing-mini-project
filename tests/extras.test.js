// WhatsApp sharing, ending soon alerts, posting again, records and deleting an account.
const L = require('./lib'),
  { A, ok, go, T, twice, toast } = L;
const fs = require('fs');
L.run(async () => {
  const [d, v, m, x] = await Promise.all([L.person(), L.person(true), L.person(true), L.person()]);
  A.ok(await x.locator('#totals').isHidden());
  await Promise.all([
    L.signup(d, 'donor', 'hostel', 'Hostel'),
    L.signup(v, 'volunteer', 'ngo', 'Helper'),
    L.signup(m, 'recipient', 'family', 'Mina'),
  ]);
  const [D, V, M] = await Promise.all(['Hostel', 'Helper', 'Mina'].map(n => L.tok(n)));
  const it = (p, b, t) => p.locator(`#${b} article`, { hasText: t }),
    F = 'Rice ' + T,
    G = '=SUM ' + T,
    find = async t => (await L.docs('posts')).find(p => p.food === t);
  await L.post(d, F, { qty: '40' });
  const href = decodeURIComponent(await it(d, 'posts', F).locator('a.btn').getAttribute('href'));
  A.match(href, new RegExp('wa.me/\\?text=Free food on Baakki: ' + F + ', 40 servings, veg, in Town\\. Collect before .*http://127'));
  A.ok(!/9000000001|12 Main/.test(href));
  ok('WhatsApp message has the food and link, no phone or address');
  // ending soon
  let f = await find(F),
    now = Date.now();
  await L.commit(L.own, [
    ['users/' + V.id, { created: now - 9e6, seen: now - 9e6 }, 1],
    ['users/' + M.id, { created: now - 9e6, seen: now - 9e6 }, 1],
    ['posts/' + f.id, { by: now + 20 * 6e4, created: now - 60 * 6e4 }, 1],
  ]);
  await go(v, 'alerts');
  await v.locator('#alerts', { hasText: 'Ending soon: ' + F }).waitFor();
  await go(d, 'alerts');
  await d.locator('#alerts', { hasText: 'Nobody has taken ' + F }).waitFor();
  ok('ending soon alerts reach volunteer and donor');
  await go(m, 'collect');
  A.match(await m.title(), /^\(\d+\) /);
  // complete
  await go(d, 'give');
  await go(v, 'collect');
  await it(v, 'open', F).locator('[data-do=claim]').click();
  await it(v, 'mine', F).locator('[data-do=pickup]').waitFor();
  await go(v, 'account');
  await v.locator('#leavebox summary').click();
  await v.fill('#lvpass', 'secret12');
  await twice(v.locator('[data-leave]'));
  await toast(v, 'Finish or cancel');
  A.equal(await L.commit(D.h, [['posts/' + f.id + '/private/contact', null]]), 403, 'contact of a live listing');
  ok('cannot leave in the middle of a job');
  await go(v, 'collect');
  await it(v, 'mine', F).locator('[data-do=pickup]').click();
  await it(v, 'mine', F).locator('[data-do=deliver]').click();
  await it(d, 'posts', F).locator('[data-do=confirm]').click();
  await it(d, 'posts', F).locator('[data-again]').waitFor();
  for (let i = 0; i < 20 && !(await L.docs('activity')).some(a => a.kind === 'done'); i++) await x.waitForTimeout(200);
  await x.reload();
  await x.locator('#tnums', { hasText: '1confirmed handover' }).waitFor();
  ok('home shows real totals only after the first confirmed handover');
  // post again
  await it(d, 'posts', F).locator('[data-again]').click();
  A.equal(await d.inputValue('#food'), F);
  A.equal(await d.inputValue('#qty'), '40');
  A.equal(await d.inputValue('#cooked'), '');
  A.ok(!(await d.isChecked('#s1')));
  await d.click('#gbtn');
  A.match(await d.textContent('#give .err'), /time the food was cooked/);
  await L.fill(d, G, { qty: '15', m: ['self'] });
  await d.click('#gbtn');
  await it(d, 'posts', G).waitFor();
  ok('post again copies details but asks for cooked time and declaration afresh');
  await it(m, 'open', G).locator('[data-choose=self]').click();
  await it(m, 'open', G).locator('[data-ask]').click();
  await it(m, 'mine', G).waitFor();
  await it(d, 'posts', G).locator('[data-do=handover]').click();
  await it(m, 'past', G).waitFor();
  // records
  await go(d, 'impact');
  const [dl] = await Promise.all([d.waitForEvent('download'), d.click('[data-csv]')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  A.equal(csv.trim().split('\r\n').length, 3);
  A.ok(csv.includes('"\'=SUM') && !/9000000001|12 Main/.test(csv));
  A.match(await d.textContent('#weekly div:last-child'), /55This week/);
  ok('records file and weekly figures are right; formulas are made harmless');
  // attacks on leaving
  const g = await find(G);
  A.equal(await L.commit(V.h, [['users/' + D.id, null]]), 403);
  A.equal(await L.commit(V.h, [['profiles/' + D.id, null]]), 403);
  A.equal(await L.commit(D.h, [['profiles/' + D.id, null]]), 403, 'profile alone');
  A.equal(await L.commit(V.h, [['posts/' + f.id + '/private/contact', null]]), 403);
  A.equal(await L.commit(D.h, [['posts/' + f.id, null]]), 403);
  A.equal(await L.commit(D.h, [['posts/' + g.id + '/private/dest', null]]), 403);
  A.equal(await L.commit(D.h, [['verifications/' + D.id, null]]), 403, 'verification alone');
  await L.commit(L.own, [['users/' + V.id, { blocked: true }, 1]]);
  A.equal(await L.commit(V.h, [['users/' + V.id, null]]), 403, 'suspended');
  await L.commit(L.own, [['users/' + V.id, { blocked: false }, 1]]);
  ok('nobody can delete others; suspended accounts and single pieces are refused');
  // leave
  for (const [p, t] of [
    [d, D],
    [m, M],
    [v, V],
  ]) {
    await go(p, 'account');
    await p.evaluate(() => (document.querySelector('#leavebox').open = true));
    if (p === d) {
      await twice(p.locator('[data-leave]'));
      await toast(p, 'Enter your password');
      await p.waitForTimeout(5200);
      await p.fill('#lvpass', 'wrongpass');
      await twice(p.locator('[data-leave]'));
      await toast(p, 'wrong');
      await p.waitForTimeout(5200);
      A.equal(await L.get('users/' + t.id, L.own), 200);
    }
    await p.fill('#lvpass', 'secret12');
    await twice(p.locator('[data-leave]'));
    await toast(p, 'deleted');
    await p.waitForSelector('#v-home:not([hidden])');
    for (const c of ['users', 'profiles', 'avatars']) A.equal(await L.get(c + '/' + t.id, L.own), 404);
  }
  A.equal(await L.get('posts/' + f.id + '/private/contact', L.own), 404);
  A.equal(await L.get('posts/' + g.id + '/private/contact', L.own), 404);
  A.equal(await L.get('posts/' + g.id + '/private/dest', L.own), 404);
  A.equal(await L.get('posts/' + f.id, L.own), 200);
  await go(d, 'login');
  await d.fill('#lemail', 'Hostel' + T + '@example.com');
  await d.fill('#lpass', 'secret12');
  await d.click('#login button:not([type])');
  await d.waitForFunction(() => /wrong/.test(document.querySelector('#login .err').textContent));
  A.equal((await L.docs('activity')).filter(a => a.kind === 'done').length, 2);
  ok('leaving removes sign-in, profile, phone and address; food records stay');
  await L.signup(d, 'donor', 'hostel', 'Hostel');
  ok('the same email can join again');
});
