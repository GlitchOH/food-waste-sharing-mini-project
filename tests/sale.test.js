// Food businesses selling extra food at a low price.
const L = require('./lib'),
  { A, ok, go, T } = L;
L.run(async () => {
  const [s, h, r, r2] = await Promise.all([L.person(), L.person(), L.person(true), L.person()]);
  await Promise.all([L.signup(s, 'donor', 'restaurant', 'Cafe'), L.signup(h, 'donor', 'hostel', 'Hostel'), L.signup(r, 'recipient', 'family', 'Mina'), L.signup(r2, 'recipient', 'family', 'Ravi')]);
  const [st, ht, rt] = await Promise.all(['Cafe', 'Hostel', 'Mina'].map(L.tok));
  A.equal(await h.locator('#pricing').isVisible(), false);
  const F = 'Meals ' + T, G = 'Free idli ' + T, item = (p, f) => p.locator('#open article', { hasText: f });
  await L.fill(s, F, { qty: '4', within: '30' });
  await s.check('#psell');
  await s.click('#gbtn');
  A.match(await s.textContent('#give .err'), /whole rupees/);
  await s.fill('#price', '201');
  await s.click('#gbtn');
  A.match(await s.textContent('#give .err'), /₹200/);
  await s.fill('#price', '120');
  await s.click('#gbtn');
  A.match(await s.textContent('#give .err'), /declaration/);
  await s.check('#s5');
  await s.click('#gbtn');
  await s.locator('#posts article', { hasText: F }).waitFor();
  await s.waitForFunction(() => !document.querySelector('#food').value);
  await L.post(s, G, { within: '120' });
  ok('only a food business sees the choice; price, limit and licence box are checked');

  const id = (await L.docs('posts')).find(p => p.food === F).id, post = await L.read('posts/' + id), t = Date.now();
  const make = (who, o) => { const n = 'q' + Math.random().toString(36).slice(2); return L.commit(who.h, [['posts/' + n, { ...post, id: undefined, food: 'Raw', created: Date.now(), log: [{ k: 'post', by: who.id, at: Date.now(), t: '' }], ...o }], [`posts/${n}/private/contact`, { phone: '1', place: 'x' }]].map(([k, v]) => { delete v.id; return [k, v]; })); };
  A.equal(await make(st, {}), 200);
  for (const [why, o, who = st] of [['too dear', { price: 201 }], ['free sale', { price: 0 }], ['part rupee', { price: 9.5 }], ['price on free food', { methods: ['self'] }], ['sale with delivery', { methods: ['buy', 'free'] }], ['a hostel selling', { donorId: ht.id, donor: 'Hostel', category: 'hostel' }, ht], ['a false category', { donorId: ht.id, donor: 'Hostel' }, ht]]) A.equal(await make(who, o), 403, why);
  ok('the server refuses high prices, mixed offers and other sellers');

  await item(r, F).waitFor();
  await item(r, G).waitFor();
  const order = await r.locator('#open h3').allTextContents();
  A.ok(order.indexOf(G) < order.indexOf(F), 'free food first');
  A.match(await item(r, F).textContent(), /₹120 for all 4 servings, ₹30 each/);
  A.doesNotMatch(await item(r, F).textContent(), /Main|9000000001/);
  await item(r, F).locator('[data-choose=buy]').click();
  await item(r2, F).locator('[data-choose=buy]').click();
  // the seller changes the price while someone is about to buy
  const line = s.locator('#posts article', { hasText: F });
  await line.locator('[data-edit]').click();
  A.equal(await s.locator('#pgive').isDisabled(), true);
  await s.fill('#price', '100');
  for (const c of ['s1', 's2', 's3', 's4', 's5']) await s.check('#' + c);
  await s.click('#gbtn');
  await item(r, F).locator('[data-ask]', { hasText: '₹100' }).waitFor();
  await Promise.all([r, r2].map(p => item(p, F).locator('[data-ask]').click()));
  await line.locator('[data-do=handover]', { hasText: '₹100 received' }).waitFor();
  const got = await L.read('posts/' + id);
  A.deepEqual([got.status, got.method, got.price, got.charge], ['reserved', 'buy', 100, 0]);
  const buyer = got.recipientId === rt.id ? r : r2, other = buyer === r ? r2 : r;
  await buyer.locator('#mine article', { hasText: 'Collect from' }).waitFor();
  A.equal(await other.locator('#mine article', { hasText: F }).count(), 0);
  A.equal(await L.commit(st.h, [['posts/' + id, { price: 150, rev: got.rev + 1, log: [...got.log, { k: 'edit', by: st.id, at: Date.now(), t: '' }] }, 1]]), 403, 'price after reserving');
  ok('price change is shown, one buyer gets it, price is then fixed');

  await line.locator('[data-do=handover]').click();
  await line.getByText('Collected by the recipient').waitFor();
  const done = (await L.docs('activity')).find(a => a.id === 'done-' + id || (a.kind === 'done' && a.post === id));
  A.equal(done.method, 'buy');
  await go(s, 'impact');
  await s.waitForFunction(() => /Low-price sales completed1/.test(document.querySelector('#dcounts').textContent));
  A.match(await s.textContent('#dcounts'), /Servings saved by low-price sales4/);
  A.equal((await s.locator('#stats .num').allTextContents())[1], '0');
  await s.evaluate(i => (location.hash = 'p-' + i), st.id);
  await s.getByText('Low-price sales, not in the score').waitFor();
  A.match(await s.textContent('#prof'), /Successfully completed donations0/);
  ok('a sale is counted apart, never as a donation');
  // Six servings of free food as three packs: three listings, one alert, one donation
  await go(s, 'give');
  const K = 'Packs ' + T;
  await L.fill(s, K, { qty: '6', m: ['self'] });
  await s.selectOption('#packs', '3');
  await s.click('#gbtn');
  await s.getByText('3 packs posted').waitFor();
  A.deepEqual((await L.docs('posts')).filter(p => p.food === K).map(p => [p.qty, p.methods[0]]), [[2, 'self'], [2, 'self'], [2, 'self']]);
  await item(r2, K).nth(2).waitFor();
  for (const p of [r, r2]) {
    await item(p, K).first().locator('[data-choose=self]').click();
    await item(p, K).locator('[data-ask]').click();
    await s.locator('#posts article', { hasText: K }).locator('[data-do=handover]').first().click();
    await p.locator('#past article', { hasText: K }).waitFor();
  }
  await go(h, 'alerts');
  await go(r, 'alerts');
  A.ok((await r.textContent('#alerts')).split(K).length < 5, 'one alert for the packs');
  await s.evaluate(i => (location.hash = 'p-' + i), st.id);
  await s.waitForFunction(() => /Successfully completed donations1Servings donated4/.test(document.querySelector('#prof').textContent));
  ok('packs posted together are separate listings but count as one donation');
  A.equal(await r.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
});
