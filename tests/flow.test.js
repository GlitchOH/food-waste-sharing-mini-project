// Free pickup by a volunteer, from sign-up to delivered: alerts, edits, cancelling, expiry, totals.
const L = require('./lib'),
  { A, ok, go, T, twice, toast } = L;
L.run(async () => {
  const [d, v, w] = await Promise.all([
    L.person(),
    L.person(true),
    L.person(true, { geolocation: { latitude: 10.6, longitude: 76.2 }, permissions: ['geolocation'] }),
  ]);
  await Promise.all([
    L.signup(d, 'donor', 'restaurant', 'Diner', '10.5000, 76.2000'),
    L.signup(v, 'volunteer', 'person', 'Anu', 'https://www.google.com/maps/@10.5270,76.2000,15z'),
    L.signup(w, 'volunteer', 'person', 'Binu'),
  ]);
  const F = 'Rice ' + T,
    mine = (p, t = F) => p.locator('#mine article', { hasText: t }),
    card = (p, t = F) => p.locator('#open article', { hasText: t }),
    own = (t = F) => d.locator('#posts article', { hasText: t });
  await L.post(d, F);
  ok('1 donor registers and publishes');
  await card(v).waitFor();
  const tx = await card(v).textContent();
  A.match(tx, /About 3\.0 km away/);
  A.match(tx, /Not verified/);
  A.match(tx, /Hot holding. Allergens: Dairy. Prepared at: Kitchen/);
  A.ok(!tx.includes('9000000001') && !tx.includes('12 Main'));
  await toast(v, 'New food');
  ok('2 volunteer on another device sees it, distance, safety details, alert');
  await card(w).waitFor();
  A.ok(!/km away/.test(await card(w).textContent()));
  await go(w, 'account');
  await w.click('[data-geo=ageo]');
  await w.waitForFunction(() => document.querySelector('#ageo').value);
  await w.click('#account button:not([type])');
  await toast(w, 'saved');
  await go(w, 'collect');
  await w.locator('#open article', { hasText: '11 km away' }).first().waitFor();
  ok('"use my location" gives distance');
  await w.selectOption('#fd', '5');
  A.equal(await card(w).count(), 0);
  await w.selectOption('#fd', '');
  await w.selectOption('#fc', 'bakery');
  A.equal(await card(w).count(), 0);
  await w.selectOption('#fc', 'restaurant');
  A.equal(await card(w).count(), 1);
  await w.selectOption('#fc', '');
  ok('filters by distance and donor type');
  await Promise.all([
    card(v)
      .locator('[data-do=claim]')
      .click({ timeout: 3000 })
      .catch(() => {}),
    card(w)
      .locator('[data-do=claim]')
      .click({ timeout: 3000 })
      .catch(() => {}),
  ]);
  await v.waitForTimeout(1500);
  const n = [await mine(v).count(), await mine(w).count()];
  A.equal(n[0] + n[1], 1);
  const [win, lose, wn] = n[0] ? [v, w, 'Anu'] : [w, v, 'Binu'];
  A.equal(await card(lose).count(), 0);
  ok('3+4 two volunteers accept together, exactly one gets it');
  await toast(d, wn + ' accepted');
  await own().locator('text=Accepted').first().waitFor();
  await mine(win).locator('text=9000000001').waitFor();
  ok('donor alerted, status Accepted, phone shown to holder');
  await win.selectOption('#mine select', '15');
  await win.click('[data-eta]');
  await own().locator('text=Arriving about').waitFor();
  await toast(d, 'will arrive about');
  await win.selectOption('#mine select', '90');
  await win.click('[data-eta]');
  await toast(win, 'collection time ends');
  ok('8 arrival time reaches donor; too-late arrival refused');
  await win.selectOption('#mine select', '10');
  await win.click('[data-do=onway]');
  await own().locator('text=On the way').first().waitFor();
  ok('status On the way');
  await own().locator('input[type=number]').fill('25');
  await own().locator('[data-qty]').click();
  await mine(win).locator('.changed', { hasText: 'servings 40 to 25' }).waitFor();
  await toast(win, 'servings 40 to 25').catch(() => {});
  await own().locator('[data-edit]').click();
  A.equal(await d.inputValue('#food'), F);
  A.equal(await d.inputValue('#qty'), '25');
  A.equal(await d.isChecked('#s4'), false);
  await d.click('#gbtn');
  A.match(await d.textContent('#give .err'), /declaration/);
  for (const s of ['s1', 's2', 's3', 's4']) await d.check('#' + s);
  await d.click('#gbtn');
  A.match(await d.textContent('#give .err'), /Nothing has changed/);
  await d.fill('#allergens', 'Dairy, nuts');
  await d.selectOption('#storage', 'room');
  await d.click('#gbtn');
  await toast(d, 'people involved have been alerted');
  await mine(win).locator('.changed', { hasText: 'allergens Dairy to Dairy, nuts' }).waitFor();
  A.equal(await d.textContent('#ghead'), 'Post extra food');
  ok('5 donor edits servings and details, volunteer sees and is alerted');
  A.match(await win.textContent('#nav'), /Alerts \(\d/);
  await go(win, 'alerts');
  A.ok((await win.locator('#alerts .unread').count()) > 0);
  await win.waitForFunction(() => !/Alerts \(/.test(document.querySelector('#nav').textContent));
  await win.reload();
  await win.waitForSelector('#v-alerts:not([hidden])');
  await win.locator('#alerts article').first().waitFor();
  A.equal(await win.locator('#alerts .unread').count(), 0);
  await go(win, 'collect');
  ok('alerts are counted, then marked read, and stay read');
  await twice(mine(win).locator('[data-do=release]'));
  await card(lose).waitFor();
  await toast(d, 'cancelled the pickup');
  await own().locator('text=Available').first().waitFor();
  ok('7 volunteer cancels, listing is available again');
  await card(lose).locator('[data-do=claim]').click();
  await mine(lose).waitFor();
  await own().locator('[data-do=handover]').click();
  await mine(lose).locator('text=Collected').first().waitFor();
  await toast(lose, 'is confirmed');
  await mine(lose).locator('[data-do=deliver]').click();
  await own().locator('text=Delivered').first().waitFor();
  await lose.locator('#past', { hasText: 'Delivered' }).waitFor();
  ok('9 collected, then delivered');
  const C = 'Cancel ' + T,
    E = 'Expire ' + T;
  await L.post(d, C);
  await card(v, C).locator('[data-do=claim]').click();
  await mine(v, C).waitFor();
  await twice(own(C).locator('[data-do=cancel]'));
  await toast(v, 'Do not go to collect');
  await v.locator('#past', { hasText: C }).waitFor();
  A.equal(await card(w, C).count(), 0);
  ok('6 donor cancels an accepted listing, volunteer is told');
  await L.post(d, E, { qty: '7' });
  await card(v, E).waitFor();
  const dt = await L.tok('Diner'),
    bt = await L.tok('Binu');
  const list = await (await fetch(L.R + 'posts?pageSize=300', { headers: L.own })).json();
  const id = t =>
    list.documents
      .find(x => x.fields.food.stringValue === t)
      .name.split('/')
      .pop();
  A.equal(await L.commit(L.own, [['posts/' + id(E), { by: Date.now() - 1000 }, 1]]), 200);
  await own(E).locator('text=Expired').waitFor();
  A.equal(await card(v, E).count(), 0);
  await toast(d, 'expired before');
  const e = await L.read('posts/' + id(E));
  A.equal(
    await L.commit(bt.h, [
      [
        'posts/' + id(E),
        {
          status: 'claimed',
          volunteerId: bt.id,
          volunteer: 'Binu',
          eta: 0,
          method: 'free',
          log: [...e.log, { k: 'claim', by: bt.id, at: Date.now(), t: 'Binu' }],
        },
        1,
      ],
      L.line('accept', id(E) + '-' + (e.log.length + 1), id(E), { ...e, volunteerId: bt.id, method: 'free' }),
    ]),
    403,
  );
  ok('10 expired listing disappears and the server refuses to accept it');
  await go(d, 'impact');
  const all = (await (await fetch(L.R + 'posts?pageSize=300', { headers: L.own })).json()).documents.map(x => ({
    s: x.fields.status.stringValue,
    q: +x.fields.qty.integerValue,
    by: +x.fields.by.integerValue,
    v: x.fields.volunteerId.stringValue,
  }));
  const st = p => (['open', 'claimed', 'onway'].includes(p.s) && p.by <= Date.now() ? 'expired' : p.s),
    sum = (...s) => all.filter(p => s.includes(st(p))).reduce((a, p) => a + p.q, 0),
    cnt = s => all.filter(p => st(p) === s).length;
  const nums = await d.locator('#stats .num').allTextContents(),
    dd = await d.locator('#counts dd').allTextContents();
  {
    A.deepEqual(nums.map(Number), [sum('delivered'), sum('collected', 'delivered'), sum('open', 'claimed', 'onway', 'collected', 'delivered')]);
    A.deepEqual(dd.slice(0, 4).map(Number), [
      all.filter(p => p.s !== 'removed').length,
      cnt('expired'),
      cnt('cancelled'),
      new Set(all.map(p => p.v).filter(Boolean)).size,
    ]);
    A.deepEqual(nums, ['25', '25', '25']);
    ok('12 dashboard equals the database: ' + nums + ' / ' + dd);
  }
  await go(v, 'admin').then(
    () => A.fail(),
    () => {},
  );
  A.ok(await v.isHidden('#v-admin'));
  A.equal(await v.locator('#nav', { hasText: 'Admin' }).count(), 0);
  ok('11 volunteer cannot open Admin');
  for (const [p, vs] of [
    [v, ['home', 'collect', 'alerts', 'impact', 'account']],
    [d, ['home', 'give', 'alerts', 'impact', 'account']],
  ])
    for (const x of [360, 390, 720, 1100]) {
      await p.setViewportSize({ width: x, height: 844 });
      for (const y of vs) {
        await go(p, y);
        A.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), x + y);
      }
    }
  ok('no sideways scroll at 360, 390, 720, 1100');
});
