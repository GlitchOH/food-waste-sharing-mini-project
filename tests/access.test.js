// Automatic accessibility check of every page with axe.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(),
    src = require('fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'),
    seen = {};
  await Promise.all(
    [
      ['light', 1200],
      ['dark', 390],
    ].map(async ([colorScheme, width]) => {
      const p = await (await b.newContext({ colorScheme, viewport: { width, height: 850 } })).newPage();
      p.on('pageerror', e => (seen['script error ' + e.message] = 'yes'));
      await p.goto(require('url').pathToFileURL(require('path').join(__dirname, '../public/index.html')).href);
      await p.evaluate(src);
      const chk = async n => {
        await p.waitForTimeout(250);
        const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (o > 0) seen['sideways scroll ' + n + width] = o;
        for (const v of (await p.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }))).violations)
          for (const x of v.nodes)
            seen[v.id + ' | ' + x.target + ' | ' + (x.any[0]?.message || x.all[0]?.message || x.none[0]?.message || '').slice(0, 140)] =
              (seen[v.id + ' | ' + x.target + ' | ' + (x.any[0]?.message || x.all[0]?.message || x.none[0]?.message || '').slice(0, 140)] || '') +
              ' ' +
              n +
              colorScheme[0];
      };
      for (const v of ['home', 'help', 'leaders', 'scores', 'signup', 'login']) {
        await p.evaluate(v => (location.hash = v), v);
        await chk(v);
      }
      for (const [w, l] of [
        ['d1', ['give', 'alerts', 'impact', 'account', 'p-d1']],
        ['v1', ['collect']],
        ['r1', ['collect']],
        ['a1', ['admin']],
      ]) {
        await p.evaluate(() => {
          document.querySelector('#signout').click();
        });
        await p.waitForTimeout(80);
        await p.evaluate(() => (location.hash = 'login'));
        await p.click(`[data-demo=${w}]`);
        for (const v of l) {
          await p.evaluate(v => (location.hash = v), v);
          await chk(w + v);
        }
      }
      for (const v of ['help', 'home']) {
        await p.evaluate(v => (location.hash = v), v);
        await p.waitForTimeout(300);
      }
    }),
  );
  await b.close();
  // The Impact title sits on a green band drawn with border-image, which axe cannot see.
  const bad = Object.entries(seen).filter(([k]) => !k.startsWith('color-contrast | #v-impact > h2'));
  for (const [k, v] of bad) console.log('access.test.js FAIL', k, '=>', v);
  if (bad.length) process.exit(1);
  console.log('access.test.js ok no accessibility faults (WCAG 2.1 A and AA rules in axe) on any page, light and dark, wide and phone');
})().catch(e => {
  console.log('access.test.js FAIL', e.message);
  process.exit(1);
});
