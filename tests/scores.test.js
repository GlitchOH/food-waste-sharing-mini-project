// Contribution score, badges and leaderboards.
const L = require('./lib'),
  { A, ok, go, T, twice, toast } = L;
L.run(async () => {
  const [r, n, k, v, a, x] = await Promise.all([L.person(), L.person(), L.person(), L.person(true), L.person(), L.person()]);
  await Promise.all([
    L.signup(r, 'donor', 'restaurant', 'Diner'),
    L.signup(n, 'donor', 'ngo', 'Aid'),
    L.signup(k, 'donor', 'catering', 'Cater'),
    L.signup(v, 'volunteer', 'person', 'Anu'),
    L.signup(a, 'volunteer', 'person', 'Boss'),
  ]);
  const [R, N, K, V, B] = await Promise.all(['Diner', 'Aid', 'Cater', 'Anu', 'Boss'].map(q => L.tok(q))),
    DAY = 864e5;
  await go(v, 'account');
  await v.check('#avis');
  await v.click('#account button:not([type])');
  await toast(v, 'saved');
  const rec = (i, d, o = {}) =>
    L.line(
      'done',
      'seed' + i,
      'seed' + i,
      { donorId: R.id, volunteerId: V.id, method: 'free', qty: 100, food: 'F' + i, created: Date.now() - d * DAY - 36e5 },
      { at: Date.now() - d * DAY, ...o },
    );
  A.equal(await L.commit(V.h, [rec(0, 0)]), 403);
  A.equal(await L.commit(V.h, [['profiles/' + V.id, { verified: true }, 1]]), 403);
  A.equal(await L.commit(V.h, [['profiles/' + V.id, { score: 100 }, 1]]), 403);
  A.equal(await L.commit(V.h, [['profiles/' + V.id, { name: 'Fake' }, 1]]), 403);
  ok('users cannot write counts, scores, verification or a different name');
  const w = [];
  for (let i = 0; i < 12; i++) w.push(rec(i, i * 7 + 0.5));
  for (let i = 20; i < 22; i++) w.push(rec(i, 3, { donorId: N.id, volunteerId: '', method: 'self', qty: 40 }));
  w.push(rec(30, 20, { donorId: K.id, volunteerId: '', method: 'self', qty: 900 }));
  w.push(['activity/cancel-z', { ...rec(40, 2)[1], kind: 'cancel' }]);
  A.equal(await L.commit(L.own, w), 200);
  const stars = [
    [5, 5, 5, 5],
    [4, 4, 4, 4],
    [3, 3, 3, 3],
  ];
  await L.commit(
    L.own,
    stars.map((s, i) => [
      'ratings/s' + i,
      {
        post: 'seed' + i,
        by: 'u' + i,
        byRole: 'donor',
        to: V.id,
        as: 'volunteer',
        stars: s,
        text: 'T' + i,
        method: 'free',
        at: Date.now(),
        hidden: false,
      },
    ]),
  );
  const see = async (p, id) => {
      await p.evaluate(i => (location.hash = 'p-' + i), id);
      await p.waitForSelector('#v-profile:not([hidden])');
    },
    score = async () => +(await x.locator('h3', { hasText: 'score:' }).textContent()).match(/score: (\d+)/)[1];
  await see(x, V.id);
  await x.locator('#prof', { hasText: 'from 3 reviews' }).waitFor();
  await x
    .locator('.badges', { hasText: 'Reliable' })
    .waitFor({ timeout: 500 })
    .then(
      () => A.fail('92% is not 95%'),
      () => {},
    );
  A.equal(await score(), Math.round((12 / 50) * 40 + 20 + (12 / 13) * 20 + (4 / 5) * (3 / 5) * 20));
  A.deepEqual(await x.locator('.badges span').allTextContents(), ['First Delivery', '10 Successful Deliveries', '1000 Meals Delivered']);
  await L.commit(L.own, [['activity/cancel-z', { void: true }, 1]]);
  await x.locator('.badges', { hasText: 'Reliable Volunteer' }).waitFor();
  await see(x, R.id);
  await x.locator('.badges', { hasText: 'Consistent Donor' }).waitFor();
  A.equal(await score(), Math.round((12 / 50) * 30 + 25 + 15));
  ok('score equals the documented sum worked out separately; badge limits exact');
  await go(x, 'leaders');
  const b = x.locator('#board .rank'),
    names = () => x.locator('#board .rank a').allTextContents(),
    pick = (i, q) => x.selectOption('#' + i, q);
  await b.first().waitFor();
  const want = async q => {
    let g;
    for (let i = 0; i < 30; i++) {
      await x.waitForTimeout(100);
      g = await names();
      if (JSON.stringify(g) === JSON.stringify(q)) break;
    }
    A.deepEqual(g, q);
  };
  await pick('lb', 'donor');
  await want(['Diner', 'Cater', 'Aid']);
  await pick('lp', '30');
  await want(['Cater', 'Diner', 'Aid']);
  await pick('lp', '7');
  await want(['Diner', 'Aid']);
  await pick('lp', '0');
  for (const [q, z] of [
    ['restaurant', ['Diner']],
    ['catering', ['Cater']],
    ['ngo', ['Aid']],
    ['event', []],
    ['volunteer', ['Anu']],
  ]) {
    await pick('lb', q);
    await want(z);
  }
  await go(n, 'account');
  await n.fill('#aarea', 'Ollur');
  await n.click('#account button:not([type])');
  await toast(n, 'saved');
  await pick('lb', 'donor');
  await x.locator('#la option[value=ollur]').waitFor({ state: 'attached' });
  await pick('la', 'ollur');
  await want(['Aid']);
  await pick('la', 'town');
  await want(['Diner', 'Cater']);
  await pick('la', '');
  ok('leaderboards: categories, week, month, all time, location');
  // admin
  await L.commit(L.own, [['admins/' + B.id, { ok: true }]]);
  await a.reload();
  await go(a, 'admin');
  for (const [p, t, nm] of [
    [r, R, 'Diner'],
    [v, V, 'Anu'],
  ]) {
    await go(p, 'account');
    await p.fill('#vcontact', 'Sam');
    await p.fill('#vreg', 'R1');
    await p.fill('#vabout', 'Helps');
    await p.click('#verify button');
    await a.locator('#arequests article', { hasText: nm }).locator('[data-decide="1"]').click();
    await p.locator('#vstate', { hasText: 'is verified' }).waitFor();
    A.equal((await L.read('profiles/' + t.id)).verified, true);
  }
  await see(x, R.id);
  await x.locator('.badges', { hasText: 'Verified Organisation' }).waitFor();
  await see(x, V.id);
  await x.locator('#prof .tag.yes').waitFor();
  ok('admin approval verifies organisation and volunteer; badge appears');
  await see(r, V.id);
  const rv = r.locator('#prof article', { hasText: 'T0' });
  await rv.locator('summary').click();
  await rv.locator('input').fill('Fake review');
  await rv.locator('[data-badreview]').click();
  await toast(r, 'admin will look');
  const rp = a.locator('#areports article', { hasText: 'Fake review' });
  await rp.locator('[data-hide]').click();
  await x.locator('#prof', { hasText: '3.5 of 5 stars from 2 reviews' }).waitFor();
  A.equal(await L.get('ratings/s0'), 403);
  A.equal(await L.commit(R.h, [['ratings/s1', { hidden: true }, 1]]), 403);
  await rp.locator('input').fill('Removed it');
  await rp.locator('[data-answer]').click();
  await toast(r, 'Removed it');
  ok('fake review reported, removed by admin, average corrected');
  await go(x, 'leaders');
  await pick('lb', 'catering');
  const ck = a.locator('#acheck article', { hasText: 'F30' });
  await ck.locator('text=900 servings').first().waitFor();
  await ck.locator('[data-void]').click();
  await x.locator('#board', { hasText: 'No completed' }).waitFor();
  await ck.locator('[data-void]').click();
  await want2();
  async function want2() {
    await b.first().waitFor();
    A.deepEqual(await names(), ['Cater']);
  }
  A.equal(await L.commit(K.h, [['activity/done-seed30', { void: true }, 1]]), 403);
  A.equal(await L.commit(B.h, [['activity/done-seed30', { qty: 5000 }, 1]]), 403, 'even admin cannot raise numbers');
  ok('suspicious handover listed, left out, and put back by admin only');
  await twice(a.locator('#ausers article', { hasText: 'Cater' }).locator('[data-block]'));
  await x.locator('#board', { hasText: 'No completed' }).waitFor();
  await see(x, K.id);
  await x.locator('#prof', { hasText: 'private' }).waitFor();
  ok('suspended account leaves the leaderboard and public pages');
});
