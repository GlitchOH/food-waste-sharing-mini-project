// Eight people press random buttons at the same time for 25 seconds. Afterwards every record must still add up.
const L = require('./lib'),
  { A, ok, go, T } = L;
let seed = +process.env.SEED || Date.now() % 1e6;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = a => a[Math.floor(rnd() * a.length)];
L.run(async () => {
  console.log('chaos.test.js    seed ' + seed);
  const cast = [['donor', 'hostel', 'Hostel'], ['donor', 'individual', 'Home'], ['volunteer', 'person', 'Anu'], ['volunteer', 'ngo', 'Rescue'], ['volunteer', 'courier', 'Rider'], ['volunteer', 'courier', 'Biker'], ['recipient', 'family', 'Mina'], ['recipient', 'home', 'Care']];
  const people = await Promise.all(cast.map(async ([role, cat, name]) => { const p = await L.person(); await L.signup(p, role, cat, name); return { p, role, name }; }));
  const said = {}, count = {}, end = Date.now() + 25000;
  let n = 0;
  await Promise.all(people.map(async ({ p, role }) => {
    await p.exposeFunction('heard', t => { const k = t.replace(/[A-Z][a-z]+ [a-z0-9]+ \d+/g, 'X').slice(0, 90); said[k] = (said[k] || 0) + 1; });
    await p.evaluate(() => new MutationObserver(() => window.heard(document.querySelector('#toast').textContent)).observe(document.querySelector('#toast'), { childList: true }));
    while (Date.now() < end) {
      if (role === 'donor' && (await p.locator('#posts [data-do=cancel]').count()) < 3) await L.post(p, 'Rice ' + T + ' ' + ++n, { qty: String(1 + Math.floor(rnd() * 90)), m: ['free', 'paid', 'self'], fee: '40', payer: pick(['donor', 'recipient']) }).catch(() => {});
      const r = rnd();
      const did = await p.evaluate(r => {
        const all = [...document.querySelectorAll('main section:not([hidden]) button[data-do],main section:not([hidden]) button[data-choose],main section:not([hidden]) button[data-ask]')].filter(b => b.offsetParent && !b.disabled);
        // cancelling is made rarer, so that some food also arrives
        const list = all.flatMap(b => Array(/cancel|release|unrequest/.test(b.dataset.do) || b.dataset.choose === '' ? 1 : 6).fill(b)), b = list[Math.floor(r * list.length)];
        if (!b) return ''; const name = b.dataset.do || (b.dataset.ask ? 'ask' : 'choose'); b.click(); if (b.dataset.do && !('sure' in b.dataset) && /Tap again/.test(b.textContent)) b.click(); return name;
      }, r);
      if (did) count[did] = (count[did] || 0) + 1;
      await p.waitForTimeout(60 + rnd() * 250);
    }
  }));
  await people[0].p.waitForTimeout(2500);
  const posts = await L.docs('posts'), lines = await L.docs('activity'), of = (k, id) => lines.filter(a => a.kind === k && a.post === id);
  const finished = p => p.confirmed && (p.status === 'delivered' || (p.status === 'collected' && p.method === 'self'));
  for (const p of posts) {
    const why = JSON.stringify([p.id, p.status, p.method, p.confirmed, p.log.map(e => e.k).join()]), steps = k => p.log.filter(e => e.k === k).length;
    A.equal(of('offer', p.id).length, 1, 'offer ' + why);
    A.equal(of('done', p.id).length, finished(p) ? 1 : 0, 'done ' + why);
    A.equal(of('accept', p.id).length, steps('claim'), 'accept ' + why);
    A.equal(of('cancel', p.id).length, steps('release'), 'cancel ' + why);
    A.equal(await L.get(`posts/${p.id}/private/dest`, L.own), p.recipientId ? 200 : 404, 'address of the recipient ' + why);
    if (['claimed', 'onway'].includes(p.status) || (p.status === 'delivered')) A.ok(p.volunteerId, why);
    if (['open', 'requested'].includes(p.status)) A.equal(p.volunteerId, '', why);
    if (p.status === 'open') A.deepEqual([p.recipientId, p.charge, p.pay, p.method], ['', 0, '', ''], why);
    A.equal(p.charge, p.method === 'paid' ? p.fee : 0, 'charge ' + why);
    if (p.pay === 'paid') A.equal(steps('paid'), 1, why);
  }
  const done = posts.filter(finished).length;
  console.log('chaos.test.js    pressed', JSON.stringify(count));
  if (process.env.SHOW) console.log(said);
  A.ok(!Object.keys(said).some(t => /went wrong|undefined|NaN|INTERNAL/.test(t)), JSON.stringify(said));
  A.ok(done > 3, 'only ' + done + ' finished');
  for (const { p, name } of people) { await go(p, 'impact'); A.match(await p.textContent('#counts'), new RegExp('Total food listings' + posts.length + '(?!\\d)'), name); }
  ok(`${posts.length} listings and ${lines.length} records still add up; ${done} handovers finished`);
});
