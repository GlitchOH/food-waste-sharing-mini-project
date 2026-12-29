// Public profiles, reviews and privacy.
const L = require('./lib'),
  { A, ok, go, T, twice, toast } = L;
L.run(async () => {
  const [r, h, e, v, c, m, x] = await Promise.all([L.person(), L.person(), L.person(), L.person(true), L.person(true), L.person(true), L.person()]);
  await Promise.all([
    L.signup(r, 'donor', 'restaurant', 'Diner'),
    L.signup(h, 'donor', 'hall', 'Hall'),
    L.signup(e, 'donor', 'event', 'Events'),
    L.signup(v, 'volunteer', 'person', 'Anu'),
    L.signup(c, 'volunteer', 'courier', 'Rider'),
    L.signup(m, 'recipient', 'family', 'Mina'),
  ]);
  const [R, H, E, V, C, M] = await Promise.all(['Diner', 'Hall', 'Events', 'Anu', 'Rider', 'Mina'].map(n => L.tok(n)));
  const see = async (p, id) => {
      await p.evaluate(i => (location.hash = 'p-' + i), id);
      await p.waitForSelector('#v-profile:not([hidden])');
    },
    dd = (p, n) => p.locator('#prof dl').first().locator('div', { hasText: n }).locator('dd'),
    is = async (p, n, val) =>
      dd(p, n)
        .filter({ hasText: new RegExp('^' + val + '$') })
        .waitFor();
  for (const [t, n, cat] of [
    [R, 'Diner', 'Restaurant'],
    [H, 'Hall', 'Wedding Hall'],
    [E, 'Events', 'Event Management Company'],
  ]) {
    await see(x, t.id);
    await x.locator('#prof h2', { hasText: n }).waitFor();
    const s = await x.textContent('#prof');
    A.match(s, new RegExp(cat + ', Town'));
    A.match(s, /Not verified/);
    A.match(s, /Member since/);
    A.ok(!/9000000001|12 Main|@example/.test(s));
    A.equal(await L.get('profiles/' + t.id), 200);
  }
  A.equal(await L.get('users/' + R.id), 403);
  A.equal(await L.get('users/' + R.id, V.h), 403);
  ok('restaurant, wedding hall and event organiser register; visitors see profiles without phone, address or email');
  await see(x, V.id);
  await x.locator('#prof', { hasText: 'private' }).waitFor();
  A.equal(await L.get('profiles/' + V.id), 403);
  A.equal(await L.get('profiles/' + M.id), 403);
  await go(v, 'account');
  await v.check('#avis');
  await v.fill('#aabout', 'I help <b>on</b> weekends');
  await v.setInputFiles('#aphoto', require('path').join(__dirname, '../public/share.jpg'));
  await v.waitForSelector('#apreview:not([hidden])');
  await v.click('#account button:not([type])');
  await toast(v, 'saved');
  await x.reload();
  await x.locator('#prof h2', { hasText: 'Anu' }).waitFor();
  await x.locator('#prof img.face').waitFor();
  A.match(await x.textContent('#prof'), /I help <b>on<\/b> weekends/);
  A.ok((await L.read('avatars/' + V.id)).data.length < 50000);
  ok('volunteer profile is private until chosen, then shows photo and text; recipients have none');
  // delivery
  const F = 'Rice ' + T,
    it = (p, b, t = F) => p.locator(`#${b} article`, { hasText: t });
  await go(v, 'collect');
  await L.post(r, F, { qty: '120' });
  await it(v, 'open').locator('[data-do=claim]').click();
  const fp = (await L.docs('posts'))[0].id,
    rate = (k, o = {}, id) => {
      const y = {
        post: fp,
        by: k.id,
        byRole: 'volunteer',
        to: R.id,
        as: 'org',
        stars: [5, 5, 5, 5, 5],
        text: '',
        method: 'free',
        at: Date.now(),
        hidden: false,
        ...o,
      };
      return L.commit(k.h, [['ratings/' + (id || [y.post, k.id, y.to].join('_')), y]]);
    };
  await it(v, 'mine').waitFor();
  A.equal(await rate(V), 403, 'too early');
  await twice(it(v, 'mine').locator('[data-do=release]'));
  await it(v, 'open').locator('[data-do=claim]').click();
  await it(v, 'mine').locator('[data-do=pickup]').click();
  await it(v, 'mine').locator('[data-do=deliver]').click();
  await it(v, 'past').locator('text=Waiting for the donor').waitFor();
  await see(x, V.id);
  await is(x, 'Delivery requests accepted', 2);
  await is(x, 'Cancelled', 1);
  await is(x, 'Successful free', 0);
  A.equal(await rate(V), 403, 'unconfirmed');
  A.equal(await L.commit(V.h, await L.ev(fp, 'handover', V.id, {})), 403, 'self confirm');
  A.equal(await L.commit(V.h, [L.line('done', fp, fp, await L.read('posts/' + fp))]), 403, 'fake done');
  A.equal(await L.commit(R.h, [L.line('done', fp, fp, await L.read('posts/' + fp))]), 403);
  ok('a delivery the volunteer records alone does not count, and cannot be forced');
  await it(r, 'posts').locator('[data-do=confirm]').click();
  await is(x, 'Successful free', 1);
  await is(x, 'Servings delivered free', 120);
  await is(x, 'Completion rate', '50%');
  await x.locator('.badges', { hasText: 'First Delivery' }).waitFor();
  await see(x, R.id);
  await is(x, 'Successfully completed', 1);
  await is(x, 'Servings donated', 120);
  A.deepEqual(await x.locator('.badges span').allTextContents(), ['First Donation', '100 Meals Donated']);
  A.match(await x.textContent('#prof'), new RegExp('Recent donations.*' + F + ', 120 servings'));
  ok('confirmed delivery updates both profiles and awards badges by itself');
  // ratings
  const box = it(v, 'past');
  await box.locator('details[id^=rate-] summary').click();
  await box.locator('[data-rate]').click();
  await toast(v, 'Choose stars');
  for (const [i, n] of [4, 5, 3, 2, 4].entries()) await box.locator('details[id^=rate-] select').nth(i).selectOption(String(n));
  await box.locator('details[id^=rate-] input').fill('Great <i>food</i>');
  await box.locator('[data-rate]').click();
  await toast(v, 'Review sent');
  await box.locator('details[id^=rate-]').waitFor({ state: 'detached' });
  await x.locator('#prof', { hasText: '4.0 of 5 stars from 1 review' }).waitFor();
  const s = await x.textContent('#prof');
  A.match(s, /Great <i>food<\/i>/);
  A.match(s, /A delivery person/);
  ok('review after completion shows on the public profile');
  A.equal(await rate(V), 403, 'dup');
  A.equal(await rate(V, {}, 'second'), 403, 'dup other name');
  A.equal(await rate(R, { as: 'org', byRole: 'donor' }), 403, 'self');
  A.equal(await rate(C), 403, 'outsider');
  A.equal(await rate(R, { to: V.id, as: 'volunteer', byRole: 'donor', stars: [6, 5, 5, 5] }), 403, '6 stars');
  A.equal(await rate(R, { to: V.id, as: 'volunteer', byRole: 'donor', stars: [5] }), 403);
  A.equal(await L.commit(V.h, [['ratings/' + [fp, V.id, R.id].join('_'), { text: 'x' }, 1]]), 403, 'edit');
  A.equal(await rate(R, { to: V.id, as: 'volunteer', byRole: 'donor', stars: [5, 4, 5, 4] }), 200);
  ok('duplicate, self, outsider, out-of-range and early reviews refused by the server');
  // self pickup and paid
  const P = 'Self ' + T,
    Q = 'Paid ' + T;
  await L.post(h, P, { m: ['self'], qty: '10' });
  await it(m, 'open', P).locator('[data-choose=self]').click();
  await it(m, 'open', P).locator('[data-ask]').click();
  await it(h, 'posts', P).locator('[data-do=handover]').click();
  await see(x, H.id);
  await is(x, 'Successfully completed', 1);
  const mb = it(m, 'past', P);
  await mb.locator('details[id^=rate-] summary').click();
  for (let i = 0; i < 5; i++) await mb.locator('details[id^=rate-] select').nth(i).selectOption('5');
  await mb.locator('[data-rate]').click();
  await x.locator('#prof', { hasText: 'A recipient' }).waitFor();
  A.ok(!(await x.textContent('#prof')).includes('Mina'));
  for (const a of await L.docs('activity')) A.ok(!JSON.stringify(a).includes(M.id));
  await L.post(e, Q, { m: ['paid'], fee: '50', payer: 'donor', qty: '30' });
  await it(m, 'open', Q).locator('[data-choose=paid]').click();
  await it(m, 'open', Q).locator('[data-ask]').click();
  await it(c, 'reqs', Q).locator('[data-do=claim]').click();
  await it(c, 'mine', Q).locator('[data-do=pickup]').click();
  await it(c, 'mine', Q).locator('[data-do=deliver]').click();
  await it(m, 'past', Q).locator('[data-do=received]').click();
  await go(c, 'account');
  await c.check('#avis');
  await c.click('#account button:not([type])');
  await toast(c, 'saved');
  await see(x, C.id);
  await is(x, 'Paid deliveries', 1);
  await is(x, 'Successful free', 0);
  A.match(await x.textContent('#prof'), /score: 0 of 100/);
  A.equal(await x.locator('.badges span').count(), 0);
  await see(x, E.id);
  await is(x, 'Successfully completed', 1);
  await go(x, 'leaders');
  await x.locator('#board', { hasText: 'Anu' }).waitFor();
  A.ok(!(await x.textContent('#board')).includes('Rider'));
  ok('self pickup counts and hides the recipient; paid delivery adds nothing to score, badges or ranking');
  await go(v, 'account');
  await v.uncheck('#avis');
  await v.click('#account button:not([type])');
  await toast(v, 'saved');
  await x.waitForFunction(() => !document.querySelector('#board').textContent.includes('Anu'));
  A.equal(await L.get('profiles/' + V.id), 403);
  A.equal(await L.get('avatars/' + V.id), 403);
  ok('going private removes the profile, photo and ranking');
  for (const [p, id] of [
    [x, R.id],
    [v, V.id],
  ])
    for (const w of [360, 1100]) {
      await p.setViewportSize({ width: w, height: 844 });
      for (const y of ['leaders', 'scores']) {
        await go(p, y);
        A.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w + y);
      }
      await see(p, id);
      await p.locator('#prof h2').waitFor();
      A.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w + 'profile');
    }
  ok('no sideways scroll');
  await x.setViewportSize({ width: 390, height: 844 });
});
