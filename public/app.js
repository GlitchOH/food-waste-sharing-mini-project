{
const MIN = 60000, DAY = 1440 * MIN, NEAR_KM = 25; // NEAR_KM: volunteers are not alerted about food farther away than this
const MAX_FEE = 1000; // rupees, for transport only. Change it in firestore.rules too.
const TIPS = [10, 20, 30, 50, 100]; // rupees, offered with paid delivery. The highest is also in firestore.rules.
const MAX_PRICE = 50; // rupees for each serving of low-price food. Change it in firestore.rules too.
const SELLERS = ['restaurant', 'hotel', 'bakery', 'catering']; // only these donors can ask for a low price
const byHand = m => m === 'self' || m === 'buy'; // the recipient comes to the donor
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const ACTIVE = ['open', 'requested', 'reserved', 'claimed', 'onway'], TAKEN = ['claimed', 'onway'];
const gone = p => ACTIVE.includes(p.status) && Date.now() >= p.by;
const state = p => gone(p) ? 'expired' : p.status;

// Every allowed step of a listing. firestore.rules enforces the same steps on the server.
// Each step adds one line to p.log, and alerts are read from that log.
const step = (k, set, note = () => '') => (u, p, a) => ({ ...set(u, p, a), log: [...p.log, { k, by: u.uid, at: Date.now(), t: String(note(u, p, a)).slice(0, 200) }] });
const donorOf = (p, u) => p.donorId === u.uid, holder = (p, u) => p.volunteerId === u.uid;
const asker = (p, u) => !!p.recipientId && p.recipientId === u.uid;
const NOBODY = { volunteerId: '', volunteer: '', eta: 0 }, NOTASKED = { method: '', recipientId: '', destArea: '', destLat: null, destLng: null, charge: 0, tip: 0, pay: '' };
// Listings saved by an earlier version lack some fields. Fill them, so one old record cannot break the page.
const whole = p => ({ category: '', area: '', lat: null, lng: null, storage: '', allergens: 'Not recorded', prep: 'Not recorded', ...NOBODY, ...NOTASKED, methods: ['free'], fee: 0, payer: '', maxKm: 0, dnote: '', price: 0, rev: 0, confirmed: false, log: [], ...p });
const closePay = p => p.pay === 'pending' ? 'cancelled' : p.pay;
const TERMS = ['methods', 'fee', 'payer', 'maxKm', 'dnote', 'price'];
// What a recipient's request writes. The charge is always the donor's listed fee, or zero.
const asked = (u, p, a) => ({ status: byHand(a.method) ? 'reserved' : 'requested', method: a.method, recipientId: u.uid, destArea: u.area, destLat: about(u.lat), destLng: about(u.lng), charge: a.method === 'paid' ? p.fee : 0, tip: a.method === 'paid' ? a.tip || 0 : 0, pay: a.method === 'paid' ? 'pending' : '' });
const canAsk = (p, u) => p.status === 'open' && !gone(p) && u.role === 'recipient';
const MOVES = {
  edit: { ok: (p, u) => donorOf(p, u) && ACTIVE.includes(p.status) && !gone(p), set: step('edit', (u, p, a) => ({ ...a.set, rev: p.rev + 1 }), (u, p, a) => changes(p, a)), say: 'Changes saved.' },
  cancel: { ok: (p, u) => donorOf(p, u) && ACTIVE.includes(p.status), set: step('cancel', (u, p) => ({ status: 'cancelled', pay: closePay(p) })), say: 'Listing cancelled.' },
  handover: { ok: (p, u) => donorOf(p, u) && [...TAKEN, 'reserved'].includes(p.status) && !gone(p), set: step('handover', () => ({ status: 'collected', confirmed: true })), say: 'Handover recorded. Thank you.' },
  confirm: { ok: (p, u) => donorOf(p, u) && !p.confirmed && ['collected', 'delivered'].includes(p.status), set: step('handover', () => ({ confirmed: true })), say: 'Handover confirmed. Thank you.' },
  received: { ok: (p, u) => asker(p, u) && p.status === 'delivered' && !p.log.some(e => e.k === 'received' && e.by === u.uid), set: step('received', () => ({ confirmed: true })), say: 'Thank you for confirming.' },
  request: { ok: canAsk, same: (p, a) => p.methods.includes(a.method) && p.fee === a.fee && p.payer === a.payer, set: step('request', asked, u => u.area), say: 'Request sent. Delivery people can see it now.' },
  reserve: { ok: canAsk, same: (p, a) => p.methods.includes(a.method) && p.price === a.price, set: step('reserve', asked, u => u.area), say: 'Reserved for you. The pickup address is at the top.' },
  unrequest: { ok: (p, u) => (asker(p, u) || (u.admin && p.recipientId)) && ['requested', 'reserved', ...TAKEN].includes(p.status), set: step('unrequest', () => ({ status: 'open', ...NOTASKED, ...NOBODY })), say: 'Request cancelled. The food is available to others again.' },
  claim: { ok: (p, u) => u.role === 'volunteer' && !gone(p) && (p.status === 'open' ? p.methods.includes('free') : p.status === 'requested' && (p.method === 'free' || u.category === 'courier')),
    set: step('claim', (u, p) => ({ status: 'claimed', ...NOBODY, volunteerId: u.uid, volunteer: u.name, method: p.status === 'open' ? 'free' : p.method }), u => u.name), say: 'Accepted. The address and phone are at the top.' },
  eta: { ok: (p, u) => holder(p, u) && TAKEN.includes(p.status) && !gone(p), set: step('eta', (u, p, a) => ({ eta: a.eta })), say: 'Arrival time sent.' },
  onway: { ok: (p, u) => holder(p, u) && p.status === 'claimed' && !gone(p), set: step('onway', () => ({ status: 'onway' })), say: 'Others can see that you are on the way.' },
  pickup: { ok: (p, u) => holder(p, u) && TAKEN.includes(p.status) && !gone(p), set: step('pickup', () => ({ status: 'collected' })), say: 'Picked up. Mark it as delivered when it arrives.' },
  release: { ok: (p, u) => (holder(p, u) || u.admin) && TAKEN.includes(p.status), set: step('release', (u, p) => p.recipientId ? { status: 'requested', ...NOBODY, method: p.method } : { status: 'open', ...NOBODY, method: '' }, (u, p) => p.volunteer), say: 'Pickup cancelled. Someone else can take it.' },
  deliver: { ok: (p, u) => holder(p, u) && p.status === 'collected', set: step('deliver', () => ({ status: 'delivered' })), say: 'Delivered. The servings are added to Impact.' },
  paid: { ok: (p, u) => holder(p, u) && p.pay === 'pending' && ['collected', 'delivered'].includes(p.status), set: step('paid', () => ({ pay: 'paid' })), say: 'Payment recorded.' },
  paycancel: { ok: (p, u) => u.admin && p.pay === 'pending' && ['collected', 'delivered'].includes(p.status), set: step('paycancel', () => ({ pay: 'cancelled' })), say: 'Payment marked as cancelled.' },
  remove: { ok: (p, u) => u.admin && p.status !== 'removed', set: step('remove', (u, p) => ({ status: 'removed', pay: closePay(p) })), say: 'Post removed.' }
};
// The contribution ledger: one line when food is offered, accepted, given back, or finished and confirmed by a second person.
const finished = p => !!p.confirmed && (p.status === 'delivered' || (p.status === 'collected' && byHand(p.method)));
function ledger(old, p, action, u, id) {
  const line = (kind, name, x) => ({ id: kind + '-' + name, set: { kind, post: id, donorId: p.donorId, volunteerId: '', method: '', qty: p.qty, food: p.food, made: p.created, at: Date.now(), void: false, ...x } });
  if (action === 'post') return line('offer', id, { method: p.methods.includes('buy') ? 'buy' : '' });
  if (action === 'claim') return line('accept', id + '-' + p.log.length, { volunteerId: u.uid, method: p.method });
  if (action === 'release' && old.volunteerId === u.uid) return line('cancel', id + '-' + p.log.length, { volunteerId: u.uid, method: old.method });
  return finished(p) && !finished(old) ? line('done', id, { volunteerId: p.volunteerId, method: p.method }) : null;
}
const LABEL = { open: 'Available', requested: 'Delivery requested', reserved: 'Reserved', claimed: 'Accepted', onway: 'On the way', collected: 'Collected', delivered: 'Delivered', expired: 'Expired', cancelled: 'Cancelled', removed: 'Removed by admin' };
const CATS = {
  donor: { restaurant: 'Restaurant', hotel: 'Hotel', bakery: 'Bakery', catering: 'Catering Service', hall: 'Wedding Hall', event: 'Event Management Company', hostel: 'Hostel / College', individual: 'Individual Donor', ngo: 'NGO / Food Rescue Organisation' },
  volunteer: { person: 'Individual Volunteer', ngo: 'NGO / Food Rescue Organisation', courier: 'Delivery Person (paid or free)' },
  recipient: { family: 'Person or Family', home: 'Care Home / Shelter', ngo: 'NGO / Food Rescue Organisation' }
};
const CAT = { ...CATS.recipient, ...CATS.volunteer, ...CATS.donor }, isOrg = c => !['person', 'individual', 'family', 'courier'].includes(c), canVerify = c => !['individual', 'family'].includes(c);
const ROLE = { donor: 'Donor', volunteer: 'Delivery', recipient: 'Recipient' };
const PAY = { pending: 'Pending', paid: 'Paid', cancelled: 'Cancelled' };
const STORE = { room: 'Room temperature', cold: 'Refrigerated', hot: 'Hot holding' };
const VIEWS = { home: 'Home', give: 'Give food', collect: 'Collect food', alerts: 'Alerts', impact: 'Impact', leaders: 'Leaderboard', scores: 'How scores work', profile: 'Profile', admin: 'Admin', account: 'Account', help: 'Help and privacy', login: 'Sign in', signup: 'Create account' };
const LAST = 30 * MIN; // when food that nobody has taken is called "ending soon"
const LIVE = 300; // listings kept live; older ones are loaded only for Impact

let store, me, posts = null, people = [], contacts = {}, photos = {}, photo = '', photoNew = false, editing = null, stops = [], view = '', timer, filled = '', sig = '', dayTouched = false;
let rated = [], profile = null, pub = {}, pubKey = '', pubStop = null, pid = '', faces = {}, reviews = {}, face, choosing = null, reports = [], needs = [], limits = null, verified = {}, request = null, requests = [], archive = new Map(), older = '', told = null, readUpTo = 0;

/* small helpers */
let busy = 0; // until when the current message should stay
function toast(t, hold = 2500) { busy = Date.now() + hold; clearTimeout(timer); $('toast').textContent = t; $('toast').hidden = false; timer = setTimeout(() => $('toast').hidden = true, 6000); }
const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = t => new Date(t).toDateString() === new Date().toDateString() ? '' : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ';
const when = t => day(t) + clock(t);
function left(by) { const s = Math.max(0, Math.ceil((by - Date.now()) / 1000)), m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min left` : m ? `${m} min left` : `${s} sec left`; }
const hours = m => m % 60 ? (m > 60 ? Math.floor(m / 60) + ' h ' : '') + m % 60 + ' min' : m / 60 + (m === 60 ? ' hour' : ' hours');
const two = n => String(n).padStart(2, '0');
const hhmm = d => two(d.getHours()) + ':' + two(d.getMinutes()), ymd = d => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
const cookedAt = (d, t) => { const [y, m, x] = d.split('-').map(Number), [h, i] = t.split(':').map(Number); return new Date(y, m - 1, x, h, i).getTime(); };
const phoneOk = v => /^\+?[\d\s-]+$/.test(v) && /^\d{10,13}$/.test(v.replace(/\D/g, ''));
const val = i => $(i).value.trim();
// "10.52, 76.21", or a Google Maps link that contains it. Empty is fine; anything else is not.
function geo(v) {
  if (!v) return { lat: null, lng: null };
  const m = v.match(/(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/); if (!m) return null;
  const lat = +m[1], lng = +m[2]; return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
function km(a, b) {
  if (a?.lat == null || b?.lat == null) return null;
  const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const about = v => v == null ? null : Math.round(v * 100) / 100; // listings and requests show a rounded map point only
const total = p => Number(p.charge) + Number(p.tip), plusTip = p => p.tip ? ` (${rs(p.charge)} and ${rs(p.tip)} tip)` : '';
const rs = n => '₹' + (typeof n === 'string' && n.includes('.') ? n : Number(n));
function changes(p, a) {
  const s = a.set, out = [], say = (k, name, f = x => x) => { if (k in s && s[k] !== p[k]) out.push(`${name} ${f(p[k])} to ${f(s[k])}`); };
  say('food', 'food'); say('qty', 'servings'); say('type', 'type', x => x === 'non' ? 'non-veg' : 'veg'); say('by', 'collect before', when); say('cooked', 'cooked time', when);
  say('storage', 'storage', x => STORE[x]); say('allergens', 'allergens'); say('prep', 'prepared at'); if (a.photo !== undefined) out.push('photo');
  if (TERMS.some(k => k in s && String(s[k]) !== String(p[k]))) out.push('collection method: ' + s.methods.map(m => m === 'paid' ? `paid delivery ${rs(s.fee)}, paid by the ${s.payer}` : m === 'free' ? 'free delivery' : m === 'buy' ? 'low price ' + rs(s.price) : 'self pickup').join(', '));
  return out.join('; ');
}
// Redraw only when something changed, and keep what someone is typing in a list.
const drawn = {};
let armed = null; // the "Tap again" button that was tapped once. It is remembered if the list is redrawn before the second tap.
const tapKey = b => JSON.stringify({ ...b.dataset, sure: '' });
function arm(b) { const t = b.textContent, q = b.dataset.sure; b.textContent = q; delete b.dataset.sure; setTimeout(() => { b.textContent = t; b.dataset.sure = q; }, armed.until - Date.now()); }
function draw(id, html) {
  if (drawn[id] === html) return; const box = $(id), keep = {}, shown = [...box.querySelectorAll('details[open]')].map(e => e.id), act = document.activeElement?.id;
  box.querySelectorAll('.keep').forEach(e => { if (e.value !== e.dataset.was) keep[e.id] = e.value; });
  box.innerHTML = drawn[id] = html;
  for (const [k, v] of Object.entries(keep)) if ($(k)) $(k).value = v;
  for (const k of shown) if ($(k)) $(k).open = true;
  if (armed && armed.until > Date.now()) { const b = [...box.querySelectorAll('button[data-sure]')].find(b => tapKey(b) === armed.key); if (b) arm(b); }
  if (act && act !== document.activeElement?.id && box.contains($(act))) $(act).focus();
}

/* pages */
function allowed() {
  if (me?.needsProfile) return ['signup', 'help'];
  if (!me) return ['home', 'leaders', 'scores', 'profile', 'help', 'login', 'signup'];
  return ['home', 'leaders', 'scores', 'profile', 'help', me.role === 'donor' ? 'give' : 'collect', 'alerts', 'impact', ...(me.admin ? ['admin'] : []), 'account'];
}
const title = v => v === 'collect' && me?.role === 'recipient' ? 'Find food' : VIEWS[v];
const main = () => me?.needsProfile ? 'signup' : me ? (me.role === 'donor' ? 'give' : 'collect') : 'home';
function drawNav() {
  const n = unread(), waiting = me?.admin ? requests.filter(r => r.status === 'pending').length + reports.filter(r => r.status === 'open').length : 0, count = { alerts: n, admin: waiting };
  document.title = (n ? `(${n}) ` : '') + (view === 'home' || !view ? 'Baakki food share' : title(view) + ' | Baakki food share');
  draw('nav', `<a class="brand" href="#home">Baakki</a>` + allowed().filter(v => !['home', 'scores', 'profile', 'help'].includes(v) && !(me && v === 'leaders')).map(v => `<a href="#${v}"${v === view ? ' aria-current="page"' : ''}>${title(v)}${count[v] ? ` (${count[v]})` : ''}</a>`).join(''));
}
function route() {
  if (me === undefined) return;
  const hash = location.hash.slice(1), ok = allowed(), before = view, want = hash.startsWith('p-') ? 'profile' : hash === 'profile' ? '' : hash;
  pid = want === 'profile' ? hash.slice(2) : '';
  view = ok.includes(want) ? want : !me && VIEWS[want] ? 'login' : main();
  $('v-loading').hidden = true;
  for (const v of Object.keys(VIEWS)) $('v-' + v).hidden = v !== view;
  if (view !== 'home') { const h = view === 'collect' ? $('openhead') : $('v-' + view).querySelector('h2'); h?.setAttribute('role', 'heading'); h?.setAttribute('aria-level', '1'); } // the title of the page, for screen readers
  $('hero').hidden = view !== 'home'; $('join').hidden = !!me;
  $('cta').innerHTML = me ? `<a class="go" href="#${main()}">${title(main())}</a>` : '<a class="go" href="#signup">Create an account</a><a class="go line" href="#login">Sign in</a>';
  if (view === 'alerts' && before !== 'alerts') readAlerts();
  if (view === 'impact') loadOlder();
  if (view === 'home') showTotals();
  watchPublic(); drawPublic(); drawNav(); if (view !== before) render();
}

/* alerts: worked out from each listing's own history, so nothing extra is stored or sent */
// The part of the history that concerns me: all of it for the donor, otherwise from my own request or acceptance until that ended.
function part(p) {
  if (donorOf(p, me)) return ['donor', p.log];
  const rec = me.role === 'recipient', i = p.log.findLastIndex(e => e.by === me.uid && (rec ? ['request', 'reserve'] : ['claim']).includes(e.k));
  if (i < 0) return [null, []];
  const rest = p.log.slice(i + 1), end = rest.findIndex(e => e.k === 'unrequest' || (!rec && e.k === 'release'));
  return [rec ? 'recipient' : 'volunteer', end < 0 ? rest : rest.slice(0, end + 1)];
}
function notices() {
  if (!posts || !me || me.needsProfile || me.blocked) return [];
  let about = ''; const out = [], add = (key, at, text) => out.push({ key, at, text, about }); // about: the listing, or the page, that an alert is for
  const packs = new Map(); for (const p of posts) if (state(p) === 'open') { const k = p.donorId + p.created; packs.set(k, [...(packs.get(k) || []), p.id]); }
  for (const p of posts) {
    about = p.id; const f = p.food, said = {}, [as, log] = part(p), s = state(p), eta = p.eta ? `${p.volunteer} will arrive about ${when(p.eta)} for ${f}.` : '', way = p.volunteer ? `${p.volunteer} is on the way for ${f}.` : '', stop = 'Do not go to collect it.';
    for (const e of log) if (e.by !== me.uid) {
      const t = {
        donor: { request: `Delivery of ${f} was requested for ${e.t}.`, reserve: `${f} was reserved for ${p.price ? 'pickup at ' + rs(p.price) : 'self pickup'}.`, unrequest: `The request for ${f} was cancelled.${s === 'open' ? ' It is available again.' : ''}`, claim: `${e.t} accepted ${f}.`, eta, onway: way, received: `The recipient confirmed that ${f} arrived.`, release: `${e.t} cancelled the pickup of ${f}.${s === 'open' ? ' It is available again.' : ''}`, pickup: `${p.volunteer} picked up ${f}.${p.confirmed ? '' : ' Please confirm the handover.'}`, deliver: `${p.volunteer} delivered ${f}.`, paid: p.payer === 'donor' ? `Your ${rs(p.charge)} payment for ${f} was recorded.` : '', remove: `An admin removed your listing ${f}.` },
        volunteer: { edit: `The donor changed ${f}: ${e.t}.`, cancel: `The donor cancelled ${f}. ${stop}`, unrequest: `The recipient cancelled the request for ${f}. ${stop}`, handover: `Collection of ${f} is confirmed.`, paycancel: `An admin marked the payment for ${f} as cancelled.`, remove: `An admin removed ${f}. ${stop}` },
        recipient: { edit: `The donor changed ${f}: ${e.t}.`, cancel: `The donor cancelled ${f}. It will not be coming.`, claim: `${e.t} will bring ${f}.`, eta: eta && `${p.volunteer} will reach the donor about ${when(p.eta)} for ${f}.`, onway: way, release: `${e.t} can no longer bring ${f}. Your request is waiting for someone else.`, handover: `${f} was handed over.`, pickup: `${f} was picked up and is coming to you.`, deliver: `${f} was delivered. Please confirm that you received it.`, paid: p.payer === 'recipient' || p.tip ? `Your ${rs(p.payer === 'recipient' ? total(p) : p.tip)} ${p.payer === 'recipient' ? 'payment' : 'tip'} for ${f} was recorded.` : '', remove: `An admin removed ${f}. It will not be coming.`, unrequest: `An admin cancelled your request for ${f}.` }
      }[as][e.k];
      if (t) said[e.k === 'edit' ? e.k + e.at : e.k] = { at: e.at, text: t }; // only the latest of each kind
    }
    for (const [k, v] of Object.entries(said)) add(p.id + k + v.at, v.at, v.text);
    const now = donorOf(p, me) || holder(p, me) || asker(p, me);
    if (now && s === 'expired') add(p.id + 'exp', p.by, donorOf(p, me) ? `${f} expired before it was collected.` : holder(p, me) ? `The collection time for ${f} has ended. Do not collect it.` : `The collection time for ${f} ended before it was collected.`);
    const soon = p.by - LAST, due = ['open', 'requested'].includes(s) && Date.now() >= soon && soon > p.created + 5 * MIN;
    if (due && donorOf(p, me)) add(p.id + 'last', soon, `Nobody has taken ${f} yet, and 30 minutes are left. Share it, or give more time if the food is still safe.`);
    if (now || (km(me, p) ?? 0) > NEAR_KM) continue;
    if (due && soon > me.created && !me.skipped.includes(p.id) && (s === 'open' ? me.role === 'recipient' || (me.role === 'volunteer' && p.methods.includes('free')) : MOVES.claim.ok(p, me))) add(p.id + 'last', soon, `Ending soon: ${f}, ${p.qty} servings in ${p.area}. Nobody has taken it yet.`);
    const same = packs.get(p.donorId + p.created) || [];
    if (s === 'open' && same[0] === p.id && p.created > me.created && (me.role === 'recipient' || (me.role === 'volunteer' && p.methods.includes('free')))) add(p.donorId + p.created + 'new', p.created, `New ${p.price ? 'low-price ' : ''}food: ${f}, ${same.length > 1 ? same.length + ' packs of ' : ''}${p.qty} servings in ${p.area}${p.price ? ', ' + rs(p.price) + (same.length > 1 ? ' a pack' : ' in all') : ''}.`);
    if (s === 'requested' && MOVES.claim.ok(p, me) && !me.skipped.includes(p.id)) { const at = p.log.findLast(e => e.k === 'request')?.at || 0; if (at > me.created) add(p.id + 'ask' + at, at, `New ${p.method} delivery request${p.charge ? ' for ' + rs(total(p)) + plusTip(p) : ''}: ${f}, ${p.area} to ${p.destArea}.`); }
  }
  about = '#give'; if (me.role === 'donor') for (const x of wanted()) if (x.created > me.created) add('need' + x.id + x.created, x.created, `${needText(x)} ${x.qty === 1 ? 'is' : 'are'} needed in ${x.area} before ${when(x.until)}.`);
  about = '#account'; if (request?.decided && request.status !== 'pending') add('ver' + request.decided, request.decided, request.status === 'approved' ? 'Your account is verified.' : `Your verification request was not approved.${request.reason ? ' ' + request.reason : ''}`);
  about = ''; for (const x of reports) if (x.by === me.uid && x.status === 'closed') add('rep' + x.id, x.closed, `An admin answered your report about ${x.food}: ${x.note}`);
  about = '#admin'; if (me.admin) { for (const q of requests) if (q.status === 'pending') add('req' + q.uid + q.created, q.created, `${q.name} asked to be verified.`); for (const x of reports) if (x.status === 'open') add('new' + x.id, x.created, `${x.name} reported a problem with ${x.food}.`); }
  return out.sort((a, b) => b.at - a.at).slice(0, 50);
}
const unread = () => notices().filter(n => n.at > me.seen).length;
function readAlerts() { readUpTo = me.seen; if (posts && unread()) store.seen().catch(e => toast(e.message)); }
function announce() {
  const list = notices(), fresh = told && list.filter(n => !told.has(n.key) && n.at > me.seen);
  if (fresh?.length && Date.now() < busy) return void setTimeout(announce, busy - Date.now() + 50); // let the reply to the last tap be read first
  if (posts) told = new Set([...(told || []), ...list.map(n => n.key)]);
  if (fresh?.length) toast(fresh[0].text + (fresh.length > 1 ? ` And ${fresh.length - 1} more in Alerts.` : ''), 0);
}

/* lists */
const badge = (id, name) => verified[id]?.name === name ? '<span class="tag yes">Verified</span>' : '<span class="tag">Not verified</span>';
const who = (id, name) => `<a href="#p-${esc(id)}">${esc(name)}</a> ${badge(id, name)}`;
const head = (p, right) => `<div class="top"><h3>${esc(p.food)}</h3>${right}</div>`;
const status = p => `<span class="${state(p) === 'expired' ? 'late' : ''}">${LABEL[state(p)] || ''}</span>`;
const timeLeft = p => `<span data-by="${Number(p.by)}">${left(p.by)}</span>`;
const facts = p => `<p class="spec"><span class="big"><b>${Number(p.qty)}</b> servings</span><span><span class="veg ${p.type === 'non' ? 'non' : ''}">${p.type === 'non' ? 'Non-veg' : 'Veg'}</span></span><span>Cooked at <b>${when(p.cooked)}</b></span><span>Collect before <b>${when(p.by)}</b></span></p>`;
const safety = p => `<p><small>${STORE[p.storage] || 'Storage not given'}. Allergens: ${esc(p.allergens)}. Prepared at: ${esc(p.prep)}.</small></p>`;
const far = p => { const d = km(me, p); return d == null ? '' : `. ${d < 1 ? 'Less than 1 km' : 'About ' + (d < 10 ? d.toFixed(1) : Math.round(d)) + ' km'} away`; };
const giver = p => `<p>${who(p.donorId, p.donor)}<br>${esc(CATS.donor[p.category] || '')}, ${esc(p.area)}${far(p)}</p>`;
const METHOD = { free: 'FREE DELIVERY', paid: 'PAID DELIVERY', self: 'SELF PICKUP', buy: 'LOW PRICE' };
const tag = (m, p) => `<span class="m ${m}">${METHOD[m]}${m === 'paid' ? ' ' + rs(p.fee) : m === 'buy' ? ' ' + rs(p.price) : ''}</span>`;
const each = p => { const n = p.price / p.qty; return rs(n % 1 ? n.toFixed(2) : n); };
const cost = p => `<p>${rs(p.price)} for all ${Number(p.qty)} servings, ${each(p)} each. Collect it and pay the seller directly.</p>`;
const offers = p => p.methods.includes('buy') ? `<p class="tags">${tag('buy', p)}</p>${cost(p)}` : `<p class="tags">${['free', 'paid', 'self'].filter(m => p.methods.includes(m)).map(m => tag(m, p)).join('')}</p>${p.methods.includes('paid') ? `<p><small>The food is free. The ${rs(p.fee)} is for transport and is paid by the ${p.payer}.${p.maxKm ? ` Up to ${p.maxKm} km.` : ''}${p.dnote ? ' ' + esc(p.dnote) : ''}</small></p>` : ''}`;
const chosen = p => p.method && p.method !== 'buy' ? `<p class="tags">${tag(p.method, p)}</p>${p.method === 'paid' ? `<p>The food is free. Transport fee ${rs(p.charge)}, paid by the ${p.payer} directly to the delivery person.${p.tip ? ` The recipient adds a <strong>${rs(p.tip)} tip</strong>.` : ''} Payment: <strong>${PAY[state(p) === 'expired' ? 'cancelled' : p.pay]}</strong>.${p.dnote ? ' ' + esc(p.dnote) : ''}</p>` : ''}` : offers(p);
// How far a listing has come, once someone has taken it
function track(p) {
  const s = state(p); if (!p.method || !['requested', 'reserved', ...TAKEN, 'collected', 'delivered'].includes(s)) return '';
  const list = byHand(p.method) ? [['reserved', 'Reserved'], ['collected', 'Collected']] : [...(p.recipientId ? [['requested', 'Requested']] : []), ['claimed', 'Accepted'], ['onway', 'On the way'], ['collected', 'Picked up'], ['delivered', 'Delivered']], at = list.findIndex(x => x[0] === s);
  return `<ol class="track" aria-label="Progress">${[['open', 'Posted'], ...list].map(([, t], i) => `<li class="${i <= at + 1 ? 'on' : ''}"${i === at + 1 ? ' aria-current="step"' : ''}>${t}</li>`).join('')}</ol>`;
}
const trip = p => { const d = km(p, { lat: p.destLat, lng: p.destLng }); return `<p>From ${esc(p.area)}${far(p)}<br>To ${esc(p.destArea)}${d == null ? '. Distance not known' : `. About ${d < 10 ? d.toFixed(1) : Math.round(d)} km from the donor`}</p>`; };
// Phone and address, loaded only for the people allowed to see them. The key changes when the people do.
function party(p, which) { const k = [p.id, which, p.volunteerId, p.recipientId, p.status === 'open'].join('/'); if (!(k in contacts)) getContact(p.id, which, k); return contacts[k]; }
const phone = c => c ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>` : c === null ? 'loading…' : 'not available';
const maps = (place, area, text) => `<a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place + ', ' + area)}">${text}</a>`;
// Reviews: offered once the handover is confirmed, to the people who took part
const CRIT = { volunteer: ['Reliability', 'Communication', 'Timeliness', 'Overall experience'], donor: ['Food quality and condition', 'Accuracy of food information', 'Communication', 'Overall experience'], org: ['Reliability', 'Consistency', 'Donation quality', 'Accuracy of food information', 'Overall experience'] };
const targets = p => !finished(p) ? [] : [[p.donorId, p.category === 'individual' ? 'donor' : 'org', p.donor], [p.volunteerId, 'volunteer', p.volunteer]].filter(([id]) => id && id !== me.uid && !rated.includes([p.id, me.uid, id].join('_')));
const review = p => targets(p).map(([id, as, name]) => { const k = esc(p.id + '-' + id); return `<details id="rate-${k}"><summary>Review ${esc(name)}</summary><div class="rates">${CRIT[as].map((c, i) => `<label>${c}<select class="keep" id="st-${k}-${i}" data-was=""><option value="">Stars</option>${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${n} of 5</option>`).join('')}</select></label>`).join('')}</div><div class="acts"><label>Comment <small>(public, optional)</small><input class="keep" id="say-${k}" data-was="" maxlength="300"></label><button data-rate="${esc(p.id)}" data-to="${esc(id)}" data-as="${as}">Send review</button></div></details>`; }).join('');
const problem = p => `<details id="rep-${esc(p.id)}"><summary>Report a problem</summary><div class="acts"><label>What went wrong?<input class="keep" id="why-${esc(p.id)}" data-was="" maxlength="500"></label><button class="alt" data-report="${esc(p.id)}">Send to admin</button></div></details>`;
// A message for WhatsApp groups. It never has the address or phone.
const site = () => /^https?:$/.test(location.protocol) && !store.demo ? ' ' + location.origin + location.pathname : '';
const shareLink = p => `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${p.price ? 'Low-price' : 'Free'} food on Baakki: ${p.food}, ${p.qty} servings${p.price ? ' for ' + rs(p.price) : ''}, ${p.type === 'non' ? 'non-veg' : 'veg'}, in ${p.area}. Collect before ${when(p.by)}. Sign in on the site to take it.${site()}`)}">Share on WhatsApp</a>`;
const btn = (act, p, text, alt, sure) => `<button class="${alt ? 'alt' : ''}" data-do="${act}" data-id="${esc(p.id)}"${sure ? ` data-sure="${sure}"` : ''}>${text}</button>`;
const empty = t => `<p class="empty">${t}</p>`;
const pic = p => {
  if (!p.photo || ![...ACTIVE, 'collected'].includes(state(p))) return '';
  const k = p.id + '/' + p.rev; if (!(k in photos)) getPhoto(p.id, k);
  return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photos[k]) ? `<img class="photo" src="${photos[k]}" alt="Photo of ${esc(p.food)}">` : '';
};
function lastEdit(p) { const e = part(p)[1].findLast(e => e.k === 'edit'); return e ? `<p class="changed" role="status"><strong>The donor changed this listing at ${when(e.at)}:</strong> ${esc(e.t)}</p>` : ''; }

function render() {
  if (!me || me.needsProfile) return;
  $('note').hidden = !me.blocked; $('note').textContent = me.blocked ? 'An admin has suspended this account. You cannot see, post or accept food.' : '';
  if ($('pricing').hidden === SELLERS.includes(me.category)) showPaid(); $('gplace').textContent = me.place; $('nogeo').hidden = me.lat != null; drawVerify(); announce(); drawNav();
  if (!posts) { for (const i of ['posts', 'open', 'aposts', 'alerts']) draw(i, empty(me.blocked ? 'Not available while the account is suspended.' : 'Loading…')); return; }
  if (view === 'give') drawGive(); else if (view === 'collect') drawCollect(); else if (view === 'impact') drawImpact(); else if (view === 'admin' && me.admin) drawAdmin();
  if (view === 'alerts') draw('alerts', notices().map(n => `<article class="item ${n.at > readUpTo ? 'unread' : ''}"><div class="top"><p>${esc(n.text)}</p><span>${when(n.at)}</span></div>${n.about ? `<div><button class="link" data-show="${esc(n.about)}" aria-label="Open: ${esc(n.text)}">Open</button></div>` : ''}</article>`).join('') || empty('No alerts yet. Changes to your food and pickups will show here.'));
}
// Long lists show the first part, with a button for the rest.
const PART = 20, shownParts = {};
function part1(id, list, card, none) {
  const n = (shownParts[id] || 1) * PART, rest = list.length - n;
  draw(id, list.slice(0, n).map(card).join('') + (rest > 0 ? `<p class="more"><button class="alt" data-more="${id}">Show more (${rest})</button></p>` : '') || none);
}
// "Food needed": amounts and areas that recipients share with donors, without names
const wanted = () => needs.filter(x => x.until > Date.now() && (km(me, x) ?? 0) <= NEAR_KM).sort((a, b) => a.until - b.until);
const needText = x => `${Number(x.qty)} ${x.type === 'veg' ? 'veg ' : ''}${x.qty === 1 ? 'serving' : 'servings'}`;
function drawGive() {
  const w = wanted(); $('needed').hidden = !w.length;
  draw('needlist', w.slice(0, 10).map(x => `<article class="item"><div class="top"><h3>${needText(x)}</h3><span>${left(x.until)}</span></div><p>Needed in ${esc(x.area)} before ${when(x.until)}${far(x)}</p><div class="acts"><button class="alt" data-fill="${esc(x.id)}">Post food for this</button></div></article>`).join(''));
  const live = p => ACTIVE.includes(state(p)) || MOVES.confirm.ok(p, me); // what needs attention comes first
  part1('posts', posts.filter(p => donorOf(p, me)).sort((a, b) => live(b) - live(a) || b.created - a.created), p => { const s = state(p), live = ACTIVE.includes(s), guest = s === 'reserved' && party(p, 'dest');
    return `<article class="item">${head(p, status(p))}${track(p)}${chosen(p)}${pic(p)}${facts(p)}${safety(p)}` +
      (TAKEN.includes(s) ? `<p>${who(p.volunteerId, p.volunteer)} ${s === 'onway' ? 'is on the way' : 'is coming to collect this'}.${p.eta ? ` Arriving about ${when(p.eta)}.` : ''}</p>` : s === 'open' ? '<p>Waiting for someone to take it.</p>' : s === 'requested' ? `<p>Going to ${esc(p.destArea)}. Waiting for a delivery person.</p>` : s === 'reserved' ? `<p>${guest ? `${esc(guest.name)} will collect it. Phone: ${phone(guest)}` : 'A recipient will collect it.'}</p>` : '') +
      (s === 'collected' || s === 'delivered' ? `<p>${byHand(p.method) ? 'Collected by the recipient' : (s === 'delivered' ? 'Delivered by ' : 'Collected by ') + esc(p.volunteer)}.</p>` : '') +
      (live ? `<div class="acts">${TAKEN.includes(s) || s === 'reserved' ? btn('handover', p, p.price ? `Handed over, ${rs(p.price)} received` : 'Food handed over') : ''}<label>Available servings<input class="keep" id="qty-${esc(p.id)}" data-was="${Number(p.qty)}" type="number" min="1" max="5000" value="${Number(p.qty)}"></label><button class="alt" data-qty="${esc(p.id)}">Update</button><button class="alt" data-edit="${esc(p.id)}">Edit</button>${['open', 'requested'].includes(s) ? shareLink(p) : ''}${btn('cancel', p, 'Cancel listing', 1, 'Tap again to cancel')}</div>` : '') + (MOVES.confirm.ok(p, me) ? `<p>${esc(p.volunteer)} recorded the pickup. Please confirm that you handed the food over.</p><div class="acts">${btn('confirm', p, 'Confirm handover')}</div>` : '') + (live || s === 'removed' ? '' : `<div class="acts"><button class="alt" data-again="${esc(p.id)}">Post again</button></div>`) + review(p) + (p.method ? problem(p) : '') + '</article>'; }, empty('Nothing posted yet. Fill in the form to post your first food.'));
}
function drawCollect() {
  const rec = me.role === 'recipient', own = posts.filter(p => rec ? asker(p, me) : holder(p, me)), mine = own.filter(p => { const s = state(p); return rec ? ['requested', 'reserved', ...TAKEN].includes(s) || (s === 'collected' && !byHand(p.method)) : [...TAKEN, 'collected'].includes(s) || (s === 'delivered' && p.pay === 'pending'); }), past = own.filter(p => !mine.includes(p));
  $('minebox').hidden = !mine.length; $('pastbox').hidden = !past.length; $('reqbox').hidden = me.role !== 'volunteer'; $('fwbox').hidden = !rec;
  const ask = rec && needs.find(x => x.id === me.uid && x.until > Date.now()); $('needbox').hidden = !rec; $('need').hidden = !!ask;
  draw('myneed', ask ? `<article class="item mine"><div class="top"><h3>${needText(ask)}</h3><span>${left(ask.until)}</span></div><p>Donors near ${esc(ask.area)} can see that this is needed before ${when(ask.until)}. You will get an alert when someone posts food.</p><div class="acts"><button class="alt" data-unneed>I don't need it now</button></div></article>` : '');
  $('minehead').textContent = rec ? 'Your requests' : 'Your pickups'; $('pasthead').textContent = rec ? 'Past requests' : 'Past pickups';
  $('openhead').textContent = rec ? 'Food near you' : 'Food ready to collect'; $('openhint').textContent = rec ? 'Free food is shown first. Food businesses can also sell extra food at a low price, for pickup.' : 'Accept these to take food to people in need yourself, free of charge.';
  draw('mine', mine.map(rec ? askedCard : jobCard).join(''));
  draw('past', past.slice(0, 10).map(p => `<article class="item">${head(p, status(p))}<p>${esc(p.donor)}, ${esc(p.area)}. ${Number(p.qty)} servings.</p>${chosen(p)}${p.status === 'cancelled' ? '<p>The donor cancelled this listing.</p>' : ''}${MOVES.received.ok(p, me) ? `<div class="acts">${btn('received', p, 'I received it')}</div>` : ''}${state(p) === 'delivered' && !p.confirmed && !rec ? '<p><small>Waiting for the donor or recipient to confirm. It counts in your profile after that.</small></p>' : ''}${review(p)}${problem(p)}</article>`).join(''));

  const fm = $('fm').value, asks = posts.filter(p => state(p) === 'requested' && !me.skipped.includes(p.id));
  part1('reqs', asks.filter(p => !fm || p.method === fm).sort((a, b) => (me.category === 'courier' && (b.method === 'paid') - (a.method === 'paid')) || a.by - b.by), p => `<article class="item">${head(p, timeLeft(p))}${chosen(p)}${trip(p)}${giver(p)}${pic(p)}${facts(p)}${safety(p)}<div class="acts">${MOVES.claim.ok(p, me) ? btn('claim', p, p.method === 'paid' ? `Accept for ${rs(total(p))}` : 'Accept free delivery') : '<p>Paid deliveries are for accounts registered as a delivery person.</p>'}<button class="alt" data-skip="${esc(p.id)}">Reject</button></div></article>`, empty(asks.length ? 'No requests of this kind right now.' : 'No one is waiting for a delivery right now.'));

  const q = $('q').value.trim().toLowerCase(), t = $('ft').value, c = $('fc').value, w = rec ? $('fw').value : 'free', d = +$('fd').value, o = $('fo').value, all = posts.filter(p => state(p) === 'open' && (rec || p.methods.includes('free'))), near = p => km(me, p) ?? 1e9;
  part1('open', all.filter(p => (!t || p.type === t) && (!c || p.category === c) && (!w || p.methods.includes(w)) && (!d || near(p) <= d) && (!q || [p.food, p.area, p.donor].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => !!a.price - !!b.price || (o === 'near' ? near(a) - near(b) || a.by - b.by : o === 'new' ? b.created - a.created : a.by - b.by)), p => `<article class="item">${head(p, timeLeft(p))}${rec ? offers(p) : ''}${pic(p)}${giver(p)}${facts(p)}${safety(p)}${rec ? choice(p) : `<p>The full address is shown after you accept.</p><div class="acts">${btn('claim', p, 'Accept pickup')}</div>`}</article>`,
    empty(all.length ? (d && me.lat == null ? 'Add your map location in Account to filter by distance.' : 'No food matches your search.') : 'No food is waiting right now. New posts will appear here by themselves.'));
}
// A delivery person's job
function jobCard(p) {
  const s = state(p), c = s === 'delivered' ? undefined : party(p, 'contact'), to = p.recipientId && s !== 'delivered' && party(p, 'dest');
  return `<article class="item mine">${head(p, `<span>${s === 'collected' && p.recipientId ? 'Picked up' : LABEL[s]}</span>`)}${track(p)}${TAKEN.includes(s) ? `<p>${timeLeft(p)}</p>` : ''}${lastEdit(p)}${chosen(p)}${pic(p)}${giver(p)}${facts(p)}${safety(p)}` +
    (s === 'delivered' ? '' : `<p>Collect from: ${esc(c ? c.place : 'loading…')}<br>Donor phone: ${phone(c)}. ${c ? maps(c.place, p.area, 'Directions in Google Maps') : ''}</p>`) +
    (to ? `<p>Deliver to: ${esc(to.name)}, ${esc(to.place)}<br>Recipient phone: ${phone(to)}. ${maps(to.place, p.destArea, 'Directions to the recipient')}</p>` : p.recipientId || s === 'delivered' ? '' : '<p>No recipient asked for this food. Take it to people in need yourself.</p>') +
    (TAKEN.includes(s) ? `<p>${p.eta ? `You said you will arrive about ${when(p.eta)}.` : 'Tell the donor when you will arrive.'}</p><div class="acts"><label>Arriving in<select class="keep" id="eta-${esc(p.id)}" data-was=""><option value="">Choose</option>${[5, 10, 15, 20, 30, 45, 60, 90].map(m => `<option value="${m}">${m} minutes</option>`).join('')}</select></label><button class="alt" data-eta="${esc(p.id)}">Send arrival time</button>${s === 'claimed' ? btn('onway', p, "I'm on the way") : ''}${btn('pickup', p, 'Food picked up', s === 'claimed')}${btn('release', p, "I can't collect it", 1, 'Tap again to cancel the pickup')}</div>`
      : `<div class="acts">${s === 'collected' ? btn('deliver', p, 'Mark as delivered') : ''}${p.pay === 'pending' ? btn('paid', p, `I received ${rs(total(p))}${plusTip(p)}`, s === 'collected') : ''}</div>`) + problem(p) + '</article>';
}
// A recipient's request
function askedCard(p) {
  const s = state(p), c = s === 'reserved' && party(p, 'contact');
  return `<article class="item mine">${head(p, `<span>${s === 'collected' ? 'Picked up' : LABEL[s]}</span>`)}${track(p)}${lastEdit(p)}${chosen(p)}${pic(p)}${giver(p)}${facts(p)}${safety(p)}` +
    (s === 'reserved' ? `<p>Collect from: ${esc(c ? c.place : 'loading…')}<br>Donor phone: ${phone(c)}. ${c ? maps(c.place, p.area, 'Directions in Google Maps') : ''}</p><p>Collect it before ${when(p.by)}. ${timeLeft(p)}</p>`
      : s === 'requested' ? '<p>Waiting for a delivery person to accept.</p>' : `<p>${who(p.volunteerId, p.volunteer)} ${s === 'collected' ? 'is bringing it to you' : 'will bring it to you'}.${p.eta && s !== 'collected' ? ` Reaching the donor about ${when(p.eta)}.` : ''}</p>`) +
    (s === 'collected' ? '' : `<div class="acts">${btn('unrequest', p, 'Cancel request', 1, 'Tap again to cancel the request')}</div>`) + problem(p) + '</article>';
}
// Choosing free delivery, paid delivery or self pickup. The fee and payer are shown before anything is confirmed.
function choice(p) {
  const id = esc(p.id);
  if (choosing?.id !== p.id || !p.methods.includes(choosing.method)) return `<div class="acts">${['free', 'paid', 'self', 'buy'].filter(m => p.methods.includes(m)).map((m, i) => `<button class="${i ? 'alt' : ''}" data-choose="${m}" data-id="${id}">${{ free: 'Free delivery', paid: `Paid delivery ${rs(p.fee)}`, self: 'Self pickup', buy: `Buy for ${rs(p.price)}` }[m]}</button>`).join('')}</div>`;
  const m = choosing.method;
  return `<div class="choose"><p class="tags">${tag(m, p)}</p><p>${{ free: 'A volunteer or NGO brings the food to you. You pay nothing.', paid: `The food is free. The transport fee is <strong>${rs(p.fee)}</strong>, and <strong>${p.payer === 'recipient' ? 'you pay it' : 'the donor pays it'}</strong> directly to the delivery person, in cash or another way you agree.`, self: `You collect the food yourself before ${when(p.by)}. You pay nothing. The pickup address is shown after you confirm.`, buy: `You collect the food yourself before ${when(p.by)} and pay <strong>${rs(p.price)}</strong> to the seller then, in cash or another way you agree. Baakki takes no money. The pickup address is shown after you confirm.` }[m]}</p>${byHand(m) ? '' : `<p>Deliver to: ${esc(me.place)}, ${esc(me.area)}. <a href="#account">Change</a></p>`}${m === 'paid' ? `<label>Add a tip for the delivery person <small>(optional)</small><select id="tip-${id}"><option value="0">No tip</option>${TIPS.map(t => `<option value="${t}"${choosing.tip === t ? ' selected' : ''}>${rs(t)}</option>`).join('')}</select></label><p><small>You pay the tip, and the delivery person keeps all of it. They see it before they accept, so it cannot be changed after you confirm.</small></p>` : ''}<p>This takes all ${Number(p.qty)} servings.</p><div class="acts"><button data-ask="${m}" data-id="${id}" data-fee="${Number(p.fee)}" data-payer="${esc(p.payer)}" data-price="${Number(p.price)}">${m === 'self' ? 'Confirm self pickup' : m === 'buy' ? `Reserve, pay ${rs(p.price)} at pickup` : m === 'paid' ? `Confirm paid delivery ${rs(p.fee)}${choosing.tip ? ` and ${rs(choosing.tip)} tip` : ''}` : 'Confirm free delivery'}</button><button class="alt" data-choose="" data-id="${id}">Back</button></div></div>`;
}
/* contribution: everything below is worked out from the ledger and reviews each time, never stored */
const WEEK = 7 * DAY, sumQty = a => a.reduce((n, x) => n + Number(x.qty), 0), valid = (a, kind) => a.filter(x => x.kind === kind && !x.void);
const times = a => new Set(a.map(x => x.donorId + x.made)).size; // packs posted together count once
const mean = (list, i) => list.length ? list.reduce((n, x) => n + Number(x.stars.at(i)), 0) / list.length : 0;
const weeks = done => new Set(done.map(x => Math.floor((Date.now() - x.at) / WEEK)).filter(w => w < 8)).size;
const upTo = (n, full) => Math.min(1, n / full);
// Each part of the score: name, most points, how it is worked out, and the same thing as a sum.
const SCORE = {
  volunteer: [
    ['Completed deliveries', 40, '0.8 points for each free delivery, up to 50 deliveries. Packs posted together count as one.', c => upTo(times(c.done), 50)],
    ['Servings delivered', 20, '2 points for every 100 servings in free deliveries, up to 1,000.', c => upTo(sumQty(c.done), 1000)],
    ['Reliability', 20, 'Completed free deliveries as a share of completed and cancelled ones. Each delivery the volunteer cancels lowers it.', c => c.done.length / (c.done.length + c.cancels.length || 1)],
    ['Reviews', 20, 'Average overall stars on free deliveries. Fewer than 5 reviews count in part.', c => mean(c.ratings, -1) / 5 * upTo(c.ratings.length, 5)]],
  donor: [
    ['Completed donations', 30, '0.6 points for each completed donation, up to 50 donations. Packs posted together count as one.', c => upTo(times(c.done), 50)],
    ['Servings donated', 25, '2.5 points for every 100 servings in completed donations, up to 1,000.', c => upTo(sumQty(c.done), 1000)],
    ['Consistency', 15, 'Weeks with a completed donation, out of the last 8 weeks.', c => weeks(c.done) / 8],
    ['Accurate food information', 15, 'Average stars for accuracy of food information. Fewer than 5 reviews count in part.', c => mean(c.ratings, c.org ? 3 : 1) / 5 * upTo(c.ratings.length, 5)],
    ['Reviews', 15, 'Average overall stars. Fewer than 5 reviews count in part.', c => mean(c.ratings, -1) / 5 * upTo(c.ratings.length, 5)]]
};
const share = c => c.done.length + c.cancels.length ? c.done.length / (c.done.length + c.cancels.length) : 0;
const BADGES = {
  volunteer: [['First Delivery', '1 free delivery', c => times(c.done) >= 1], ['10 Successful Deliveries', '10 free deliveries', c => times(c.done) >= 10], ['50 Successful Deliveries', '50 free deliveries', c => times(c.done) >= 50], ['1000 Meals Delivered', '1,000 servings in free deliveries', c => sumQty(c.done) >= 1000], ['Reliable Volunteer', 'At least 10 free deliveries, with 95% or more completed', c => times(c.done) >= 10 && share(c) >= .95]],
  donor: [['First Donation', '1 completed donation', c => times(c.done) >= 1], ['100 Meals Donated', '100 servings', c => sumQty(c.done) >= 100], ['500 Meals Donated', '500 servings', c => sumQty(c.done) >= 500], ['1000 Meals Donated', '1,000 servings', c => sumQty(c.done) >= 1000], ['Community Food Champion', '50 completed donations and an average of 4.5 stars or more from at least 5 reviews', c => times(c.done) >= 50 && c.ratings.length >= 5 && mean(c.ratings, -1) >= 4.5],
    ['Verified Organisation', 'Organisation approved by an admin', c => c.org && c.verified], ['Consistent Donor', 'Organisation with completed donations in 6 of the last 8 weeks', c => c.org && weeks(c.done) >= 6], ['Community Partner', 'Verified organisation with 25 completed donations', c => c.org && c.verified && times(c.done) >= 25]]
};
// Paid deliveries are left out of a volunteer's score, badges and ranking, and low-price sales out of a donor's.
const contribution = (p, given, carried, ratings) => p.role === 'donor' ? { done: valid(given, 'done').filter(x => x.method !== 'buy'), cancels: [], ratings: ratings.filter(x => x.method !== 'buy'), org: isOrg(p.category), verified: p.verified }
  : { done: valid(carried, 'done').filter(x => x.method !== 'paid'), cancels: valid(carried, 'cancel').filter(x => x.method !== 'paid'), ratings: ratings.filter(x => x.method !== 'paid'), org: false, verified: p.verified };
const stars = n => `<span class="star">${n.toFixed(1)} of 5 stars</span>`;
const BY = { donor: 'A donor', volunteer: 'A delivery person', recipient: 'A recipient' };
function avatar(id, p) {
  const k = id + '/' + p.avatar; if (p.avatar && !(k in faces)) { faces[k] = ''; store.avatar(id).then(d => { faces[k] = d; if (d) drawPublic(); }, () => {}); }
  return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(faces[k]) ? `<img class="face" src="${faces[k]}" alt="">` : `<span class="face" aria-hidden="true">${esc([...p.name.trim()][0]?.toUpperCase() || '')}</span>`;
}
function watchPublic() {
  const key = view === 'profile' ? 'p-' + pid : ['leaders', 'admin'].includes(view) ? 'all' : '';
  if (key === pubKey) return; pubStop?.(); pubStop = null; pubKey = key; pub = {}; if (!key) return;
  const got = d => { if (pubKey === key) { Object.assign(pub, d); drawPublic(); if (view === 'admin') drawCheck(); } }, bad = e => toast(e.message);
  const stop = key === 'all' ? store.watchLeaders(got, bad) : store.watchProfile(pid, got, bad); if (pubKey === key) pubStop = stop; else stop();
}
$('print').onclick = () => print();
function drawPublic() { if (view === 'leaders') drawBoard(); if (view === 'profile') drawProfile(); }
function drawProfile() {
  $('record').hidden = !(pub.profile && me && pid === me.uid); $('recnote').textContent = `Contribution record printed from Baakki on ${new Date().toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}. Counted from handovers that a second person confirmed on the site. It is not an official certificate.`;
  const { profile: p, given, carried, ratings } = pub;
  if (p === null) return draw('prof', empty('This profile is private, or it does not exist.'));
  if (!p || !given || !carried || !ratings) return draw('prof', empty('Loading…'));
  const c = contribution(p, given, carried, ratings), donor = p.role === 'donor', done = (donor ? c.done : valid(carried, 'done')).sort((a, b) => b.at - a.at), paid = done.filter(x => x.method === 'paid').length;
  const parts = SCORE[p.role].map(([n, max, how, of]) => [n, max, of(c) * max]), total = Math.round(parts.reduce((n, x) => n + x[2], 0)), got = BADGES[p.role].filter(b => b[2](c)), all = ratings.sort((a, b) => b.at - a.at), org = donor ? (c.org ? 'org' : 'donor') : 'volunteer';
  const facts = donor ? [['Food listings offered', valid(given, 'offer').filter(x => x.method !== 'buy').length], ['Successfully completed donations', times(done)], ['Servings donated', sumQty(done)], ...(SELLERS.includes(p.category) ? [['Low-price sales, not in the score', valid(given, 'done').length - done.length]] : [])]
    : [['Delivery requests accepted', valid(carried, 'accept').length], ['Successful free deliveries', times(c.done)], ['Servings delivered free', sumQty(c.done)], ['Paid deliveries, not in the score', paid], ['Cancelled deliveries', valid(carried, 'cancel').length], ['Completion rate', done.length + valid(carried, 'cancel').length ? Math.round(done.length / (done.length + valid(carried, 'cancel').length) * 100) + '%' : 'No deliveries yet']];
  draw('prof', `<div class="phead">${avatar(pid, p)}<div><h2 role="heading" aria-level="1">${esc(p.name)}</h2><p>${p.verified ? '<span class="tag yes">Verified</span>' : '<span class="tag">Not verified</span>'} ${esc(CATS[p.role]?.[p.category] || '')}, ${esc(p.area)}</p><p>${all.length ? `${stars(mean(all, -1))} from ${all.length} ${all.length === 1 ? 'review' : 'reviews'}` : 'No reviews yet'}. Member since ${new Date(p.since).toLocaleDateString([], { month: 'long', year: 'numeric' })}.</p>${p.about ? `<p>${esc(p.about)}</p>` : ''}${pid === me?.uid && !p.visible ? '<p><strong>Only you and admins can see this page.</strong> Change this in <a href="#account">Account</a>.</p>' : ''}</div></div>
<div class="two"><div><h3>Contribution</h3><dl>${rows2(facts)}</dl><div class="badges">${got.map(b => `<span title="${esc(b[1])}">${b[0]}</span>`).join('')}</div></div>
<div><h3>Contribution score: ${total} of 100</h3>${parts.map(([n, max, v]) => `<div class="part"><span>${n}</span><span>${v.toFixed(v % 1 ? 1 : 0)} of ${max}</span><i style="--w:${v / max * 100}%"></i></div>`).join('')}<p><small><a href="#scores">How this is worked out</a></small></p></div></div>
<div class="two gap"><div><h3>${donor ? 'Recent donations' : 'Recent deliveries'}</h3><div class="list">${done.slice(0, 10).map(x => `<article class="item"><div class="top"><p>${esc(x.food)}, ${Number(x.qty)} servings</p><span>${new Date(x.at).toLocaleDateString([], { day: 'numeric', month: 'short' })}</span></div></article>`).join('') || empty('Completed handovers will show here.')}</div></div>
<div><h3>Reviews</h3>${all.length ? `<dl>${rows2(CRIT[org].map((n, i) => [n, mean(all, i).toFixed(1)]))}</dl>` : ''}<div class="list">${all.slice(0, 20).map(x => `<article class="item"><p>${stars(+x.stars.at(-1))} ${BY[x.byRole] || ''}, ${new Date(x.at).toLocaleDateString([], { day: 'numeric', month: 'short' })}${x.method === 'paid' ? ', paid delivery' : x.method === 'buy' ? ', low-price sale' : ''}</p>${x.text ? `<p>${esc(x.text)}</p>` : ''}${me && !me.needsProfile && !me.blocked && x.by !== me.uid ? `<details id="rr-${esc(x.id)}"><summary>Report this review</summary><div class="acts"><label>Why is it fake or abusive?<input class="keep" id="rw-${esc(x.id)}" data-was="" maxlength="500"></label><button class="alt" data-badreview="${esc(x.id)}">Send to admin</button></div></details>` : ''}</article>`).join('') || empty('Reviews from completed handovers will show here.')}</div></div></div>`);
}
const BOARDS = { volunteer: ['Top volunteers', p => p.role === 'volunteer'], donor: ['Top food donors', p => p.role === 'donor'], restaurant: ['Top restaurants', p => p.category === 'restaurant'], catering: ['Top catering companies', p => p.category === 'catering'], event: ['Top event organisers', p => ['event', 'hall'].includes(p.category)], ngo: ['Top NGOs', p => p.category === 'ngo'] };
function drawBoard() {
  const { profiles, activity } = pub; if (!profiles || !activity) return draw('board', empty('Loading…'));
  const areas = [...new Map(profiles.map(p => [p.area.trim().toLowerCase(), p.area.trim()])).entries()].sort(), days = +$('lp').value, from = days ? Date.now() - days * DAY : 0, was = $('la').value;
  draw('la', '<option value="">All locations</option>' + areas.map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')); $('la').value = areas.some(a => a[0] === was) ? was : '';
  const done = valid(activity, 'done').filter(x => x.at >= from && x.method !== 'buy'), list = profiles.filter(BOARDS[$('lb').value][1]).filter(p => !$('la').value || p.area.trim().toLowerCase() === $('la').value)
    .map(p => { const a = done.filter(x => p.role === 'donor' ? x.donorId === p.id : x.volunteerId === p.id && x.method !== 'paid'); return { p, n: times(a), q: sumQty(a) }; }).filter(x => x.n).sort((a, b) => b.q - a.q || b.n - a.n || a.p.name.localeCompare(b.p.name)).slice(0, 50);
  draw('board', list.map(({ p, n, q }) => `<div class="rank"><span class="num">${list.findIndex(x => x.q === q && x.n === n) + 1}</span><div><a href="#p-${esc(p.id)}">${esc(p.name)}</a> ${p.verified ? '<span class="tag yes">Verified</span>' : '<span class="tag">Not verified</span>'}<br><small>${esc(CATS[p.role]?.[p.category] || '')}, ${esc(p.area)}</small></div><div><strong>${q} servings</strong><br><small>${n} ${p.role === 'donor' ? (n === 1 ? 'donation' : 'donations') : n === 1 ? 'delivery' : 'deliveries'}</small></div></div>`).join('') + (activity.length >= 3000 ? '<p><small>Counted from the latest 3,000 records.</small></p>' : '') || empty('No completed handovers for this choice yet. People with a private profile are not listed.'));
}
function drawCheck() {
  const a = pub.activity; if (!a) return draw('acheck', empty('Loading…'));
  const done = a.filter(x => x.kind === 'done'), name = id => esc(people.find(u => u.uid === id)?.name || 'Unknown'), why = x => {
    const out = []; if (x.at - x.made < 10 * MIN) out.push('finished within 10 minutes'); if (x.qty >= 500) out.push(`${x.qty} servings`);
    const pair = x.volunteerId ? done.filter(y => y.donorId === x.donorId && y.volunteerId === x.volunteerId && Math.abs(y.at - x.at) < WEEK).length : 0; if (pair >= 5) out.push(`${pair} in a week between the same two people`); return out.join(', '); };
  draw('acheck', done.map(x => [x, why(x)]).filter(([x, w]) => w || x.void).slice(0, 50).map(([x, w]) => `<article class="item"><div class="top"><p>${esc(x.food)}, ${Number(x.qty)} servings. ${name(x.donorId)}${x.volunteerId ? ' and ' + name(x.volunteerId) : x.method === 'buy' ? ', low-price sale' : ', self pickup'}</p><span class="${x.void ? 'late' : ''}">${x.void ? 'Left out' : 'Counted'}</span></div><p><small>${w}</small></p><div class="acts"><button class="alt" data-void="${x.void ? '' : '1'}" data-id="${esc(x.id)}">${x.void ? 'Count it again' : 'Leave out'}</button></div></article>`).join('') || empty('Nothing looks unusual.'));
}
function flagged(id) {
  if (!(id in reviews)) { reviews[id] = null; store.rating(id).then(x => { reviews[id] = x; render(); }, () => {}); }
  const x = reviews[id]; return x ? `<p class="changed">Review: ${stars(+x.stars.at(-1))} ${esc(x.text)} <a href="#p-${esc(x.to)}">See the profile</a></p><div class="acts"><button class="alt" data-hide="${x.hidden ? '' : '1'}" data-id="${esc(id)}">${x.hidden ? 'Put the review back' : 'Remove the review'}</button></div>` : '<p>Loading the review…</p>';
}
$('lb').innerHTML = Object.entries(BOARDS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('');
$('method').innerHTML = ['volunteer', 'donor'].map(k => `<div><h3>${k === 'donor' ? 'Donors and organisations' : 'Volunteers'}</h3><dl>${SCORE[k].map(([n, max, how]) => `<div><dt><strong>${n}</strong><br><small>${how}</small></dt><dd>${max}</dd></div>`).join('')}<div><dt>Most points possible</dt><dd>${SCORE[k].reduce((n, x) => n + x[1], 0)}</dd></div></dl>${k === 'volunteer' ? '<p><small>Paid deliveries never add to the score, badges or ranking.</small></p>' : '<p><small>Food sold at a low price never adds to the score, badges or ranking.</small></p>'}<h3 class="gap">Badges</h3><dl>${BADGES[k].map(b => `<div><dt><strong>${b[0]}</strong><br><small>${b[1]}</small></dt></div>`).join('')}</dl></div>`).join('');
const rows2 = a => a.map(([l, n]) => `<div><dt>${l}</dt><dd>${n}</dd></div>`).join('');
const counted = () => (store.demo ? posts : [...archive.values()]).filter(p => p.status !== 'removed');
function deliveryStats() {
  const all = counted(), n = f => all.filter(f).length, done = m => n(p => p.method === m && p.status === 'delivered'), fees = a => a.reduce((t, p) => t + Number(p.charge), 0);
  const sold = all.filter(p => p.method === 'buy' && p.status === 'collected');
  return rows2([['Self pickups completed', n(p => p.method === 'self' && p.status === 'collected')], ['Free deliveries completed', done('free')], ['Paid deliveries completed', done('paid')], ['Successful deliveries in total', n(p => p.status === 'delivered')],
    ['Delivery requests waiting', n(p => state(p) === 'requested')], ['Transport fees recorded as paid', rs(fees(all.filter(p => p.method === 'paid' && p.pay === 'paid')))], ['Tips recorded as paid', rs(all.filter(p => p.pay === 'paid').reduce((t, p) => t + Number(p.tip || 0), 0))], ['Low-price sales completed', sold.length], ['Servings saved by low-price sales', sumQty(sold)]]);
}
function drawImpact() {
  const all = counted(), of = (...s) => all.filter(p => s.includes(state(p)) && !p.price), ended = s => all.filter(p => state(p) === s).length, sum = a => a.reduce((n, p) => n + Number(p.qty), 0), done = of('delivered');
  draw('stats', [[sum(done), 'servings delivered', 'Volunteer confirmed delivery'], [sum(of('collected', 'delivered')), 'servings collected', 'Handover confirmed, including self pickup'], [sum(of(...ACTIVE, 'collected', 'delivered')), 'servings donated', 'Not counting cancelled, expired or sold food']].map(([n, l, x]) => `<div><span class="num">${n}</span>${l}<small>${x}</small></div>`).join(''));
  const busy = new Set(all.filter(p => p.volunteerId && p.log.some(e => e.by === p.volunteerId && e.at > Date.now() - 30 * DAY)).map(p => p.volunteerId));
  draw('counts', [['Total food listings', all.length], ['Expired listings', ended('expired')], ['Cancelled listings', ended('cancelled')], ['Active volunteers, last 30 days', busy.size], ['Verified NGOs', Object.values(verified).filter(v => v.category === 'ngo').length]].map(([l, n]) => `<div><dt>${l}</dt><dd>${n}</dd></div>`).join(''));
  draw('dcounts', deliveryStats());
  const by = new Map(); for (const p of of('collected', 'delivered')) { const r = by.get(p.donorId) || { n: 0, name: p.donor }; r.n += Number(p.qty); by.set(p.donorId, r); }
  const rows = [...by.values()].sort((a, b) => b.n - a.n).slice(0, 10);
  draw('bars', rows.map(r => `<div class="row"><span>${esc(r.name)}</span><i style="width:${r.n / rows[0].n * 100}%"></i><span>${r.n}</span></div>`).join('') || empty('Food that was handed over will show here.'));
  const from = w => Date.now() - (w + 1) * WEEK, handed = p => p.log.findLast(e => ['handover', 'pickup', 'deliver'].includes(e.k))?.at || p.created, given = of('collected', 'delivered');
  const byWeek = [...Array(8).keys()].map(w => [w, given.filter(p => handed(p) > from(w) && handed(p) <= from(w - 1)).reduce((n, p) => n + Number(p.qty), 0)]), most = Math.max(1, ...byWeek.map(x => x[1]));
  draw('weekly', byWeek.reverse().map(([w, n]) => { const d = new Date(from(w) + DAY).toLocaleDateString([], { day: 'numeric', month: 'short' }); return `<div><b>${n}</b><i style="height:${n / most * 100}%"></i><span>${w ? d : 'This week'}</span></div>`; }).join(''));
  $('csvhint').textContent = me.admin ? 'All listings on this site, one line each.' : 'Your own listings, requests and deliveries, one line each. Useful if you must keep a record of the food you give or receive.';
  $('counted').textContent = older === 'busy' ? 'Counting older listings…' : older === 'failed' ? 'Older listings could not be loaded, so these totals are not complete. Reload the page to try again.' : 'Counted from the listings saved on this site.' + (store.demo ? ' In demo mode these include sample listings.' : '');
}
function drawAdmin() {
  draw('ajump', [['h-req', 'Verification', requests.filter(r => r.status === 'pending').length], ['h-rep', 'Problems', reports.filter(r => r.status === 'open').length], ['h-lim', 'Safety limits'], ['h-del', 'Deliveries'], ['h-chk', 'Contribution check'], ['h-pos', 'Posts'], ['h-peo', 'People']].map(([i, t, n]) => `<button class="alt" data-jump="${i}">${t}${n ? ` (${n})` : ''}</button>`).join(''));
  const ad = $('ad').value, ap = $('ap').value; draw('astats', deliveryStats());
  part1('adeliv', posts.filter(p => p.method && (!ad || p.method === ad || (ad === 'wait' && state(p) === 'requested') || (ad === 'due' && p.pay === 'pending' && state(p) !== 'expired'))), p => `<article class="item">${head(p, status(p))}${chosen(p)}<p>${esc(p.donor)}, ${esc(p.area)}${p.destArea ? ' to ' + esc(p.destArea) : ''}. ${p.volunteer ? 'Delivery: ' + esc(p.volunteer) + '.' : p.method === 'buy' ? 'Low-price sale, pickup.' : p.method === 'self' ? 'Self pickup.' : 'No delivery person yet.'}</p><details id="log-${esc(p.id)}"><summary>History</summary><ul>${p.log.map(e => `<li>${when(e.at)}: ${HISTORY[e.k] || esc(e.k)}${e.t && e.k !== 'release' ? ', ' + esc(e.t) : ''}</li>`).join('')}</ul></details>${MOVES.paycancel.ok(p, me) ? `<div class="acts">${btn('paycancel', p, 'Mark payment as cancelled', 1, 'Tap again to confirm')}</div>` : ''}</article>`, empty('No deliveries of this kind yet.'));
  drawCheck();
  draw('areports', reports.filter(x => x.status === 'open').map(x => `<article class="item"><div class="top"><h3>${esc(x.food)}</h3><span>${when(x.created)}</span></div><p>${esc(x.name)}: ${esc(x.text)}</p>${x.rating ? flagged(x.rating) : ''}<div class="acts"><label>Your answer<input class="keep" id="ans-${esc(x.id)}" data-was="" maxlength="300"></label><button data-answer="${esc(x.id)}">Close report</button></div></article>`).join('') || empty('No open reports.'));
  draw('arequests', requests.filter(r => r.status === 'pending').map(r => `<article class="item"><h3>${esc(r.name)}</h3><p>${esc(CAT[r.category] || '')}. Contact: ${esc(r.contact)}. Registration: ${esc(r.regNo)}.</p><p>${esc(r.about)}</p><div class="acts"><button data-decide="1" data-id="${esc(r.uid)}">Approve</button><label>Reason if rejected<input class="keep" id="why-${esc(r.uid)}" data-was="" maxlength="200"></label><button class="alt" data-decide="" data-id="${esc(r.uid)}">Reject</button></div></article>`).join('') || empty('No requests are waiting.'));
  part1('aposts', posts, p => `<article class="item">${head(p, status(p))}${pic(p)}<p>${who(p.donorId, p.donor)}, ${esc(p.area)}</p>${offers(p)}${facts(p)}${safety(p)}${p.status === 'removed' ? '' : `<div class="acts">${btn('remove', p, 'Remove post', 1, 'Tap again to remove')}</div>`}</article>`, empty('No posts yet.'));
  part1('ausers', people.filter(u => !ap || u.role === ap), u => `<article class="item"><div class="top"><h3>${esc(u.name)}</h3><span class="${u.blocked ? 'late' : ''}">${u.blocked ? 'Suspended' : ROLE[u.role] || ''}</span></div><p>${badge(u.uid, u.name)} ${esc(CAT[u.category] || '')}</p><p>${esc([u.place, u.area, u.phone].filter(Boolean).join(', '))}</p>${u.uid === me.uid ? '<p>This is you.</p>' : `<div class="acts"><button class="alt" data-block="${u.blocked ? '' : '1'}" data-id="${esc(u.uid)}"${u.blocked ? '' : ' data-sure="Tap again to suspend"'}>${u.blocked ? 'Lift suspension' : 'Suspend'}</button></div>`}</article>`, empty('No people yet.'));
}
function drawVerify() {
  const ok = verified[me.uid]?.name === me.name, wait = request?.status === 'pending' && request.name === me.name;
  $('verbox').hidden = !canVerify(me.category); $('verify').hidden = ok || wait || me.blocked;
  $('vstate').textContent = ok ? 'Your account is verified. Changing the name removes the badge until an admin checks it again.' : wait ? 'Your request is waiting for an admin. Until then your account shows as not verified.'
    : request?.status === 'rejected' ? `Your last request was not approved.${request.reason ? ' Reason: ' + request.reason : ''} You can correct the details and ask again.` : 'Your account shows as not verified. Send your details, and an admin will check them.';
}
function drawLimits() {
  const set = Object.keys(STORE).filter(k => limits?.[k] > 0);
  $('hlimit').textContent = set.length ? `Longest time from cooking to pickup on this site: ${set.map(k => STORE[k].toLowerCase() + ' ' + hours(limits[k])).join(', ')}. Advice from: ${limits.source}.` : 'No official time limit is set on this site yet. Safe times depend on the food and how it is stored, so follow the advice of a food safety authority.';
  const s = $('storage').value;
  $('limit').textContent = !s ? 'Choose how the food is stored.' : limits?.[s] > 0 ? `${STORE[s]}: must be collected within ${hours(limits[s])} of cooking. Advice from: ${limits.source}.` : `No time limit is set for ${STORE[s].toLowerCase()} food. This does not mean it stays safe. Follow food safety advice and choose the shortest time you can.`;
}
async function getContact(id, which, k) { contacts[k] = null; let c; try { c = await store.contact(id, which); } catch {} contacts[k] = c || undefined; render(); }
const HISTORY = { post: 'Posted', edit: 'Edited', cancel: 'Cancelled by the donor', request: 'Delivery requested', reserve: 'Reserved for pickup', unrequest: 'Request cancelled', claim: 'Accepted', eta: 'Arrival time updated', onway: 'On the way', pickup: 'Picked up', release: 'Delivery person cancelled', handover: 'Handed over by the donor', deliver: 'Delivered', received: 'Recipient confirmed', paid: 'Payment received', paycancel: 'Payment cancelled by an admin', remove: 'Removed by an admin' };
async function getPhoto(id, k) { photos[k] = ''; try { photos[k] = await store.photo(id); } catch {} if (photos[k]) render(); }
async function loadOlder() {
  if (store.demo || older || !posts || posts.length < LIVE) return;
  older = 'busy'; drawImpact();
  try { for (const p of await store.older(posts.at(-1).created)) if (!archive.has(p.id)) archive.set(p.id, whole(p)); older = 'done'; } catch { older = 'failed'; }
  render();
}

/* photo: shrunk in the browser, which also drops hidden details such as the phone's location */
async function shrink(file, side = 800, max = 120000) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url; await img.decode();
    let out;
    do {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL('image/jpeg', .72); side *= .8;
    } while (out.length > max && side > 60); // firestore.rules allows up to 150000
    return out;
  } finally { URL.revokeObjectURL(url); }
}
function setPhoto(d) { photo = d; $('preview').hidden = !d; if (d) $('preview').firstElementChild.src = d; else { $('preview').firstElementChild.removeAttribute('src'); $('photo').value = ''; } }

/* sign-in state */
const keyOf = u => u && [u.uid, !!u.needsProfile, !!u.blocked].join();
function onUser(u) {
  const change = keyOf(u) !== keyOf(me); me = u && { seen: 0, skipped: [], area: '', place: '', ...u };
  if (change) {
    stops.forEach(f => f?.()); stops = []; posts = null; people = []; contacts = {}; photos = {}; filled = ''; verified = {}; request = null; requests = []; reports = []; needs = []; choosing = null; rated = []; profile = null; pubShown = ''; reviews = {}; pubStop?.(); pubStop = null; pubKey = ''; archive = new Map(); older = ''; told = null; view = '';
    if (editing) stopEdit();
    if (u && !u.needsProfile && !u.blocked) {
      const bad = e => toast(e.message);
      stops.push(store.watchPosts(d => {
        posts = d.map(whole); for (const p of posts) archive.set(p.id, p);
        if (view === 'alerts' && !told) readAlerts(); if (view === 'impact') loadOlder(); render();
      }, bad), store.watchMeta(m => { if ('verified' in m) verified = m.verified; if ('request' in m) request = m.request; if ('requests' in m) requests = m.requests; if ('reports' in m) reports = m.reports; if ('rated' in m) rated = m.rated; if ('needs' in m) needs = m.needs; if ('profile' in m) { profile = m.profile; fillPublic(); } render(); }, bad, u.admin, u.role));
      if (u.admin) stops.push(store.watchUsers(d => { people = d; render(); }, bad));
    }
  }
  if (!u) $('note').hidden = true;
  const half = !!u?.needsProfile;
  $('creds').hidden = store.demo || half; $('suhead').textContent = half ? 'Finish your profile' : 'Create an account'; $('subtn').textContent = half ? 'Save profile' : 'Create account';
  if (u && !half) { // refill the account form only when the saved profile changed, never over typing
    const now = JSON.stringify([u.uid, u.name, u.area, u.place, u.phone, u.lat, u.lng]);
    if (now !== filled) { filled = now; $('aname').value = u.name; $('aarea').value = u.area; $('aplace').value = u.place; $('aphone').value = u.phone; $('ageo').value = u.lat == null ? '' : u.lat + ', ' + u.lng; }
    $('pubbox').hidden = u.role === 'recipient'; $('amine').href = '#p-' + u.uid; $('aplacebox').hidden = u.role === 'volunteer'; $('aplacebox').firstElementChild.textContent = PLACE[u.role] || ''; if (!$('prep').placeholder || u.category) $('prep').placeholder = u.category === 'individual' ? 'Home kitchen' : 'Our kitchen, or the event place';
    document.querySelectorAll('#account .priv').forEach(e => e.textContent = PRIVATE);
  }
  route(); render();
}
let pubShown = '';
function fillPublic() { // like the account form: refill only when the saved profile changed
  const now = JSON.stringify([profile?.about, profile?.visible, profile?.avatar]); if (now === pubShown) return; pubShown = now;
  $('aabout').value = profile?.about || ''; $('avis').checked = !!profile?.visible; face = undefined; setFace(''); if (profile?.avatar) store.avatar(me.uid).then(d => { if (face === undefined) setFace(d); }, () => {});
}
function setFace(d) { const i = $('apreview').firstElementChild; $('apreview').hidden = !d; if (d) i.src = d; else { i.removeAttribute('src'); $('aphoto').value = ''; } }
$('aphoto').onchange = async () => { const f = $('aphoto').files[0]; if (!f) return; try { face = await shrink(f, 256, 45000); setFace(face); } catch { toast('This photo could not be opened. Choose a JPG or PNG.'); } };
$('anophoto').onclick = () => { face = ''; setFace(''); };
const PRIVATE = '(shown only to the people involved)', PLACE = { donor: 'Collection address', recipient: 'Delivery address' };

/* forms */
function form(id, run) {
  const f = $(id), err = f.querySelector('.err');
  f.onsubmit = async e => {
    e.preventDefault(); const b = f.querySelector('button:not([type])'); if (b.disabled) return;
    err.textContent = ''; b.disabled = true;
    try { await run((i, m) => { $(i).focus(); throw Error(m); }); } catch (x) { err.textContent = x.message; } finally { b.disabled = false; }
  };
}
const role = () => document.querySelector('[name=role]:checked').value;
const options = o => Object.entries(o).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
let listed = '';
function roleText() {
  const r = role(); if (listed !== r) { listed = r; $('scat').innerHTML = options(CATS[r]); }
  $('suname').textContent = isOrg($('scat').value) ? 'Organisation name' : 'Your name'; $('suvis').hidden = r === 'recipient'; $('suplace').hidden = r === 'volunteer'; $('suplace').firstElementChild.textContent = PLACE[r] || '';
  document.querySelectorAll('#signup .priv').forEach(e => e.textContent = PRIVATE);
}
// Organisations start with a public profile, private people start without one. Everyone can change it.
const pickRole = () => { roleText(); $('svis').checked = isOrg($('scat').value); };
document.querySelectorAll('[name=role]').forEach(r => r.onchange = pickRole);
document.querySelectorAll('[data-role]').forEach(a => a.addEventListener('click', () => { document.querySelector(`[name=role][value=${a.dataset.role}]`).checked = true; pickRole(); })); $('scat').onchange = pickRole;
// Private people get a rounded map point (about 1 km), so listings do not show their home.
function spot(bad, i, category) { const g = geo(val(i)); if (!g) bad(i, 'Enter the map location like 10.5276, 76.2144, or leave it empty.'); const f = ['individual', 'family'].includes(category) ? 100 : 1e5; return g.lat == null ? g : { lat: Math.round(g.lat * f) / f, lng: Math.round(g.lng * f) / f }; }

form('login', async bad => {
  if (!val('lemail')) bad('lemail', 'Enter your email.');
  if (!$('lpass').value) bad('lpass', 'Enter your password.');
  await store.signin(val('lemail'), $('lpass').value); $('lpass').value = '';
});
$('forgot').onclick = async () => {
  const err = $('login').querySelector('.err'); err.textContent = '';
  if (!val('lemail')) { err.textContent = 'Enter your email first.'; return $('lemail').focus(); }
  try { await store.reset(val('lemail')); toast('If this email has an account, a reset link is on its way.'); } catch (x) { err.textContent = x.message; }
};
form('signup', async bad => {
  const place = role() !== 'volunteer', half = me?.needsProfile, category = $('scat').value;
  if (!val('sname')) bad('sname', isOrg(category) ? 'Enter the organisation name.' : 'Enter your name.');
  if (!val('sarea')) bad('sarea', 'Enter your area or town.');
  if (place && !val('splace')) bad('splace', 'Enter the address.');
  if (!phoneOk(val('sphone'))) bad('sphone', 'Enter a phone number with at least 10 digits.');
  const at = spot(bad, 'sgeo', category);
  if (!store.demo && !half) {
    if (!val('semail')) bad('semail', 'Enter your email.');
    if ($('spass').value.length < 6) bad('spass', 'Use a password with at least 6 characters.');
  }
  await store.signup({ name: val('sname'), role: role(), category, area: val('sarea'), place: place ? val('splace') : '', phone: val('sphone'), ...at, visible: $('svis').checked, email: val('semail'), password: $('spass').value });
  $('signup').reset(); listed = ''; roleText(); toast('Your account is ready.');
});
form('account', async bad => {
  if (!val('aname')) bad('aname', 'Enter a name.');
  if (!val('aarea')) bad('aarea', 'Enter your area or town.');
  if (me.role !== 'volunteer' && !val('aplace')) bad('aplace', 'Enter the address.');
  if (!phoneOk(val('aphone')) && val('aphone') !== me.phone) bad('aphone', 'Enter a phone number with at least 10 digits.');
  await store.saveProfile({ name: val('aname'), area: val('aarea'), place: me.role === 'volunteer' ? '' : val('aplace'), phone: val('aphone'), ...spot(bad, 'ageo', me.category), about: val('aabout'), visible: $('avis').checked, avatar: face }); toast('Changes saved.');
});
form('verify', async bad => {
  if (!val('vcontact')) bad('vcontact', 'Enter the contact person.');
  if (!val('vreg')) bad('vreg', 'Enter the registration or licence number.');
  if (!val('vabout')) bad('vabout', 'Write what the organisation does.');
  await store.request({ name: me.name, category: me.category, contact: val('vcontact'), regNo: val('vreg'), about: val('vabout'), status: 'pending', reason: '', created: Date.now(), decided: 0 });
  $('verify').reset(); toast('Request sent. An admin will check it.');
});
form('limits', async bad => {
  const s = { source: val('lsource'), updated: Date.now() };
  for (const k of Object.keys(STORE)) { const h = Number($('l' + k).value || 0); if (!(h >= 0 && h <= 168) || !$('l' + k).validity.valid) bad('l' + k, 'Enter hours from 0 to 168, in steps of 0.25.'); s[k] = Math.round(h * 60); }
  if (s.room + s.cold + s.hot && !s.source) bad('lsource', 'Enter who gave this advice. It is shown to donors.');
  await store.saveSettings(s); toast('Food safety limits saved.');
});
form('need', async bad => {
  const qty = Number(val('nqty')), n = Date.now(); if (!Number.isInteger(qty) || qty < 1 || qty > 1000) bad('nqty', 'Enter servings as a whole number from 1 to 1000.');
  await store.need({ area: me.area, lat: about(me.lat), lng: about(me.lng), qty, type: $('ntype').value, created: n, until: n + val('nwithin') * 60 * MIN }); $('need').reset(); toast('Donors near you can see this now.');
});
let reading = null;
form('give', async bad => {
  await reading;
  const old = editing && posts?.find(p => p.id === editing); if (editing && !old) throw Error('This listing is no longer available.');
  if (!val('food')) bad('food', 'Enter what food is available.');
  const qty = Number(val('qty')); if (!Number.isInteger(qty) || qty < 1 || qty > 5000) bad('qty', 'Enter servings as a whole number from 1 to 5000.');
  if (!val('cday')) bad('cday', 'Enter the date the food was cooked.');
  if (!val('cooked')) bad('cooked', 'Enter the time the food was cooked.');
  const n = Date.now(), storage = $('storage').value; let cooked = cookedAt(val('cday'), val('cooked'));
  if (old && Math.floor(old.cooked / MIN) * MIN === cooked) cooked = old.cooked;
  if (cooked > n + MIN) bad('cooked', 'The cooked time is in the future. Check the date and time.');
  if (n - cooked > 7 * DAY) bad('cday', 'The cooked date is more than a week ago. Check the date.');
  if (!storage) bad('storage', 'Choose how the food is stored.');
  const by = val('within') === 'keep' ? old.by : n + val('within') * MIN, max = limits?.[storage] * MIN || 0;
  if (max && !(old && old.cooked === cooked && old.by === by && old.storage === storage)) {
    if (n - cooked >= max) bad('cooked', `This food is past the ${hours(max / MIN)} limit set for ${STORE[storage].toLowerCase()}. It cannot be posted.`);
    if (by - cooked > max) bad('within', `${STORE[storage]} food must be collected within ${hours(max / MIN)} of cooking, before ${when(cooked + max)}. Choose a shorter collection time.`);
  }
  if (!val('allergens')) bad('allergens', 'Enter the allergens, or write "None known".');
  if (!val('prep')) bad('prep', 'Enter where the food was prepared.');
  const terms = old && old.status !== 'open' ? null : readTerms(bad, old ? qty : qty / (+$('packs').value || 1)); if (!terms && old.price > MAX_PRICE * qty) bad('qty', tooFew(old));
  for (const s of ['s1', 's2', 's3', 's4', ...(selling() ? ['s5'] : [])]) if (!$(s).checked) bad(s, 'Complete the safety declaration. Do not post food that fails any check.');
  const set = { food: val('food'), qty, type: $('type').value, cooked, by, storage, allergens: val('allergens'), prep: val('prep'), ...terms };
  if (old) {
    const arg = { set: { ...set, photo: photoNew ? !!photo : old.photo } }; if (photoNew && (photo || old.photo)) arg.photo = photo;
    if (!changes(old, arg)) throw Error('Nothing has changed yet.');
    await store.move(old.id, 'edit', arg); stopEdit();
    toast(old.status !== 'open' ? 'Changes saved. The people involved have been alerted.' : 'Changes saved.'); return;
  }
  const many = +$('packs').value || 1; if (many > 1) set.qty = qty / many;
  let made = 0;
  try { for (; made < many; made++) await store.create({ category: me.category, area: me.area, lat: about(me.lat), lng: about(me.lng), ...set, ...NOTASKED, hygienic: true, declared: true, photo: !!photo, created: n,
    status: 'open', ...NOBODY, rev: 0, confirmed: false, log: [{ k: 'post', by: me.uid, at: n, t: '' }] }, { phone: me.phone, place: me.place }, photo); } catch (e) { if (!made) throw e; clearGive(); throw Error(`Only ${made} of ${many} packs were posted. The rest failed, so post them again. ${e.message}`); }
  // The same food as several listings, so that several people can each take one
  clearGive(); toast(many > 1 ? `${many} packs posted. Each one can be taken by a different person.` : set.price ? 'Food posted. People can see it and its price now.' : 'Food posted. Volunteers can see it now.');
});
const tooFew = p => `The price is ${rs(p.price)}, so there must be at least ${Math.ceil(p.price / MAX_PRICE)} servings. The highest price is ${rs(MAX_PRICE)} for each serving.`;
function readTerms(bad, qty) {
  if (selling()) {
    const price = Number(val('price')); if (!Number.isInteger(price) || price < 1) bad('price', 'Enter the price in whole rupees. To give the food away, choose "Give it free".');
    if (price > MAX_PRICE * qty) bad('price', `The highest price for ${qty} ${qty === 1 ? 'serving' : 'servings'} is ${rs(MAX_PRICE * qty)}, which is ${rs(MAX_PRICE)} each.`);
    return { methods: ['buy'], fee: 0, payer: '', maxKm: 0, dnote: '', price };
  }
  const methods = ['free', 'paid', 'self'].filter(m => $('m' + m).checked), paid = methods.includes('paid');
  if (!methods.length) bad('mfree', 'Choose at least one collection method.');
  if (!paid) return { methods, fee: 0, payer: '', maxKm: 0, dnote: '', price: 0 };
  const fee = Number(val('fee')), maxKm = Number(val('maxkm') || 0);
  if (!Number.isInteger(fee) || fee < 1 || fee > MAX_FEE) bad('fee', `Enter the delivery fee in whole rupees, from 1 to ${MAX_FEE}. For no charge, choose free delivery.`);
  if (!$('payer').value) bad('payer', 'Choose who pays the delivery fee.');
  if (!Number.isInteger(maxKm) || maxKm < 0 || maxKm > 100 || !$('maxkm').validity.valid) bad('maxkm', 'Enter the maximum distance as a whole number from 1 to 100, or leave it empty.');
  if (maxKm && me.lat == null) bad('maxkm', 'Add your map location in Account first, so distances can be checked.');
  return { methods, fee, payer: $('payer').value, maxKm, dnote: val('dnote'), price: 0 };
}
// Offer only the splits that share the servings equally
function drawPacks() {
  const n = +$('qty').value, was = $('packs').value, fits = Number.isInteger(n) ? [2, 3, 4, 5, 6, 8, 10, 12, 15, 20].filter(k => n > 1 && n <= 5000 && n % k === 0) : [];
  $('packs').innerHTML = '<option value="1">One listing, for one person</option>' + fits.map(k => `<option value="${k}">${k} packs of ${n / k} ${n / k === 1 ? 'serving' : 'servings'}</option>`).join(''); $('packs').value = fits.includes(+was) ? was : '1';
  $('packbox').hidden = !!editing; $('packhint').textContent = $('packs').value > 1 ? 'Each pack is posted as its own listing, so different people can take them.' : '';
}
const selling = () => $('psell').checked && SELLERS.includes(me?.category);
function showPaid() {
  drawPacks(); const packs = +$('packs').value, s = selling(), n = $('qty').value / packs, x = +$('price').value; $('pricing').hidden = !SELLERS.includes(me?.category);
  $('paidbox').hidden = !$('mpaid').checked; $('collection').hidden = s; $('pricebox').hidden = $('s5box').hidden = !s;
  $('plabel').textContent = packs > 1 ? 'Price for each pack (₹)' : 'Price for all the servings together (₹)';
  $('perone').textContent = n > 0 && x > 0 ? `That is ${each({ price: x, qty: n })} for each serving. The highest is ${rs(MAX_PRICE)}.` : `The highest is ${rs(MAX_PRICE)} for each serving.`;
}
for (const i of ['mpaid', 'pgive', 'psell', 'qty', 'price', 'packs']) $(i).addEventListener('input', showPaid);
function lockTerms(on, edit = on) { $('fixed').hidden = !on; $('price').disabled = on; $('collection').querySelectorAll('input,select').forEach(e => e.disabled = on); for (const i of ['pgive', 'psell']) $(i).disabled = edit; } // free food cannot become a sale later
const setTerms = p => { $(p.price ? 'psell' : 'pgive').checked = true; $('price').value = p.price || ''; };
function clearGive() { $('give').reset(); lockTerms(false); showPaid(); setPhoto(''); photoNew = false; dayTouched = false; $('cday').value = ymd(new Date()); drawLimits(); }
async function startEdit(id) {
  const p = posts.find(x => x.id === id); if (!p || !MOVES.edit.ok(p, me)) return toast('This listing can no longer be edited.');
  stopEdit(); editing = id; $('ghead').textContent = 'Edit listing'; $('gbtn').textContent = 'Save changes'; $('stopedit').hidden = false;
  $('within').insertAdjacentHTML('afterbegin', `<option value="keep">Keep ${when(p.by)}</option>`); $('within').value = 'keep';
  for (const k of ['food', 'qty', 'type', 'storage', 'allergens', 'prep']) $(k).value = p[k];
  for (const m of ['free', 'paid', 'self']) $('m' + m).checked = p.methods.includes(m);
  $('fee').value = p.fee || ''; $('payer').value = p.payer; $('maxkm').value = p.maxKm || ''; $('dnote').value = p.dnote; setTerms(p); showPaid(); lockTerms(p.status !== 'open', true);
  const d = new Date(p.cooked); $('cday').value = ymd(d); $('cooked').value = hhmm(d); dayTouched = true; drawLimits();
  $('v-give').scrollIntoView(); $('food').focus({ preventScroll: true });
  if (p.photo) { const x = photos[id + '/' + p.rev] || await store.photo(id).catch(() => ''); if (editing === id && !photoNew) setPhoto(x); }
}
// Start a new listing from an old one. The cooked time and the safety declaration are always filled in fresh.
function postAgain(id) {
  const p = posts.find(x => x.id === id); if (!p) return; stopEdit();
  for (const k of ['food', 'qty', 'type', 'storage', 'allergens', 'prep']) $(k).value = p[k] === 'Not recorded' ? '' : p[k];
  for (const m of ['free', 'paid', 'self']) $('m' + m).checked = p.methods.includes(m);
  $('fee').value = p.fee || ''; $('payer').value = p.payer; $('maxkm').value = p.maxKm || ''; $('dnote').value = p.dnote; setTerms(p); showPaid(); $('cooked').value = ''; drawLimits();
  $('v-give').scrollIntoView(); $('cooked').focus({ preventScroll: true }); toast('Details copied. Enter when this food was cooked, check everything, then post.');
}
function stopEdit() { editing = null; $('ghead').textContent = 'Post extra food'; $('gbtn').textContent = 'Post food'; $('stopedit').hidden = true; $('within').querySelector('[value=keep]')?.remove(); $('give').querySelector('.err').textContent = ''; clearGive(); }
$('stopedit').onclick = stopEdit;
$('photo').onchange = () => {
  const f = $('photo').files[0], err = $('give').querySelector('.err'); err.textContent = ''; if (!f) return;
  const job = reading = shrink(f).then(d => { if (job === reading) { setPhoto(d); photoNew = true; } }, () => { if (job === reading) { setPhoto(''); photoNew = true; err.textContent = 'This photo could not be opened. Choose a JPG or PNG, or post without a photo.'; } });
};
$('nophoto').onclick = () => { setPhoto(''); photoNew = true; $('photo').focus(); };
$('now').onclick = () => { const d = new Date(); $('cooked').value = hhmm(d); $('cday').value = ymd(d); dayTouched = true; };
$('cday').addEventListener('input', () => dayTouched = true);
$('storage').addEventListener('change', drawLimits);
$('signout').onclick = async () => { try { await store.signout(); location.hash = 'home'; } catch (x) { toast(x.message); } };
$('reset').onclick = () => { store.resetDemo(); toast('Sample data is back to the start.'); };
for (const i of ['lb', 'lp', 'la']) $(i).addEventListener('input', drawPublic);
for (const i of ['q', 'ft', 'fc', 'fd', 'fo', 'fw', 'fm', 'ad', 'ap']) $(i).addEventListener('input', render);

/* buttons in lists */
async function press(b, d) {
  const id = d.id;
  if ('geo' in d) return locate(d.geo);
  if (d.edit) return startEdit(d.edit);
  if (d.again) return postAgain(d.again);
  if (d.more) { shownParts[d.more] = (shownParts[d.more] || 1) + 1; return render(); }
  if ('unneed' in d) { await store.unneed(); return toast('Removed. Donors no longer see it.'); }
  if (d.fill) {
    const x = needs.find(y => y.id === d.fill); if (!x) return; if (editing) stopEdit(); if (!val('qty')) $('qty').value = x.qty; if (x.type === 'veg') $('type').value = 'veg';
    showPaid(); $('v-give').scrollIntoView(); $('food').focus({ preventScroll: true }); return toast('Fill in the details of your food. Everyone who needs food can ask for it.');
  }
  if (d.show) return showCard(d.show);
  if (d.jump) { const h = $(d.jump); h.scrollIntoView(); h.focus({ preventScroll: true }); return; }
  if ('csv' in d) return saveRecords();
  if ('leave' in d) return leave();
  if (d.demo) { await store.demoSignin(d.demo); if (d.demo === 'a1') location.hash = 'admin'; return; }
  if (d.qty) {
    const e = $('qty-' + d.qty), qty = Number(e.value), p = posts.find(x => x.id === d.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 5000) throw Error('Enter servings as a whole number from 1 to 5000. To stop giving, cancel the listing.');
    if (qty === p.qty) throw Error('Change the number of servings first.'); if (p.price > MAX_PRICE * qty) throw Error(tooFew(p));
    e.dataset.was = e.value; await store.move(d.qty, 'edit', { set: { qty } }); return toast(p.status !== 'open' ? 'Servings updated. The people involved have been alerted.' : 'Servings updated.');
  }
  if (d.eta) {
    const e = $('eta-' + d.eta), eta = Date.now() + e.value * MIN, p = posts.find(x => x.id === d.eta);
    if (!e.value) throw Error('Choose how soon you will arrive.');
    if (eta > p.by) throw Error(`The collection time ends at ${when(p.by)}. Choose an earlier arrival, or call the donor.`);
    e.value = ''; await store.move(d.eta, 'eta', { eta }); return toast(MOVES.eta.say);
  }
  if ('choose' in d) { choosing = d.choose ? { id, method: d.choose } : null; render(); return; }
  if (d.ask) {
    const p = posts.find(x => x.id === id), m = d.ask;
    if (m === 'paid') {
      if (p.fee !== +d.fee || p.payer !== d.payer) throw Error('The donor changed the fee. Please check it again.');
      const far = km(p, { lat: about(me.lat), lng: about(me.lng) });
      if (p.maxKm && p.lat != null && far == null) throw Error(`This donor delivers up to ${p.maxKm} km. Add your map location in Account so the distance can be checked.`);
      if (p.maxKm && far > p.maxKm + 1.4) throw Error(`This donor delivers up to ${p.maxKm} km, and you are about ${Math.round(far)} km away.`);
    }
    if (m === 'buy' && p.price !== +d.price) throw Error('The seller changed the price. Please check it again.');
    const action = byHand(m) ? 'reserve' : 'request'; await store.move(id, action, { method: m, fee: p.fee, payer: p.payer, price: p.price, tip: m === 'paid' ? Number($('tip-' + id).value) : 0, dest: { uid: me.uid, name: me.name, phone: me.phone, place: byHand(m) ? '' : me.place } });
    choosing = null; render(); toast(MOVES[action].say); $('v-collect').scrollIntoView(); return;
  }
  if (d.rate) {
    const k = d.rate + '-' + d.to, p = posts.find(x => x.id === d.rate), marks = CRIT[d.as].map((_, i) => Number($(`st-${k}-${i}`).value));
    if (marks.some(n => !n)) throw Error('Choose stars for every line.');
    await store.rate([d.rate, me.uid, d.to].join('_'), { post: d.rate, by: me.uid, byRole: me.role, to: d.to, as: d.as, stars: marks, text: val('say-' + k), method: p.method, at: Date.now(), hidden: false }); return toast('Review sent. Thank you.');
  }
  if (d.badreview) {
    const text = val('rw-' + d.badreview), x = pub.ratings.find(y => y.id === d.badreview); if (!text) { $('rw-' + d.badreview).focus(); throw Error('Write why this review is fake or abusive.'); }
    await store.report({ post: x.post, food: 'a review', by: me.uid, name: me.name, text, status: 'open', note: '', created: Date.now(), closed: 0, rating: x.id });
    $('rw-' + d.badreview).value = ''; $('rr-' + d.badreview).open = false; return toast('Sent. An admin will look at it.');
  }
  if ('hide' in d) { await store.hideRating(id, !!d.hide); delete reviews[id]; render(); return toast(d.hide ? 'Review removed.' : 'Review is back.'); }
  if ('void' in d) { await store.setVoid(id, !!d.void); return toast(d.void ? 'Left out of all scores and rankings.' : 'Counted again.'); }
  if (d.skip) { await store.skip([...me.skipped, d.skip].slice(-200)); return toast('Rejected. You will not see this request again.'); }
  if (d.report) {
    const text = val('why-' + d.report), p = posts.find(x => x.id === d.report); if (!text) { $('why-' + d.report).focus(); throw Error('Write what went wrong.'); }
    await store.report({ post: p.id, food: p.food, by: me.uid, name: me.name, text, status: 'open', note: '', created: Date.now(), closed: 0, rating: '' });
    $('why-' + d.report).value = ''; $('rep-' + d.report).open = false; return toast('Sent. An admin will look at it.');
  }
  if (d.answer) { const note = val('ans-' + d.answer); if (!note) { $('ans-' + d.answer).focus(); throw Error('Write an answer for the person who reported this.'); } await store.closeReport(d.answer, note); return toast('Report closed.'); }
  if (d.do) { await store.move(id, d.do); toast(MOVES[d.do].say); if (d.do === 'claim') $('v-collect').scrollIntoView(); if (d.do === 'cancel' && editing === id) stopEdit(); return; }
  if ('decide' in d) {
    const r = requests.find(x => x.uid === id), why = val('why-' + id); if (!d.decide && !why) { $('why-' + id).focus(); throw Error('Write a reason, so they know what to correct.'); }
    await store.decide(r, !!d.decide, d.decide ? '' : why); return toast(d.decide ? 'Approved. The badge now shows.' : 'Request rejected.');
  }
  if ('block' in d) {
    const steps = d.block ? posts.flatMap(p => p.donorId === id && ACTIVE.includes(p.status) ? [[p.id, 'remove']] : p.recipientId === id && ACTIVE.includes(p.status) ? [[p.id, 'unrequest']] : p.volunteerId === id && TAKEN.includes(p.status) ? [[p.id, 'release']] : []) : [];
    await store.block(id, !!d.block, steps); toast(d.block ? 'Account suspended. Its open listings and pickups are closed.' : 'Suspension lifted.');
  }
}
// From an alert to the food it is about
function showCard(to) {
  if (to[0] === '#') { location.hash = to; if (to === '#give') setTimeout(() => $('needed').scrollIntoView({ block: 'center' }), 120); return; }
  location.hash = main();
  setTimeout(() => {
    const b = [...$('v-' + main()).querySelectorAll('button')].find(b => [b.dataset.id, b.dataset.edit, b.dataset.again, b.dataset.report].includes(to)), card = b?.closest('article');
    if (!card) return toast('This food is no longer in your lists.');
    card.scrollIntoView({ block: 'center' }); card.classList.add('found'); card.tabIndex = -1; card.focus({ preventScroll: true }); setTimeout(() => card.classList.remove('found'), 2500);
  }, 120);
}
/* records: a file the person can open in a spreadsheet */
function saveRecords() {
  const mine = counted().filter(p => me.admin || donorOf(p, me) || holder(p, me) || asker(p, me)).sort((a, b) => b.created - a.created); if (!mine.length) throw Error('There are no records yet.');
  const stamp = t => ymd(new Date(t)) + ' ' + hhmm(new Date(t)), cell = v => { const s = String(v ?? ''); return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'; };
  const cols = [['Posted', p => stamp(p.created)], ['Food', p => p.food], ['Type', p => p.type === 'non' ? 'Non-veg' : 'Veg'], ['Servings', p => p.qty], ['Cooked', p => stamp(p.cooked)], ['Collect before', p => stamp(p.by)], ['Storage', p => STORE[p.storage] || ''], ['Allergens', p => p.allergens], ['Prepared at', p => p.prep],
    ['Donor', p => p.donor], ['Donor area', p => p.area], ['Going to', p => p.destArea], ['Method', p => ({ free: 'Free delivery', paid: 'Paid delivery', self: 'Self pickup', buy: 'Low-price sale' })[p.method] || ''], ['Delivery person', p => p.volunteer], ['Status', p => LABEL[state(p)]], ['Food price (Rs)', p => p.price || 0], ['Transport fee (Rs)', p => p.charge || 0], ['Tip (Rs)', p => p.tip || 0], ['Payment', p => PAY[p.pay] || '']];
  const text = '\ufeff' + [cols.map(c => cell(c[0])), ...mine.map(p => cols.map(c => cell(c[1](p))))].map(r => r.join(',')).join('\r\n'), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = `baakki-records-${ymd(new Date())}.csv`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast(`${mine.length} ${mine.length === 1 ? 'record' : 'records'} saved to your downloads.`);
}
/* leaving: the account, phone, address and public profile go. Finished food records stay, so the totals stay true. */
async function leave() {
  if (me.admin) throw Error('An admin account cannot be deleted here. Remove it in the Firebase console.');
  if (!posts) throw Error('Still loading. Try again in a moment.');
  if (posts.some(p => (donorOf(p, me) && ACTIVE.includes(state(p))) || (asker(p, me) && (['requested', 'reserved', ...TAKEN].includes(state(p)) || (p.status === 'collected' && !byHand(p.method)))) || (holder(p, me) && [...TAKEN, 'collected'].includes(state(p))))) throw Error('Finish or cancel your open listings, requests and pickups first.');
  if (!store.demo && !$('lvpass').value) { $('lvpass').focus(); throw Error('Enter your password to delete the account.'); }
  await store.leave($('lvpass').value); $('lvpass').value = ''; location.hash = 'home'; toast('Your account is deleted.');
}
/* home: real totals only, and nothing at all while there are none */
let totals = null;
async function showTotals() {
  if (totals && !store.demo) return; totals = totals || {};
  try { totals = await store.totals(); } catch { totals = null; return; }
  $('totals').hidden = !totals.done; if (!totals.done) return;
  draw('tnums', [[totals.done, totals.done === 1 ? 'confirmed handover' : 'confirmed handovers'], [totals.donors, 'food donors with a public profile'], [totals.helpers, 'delivery people with a public profile']].filter(x => x[0]).map(([n, l]) => `<div><span class="num">${n}</span>${l}</div>`).join(''));
}
function locate(i) {
  const no = () => toast('Your location is not available here. Paste it from Google Maps instead, like 10.5276, 76.2144.');
  if (!navigator.geolocation) return no();
  return new Promise(done => navigator.geolocation.getCurrentPosition(p => { $(i).value = p.coords.latitude.toFixed(5) + ', ' + p.coords.longitude.toFixed(5); done(); }, () => { no(); done(); }, { timeout: 10000 }));
}
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
  if (!['do', 'demo', 'block', 'geo', 'edit', 'qty', 'eta', 'decide', 'choose', 'ask', 'skip', 'report', 'answer', 'rate', 'badreview', 'hide', 'void', 'again', 'more', 'fill', 'unneed', 'show', 'jump', 'csv', 'leave'].some(k => k in d)) return;
  if (d.sure) { armed = { key: tapKey(b), until: Date.now() + 5000 }; return arm(b); } // ask once more before a step that cannot be undone
  armed = null;
  b.disabled = true;
  try { await press(b, d); } catch (x) { toast(x.message); } finally { b.disabled = false; }
});
document.addEventListener('change', e => { if (choosing && e.target.id === 'tip-' + choosing.id) { choosing.tip = +e.target.value; render(); } });
addEventListener('hashchange', () => { route(); render(); scrollTo(0, 0); });
setInterval(() => { // countdowns, and redraw when a listing expires
  const s = (posts || []).filter(gone).length + '/' + (posts || []).filter(p => Date.now() >= p.by - LAST).length; if (s !== sig) { sig = s; render(); }
  if (!dayTouched) $('cday').value = ymd(new Date());
  document.querySelectorAll('[data-by]').forEach(e => { e.textContent = left(+e.dataset.by); e.classList.toggle('late', e.dataset.by - Date.now() < 15 * MIN); });
}, 1000);

// If the Firebase library itself stops, live updates end. Say so instead of leaving a silent page.
for (const k of ['error', 'unhandledrejection']) addEventListener(k, e => { if (/INTERNAL ASSERTION/.test((e.reason || e.error || e).message || '')) toast('The connection stopped. Reload the page to continue.', 60000); });

const net = () => { $('offline').hidden = navigator.onLine !== false; };
addEventListener('online', net); addEventListener('offline', net); net();
$('skip').onclick = e => { e.preventDefault(); $('main').focus(); $('main').scrollIntoView(); };
if (window.BAAKKI_CONTACT) { $('contact').hidden = false; $('contactto').textContent = window.BAAKKI_CONTACT; }

/* start */
const FIELDS = [...document.querySelectorAll('input,select')].filter(e => !/password|file/.test(e.type) && !/^a(name|area|place|phone|geo|about|vis)$|^l(room|cold|hot|source)$|^cday$|^lvpass$/.test(e.id));
async function boot(d) {
  $('fc').insertAdjacentHTML('beforeend', options(CATS.donor)); clearGive();
  const put = () => { for (const e of FIELDS) if (d?.f && e.id in d.f) { if (/checkbox|radio/.test(e.type)) e.checked = d.f[e.id]; else e.value = d.f[e.id]; } };
  put(); roleText(); put(); roleText(); showPaid(); if (d?.photo) { setPhoto(d.photo); photoNew = true; }
  if (!$('within').value) $('within').value = '60';
  try { store = window.FIREBASE_CONFIG ? await window.makeFirebaseStore(window.FIREBASE_CONFIG, MOVES, ledger) : window.makeDemoStore(MOVES, ledger); }
  catch { $('loading').textContent = 'The site could not connect. Check your internet connection and reload the page.'; return; }
  $('demo').hidden = $('demofoot').hidden = !store.demo; document.querySelectorAll('.live').forEach(e => e.hidden = store.demo);
  if (store.demo) $('within').insertAdjacentHTML('beforeend', '<option value="1">1 minute (demo)</option>');
  let last = '';
  store.start(onUser, e => { $('loading').textContent = e.message; toast(e.message); }, s => {
    limits = s; drawLimits(); const now = JSON.stringify(s);
    if (now !== last) { last = now; for (const k of Object.keys(STORE)) $('l' + k).value = s?.[k] ? s[k] / 60 : ''; $('lsource').value = s?.source || ''; }
  });
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => editing ? {} : { photo, f: Object.fromEntries(FIELDS.map(e => [e.id, /checkbox|radio/.test(e.type) ? e.checked : e.value])) });
hot?.ready ? hot.ready(boot) : boot(hot?.data);
}
