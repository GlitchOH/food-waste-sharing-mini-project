// Demo storage: same functions as store-firebase.js, but everything stays in this browser.
// The signed-in user is kept per tab, so one tab can be a donor and another a volunteer.
window.makeDemoStore = function (MOVES, ledger) {
  const KEY = 'baakki-v3', OLD = 'baakki-v2', ME = 'baakki-me', MIN = 60000;
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const NOTASKED = { method: '', recipientId: '', destArea: '', destLat: null, destLng: null, charge: 0, tip: 0, pay: '' };
  const NOLIMIT = { room: 0, cold: 0, hot: 0, source: '', updated: 0 };
  let mem = null, meMem = '', onUser = () => {}, onPublic = () => {}, onPosts = null, onUsers = null, onMeta = null, onProfile = null, onLeaders = null;

  function sample() {
    const n = Date.now(), U = (name, role, category, area, place, phone, lat, lng, more) => ({ name, role, category, area, place, phone, lat, lng, blocked: false, created: n - 9e8, seen: n, skipped: [], ...more });
    const users = {
      d1: U('Sample Boys Hostel', 'donor', 'hostel', 'Punkunnam', 'College Road, Punkunnam', '555 0101', 10.535, 76.202),
      d2: U('Sample Wedding Hall', 'donor', 'hall', 'Ollur', 'Market Junction, Ollur', '555 0102', 10.478, 76.241),
      d3: U('Sample Bakery', 'donor', 'bakery', 'Ayyanthole', 'Temple Road, Ayyanthole', '555 0103', 10.529, 76.189),
      d4: U('Sample Family', 'donor', 'individual', 'Viyyur', 'House 12, Lake Lane, Viyyur', '555 0106', 10.56, 76.22),
      d5: U('Sample Restaurant', 'donor', 'restaurant', 'Thrissur town', 'Round South, Thrissur', '555 0110', 10.523, 76.216),
      v1: U('Sample Volunteer', 'volunteer', 'person', 'Thrissur town', '', '555 0104', 10.525, 76.214),
      v2: U('Sample Food Rescue', 'volunteer', 'ngo', 'Thrissur town', '', '555 0107', 10.52, 76.21),
      c1: U('Sample Rider', 'volunteer', 'courier', 'Thrissur town', '', '555 0108', 10.522, 76.215),
      r1: U('Sample Care Home', 'recipient', 'home', 'Mannuthy', 'Hill Road, Mannuthy', '555 0109', 10.53, 76.27),
      a1: U('Sample Admin', 'volunteer', 'person', 'Thrissur town', '', '555 0105', null, null, { admin: true })
    };
    const p = (d, food, qty, type, ago, left, storage, allergens, status, v) => {
      const u = users[d], at = n - ago * MIN, own = u.category === 'individual', log = [{ k: 'post', by: d, at, t: '' }];
      if (v) log.push({ k: 'claim', by: v, at, t: users[v].name }, { k: 'handover', by: d, at, t: '' }, { k: 'deliver', by: v, at, t: '' });
      return { id: id(), donorId: d, donor: u.name, category: u.category, area: u.area, lat: Math.round(u.lat * 100) / 100, lng: Math.round(u.lng * 100) / 100, food, qty, type,
        cooked: at, by: n + left * MIN, storage, allergens, prep: own ? 'Home kitchen' : 'Own kitchen', hygienic: true, declared: true, photo: '', created: at,
        status, volunteerId: v || '', volunteer: v ? users[v].name : '', eta: 0, rev: 0, log, phone: u.phone, address: u.place, ...NOTASKED, method: v ? 'free' : '', methods: ['free'], fee: 0, payer: '', maxKm: 0, dnote: '', price: 0 };
    };
    const offer = (x, methods, fee, payer) => Object.assign(x, { methods, fee: fee || 0, payer: payer || '', maxKm: fee ? 15 : 0, dnote: fee ? 'Call from the gate.' : '' });
    const ask = (x, method) => { x.log.push({ k: 'request', by: 'r1', at: x.created, t: 'Mannuthy' }); return Object.assign(x, { status: 'requested', method, recipientId: 'r1', destArea: 'Mannuthy', destLat: 10.53, destLng: 76.27, charge: method === 'paid' ? x.fee : 0, tip: method === 'paid' ? 20 : 0, pay: method === 'paid' ? 'pending' : '', dest: { uid: 'r1', name: users.r1.name, phone: users.r1.phone, place: users.r1.place } }); };
    const sales = f => [Object.assign(f('d5', 'Meals with fish curry', 4, 'non', 45, 110, 'hot', 'Fish', 'open'), { methods: ['buy'], price: 120 }), Object.assign(f('d5', 'Porotta and vegetable kurma', 2, 'veg', 25, 85, 'hot', 'Wheat, nuts', 'open'), { methods: ['buy'], price: 50 })];
    const d = { users, needs: { r1: { area: 'Mannuthy', lat: 10.53, lng: 76.27, qty: 30, type: 'veg', created: n, until: n + 300 * MIN } }, reports: [], settings: NOLIMIT, verified: { d1: { name: users.d1.name, category: 'hostel', at: n } },
      requests: { v2: { name: users.v2.name, category: 'ngo', contact: 'Sample Coordinator', regNo: 'SAMPLE-001', about: 'Collects extra food in the town every evening.', status: 'pending', reason: '', created: n, decided: 0 } },
      posts: [
        offer(p('d1', 'Rice, sambar and thoran', 35, 'veg', 60, 95, 'hot', 'None known', 'open'), ['free', 'self']), offer(p('d2', 'Chicken biriyani', 60, 'non', 50, 50, 'hot', 'Dairy, nuts', 'open'), ['free', 'paid', 'self'], 80, 'recipient'),
        ask(offer(p('d2', 'Vegetable pulao', 30, 'veg', 40, 80, 'hot', 'Nuts', 'open'), ['paid'], 60, 'donor'), 'paid'), ask(p('d1', 'Kanji and payar', 20, 'veg', 35, 100, 'hot', 'None known', 'open'), 'free'),
        p('d3', 'Bread and buns', 18, 'veg', 90, 150, 'room', 'Wheat, dairy, eggs', 'open'), p('d4', 'Chapati and kadala curry', 8, 'veg', 30, 70, 'room', 'Wheat', 'open'), ...sales(p),
        p('d2', 'Sadya items', 80, 'veg', 300, -120, 'hot', 'Dairy, nuts', 'delivered', 'v1'), p('d1', 'Idli and chutney', 25, 'veg', 400, -200, 'room', 'None known', 'delivered', 'v1'),
        p('d3', 'Fruit cake', 12, 'veg', 500, -300, 'cold', 'Wheat, eggs, dairy', 'open')] };
    d.verified = { d1: d.verified.d1 }; publish(d, true);
    const done = d.posts.find(x => x.status === 'delivered' && x.donorId === 'd1');
    const rate = (by, byRole, to, as, stars, text) => d.ratings.push({ id: done.id + '_' + by + '_' + to, post: done.id, by, byRole, to, as, stars, text, method: 'free', at: n, hidden: false });
    rate('v1', 'volunteer', 'd1', 'org', [5, 4, 5, 5, 5], 'Sample review: packed and ready on time.'); rate('d1', 'donor', 'v1', 'volunteer', [5, 5, 4, 5], 'Sample review: came quickly.');
    return d;
  }
  // Public profiles and the contribution ledger, built once for sample data and for data saved by an earlier version.
  function publish(d, visible) {
    d.ratings = d.ratings || []; d.avatars = d.avatars || {}; d.profiles = d.profiles || {}; d.activity = d.activity || [];
    for (const [i, u] of Object.entries(d.users)) if (u.role !== 'recipient' && !d.profiles[i]) d.profiles[i] = { name: u.name, role: u.role, category: u.category, area: u.area, about: '', visible: visible && !u.admin, verified: !!d.verified[i], off: !!u.blocked, since: u.created, avatar: 0 };
    for (const p of d.posts) {
      const line = (kind, x = {}) => d.activity.push({ id: kind + '-' + p.id, kind, post: p.id, donorId: p.donorId, volunteerId: '', method: '', qty: p.qty, food: p.food, made: p.created, at: p.created, void: false, ...x });
      p.confirmed = p.status === 'delivered'; line('offer', { method: p.price ? 'buy' : '' }); if (p.volunteerId) line('accept', { volunteerId: p.volunteerId, method: p.method }); if (p.confirmed) line('done', { volunteerId: p.volunteerId, method: p.method, at: Math.min(p.by, Date.now()) });
    }
    return d;
  }
  // Keep what people saved in the previous version of the demo.
  function migrate(d) {
    const n = Date.now();
    for (const u of Object.values(d.users)) Object.assign(u, { category: u.role === 'donor' ? 'hostel' : 'person', area: u.place || 'Not given', lat: null, lng: null, seen: n, skipped: [] });
    for (const p of d.posts) Object.assign(p, { category: 'hostel', area: p.place, ...NOTASKED, method: p.volunteerId ? 'free' : '', methods: ['free'], fee: 0, payer: '', maxKm: 0, dnote: '', lat: null, lng: null, storage: 'room', allergens: 'Not recorded', prep: 'Not recorded', hygienic: true, declared: true,
      photo: p.photo || '', eta: 0, rev: 0, address: p.place, log: [{ k: 'post', by: p.donorId, at: p.created, t: '' }, ...(p.volunteerId ? [{ k: 'claim', by: p.volunteerId, at: p.created, t: p.volunteer }] : [])] });
    return publish({ ...d, settings: NOLIMIT, verified: {}, requests: {}, reports: [] }, false);
  }
  const read = k => { try { const d = JSON.parse(localStorage.getItem(k)); return d && d.users && Array.isArray(d.posts) ? d : null; } catch { return null; } };
  function load() {
    const d = read(KEY);
    if (d?.users.d1 && !d.users.d5 && d.users.a1) { const s = sample(); d.users.d5 = s.users.d5; d.profiles.d5 = s.profiles.d5; const add = s.posts.filter(p => p.donorId === 'd5'); d.posts.push(...add); d.activity.push(...s.activity.filter(a => a.donorId === 'd5')); save(d); } // demo data saved before the sample restaurant existed
    if (d) return mem = d;
    if (!mem) { const old = read(OLD); save(old ? migrate(old) : sample()); }
    return mem;
  }
  function save(d) {
    for (const p of d.posts) if (['delivered', 'cancelled', 'removed'].includes(p.status)) p.photo = ''; // finished posts do not need one
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {
      let stored = null; try { stored = localStorage.getItem(KEY); } catch {}
      if (stored) throw Error('The demo storage in this browser is full. Reset the sample data, or post without a photo.');
    }
    mem = d;
  }
  function meId() { try { return sessionStorage.getItem(ME) || meMem; } catch { return meMem; } }
  const shown = (d, i) => { const p = d.profiles[i], u = user(); return p && ((p.visible && !p.off) || i === meId() || u?.admin) ? p : null; };
  function setMe(v) { meMem = v; try { sessionStorage.setItem(ME, v); } catch {} emit(); }
  function user() { const i = meId(), u = load().users[i]; return u ? { admin: false, ...u, uid: i } : null; }
  function emit() {
    const d = load(); onPublic(d.settings); onUser(user());
    if (onMeta) onMeta({ needs: Object.entries(d.needs || {}).map(([i, x]) => ({ ...x, id: i })).filter(x => user()?.role === 'donor' || x.id === meId()), verified: d.verified, request: d.requests[meId()] || null, requests: user()?.admin ? Object.entries(d.requests).map(([uid, r]) => ({ uid, ...r })) : [], reports: d.reports.filter(r => user()?.admin || r.by === meId()), rated: d.ratings.filter(r => r.by === meId()).map(r => r.id), profile: d.profiles[meId()] || null });
    if (onProfile) { const [i, cb] = onProfile; cb({ profile: shown(d, i), given: d.activity.filter(a => a.donorId === i), carried: d.activity.filter(a => a.volunteerId === i), ratings: d.ratings.filter(r => r.to === i && !r.hidden) }); }
    if (onLeaders) onLeaders({ profiles: Object.entries(d.profiles).filter(([, p]) => p.visible && !p.off).map(([i, p]) => ({ ...p, id: i })), activity: d.activity });
    if (onUsers) onUsers(Object.entries(d.users).map(([uid, u]) => ({ ...u, uid })));
    if (onPosts) onPosts(d.posts.map(({ phone, address, photo, dest, ...p }) => ({ ...p, photo: !!photo })).sort((a, b) => b.created - a.created));
  }
  function active() { const u = user(); if (!u) throw Error('Sign in first.'); if (u.blocked) throw Error('This account is suspended.'); return u; }
  function admin() { const u = user(); if (!u?.admin) throw Error('Only an admin can do this.'); return u; }
  const profile = d => ({ name: d.name, area: d.area, place: d.place, phone: d.phone, lat: d.lat, lng: d.lng });
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) emit(); });

  return {
    demo: true,
    start(cb, bad, pub) { onUser = cb; onPublic = pub; pub(load().settings); cb(user()); },
    async signup(d) { const i = id(), all = load(), n = Date.now(); all.users[i] = { ...profile(d), role: d.role, category: d.category, blocked: false, created: n, seen: n, skipped: [] };
      if (d.role !== 'recipient') all.profiles[i] = { name: d.name, role: d.role, category: d.category, area: d.area, about: '', visible: d.visible, verified: false, off: false, since: n, avatar: 0 };
      save(all); setMe(i); },
    async demoSignin(i) { load(); setMe(i); },
    async signout() { setMe(''); },
    async saveProfile(d) { const u = active(), all = load(); if (d.name !== u.name) delete all.verified[u.uid]; Object.assign(all.users[u.uid], profile(d));
      const p = all.profiles[u.uid]; if (p) { Object.assign(p, { verified: p.verified && p.name === d.name, name: d.name, area: d.area, about: d.about, visible: d.visible }); if (d.avatar !== undefined) { all.avatars[u.uid] = d.avatar; p.avatar = d.avatar ? p.avatar + 1 : 0; } }
      save(all); emit(); },
    async seen() { const u = active(), all = load(); all.users[u.uid].seen = Date.now(); save(all); emit(); },
    watchPosts(cb) { onPosts = cb; emit(); return () => { onPosts = null; }; },
    watchUsers(cb) { onUsers = cb; emit(); return () => { onUsers = null; }; },
    watchMeta(cb) { onMeta = cb; emit(); return () => { onMeta = null; }; },
    watchProfile(i, cb) { onProfile = [i, cb]; emit(); return () => { onProfile = null; }; },
    watchLeaders(cb) { onLeaders = cb; emit(); return () => { onLeaders = null; }; },
    async avatar(i) { return load().avatars[i] || ''; },
    async rate(rid, r) { active(); const all = load(); if (all.ratings.some(x => x.id === rid)) throw Error('You have already reviewed this.'); all.ratings.push({ ...r, id: rid }); save(all); emit(); },
    async rating(rid) { return load().ratings.find(r => r.id === rid) || null; },
    async hideRating(rid, on) { admin(); const all = load(); all.ratings.find(r => r.id === rid).hidden = on; save(all); emit(); },
    async setVoid(aid, on) { admin(); const all = load(); all.activity.find(a => a.id === aid).void = on; save(all); emit(); },
    async older() { return []; },
    async create(p, contact, photo) { const u = active(), all = load(); const pid = id(), l = ledger(null, { ...p, donorId: u.uid }, 'post', u, pid); all.activity.push({ ...l.set, id: l.id }); all.posts.unshift({ ...p, id: pid, donorId: u.uid, donor: u.name, phone: contact.phone, address: contact.place, photo: photo || '' }); save(all); emit(); },
    async move(pid, action, arg = {}) {
      const u = active(), all = load(), p = all.posts.find(x => x.id === pid), m = MOVES[action];
      if (!p || !m.ok(p, u) || (m.same && !m.same(p, arg))) { emit(); throw Error('This listing has changed. Please check it again.'); }
      const { photo, ...set } = m.set(u, { ...p, photo: !!p.photo }, arg), l = ledger(p, { ...p, ...set }, action, u, pid);
      if (l) all.activity.push({ ...l.set, id: l.id });
      Object.assign(p, set); if (arg.photo !== undefined) p.photo = arg.photo;
      if (arg.dest) p.dest = arg.dest; else if (action === 'unrequest') delete p.dest;
      save(all); emit();
    },
    async contact(pid, which) { const p = load().posts.find(p => p.id === pid); return !p ? null : which === 'dest' ? p.dest || null : { phone: p.phone, place: p.address }; },
    async need(x) { const u = active(), all = load(); all.needs = { ...all.needs, [u.uid]: x }; save(all); emit(); },
    async unneed() { const u = active(), all = load(); if (all.needs) delete all.needs[u.uid]; save(all); emit(); },
    async skip(ids) { const u = active(), all = load(); all.users[u.uid].skipped = ids; save(all); emit(); },
    async report(r) { active(); const all = load(); all.reports.unshift({ ...r, id: id() }); save(all); emit(); },
    async closeReport(rid, note) { admin(); const all = load(); Object.assign(all.reports.find(r => r.id === rid), { status: 'closed', note, closed: Date.now() }); save(all); emit(); },
    async photo(pid) { return load().posts.find(p => p.id === pid)?.photo || ''; },
    async request(r) { const u = active(), all = load(); all.requests[u.uid] = r; save(all); emit(); },
    async decide(r, ok, reason) { admin(); const all = load(), n = Date.now(); Object.assign(all.requests[r.uid], { status: ok ? 'approved' : 'rejected', reason, decided: n }); if (ok) all.verified[r.uid] = { name: r.name, category: r.category, at: n }; else delete all.verified[r.uid]; const p = all.profiles[r.uid]; if (p) p.verified = ok && p.name === r.name; save(all); emit(); },
    async saveSettings(s) { admin(); const all = load(); all.settings = s; save(all); emit(); },
    async block(uid, on, steps) {
      const u = admin(), all = load(); all.users[uid].blocked = on; if (all.profiles[uid]) { all.profiles[uid].off = on; if (on) all.profiles[uid].verified = false; }
      if (on) { delete all.verified[uid]; if (all.needs) delete all.needs[uid]; for (const [pid, a] of steps) { const p = all.posts.find(x => x.id === pid); if (p && MOVES[a].ok(p, u)) Object.assign(p, MOVES[a].set(u, p, {})); } }
      save(all); emit();
    },
    async totals() { const d = load(), n = r => Object.values(d.profiles).filter(p => p.visible && !p.off && p.role === r).length; return { done: d.activity.filter(a => a.kind === 'done' && !a.void).length, donors: n('donor'), helpers: n('volunteer') }; },
    async leave() {
      const u = active(), all = load(), i = u.uid; if (/^[a-z]\d$/.test(i)) throw Error('Sample accounts cannot be deleted. Create your own account to try this.');
      for (const p of all.posts) { if (p.donorId === i) { p.phone = ''; p.address = ''; } if (p.recipientId === i) delete p.dest; }
      if (all.needs) delete all.needs[i];
      for (const k of ['users', 'profiles', 'avatars', 'requests', 'verified']) delete all[k][i];
      save(all); setMe('');
    },
    resetDemo() { save(sample()); emit(); }
  };
};
