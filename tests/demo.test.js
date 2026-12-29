// The site as a plain file, with sample accounts and no Firebase.
const { chromium } = require('playwright'),
  A = require('assert'),
  path = require('path'),
  { pathToFileURL } = require('url'),
  ok = m => console.log('demo.test.js ok', m);
(async () => {
  const b = await chromium.launch(),
    errs = [];
  const mk = async vp => {
    const c = await b.newContext({ viewport: vp || { width: 390, height: 844 } }),
      p = await c.newPage();
    p.setDefaultTimeout(7000);
    p.on('pageerror', e => errs.push(e.message));
    return p;
  };
  const F = pathToFileURL(path.join(__dirname, '../public/index.html')).href,
    as = async (p, w, U) => {
      await p.evaluate(() => {
        const s = document.querySelector('#signout');
        if (s) s.click();
      });
      await p.waitForTimeout(80);
      await p.evaluate(() => (location.hash = 'login'));
      await p.click(`[data-demo=${w}]`);
      await p.waitForTimeout(200);
    },
    go = async (p, v) => {
      await p.evaluate(v => (location.hash = v), v);
      await p.waitForTimeout(120);
    };
  const p = await mk();
  await p.goto(F);
  await as(p, 'd1');
  await p.fill('#food', 'Demo rice');
  await p.fill('#qty', '9');
  await p.click('#now');
  await p.selectOption('#storage', 'hot');
  await p.selectOption('#within', '60');
  await p.fill('#allergens', 'None');
  await p.fill('#prep', 'Kitchen');
  for (const s of ['s1', 's2', 's3', 's4']) await p.check('#' + s);
  await p.check('#mpaid');
  await p.check('#mself');
  await p.fill('#fee', '30');
  await p.selectOption('#payer', 'recipient');
  await p.click('#gbtn');
  await p.locator('#posts', { hasText: 'Demo rice' }).waitFor();
  await as(p, 'r1');
  const o = p.locator('#open article', { hasText: 'Demo rice' });
  await o.locator('[data-choose=paid]').click();
  await o.locator('[data-ask]').click();
  await p.locator('#mine', { hasText: 'Demo rice' }).waitFor();
  await as(p, 'c1');
  const q = p.locator('#reqs article', { hasText: 'Demo rice' });
  await q.locator('[data-do=claim]').click();
  const m = p.locator('#mine article', { hasText: 'Demo rice' });
  await m.locator('[data-do=pickup]').click();
  await m.locator('[data-do=deliver]').click();
  await m.locator('[data-do=paid]').click();
  await as(p, 'd1');
  const d = p.locator('#posts article', { hasText: 'Demo rice' });
  await d.locator('[data-do=confirm]').click();
  await d.locator('details[id^=rate-] summary').click();
  for (let i = 0; i < 4; i++) await d.locator('details[id^=rate-] select').nth(i).selectOption('5');
  await d.locator('[data-rate]').click();
  await p.locator('#toast', { hasText: 'Review sent' }).waitFor();
  await go(p, 'p-c1');
  A.match(await p.textContent('#prof'), /Paid deliveries, not in the score1/);
  A.match(await p.textContent('#prof'), /score: 0 of 100/);
  await go(p, 'p-d1');
  A.match(await p.textContent('#prof'), /Successfully completed donations2/);
  await go(p, 'impact');
  A.match(await p.textContent('#dcounts'), /₹30/);
  ok('sample accounts: post, request, paid delivery, payment, confirm, review, profile, dashboard, opened as a plain file');
  await as(p, 'a1');
  await go(p, 'admin');
  await p.locator('#acheck article', { hasText: 'Demo rice' }).locator('[data-void]').click();
  await go(p, 'p-d1');
  A.match(await p.textContent('#prof'), /Successfully completed donations1/);
  await go(p, 'admin');
  await p.locator('#arequests [data-decide="1"]').click();
  await p.waitForTimeout(150);
  A.equal(await p.locator('#arequests [data-decide]').count(), 0);
  ok('sample admin: leave out a record, approve');
  for (const w of ['d1', 'v1', 'c1', 'r1', 'a1']) {
    await as(p, w);
    for (const x of [320, 390, 768, 1200]) {
      await p.setViewportSize({ width: x, height: 800 });
      for (const v of ['home', 'give', 'collect', 'alerts', 'impact', 'leaders', 'scores', 'admin', 'account']) {
        await go(p, v);
        A.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w + x + v);
      }
    }
  }
  ok('no sideways scroll for any role at 320, 390, 768, 1200');
  // data saved in the browser by the first version of the demo
  const k = await mk({ width: 1100, height: 850 });
  const saved = JSON.stringify(require('./fixtures/baakki-v2.json'));
  await k.goto(F);
  await k.evaluate(d => {
    localStorage.clear();
    localStorage.setItem('baakki-v2', d);
  }, saved);
  const old = await k.evaluate(() => Object.keys(localStorage));
  await k.reload();
  await k.waitForTimeout(400);
  for (const w of ['d1', 'v1', 'a1']) {
    await as(k, w).catch(async e => {
      throw Error('old ' + w + ' ' + old + ' ' + (await k.textContent('body')).slice(0, 300));
    });
    for (const v of ['give', 'collect', 'impact', 'leaders', 'alerts', 'account']) await go(k, v);
  }
  ok('data saved by the previous version opens: ' + old);
  A.deepEqual(errs, []);
  ok('no script errors');
  await b.close();
})().catch(e => {
  console.log(
    'demo.test.js FAIL',
    e.message.slice(0, 600),
    e.stack
      .split('\n')
      .filter(l => l.includes('demo.test'))
      .join('\n'),
  );
  process.exit(1);
});
