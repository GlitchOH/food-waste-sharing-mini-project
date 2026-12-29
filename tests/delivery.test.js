// Self pickup, free delivery and paid delivery, step by step.
const L = require('./lib'),
  { A, ok, go, T, twice, toast } = L;
L.run(async () => {
  const [d, r, r2, v, c, c2] = await Promise.all([L.person(), L.person(true), L.person(true), L.person(true), L.person(true), L.person()]);
  await Promise.all([
    L.signup(d, 'donor', 'hall', 'Hall', '10.50, 76.20'),
    L.signup(r, 'recipient', 'family', 'Mina', '10.55, 76.20'),
    L.signup(r2, 'recipient', 'home', 'Shelter', '11.50, 76.20'),
    L.signup(v, 'volunteer', 'person', 'Anu'),
    L.signup(c, 'volunteer', 'courier', 'Rider'),
    L.signup(c2, 'volunteer', 'courier', 'Biker'),
  ]);
  const it = (p, b, t) => p.locator(`#${b} article`, { hasText: t });
  const own = t => it(d, 'posts', t);
  const [X, Y, Z] = ['Self ', 'Free ', 'Paid '].map(x => x + T);
  await L.fill(d, X, { m: [] });
  await d.click('#gbtn');
  A.match(await d.textContent('#give .err'), /at least one collection/);
  await d.check('#mpaid');
  await d.click('#gbtn');
  A.match(await d.textContent('#give .err'), /whole rupees/);
  await d.fill('#fee', '2000');
  await d.click('#gbtn');
  A.match(await d.textContent('#give .err'), /1 to 1000/);
  await d.fill('#fee', '60');
  await d.click('#gbtn');
  A.match(await d.textContent('#give .err'), /who pays/);
  ok('form checks method, fee and payer');
  await L.post(d, X, { m: ['self'], qty: '5' });
  await L.post(d, Y, { m: ['free'], qty: '6' });
  await L.post(d, Z, { m: ['free', 'paid', 'self'], fee: '60', payer: 'recipient', km: '10', qty: '7' });
  // self
  const card = it(r, 'open', X);
  await card.waitFor();
  let t = await card.textContent();
  A.match(t, /SELF PICKUP/);
  A.ok(!/₹|12 Main|9000000001/.test(t));
  A.equal(await it(v, 'open', X).count(), 0);
  await card.locator('[data-choose=self]').click();
  await card.locator('text=You pay nothing').waitFor();
  await card.locator('[data-ask]').click();
  await it(r, 'mine', X).locator('text=12 Main Rd').waitFor();
  await it(r, 'mine', X).locator('text=Collect it before').waitFor();
  A.equal(await it(r2, 'open', X).count(), 0);
  await own(X).locator('text=Mina will collect it').waitFor();
  await own(X).locator('[data-do=handover]').click();
  await r.locator('#past', { hasText: X }).waitFor();
  ok('SELF PICKUP: reserve, address shown only then, donor confirms, no delivery person');
  // free
  const f = it(r, 'open', Y);
  t = await f.textContent();
  A.match(t, /FREE DELIVERY/);
  A.ok(!t.includes('₹'));
  await f.locator('[data-choose=free]').click();
  await f.locator('text=Deliver to: 12 Main Rd').waitFor();
  await f.locator('[data-ask]').click();
  const j = it(v, 'reqs', Y);
  await j.waitFor();
  t = await j.textContent();
  A.match(t, /FREE DELIVERY/);
  A.match(t, /To Town\. About 5\.6 km/);
  A.ok(!/₹|Mina|12 Main|90000/.test(t));
  await it(c2, 'reqs', Y).locator('[data-skip]').click();
  await toast(c2, 'Rejected');
  A.equal(await it(c2, 'reqs', Y).count(), 0);
  await j.locator('[data-do=claim]').click();
  await it(v, 'mine', Y).locator('text=Deliver to: Mina, 12 Main Rd').waitFor();
  await toast(r, 'Anu will bring');
  A.ok(!(await own(Y).textContent()).includes('Mina'));
  await it(v, 'mine', Y).locator('[data-do=onway]').click();
  await it(r, 'mine', Y).locator('text=On the way').first().waitFor();
  await it(v, 'mine', Y).locator('[data-do=pickup]').click();
  await it(r, 'mine', Y).locator('text=Picked up').waitFor();
  await it(v, 'mine', Y).locator('[data-do=deliver]').click();
  await toast(r, 'was delivered');
  ok('FREE DELIVERY: no charge, reject, accept, on the way, picked up, delivered; donor never sees recipient');
  // paid
  await it(r2, 'open', Z).locator('[data-choose=paid]').click();
  await it(r2, 'open', Z).locator('[data-ask]').click();
  await toast(r2, 'delivers up to 10 km');
  const z = it(r, 'open', Z);
  t = await z.textContent();
  A.match(t, /PAID DELIVERY ₹60/);
  A.match(t, /paid by the recipient/);
  await z.locator('[data-choose=paid]').click();
  await z.locator('.choose', { hasText: '₹60, and you pay it' }).waitFor();
  await own(Z).locator('[data-edit]').click();
  await d.fill('#fee', '90');
  for (const s of ['s1', 's2', 's3', 's4']) await d.check('#' + s);
  await d.click('#gbtn');
  await z.locator('text=PAID DELIVERY ₹90').first().waitFor();
  A.equal(await z.locator('.choose select').inputValue(), '0');
  await z.locator('.choose select').selectOption('20');
  await z.locator('[data-ask]', { hasText: '₹90 and ₹20 tip' }).click();
  await it(c, 'reqs', Z).waitFor();
  t = await it(c, 'reqs', Z).textContent();
  A.match(t, /Accept for ₹110/);
  A.match(t, /adds a ₹20 tip/);
  A.match(t, /paid by the recipient/);
  A.equal(await it(v, 'reqs', Z).locator('[data-do=claim]').count(), 0);
  await c.selectOption('#fm', 'free');
  A.equal(await it(c, 'reqs', Z).count(), 0);
  await c.selectOption('#fm', 'paid');
  await own(Z).locator('[data-edit]').click();
  A.ok(await d.isDisabled('#fee'));
  await d.click('#stopedit');
  await Promise.all(
    [c, c2].map(p =>
      it(p, 'reqs', Z)
        .locator('[data-do=claim]')
        .click({ timeout: 3000 })
        .catch(() => {}),
    ),
  );
  await c.waitForTimeout(1500);
  const n = [await it(c, 'mine', Z).count(), await it(c2, 'mine', Z).count()];
  A.equal(n[0] + n[1], 1);
  const w = n[0] ? c : c2,
    o = n[0] ? c2 : c,
    m = it(w, 'mine', Z);
  ok('PAID DELIVERY: distance limit, exact fee and payer, fee locked after request, two riders at once and one gets it');
  await twice(m.locator('[data-do=release]'));
  await it(o, 'reqs', Z).waitFor();
  await toast(r, 'waiting for someone else');
  await it(o, 'reqs', Z).locator('[data-do=claim]').click();
  const m2 = it(o, 'mine', Z);
  await m2.locator('[data-do=pickup]').waitFor();
  A.equal(await m2.locator('[data-do=paid]').count(), 0);
  await m2.locator('[data-do=pickup]').click();
  await m2.locator('[data-do=deliver]').click();
  await m2.locator('text=Delivered').first().waitFor();
  const fees = async () => {
    await go(d, 'impact');
    return d.locator('#dcounts dd').allTextContents();
  };
  let s = await fees();
  const f0 = +s[5].slice(1);
  await m2.locator('[data-do=paid]', { hasText: 'I received ₹110 (₹90 and ₹20 tip)' }).click();
  await d.waitForFunction(x => +document.querySelectorAll('#dcounts dd')[5].textContent.slice(1) === x + 90, f0);
  s = await fees();
  A.deepEqual(s.slice(0, 4), ['1', '1', '1', '2']);
  A.match(await d.textContent('#dcounts'), /Tips recorded as paid₹20/);
  await go(d, 'give');
  await own(Z).locator('text=Payment: Paid').waitFor();
  ok('release keeps the request; unpaid fee not counted, paid fee counted: ' + s);
  // cancels, report, admin
  const Q = 'Quit ' + T;
  await L.post(d, Q, { m: ['paid'], fee: '40', payer: 'donor' });
  await it(r, 'open', Q).locator('[data-choose=paid]').click();
  await it(r, 'open', Q).locator('.choose', { hasText: 'the donor pays it' }).waitFor();
  await it(r, 'open', Q).locator('[data-ask]').click();
  await it(c, 'reqs', Q).locator('[data-do=claim]').click();
  await it(c, 'mine', Q).waitFor();
  await twice(it(r, 'mine', Q).locator('[data-do=unrequest]'));
  await toast(c, 'recipient cancelled');
  await it(r2, 'open', Q).waitFor();
  const rt = await L.tok('Mina'),
    ct = await L.tok('Rider'),
    st = await L.tok('Shelter'),
    dt = await L.tok('Hall'),
    vt = await L.tok('Anu');
  const docs = (await (await fetch(L.R + 'posts?pageSize=300', { headers: L.own })).json()).documents,
    id = x =>
      docs
        .find(y => y.fields.food.stringValue === x)
        .name.split('/')
        .pop();
  const q = 'posts/' + id(Q);
  A.equal(await L.get(q + '/private/dest', L.own), 404);
  const step = async (k, h, by, o, t = '', extra = []) => L.commit(h, [...(await L.ev(q.slice(6), k, by, o, t)), ...extra]);
  const ask = (o = {}, dest = {}) =>
    step(
      'request',
      rt.h,
      rt.id,
      { status: 'requested', method: 'paid', recipientId: rt.id, destArea: 'Town', destLat: 10.55, destLng: 76.2, charge: 40, pay: 'pending', ...o },
      '',
      [[q + '/private/dest', { uid: rt.id, name: 'Mina', phone: '1', place: 'x', ...dest }]],
    );
  for (const [m, o, x] of [
    ['cheaper', { charge: 1 }],
    ['tip too high', { tip: 101 }],
    ['tip below zero', { tip: -5 }],
    ['tip with free delivery', { method: 'free', charge: 0, pay: '', tip: 20 }],
    ['zero', { charge: 0, pay: '' }],
    ['prepaid', { pay: 'paid' }],
    ['method not offered', { method: 'free', charge: 0, pay: '' }],
    ['no address', {}, { place: '' }],
    ['other id', { recipientId: st.id }],
    ['skip', { status: 'claimed' }],
  ])
    A.equal(await ask(o, x), 403, m);
  A.equal(await ask(), 200);
  A.equal(await L.get(q + '/private/dest', st.h), 403);
  A.equal(await L.get(q + '/private/dest', dt.h), 403);
  A.equal(await L.get(q + '/private/dest', ct.h), 403);
  A.equal(await L.get(q + '/private/contact', rt.h), 403);
  A.equal(await step('claim', vt.h, vt.id, { status: 'claimed', volunteerId: vt.id, volunteer: 'Anu', eta: 0 }, 'Anu'), 403, 'non courier paid');
  A.equal(await step('claim', ct.h, ct.id, { status: 'claimed', volunteerId: ct.id, volunteer: 'Rider', eta: 0, charge: 900 }, 'Rider'), 403);
  A.equal(await step('claim', ct.h, ct.id, { status: 'claimed', volunteerId: ct.id, volunteer: 'Rider', eta: 0 }, 'Rider'), 200);
  A.equal(await L.get(q + '/private/dest', ct.h), 200);
  A.equal(await step('paid', ct.h, ct.id, { pay: 'paid' }), 403);
  A.equal(await step('edit', dt.h, dt.id, { fee: 500, rev: 1 }), 403);
  A.equal(await step('paid', rt.h, rt.id, { pay: 'paid' }), 403);
  await twice(own(Q).locator('[data-do=cancel]'));
  await own(Q).locator('text=Payment: Cancelled').waitFor();
  A.equal(await L.get(q + '/private/dest', ct.h), 403);
  ok('server refuses changed fees, early payment, wrong roles; addresses only for those involved; cancel closes payment');
  await r.evaluate(() => {
    window.TT = [];
    new MutationObserver(() => TT.push(document.querySelector('#toast').textContent)).observe(document.querySelector('#toast'), { childList: true });
  });
  await r.locator('#past article', { hasText: Z }).locator('summary').click();
  await r.locator('#past article', { hasText: Z }).locator('details input').fill('Came late');
  await r.locator('#past article', { hasText: Z }).locator('[data-report]').click();
  await toast(r, 'admin will look').catch(async e => {
    throw Error(
      e.message +
        ' ALL ' +
        JSON.stringify(await r.evaluate(() => window.TT)) +
        (await r.locator('#past article', { hasText: Z }).innerHTML()).slice(-900) +
        JSON.stringify(await L.docs('reports')),
    );
  });
  await L.commit(L.own, [['admins/' + vt.id, { ok: true }]]);
  await v.reload();
  await go(v, 'admin');
  await v.locator('#areports article', { hasText: Z }).locator('input').fill('Spoke to the rider');
  await v.locator('#areports article', { hasText: Z }).locator('[data-answer]').click();
  await toast(r, 'Spoke to the rider');
  await v.selectOption('#ad', 'paid');
  A.ok(await it(v, 'adeliv', Z).count());
  A.equal(await it(v, 'adeliv', Y).count(), 0);
  await it(v, 'adeliv', Z).locator('summary').click();
  A.match(await it(v, 'adeliv', Z).locator('ul').textContent(), /Delivery requested.*Accepted.*Picked up.*Delivered.*Payment received/s);
  await v.selectOption('#ap', 'volunteer');
  A.ok(await it(v, 'ausers', 'Rider').count());
  A.equal(await it(v, 'ausers', 'Hall').count(), 0);
  ok('problem report and answer; admin sees deliveries, payments, history, delivery people');
  for (const [p, vs] of [
    [r, ['home', 'collect', 'impact', 'account']],
    [c, ['collect', 'impact']],
    [d, ['give']],
    [v, ['admin', 'collect']],
  ])
    for (const x of [360, 720, 1100]) {
      await p.setViewportSize({ width: x, height: 844 });
      for (const y of vs) {
        await go(p, y);
        A.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), x + y);
      }
    }
  ok('no sideways scroll');
});
