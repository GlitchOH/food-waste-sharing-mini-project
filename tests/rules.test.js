// What the database rules must refuse, plus verification, limits and suspension.
const L = require('./lib'),
  { A, ok, go, T, twice, toast } = L;
L.run(async () => {
  const [d, h, n, a] = await Promise.all([L.person(), L.person(true), L.person(), L.person()]);
  await Promise.all([
    L.signup(d, 'donor', 'hostel', 'Hall<b>'),
    L.signup(h, 'donor', 'individual', 'Home', '10.52761, 76.21441'),
    L.signup(n, 'volunteer', 'ngo', 'Rescue'),
    L.signup(a, 'volunteer', 'person', 'Boss'),
  ]);
  const [dt, ht, nt, at] = await Promise.all(['Hall<b>', 'Home', 'Rescue', 'Boss'].map(L.tok));
  const bad = async (p, m) => A.equal(await p, 403, m),
    good = async (p, m) => A.equal(await p, 200, m);
  await bad(L.commit(nt.h, [['admins/' + nt.id, { x: 1 }]]), 'self admin');
  await bad(L.commit(nt.h, [['users/' + nt.id, { role: 'donor' }, 1]]), 'role');
  await bad(L.commit(nt.h, [['users/' + nt.id, { category: 'person' }, 1]]), 'cat');
  await bad(L.commit(nt.h, [['verified/' + nt.id, { name: 'Rescue', category: 'ngo', at: 1 }]]), 'self verify');
  await bad(L.commit(nt.h, [['settings/food', { room: 0, cold: 0, hot: 0, source: '', updated: 1 }]]), 'settings');
  await bad(L.get('users', nt.h));
  await bad(L.get('users/' + dt.id, nt.h));
  await bad(L.get('verifications', nt.h));
  await bad(L.get('posts'));
  await bad(L.get('verified'));
  ok('users cannot make themselves admin, verified, or another role; profiles private');
  const now = () => Date.now(),
    P = (o = {}) => {
      const t = now();
      return {
        donorId: dt.id,
        donor: 'Hall<b>',
        category: 'hostel',
        area: 'Town',
        methods: ['free'],
        fee: 0,
        payer: '',
        maxKm: 0,
        dnote: '',
        method: '',
        recipientId: '',
        destArea: '',
        destLat: null,
        destLng: null,
        charge: 0,
        pay: '',
        confirmed: false,
        lat: null,
        lng: null,
        food: 'b',
        qty: 3,
        type: 'veg',
        cooked: t - 60000,
        by: t + 3600000,
        storage: 'room',
        allergens: 'None',
        prep: 'k',
        hygienic: true,
        declared: true,
        photo: false,
        created: t,
        status: 'open',
        volunteerId: '',
        volunteer: '',
        eta: 0,
        rev: 0,
        log: [{ k: 'post', by: dt.id, at: t, t: '' }],
        ...o,
      };
    };
  let last;
  const mk = (o, x = {}, k = dt) => {
    last = 'p' + Math.random().toString(36).slice(2);
    return L.commit(k.h, [
      ['posts/' + last, P(o)],
      ...(x.c === null ? [] : [['posts/' + last + '/private/contact', { phone: '1', place: 'x' }]]),
      ...(x.ph ? [['posts/' + last + '/media/photo', { data: x.ph }]] : []),
    ]);
  };
  await good(mk());
  const pid = last;
  for (const [m, o, x, k] of [
    ['no contact', {}, { c: null }],
    ['qty 0', { qty: 0 }],
    ['fraction', { qty: 1.5 }],
    ['type', { type: 'x' }],
    ['storage', { storage: 'x' }],
    ['allergens', { allergens: ' ' }],
    ['prep', { prep: '' }],
    ['hygiene', { hygienic: false }],
    ['declared', { declared: false }],
    ['name', { donor: 'Fake' }],
    ['cat', { category: 'ngo' }],
    ['price', { price: 50 }],
    ['free with fee', { fee: 50, payer: 'donor' }],
    ['no method', { methods: [] }],
    ['bad method', { methods: ['sell'] }],
    ['paid no fee', { methods: ['paid'], fee: 0, payer: 'donor' }],
    ['huge fee', { methods: ['paid'], fee: 5000, payer: 'donor' }],
    ['half fee', { methods: ['paid'], fee: 10.5, payer: 'donor' }],
    ['no payer', { methods: ['paid'], fee: 50 }],
    ['past', { by: now() - 1 }],
    ['2 days', { by: now() + 2 * 864e5 }],
    ['future', { cooked: now() + 9e5 }],
    ['claimed', { status: 'delivered' }],
    ['lat', { lat: 200, lng: 1 }],
    ['photo missing', { photo: true }],
    ['other id', { donorId: ht.id }],
    ['old created', { created: now() - 9e6 }],
    ['volunteer posts', { donorId: nt.id, donor: 'Rescue', category: 'ngo', log: [{ k: 'post', by: nt.id, at: now(), t: '' }] }, {}, nt],
  ])
    await bad(mk(o, x, k), m);
  await good(mk({ photo: true }, { ph: 'data:image/jpeg;base64,' + 'A'.repeat(1e5) }));
  await bad(mk({ photo: true }, { ph: 'data:image/jpeg;base64,' + 'A'.repeat(16e4) }));
  await bad(mk({ photo: true }, { ph: 'http://x' }));
  ok('31 bad listings (any food price, wrong fees) refused, valid ones accepted');
  const hp = { donorId: ht.id, donor: 'Home', category: 'individual', log: [{ k: 'post', by: ht.id, at: now(), t: '' }] };
  await good(mk(hp, {}, ht));
  await bad(mk({ ...hp, place: '12 Main Rd' }, {}, ht));
  A.equal((await L.read('users/' + ht.id)).lat, 10.53);
  ok("a private person's address cannot be on a listing, map point is rounded");
  const ph = 'posts/' + pid,
    ev = (k, by, o, t = '') => L.ev(pid, k, by, o, t),
    C = { status: 'claimed', method: 'free', volunteerId: nt.id, volunteer: 'Rescue', eta: 0 };
  await bad(L.get(ph + '/private/contact', nt.h));
  await bad(L.commit(nt.h, [[ph, C, 1]]), 'no log');
  await bad(L.commit(nt.h, await ev('claim', at.id, C)), 'signed as other');
  await bad(L.commit(nt.h, await ev('claim', nt.id, { ...C, volunteer: 'X' })));
  await bad(L.commit(nt.h, await ev('claim', nt.id, { ...C, qty: 99 })));
  await bad(L.commit(dt.h, await ev('claim', dt.id, { ...C, volunteerId: dt.id, volunteer: 'Hall<b>' })), 'donor claims');
  await good(L.commit(nt.h, await ev('claim', nt.id, C)));
  await bad(L.commit(at.h, await ev('claim', at.id, { ...C, volunteerId: at.id, volunteer: 'Boss' })), 'second claim');
  await good(L.get(ph + '/private/contact', nt.h));
  await bad(L.get(ph + '/private/contact', at.h));
  await bad(L.commit(at.h, await ev('eta', at.id, { eta: now() + 6e5 })));
  await bad(L.commit(nt.h, await ev('eta', nt.id, { eta: now() + 864e5 })));
  await bad(L.commit(nt.h, await ev('deliver', nt.id, { status: 'delivered' })), 'skip handover');
  await bad(L.commit(nt.h, await ev('handover', nt.id, { status: 'collected' })));
  await bad(L.commit(nt.h, await ev('edit', nt.id, { qty: 1, rev: 1 })));
  await bad(L.commit(dt.h, [[ph, { log: [] }, 1]]), 'wipe log');
  await bad(L.commit(dt.h, await ev('edit', dt.id, { qty: 0, rev: 1 })));
  await bad(L.commit(dt.h, await ev('edit', dt.id, { qty: 5 })), 'no rev');
  await good(L.commit(dt.h, await ev('edit', dt.id, { qty: 5, rev: 1 })));
  await good(L.commit(dt.h, await ev('handover', dt.id, { status: 'collected' })));
  await bad(L.commit(dt.h, await ev('cancel', dt.id, { status: 'cancelled' })));
  await good(L.commit(nt.h, await ev('deliver', nt.id, { status: 'delivered' })));
  await bad(L.get(ph + '/private/contact', nt.h));
  await bad(L.commit(nt.h, await ev('remove', nt.id, { status: 'removed' })));
  ok('17 wrong steps refused; phone access ends after delivery');
  // verification
  await go(n, 'account');
  A.match(await n.textContent('#vstate'), /not verified/);
  await n.click('#verify button');
  A.match(await n.textContent('#verify .err'), /contact person/);
  const ask = async () => {
    await n.fill('#vcontact', 'Sam');
    await n.fill('#vreg', 'R1');
    await n.fill('#vabout', 'Collects food');
    await n.click('#verify button');
    await n.locator('#vstate', { hasText: 'waiting' }).waitFor();
  };
  await ask();
  await good(L.commit(L.own, [['admins/' + at.id, { ok: true }]]));
  await a.reload();
  await go(a, 'admin');
  const req = a.locator('#arequests article', { hasText: 'Rescue' }).first();
  await a.locator('#nav', { hasText: /Admin \(\d+\)/ }).waitFor();
  await req.locator('[data-decide=""]').click();
  await toast(a, 'Write a reason');
  await req.locator('input').fill('Wrong number');
  await req.locator('[data-decide=""]').click();
  await n.locator('#vstate', { hasText: 'Wrong number' }).waitFor();
  await ask();
  await a.locator('#arequests article', { hasText: 'Rescue' }).first().locator('[data-decide="1"]').click();
  await n.locator('#vstate', { hasText: 'is verified' }).waitFor();
  await go(d, 'impact');
  await d.locator('#counts div', { hasText: 'Verified NGOs1' }).waitFor();
  ok('verification: ask, reject with reason, ask again, approve, count');
  await L.commit(L.own, [['posts/' + last, { by: now() + 3e6 }, 1]]);
  await go(n, 'collect');
  await n.locator('#open article', { hasText: 'Home' }).first().waitFor();
  A.match(await n.locator('#open article', { hasText: 'Home' }).first().textContent(), /address is shown after you accept/);
  await n.locator('#open article', { hasText: 'Home' }).first().locator('button').click();
  await n.locator('#mine', { hasText: 'Collect from: x' }).waitFor();
  await go(h, 'give');
  await h.locator('#posts .tag.yes').waitFor();
  ok('individual address appears only after accepting; badge shows to donor');
  await go(n, 'account');
  await n.fill('#aname', 'Renamed');
  await n.click('#account button:not([type])');
  await n.locator('#vstate', { hasText: 'not verified' }).waitFor();
  let gone = 0;
  for (let i = 0; i < 20 && !gone; i++) {
    gone = (await L.get('verified/' + nt.id, L.own)) === 404;
    await n.waitForTimeout(100);
  }
  A.ok(gone);
  ok('renaming removes the badge');
  // limits
  await go(d, 'give');
  await d.selectOption('#storage', 'room');
  A.match(await d.textContent('#limit'), /No time limit is set/);
  await a.fill('#lroom', '2');
  await a.click('#limits button');
  A.match(await a.textContent('#limits .err'), /who gave/);
  await a.fill('#lsource', 'Test authority');
  await a.click('#limits button');
  await d.locator('#limit', { hasText: 'within 2 hours' }).waitFor();
  await L.fill(d, 'Limit', { storage: 'room', within: '180' });
  await d.click('#gbtn');
  A.match(await d.textContent('#give .err'), /within 2 hours of cooking/);
  await bad(mk({ by: now() + 3 * 36e5 }));
  await good(mk({ by: now() + 3 * 36e5, storage: 'cold' }));
  await good(L.commit(L.own, [['settings/food', null]]));
  ok('admin-set limit is applied on the page and by the server; none by default');
  // suspend
  const S1 = 'Sus ' + T;
  await d.selectOption('#within', '60');
  await d.fill('#food', S1);
  await d.click('#gbtn');
  await d.locator('#posts', { hasText: S1 }).waitFor();
  await a.locator('#aposts article', { hasText: S1 }).waitFor();
  const person = a.locator('#ausers article', { hasText: 'Hall<b>' }).first();
  await twice(person.locator('[data-block]'));
  await d.locator('#note', { hasText: 'suspended' }).waitFor();
  await a.locator('#aposts article', { hasText: S1 }).locator('text=Removed by admin').waitFor();
  await bad(mk());
  await bad(L.get('posts', dt.h));
  await bad(L.commit(dt.h, [['users/' + dt.id, { blocked: false }, 1]]));
  await twice(a.locator('#ausers article', { hasText: 'Renamed' }).first().locator('[data-block]'));
  await h.locator('#toast', { hasText: 'cancelled the pickup' }).waitFor();
  await person.locator('[data-block]').click();
  await d.waitForSelector('#note', { state: 'hidden' });
  await good(mk());
  ok('suspend closes listings and frees pickups; lifting it works');
  await a.setViewportSize({ width: 390, height: 844 });
  A.ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await a.evaluate(() => scrollTo(0, 0));
  await a.waitForTimeout(300);
  // login paths
  await go(n, 'account');
  await n.click('#signout');
  await n.waitForSelector('#v-home:not([hidden])');
  await go(n, 'login');
  await n.fill('#lemail', 'x' + T + '@example.com');
  await n.fill('#lpass', 'wrongpw');
  await n.click('#login button');
  await n.locator('#login .err', { hasText: 'wrong' }).waitFor();
  await fetch('http://127.0.0.1:' + L.AP + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'x' + T + '@example.com', password: 'secret12' }),
  });
  await n.fill('#lpass', 'secret12');
  await n.click('#login button');
  await n.locator('#suhead', { hasText: 'Finish' }).waitFor();
  await n.check('#rvol');
  await n.fill('#sname', 'Half');
  await n.fill('#sarea', 'T');
  await n.fill('#sphone', '9000000002');
  await n.fill('#sgeo', 'abc');
  await n.click('#subtn');
  A.match(await n.textContent('#signup .err'), /map location/);
  await n.fill('#sgeo', '');
  await n.click('#subtn');
  await n.waitForSelector('#v-collect:not([hidden])');
  ok('sign in, wrong password, unfinished sign-up');
});
