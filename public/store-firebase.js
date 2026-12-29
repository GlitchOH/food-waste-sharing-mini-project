// Live storage: Firebase Authentication and Cloud Firestore. Access is enforced by firestore.rules.
window.makeFirebaseStore = async function (config, MOVES, ledger) {
  const base = 'https://www.gstatic.com/firebasejs/12.19.0/';
  const [A, U, F] = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => import(base + f)));
  const app = A.initializeApp(config), auth = U.getAuth(app), db = F.getFirestore(app);
  if (window.BAAKKI_EMULATOR) { // set only by automated tests
    U.connectAuthEmulator(auth, 'http://127.0.0.1:' + window.BAAKKI_EMULATOR.auth, { disableWarnings: true });
    F.connectFirestoreEmulator(db, '127.0.0.1', window.BAAKKI_EMULATOR.store);
  }
  let me = null, signingUp = false, made = '', stop = null, tell = () => {};
  const fail = Error;
  const need = () => { if (!me || me.needsProfile) throw new fail('Sign in first.'); if (me.blocked) throw new fail('This account is suspended.'); return me; };
  const profile = d => ({ name: d.name, area: d.area, place: d.place, phone: d.phone, lat: d.lat, lng: d.lng });
  const rows = s => s.docs.map(d => ({ ...d.data(), id: d.id }));
  const post = d => ({ ...d.data(), id: d.id, photo: !!d.data().photo && !d.metadata.hasPendingWrites });
  const CODES = {
    'auth/email-already-in-use': 'This email already has an account. Sign in instead.', 'auth/invalid-email': 'Enter a valid email address.',
    'auth/weak-password': 'Use a password with at least 6 characters.', 'auth/invalid-credential': 'The email or password is wrong.',
    'auth/user-not-found': 'The email or password is wrong.', 'auth/wrong-password': 'The email or password is wrong.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.', 'auth/network-request-failed': 'No internet connection. Try again.',
    'auth/user-disabled': 'This account is disabled.', 'auth/operation-not-allowed': 'Email sign-in is not switched on in Firebase.',
    'auth/requires-recent-login': 'Sign in again, then try once more.',
    'permission-denied': 'That is not allowed, or the listing has changed. Check it again.', 'unavailable': 'No internet connection. Try again.'
  };
  const plain = e => new fail(CODES[e.code] || (e.code ? 'Something went wrong (' + e.code + '). Try again.' : e.message));
  const wrap = o => Object.fromEntries(Object.entries(o).map(([k, f]) => [k, async (...a) => { try { return await f(...a); } catch (e) { throw plain(e); } }]));

  return {
    demo: false, plain,
    start(cb, bad, pub) {
      F.onSnapshot(F.doc(db, 'settings', 'food'), s => pub(s.data() || null), e => bad(plain(e)));
      tell = cb;
      U.onAuthStateChanged(auth, async u => {
        stop?.(); stop = null; me = null;
        if (!u) return cb(null);
        let admin = false;
        try { admin = (await F.getDoc(F.doc(db, 'admins', u.uid))).exists(); } catch (e) { bad(plain(e)); }
        if (auth.currentUser?.uid !== u.uid) return;
        stop = F.onSnapshot(F.doc(db, 'users', u.uid), { includeMetadataChanges: true }, s => {
          if (s.metadata.hasPendingWrites) return; // the server must know the profile before listings can be read
          if (!s.exists()) { if (signingUp || s.metadata.fromCache || made === u.uid) return; me = { uid: u.uid, admin, needsProfile: true }; }
          else me = { ...s.data(), uid: u.uid, admin };
          cb(me);
        }, e => bad(plain(e)));
      });
    },
    watchPosts: (cb, bad) => F.onSnapshot(F.query(F.collection(db, 'posts'), F.orderBy('created', 'desc'), F.limit(300)), { includeMetadataChanges: true },
      // A new post shows here before the server has it; its photo can be read only after that.
      s => cb(s.docs.map(post)), e => bad(plain(e))),
    watchUsers: (cb, bad) => F.onSnapshot(F.query(F.collection(db, 'users'), F.orderBy('created', 'desc'), F.limit(300)),
      s => cb(s.docs.map(d => ({ ...d.data(), uid: d.id }))), e => bad(plain(e))),
    // Public pages. They work without signing in.
    watchProfile(uid, cb, bad) {
      const err = e => bad(plain(e)), of = f => F.query(F.collection(db, 'activity'), F.where(f, '==', uid), F.limit(3000));
      const off = [F.onSnapshot(F.doc(db, 'profiles', uid), s => cb({ profile: s.data() || null }), () => cb({ profile: null })),
        F.onSnapshot(of('donorId'), s => cb({ given: rows(s) }), err), F.onSnapshot(of('volunteerId'), s => cb({ carried: rows(s) }), err),
        F.onSnapshot(F.query(F.collection(db, 'ratings'), F.where('to', '==', uid), F.where('hidden', '==', false), F.limit(500)), s => cb({ ratings: rows(s) }), err)];
      return () => off.forEach(f => f());
    },
    watchLeaders(cb, bad) {
      const err = e => bad(plain(e));
      const off = [F.onSnapshot(F.query(F.collection(db, 'profiles'), F.where('visible', '==', true), F.where('off', '==', false), F.limit(1000)), s => cb({ profiles: rows(s) }), err),
        F.onSnapshot(F.query(F.collection(db, 'activity'), F.orderBy('at', 'desc'), F.limit(3000)), s => cb({ activity: rows(s) }), err)];
      return () => off.forEach(f => f());
    },
    watchMeta(cb, bad, admin, role) {
      const err = e => bad(plain(e)), me = auth.currentUser.uid, all = s => Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
      const off = [F.onSnapshot(F.collection(db, 'verified'), s => cb({ verified: all(s) }), err), F.onSnapshot(F.doc(db, 'verifications', me), s => cb({ request: s.data() || null }), err),
        F.onSnapshot(F.query(F.collection(db, 'ratings'), F.where('by', '==', me)), s => cb({ rated: s.docs.map(d => d.id) }), err),
        F.onSnapshot(F.doc(db, 'profiles', me), s => cb({ profile: s.data() || null }), err)];
      const list = q => F.onSnapshot(q, s => cb({ reports: s.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => b.created - a.created) }), err), R = F.collection(db, 'reports');
      off.push(list(admin ? F.query(R, F.orderBy('created', 'desc'), F.limit(100)) : F.query(R, F.where('by', '==', me), F.limit(50))));
      const needs = s => cb({ needs: s.docs.map(d => ({ ...d.data(), id: d.id })) });
      if (role === 'donor') off.push(F.onSnapshot(F.query(F.collection(db, 'needs'), F.where('until', '>', Date.now()), F.limit(200)), needs, err));
      if (role === 'recipient') off.push(F.onSnapshot(F.doc(db, 'needs', me), d => needs({ docs: d.exists() ? [d] : [] }), err));
      if (admin) off.push(F.onSnapshot(F.query(F.collection(db, 'verifications'), F.orderBy('created', 'desc'), F.limit(100)), s => cb({ requests: s.docs.map(d => ({ ...d.data(), uid: d.id })) }), err));
      return () => off.forEach(f => f());
    },
    ...wrap({
      async signup(d) {
        signingUp = true;
        try {
          const u = auth.currentUser || (await U.createUserWithEmailAndPassword(auth, d.email, d.password)).user;
          const n = Date.now();
          const b = F.writeBatch(db);
          const mine = { ...profile(d), role: d.role, category: d.category, blocked: false, created: n, seen: n, skipped: [] };
          b.set(F.doc(db, 'users', u.uid), mine);
          if (d.role !== 'recipient') b.set(F.doc(db, 'profiles', u.uid), { name: d.name, role: d.role, category: d.category, area: d.area, about: '', visible: d.visible, verified: false, off: false, since: n, avatar: 0 });
          await b.commit(); made = u.uid;
          // Use what was saved: a late "no profile yet" answer from the server must not send a new user back to the form.
          me = { ...mine, uid: u.uid, admin: false }; tell(me);
        } catch (e) {
          // The login may exist without a profile. Let the page ask for the profile again.
          const u = auth.currentUser; if (u) { me = { uid: u.uid, needsProfile: true }; signingUp = false; tell(me); }
          throw e;
        } finally { signingUp = false; }
      },
      signin: (email, password) => U.signInWithEmailAndPassword(auth, email, password),
      signout: () => U.signOut(auth),
      reset: email => U.sendPasswordResetEmail(auth, email),
      async saveProfile(d) {
        const u = need(), b = F.writeBatch(db); b.update(F.doc(db, 'users', u.uid), profile(d));
        if (u.role !== 'recipient') {
          const ref = F.doc(db, 'profiles', u.uid), old = (await F.getDoc(ref)).data(), set = { name: d.name, area: d.area, about: d.about, visible: d.visible };
          let avatar = old?.avatar || 0;
          if (d.avatar) { avatar++; b.set(F.doc(db, 'avatars', u.uid), { data: d.avatar }); } else if (d.avatar === '' && avatar) { avatar = 0; b.delete(F.doc(db, 'avatars', u.uid)); }
          if (old) b.update(ref, { ...set, avatar, verified: old.verified && old.name === d.name });
          else b.set(ref, { ...set, avatar, role: u.role, category: u.category, verified: false, off: false, since: u.created });
        }
        if (d.name !== u.name) b.delete(F.doc(db, 'verified', u.uid)); // a new name must be verified again
        await b.commit();
      },
      skip: ids => F.updateDoc(F.doc(db, 'users', need().uid), { skipped: ids }),
      need: x => F.setDoc(F.doc(db, 'needs', need().uid), x),
      unneed: () => F.deleteDoc(F.doc(db, 'needs', need().uid)),
      report: r => F.addDoc(F.collection(db, 'reports'), r),
      closeReport: (id, note) => F.updateDoc(F.doc(db, 'reports', id), { status: 'closed', note, closed: Date.now() }),
      // Counted by the server: three small reads, however many records there are.
      async totals() {
        const n = async (c, ...w) => (await F.getCountFromServer(F.query(F.collection(db, c), ...w.map(([k, v]) => F.where(k, '==', v))))).data().count, open = [['visible', true], ['off', false]];
        const [done, donors, helpers] = await Promise.all([n('activity', ['kind', 'done'], ['void', false]), n('profiles', ...open, ['role', 'donor']), n('profiles', ...open, ['role', 'volunteer'])]);
        return { done, donors, helpers };
      },
      // Phones and addresses first, then the profile, then the sign-in. If it stops half way it can be run again.
      async leave(password) {
        const u = need(), who = auth.currentUser, mine = async f => (await F.getDocs(F.query(F.collection(db, 'posts'), F.where(f, '==', u.uid)))).docs;
        await U.reauthenticateWithCredential(who, U.EmailAuthProvider.credential(who.email, password));
        const gone = [...(await mine('donorId')).map(d => F.doc(d.ref, 'private', 'contact')), ...(await mine('recipientId')).map(d => F.doc(d.ref, 'private', 'dest'))];
        for (let i = 0; i < gone.length; i += 20) await Promise.all(gone.slice(i, i + 20).map(r => F.deleteDoc(r)));
        stop?.(); stop = null; me = null; tell(null); // stop listening before the profile goes
        try {
          const b = F.writeBatch(db); for (const c of ['avatars', 'needs', 'verifications', 'verified', 'profiles', 'users']) b.delete(F.doc(db, c, u.uid));
          await b.commit();
        } catch (e) { me = u; tell(u); throw e; }
        await U.deleteUser(who);
      },
      seen: () => F.updateDoc(F.doc(db, 'users', need().uid), { seen: Date.now() }),
      // Everything older than the live list, for the impact totals.
      async older(before) {
        const out = []; let last = null;
        for (;;) {
          const s = await F.getDocs(F.query(F.collection(db, 'posts'), F.orderBy('created', 'desc'), last ? F.startAfter(last) : F.startAt(before), F.limit(500)));
          out.push(...s.docs.map(post)); if (s.size < 500) return out; last = s.docs[s.size - 1];
        }
      },
      async create(p, contact, photo) {
        const u = need(), ref = F.doc(F.collection(db, 'posts')), b = F.writeBatch(db);
        b.set(ref, { ...p, photo: !!photo, donorId: u.uid, donor: u.name }); b.set(F.doc(ref, 'private', 'contact'), contact);
        const l = ledger(null, { ...p, donorId: u.uid }, 'post', u, ref.id); b.set(F.doc(db, 'activity', l.id), l.set);
        if (photo) b.set(F.doc(ref, 'media', 'photo'), { data: photo });
        await b.commit();
      },
      // A transaction, so two volunteers can never both accept the same food.
      // When two people tap at the same moment, the rules refuse the second one, because it was worked out from the old listing.
      // So read the listing again and retry. If the step is no longer possible, the check below says so.
      async move(id, action, arg = {}) {
        const u = need(), ref = F.doc(db, 'posts', id), m = MOVES[action];
        const run = () => F.runTransaction(db, async t => {
          const s = await t.get(ref);
          if (!s.exists() || !m.ok(s.data(), u) || (m.same && !m.same(s.data(), arg))) throw new fail('This listing has changed. Please check it again.');
          const old = { confirmed: false, ...s.data() }, set = m.set(u, old, arg), l = ledger(old, { ...old, ...set }, action, u, id);
          if (l) t.set(F.doc(db, 'activity', l.id), l.set);
          t.update(ref, set);
          const media = F.doc(ref, 'media', 'photo');
          if (arg.photo) t.set(media, { data: arg.photo }); else if (arg.photo === '' && s.data().photo) t.delete(media);
          const dest = F.doc(ref, 'private', 'dest');
          if (arg.dest) t.set(dest, arg.dest); else if (action === 'unrequest') t.delete(dest);
        });
        for (let n = 0; ; n++) try { return await run(); } catch (e) { if (e.code !== 'permission-denied' || n === 2) throw e; await new Promise(r => setTimeout(r, 200 + 300 * Math.random())); }
      },
      async contact(id, which) { return (await F.getDoc(F.doc(db, 'posts', id, 'private', which))).data() || null; },
      // Kept apart from the post, so the live list stays small.
      async photo(id) { return (await F.getDoc(F.doc(db, 'posts', id, 'media', 'photo'))).data()?.data || ''; },
      rate: (id, r) => F.setDoc(F.doc(db, 'ratings', id), r),
      hideRating: (id, on) => F.updateDoc(F.doc(db, 'ratings', id), { hidden: on }),
      rating: async id => (await F.getDoc(F.doc(db, 'ratings', id))).data() || null,
      setVoid: (id, on) => F.updateDoc(F.doc(db, 'activity', id), { void: on }),
      avatar: async uid => (await F.getDoc(F.doc(db, 'avatars', uid))).data()?.data || '',
      request: r => F.setDoc(F.doc(db, 'verifications', need().uid), r),
      async decide(r, ok, reason) {
        const b = F.writeBatch(db), n = Date.now(), badge = F.doc(db, 'verified', r.uid);
        b.update(F.doc(db, 'verifications', r.uid), { status: ok ? 'approved' : 'rejected', reason, decided: n });
        if (ok) b.set(badge, { name: r.name, category: r.category, at: n }); else b.delete(badge);
        const pub = F.doc(db, 'profiles', r.uid), old = (await F.getDoc(pub)).data(); if (old) b.update(pub, { verified: ok && old.name === r.name });
        await b.commit();
      },
      saveSettings: s => F.setDoc(F.doc(db, 'settings', 'food'), s),
      // Suspend first, so nothing new can happen, then close the account's open listings and pickups.
      async block(uid, on, steps) {
        const b = F.writeBatch(db); b.update(F.doc(db, 'users', uid), { blocked: on });
        if (on) { b.delete(F.doc(db, 'verified', uid)); b.delete(F.doc(db, 'needs', uid)); }
        const pub = F.doc(db, 'profiles', uid), old = (await F.getDoc(pub)).data(); if (old) b.update(pub, { off: on, verified: on ? false : old.verified });
        await b.commit();
        if (on) for (const [id, a] of steps) await F.runTransaction(db, async t => {
          const ref = F.doc(db, 'posts', id), s = await t.get(ref);
          if (s.exists() && MOVES[a].ok(s.data(), me)) t.update(ref, MOVES[a].set(me, s.data(), {}));
        });
      }
    })
  };
};
