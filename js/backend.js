// المحرك الموحد للحسابات (Email + @username)، الأصدقاء، ختمات القراءة والتحدي، والمزامنة الفورية
// يدعم الوضع المحلي الكامل (مع BroadcastChannel) والوضع الأونلاين الحقيقي (Firebase Auth + RTDB)
(function () {
  const LOCAL_DB_KEY = 'rafiq_v2_local_db';
  const SESSION_KEY = 'rafiq_v2_session_uid';
  const FIREBASE_CFG_KEY = 'rafiq_v2_firebase_config';
  const FB_VER = '10.12.5';

  const AVATAR_COLORS = ['#145a47', '#1e6580', '#9c6b1c', '#6b417d', '#a64343', '#2e6f5e'];

  let mode = 'local'; // 'local' | 'firebase'
  let status = 'local'; // 'local' | 'connecting' | 'online' | 'error'
  let currentUser = null; // user profile object
  let fbApp = null;
  let fbAuth = null;
  let fbDb = null;
  let fbMods = null; // { authMod, dbMod }
  let activeUnsubs = [];
  let bc = null;

  const listeners = {
    auth: new Set(),
    data: new Set(),
    status: new Set(),
    nudge: new Set()
  };

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function yesterdayStr() {
    const d = new Date(Date.now() - 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function normalizeUsername(u) {
    return String(u || '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '');
  }

  function emitStatus(newStatus, message = '') {
    status = newStatus;
    listeners.status.forEach((cb) => cb({ mode, status: newStatus, message }));
  }

  function emitAuth(user) {
    currentUser = user;
    listeners.auth.forEach((cb) => cb(user));
  }

  function emitData(payload) {
    listeners.data.forEach((cb) => cb(payload));
  }

  function emitNudge(nudge) {
    listeners.nudge.forEach((cb) => cb(nudge));
  }

  function makeId(prefix = 'id') {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  // ===== Firebase Config Parser =====
  function parseFirebaseConfig(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;
    let candidate = text;
    const s = text.indexOf('{');
    const e = text.lastIndexOf('}');
    if (s !== -1 && e > s) candidate = text.slice(s, e + 1);
    let parsed = null;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      try {
        const jsonLike = candidate
          .replace(/\/\/.*$/gm, '')
          .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
          .replace(/'/g, '"')
          .replace(/,\s*}/g, '}');
        parsed = JSON.parse(jsonLike);
      } catch {
        return null;
      }
    }
    if (!parsed || !parsed.apiKey || !parsed.databaseURL) return null;
    parsed.databaseURL = String(parsed.databaseURL).replace(/\/+$/, '');
    return parsed;
  }

  function getSavedFirebaseConfig() {
    return window.AppStorage.getJSON(FIREBASE_CFG_KEY, null);
  }

  function saveFirebaseConfig(cfg) {
    if (cfg) window.AppStorage.setJSON(FIREBASE_CFG_KEY, cfg);
    else window.AppStorage.remove(FIREBASE_CFG_KEY);
  }

  // ===== Local Database Seeding & Helpers =====
  function buildSeedLocalDB() {
    const now = Date.now();
    const today = todayStr();
    const yday = yesterdayStr();
    const db = {
      users: {
        demo_ahmed: {
          uid: 'demo_ahmed',
          displayName: 'أحمد علي',
          username: 'ahmed',
          email: 'ahmed@demo.app',
          password: '123456',
          avatarColor: '#145a47',
          stats: {
            totalPagesRead: 82,
            totalJuzCompleted: 4,
            streakDays: 4,
            pagesReadToday: 12,
            lastReadDate: today,
            khatmahsFinished: 0
          },
          createdAt: now - 86400000 * 6,
          updatedAt: now - 3600000 * 2
        },
        demo_mohamed: {
          uid: 'demo_mohamed',
          displayName: 'محمد حسن',
          username: 'mohamed',
          email: 'mohamed@demo.app',
          password: '123456',
          avatarColor: '#1e6580',
          stats: {
            totalPagesRead: 112,
            totalJuzCompleted: 5,
            streakDays: 6,
            pagesReadToday: 20,
            lastReadDate: today,
            khatmahsFinished: 1
          },
          createdAt: now - 86400000 * 10,
          updatedAt: now - 1800000
        },
        demo_youssef: {
          uid: 'demo_youssef',
          displayName: 'يوسف خالد',
          username: 'youssef',
          email: 'youssef@demo.app',
          password: '123456',
          avatarColor: '#9c6b1c',
          stats: {
            totalPagesRead: 42,
            totalJuzCompleted: 2,
            streakDays: 2,
            pagesReadToday: 6,
            lastReadDate: yday,
            khatmahsFinished: 0
          },
          createdAt: now - 86400000 * 5,
          updatedAt: now - 86400000
        }
      },
      usernames: {
        ahmed: 'demo_ahmed',
        mohamed: 'demo_mohamed',
        youssef: 'demo_youssef'
      },
      friends: {
        demo_ahmed: { demo_mohamed: true },
        demo_mohamed: { demo_ahmed: true },
        demo_youssef: {}
      },
      friendRequests: {
        demo_ahmed: {
          demo_youssef: { fromUid: 'demo_youssef', at: now - 7200000 }
        },
        demo_mohamed: {},
        demo_youssef: {}
      },
      khatmahs: {
        demo_khatma_1: {
          id: 'demo_khatma_1',
          title: 'ختمة قراءة وتحدي الشهر',
          goalPagesPerDay: 20,
          durationDays: 30,
          createdBy: 'demo_ahmed',
          createdAt: now - 86400000 * 5,
          members: {
            demo_ahmed: {
              uid: 'demo_ahmed',
              currentPage: 82,
              currentJuz: 5,
              juzs: { 1: now - 86400000 * 4, 2: now - 86400000 * 3, 3: now - 86400000 * 2, 4: now - 86400000 },
              bookmark: { page: 82, juz: 5, surahNumber: 4, surahName: 'سُورَةُ النِّسَاءِ', ayahNumber: 24, updatedAt: now - 3600000 * 2 },
              updatedAt: now - 3600000 * 2
            },
            demo_mohamed: {
              uid: 'demo_mohamed',
              currentPage: 106,
              currentJuz: 6,
              juzs: { 1: now - 86400000 * 4, 2: now - 86400000 * 3, 3: now - 86400000 * 2, 4: now - 86400000, 5: now - 7200000 },
              bookmark: { page: 106, juz: 6, surahNumber: 4, surahName: 'سُورَةُ النِّسَاءِ', ayahNumber: 176, updatedAt: now - 1800000 },
              updatedAt: now - 1800000
            }
          },
          activity: {
            act_1: { uid: 'demo_mohamed', type: 'juz_done', text: 'محمد حسن أتمّ قراءة الجزء الخامس 🔥', at: now - 7200000 },
            act_2: { uid: 'demo_ahmed', type: 'bookmark', text: 'أحمد علي وضع فاصل قراءة عند صفحة ٨٢ (سورة النساء)', at: now - 3600000 * 2 },
            act_3: { uid: 'demo_mohamed', type: 'bookmark', text: 'محمد حسن وصل في القراءة إلى صفحة ١٠٦ (الجزء السادس)', at: now - 1800000 }
          }
        }
      },
      userKhatmahs: {
        demo_ahmed: { demo_khatma_1: true },
        demo_mohamed: { demo_khatma_1: true },
        demo_youssef: {}
      },
      nudges: {}
    };
    return db;
  }

  function readLocalDB() {
    let db = window.AppStorage.getJSON(LOCAL_DB_KEY, null);
    if (!db || !db.users) {
      db = buildSeedLocalDB();
      window.AppStorage.setJSON(LOCAL_DB_KEY, db);
    }
    return db;
  }

  function writeLocalDB(db, notifyBroadcast = true) {
    window.AppStorage.setJSON(LOCAL_DB_KEY, db);
    if (notifyBroadcast && bc) {
      bc.postMessage({ type: 'db_updated', at: Date.now() });
    }
    refreshLocalSnapshot();
  }

  function sanitizePublicUser(u) {
    if (!u) return null;
    const { password, ...rest } = u;
    return rest;
  }

  function refreshLocalSnapshot() {
    if (!currentUser) return;
    const db = readLocalDB();
    const uid = currentUser.uid;
    const freshMe = db.users[uid];
    if (!freshMe) return;
    currentUser = sanitizePublicUser(freshMe);

    const friendUids = Object.keys((db.friends && db.friends[uid]) || {});
    const friends = friendUids.map((id) => sanitizePublicUser(db.users[id])).filter(Boolean);

    const reqMap = (db.friendRequests && db.friendRequests[uid]) || {};
    const friendRequests = Object.values(reqMap)
      .map((r) => ({ ...r, user: sanitizePublicUser(db.users[r.fromUid]) }))
      .filter((r) => r.user);

    const kIds = Object.keys((db.userKhatmahs && db.userKhatmahs[uid]) || {});
    const khatmahs = kIds
      .map((id) => {
        const k = db.khatmahs && db.khatmahs[id];
        if (!k) return null;
        const memberProfiles = {};
        for (const mUid of Object.keys(k.members || {})) {
          memberProfiles[mUid] = sanitizePublicUser(db.users[mUid]);
        }
        return { ...k, memberProfiles };
      })
      .filter(Boolean)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const myNudges = Object.values((db.nudges && db.nudges[uid]) || {}).sort((a, b) => (b.at || 0) - (a.at || 0));

    emitData({
      me: currentUser,
      friends,
      friendRequests,
      khatmahs,
      nudges: myNudges
    });
  }

  // ===== Firebase Init & Live Listeners =====
  function cleanupListeners() {
    activeUnsubs.forEach((fn) => {
      try { fn(); } catch {}
    });
    activeUnsubs = [];
  }

  async function initFirebase(cfg) {
    const authMod = await import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-auth.js`);
    const dbMod = await import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-database.js`);
    const appMod = await import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-app.js`);

    const name = 'rafiq_v2_' + (cfg.projectId || 'app').replace(/[^a-zA-Z0-9_]/g, '');
    fbApp = appMod.getApps().find((a) => a.name === name) || appMod.initializeApp(cfg, name);
    fbAuth = authMod.getAuth(fbApp);
    fbDb = dbMod.getDatabase(fbApp, cfg.databaseURL);
    fbMods = { authMod, dbMod };
  }

  async function attachFirebaseListeners(uid) {
    cleanupListeners();
    const { ref, onValue, get } = fbMods.dbMod;
    const state = {
      me: null,
      friendsMap: {},
      reqMap: {},
      khatmahIdsMap: {},
      khatmahsMap: {},
      profilesCache: {},
      nudgesMap: {}
    };

    const ensureProfile = async (targetUid) => {
      if (state.profilesCache[targetUid]) return state.profilesCache[targetUid];
      const snap = await get(ref(fbDb, `users/${targetUid}`));
      if (snap.exists()) {
        state.profilesCache[targetUid] = snap.val();
      }
      return state.profilesCache[targetUid] || null;
    };

    const publish = async () => {
      if (!state.me) return;
      currentUser = state.me;
      const friends = [];
      for (const fUid of Object.keys(state.friendsMap || {})) {
        const p = await ensureProfile(fUid);
        if (p) friends.push(p);
      }
      const friendRequests = [];
      for (const r of Object.values(state.reqMap || {})) {
        const p = await ensureProfile(r.fromUid);
        if (p) friendRequests.push({ ...r, user: p });
      }
      const khatmahs = [];
      for (const kId of Object.keys(state.khatmahIdsMap || {})) {
        const k = state.khatmahsMap[kId];
        if (!k) continue;
        const memberProfiles = {};
        for (const mUid of Object.keys(k.members || {})) {
          memberProfiles[mUid] = await ensureProfile(mUid);
        }
        khatmahs.push({ ...k, memberProfiles });
      }
      khatmahs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      const nudges = Object.values(state.nudgesMap || {}).sort((a, b) => (b.at || 0) - (a.at || 0));

      emitData({ me: state.me, friends, friendRequests, khatmahs, nudges });
    };

    activeUnsubs.push(onValue(ref(fbDb, `users/${uid}`), (s) => {
      if (s.exists()) {
        state.me = s.val();
        state.profilesCache[uid] = state.me;
        publish();
      }
    }));

    activeUnsubs.push(onValue(ref(fbDb, `friends/${uid}`), (s) => {
      state.friendsMap = s.val() || {};
      publish();
    }));

    activeUnsubs.push(onValue(ref(fbDb, `friendRequests/${uid}`), (s) => {
      state.reqMap = s.val() || {};
      publish();
    }));

    const kUnsubs = new Map();
    activeUnsubs.push(onValue(ref(fbDb, `userKhatmahs/${uid}`), (s) => {
      state.khatmahIdsMap = s.val() || {};
      for (const kId of Object.keys(state.khatmahIdsMap)) {
        if (!kUnsubs.has(kId)) {
          const u = onValue(ref(fbDb, `khatmahs/${kId}`), (ks) => {
            if (ks.exists()) {
              state.khatmahsMap[kId] = ks.val();
              publish();
            }
          });
          kUnsubs.set(kId, u);
          activeUnsubs.push(u);
        }
      }
      publish();
    }));

    activeUnsubs.push(onValue(ref(fbDb, `nudges/${uid}`), (s) => {
      const next = s.val() || {};
      const oldKeys = new Set(Object.keys(state.nudgesMap || {}));
      for (const [k, v] of Object.entries(next)) {
        if (!oldKeys.has(k) && v && !v.read && Date.now() - (v.at || 0) < 60000) {
          emitNudge(v);
        }
      }
      state.nudgesMap = next;
      publish();
    }));
  }

  // ===== Boot =====
  async function init() {
    const cfg = getSavedFirebaseConfig();
    if (cfg && cfg.apiKey && cfg.databaseURL) {
      mode = 'firebase';
      emitStatus('connecting', 'جاري الاتصال بـ Firebase…');
      try {
        await initFirebase(cfg);
        emitStatus('online', 'متصل أونلاين (Firebase)');
        fbMods.authMod.onAuthStateChanged(fbAuth, async (fbUser) => {
          if (fbUser) {
            const snap = await fbMods.dbMod.get(fbMods.dbMod.ref(fbDb, `users/${fbUser.uid}`));
            const profile = snap.exists() ? snap.val() : {
              uid: fbUser.uid,
              displayName: fbUser.email.split('@')[0],
              username: normalizeUsername(fbUser.email.split('@')[0]),
              email: fbUser.email,
              avatarColor: AVATAR_COLORS[0],
              stats: { totalPagesRead: 0, totalJuzCompleted: 0, streakDays: 0, pagesReadToday: 0, lastReadDate: '', khatmahsFinished: 0 }
            };
            emitAuth(profile);
            await attachFirebaseListeners(fbUser.uid);
          } else {
            cleanupListeners();
            emitAuth(null);
          }
        });
        return;
      } catch (err) {
        console.error('Firebase init failed:', err);
        emitStatus('error', 'فشل الاتصال بـ Firebase — يعمل محلياً');
      }
    }

    // Local Full Mode
    mode = 'local';
    emitStatus('local', 'وضع التجربة المحلي (جاهز للحسابات والتحدي)');
    if ('BroadcastChannel' in window) {
      bc = new BroadcastChannel('rafiq_v2_db');
      bc.onmessage = () => refreshLocalSnapshot();
    }
    window.addEventListener('storage', (ev) => {
      if (ev.key === LOCAL_DB_KEY) refreshLocalSnapshot();
    });

    readLocalDB();
    const savedUid = window.AppStorage.getJSON(SESSION_KEY, null);
    if (savedUid) {
      const db = readLocalDB();
      if (db.users[savedUid]) {
        emitAuth(sanitizePublicUser(db.users[savedUid]));
        refreshLocalSnapshot();
        return;
      }
    }
    emitAuth(null);
  }

  // ===== Auth Actions =====
  async function register({ displayName, username, email, password, avatarColor }) {
    const cleanName = String(displayName || '').trim();
    const cleanUser = normalizeUsername(username);
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (!cleanName || cleanName.length < 2) throw new Error('اكتب اسمك بشكل صحيح');
    if (!cleanUser || cleanUser.length < 3) throw new Error('اليوزرنيم لازم يكون ٣ حروف إنجليزية أو أرقام على الأقل');
    if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('اكتب إيميل صحيح');
    if (!password || password.length < 6) throw new Error('كلمة المرور لازم تكون ٦ حروف أو أرقام على الأقل');

    const color = avatarColor || AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    const stats = { totalPagesRead: 0, totalJuzCompleted: 0, streakDays: 0, pagesReadToday: 0, lastReadDate: '', khatmahsFinished: 0 };

    if (mode === 'firebase') {
      const { ref, get, set } = fbMods.dbMod;
      const uSnap = await get(ref(fbDb, `usernames/${cleanUser}`));
      if (uSnap.exists()) throw new Error('اليوزرنيم ده محجوز — جرّب يوزرنيم تاني');
      const cred = await fbMods.authMod.createUserWithEmailAndPassword(fbAuth, cleanEmail, password);
      const uid = cred.user.uid;
      const profile = { uid, displayName: cleanName, username: cleanUser, email: cleanEmail, avatarColor: color, stats, createdAt: Date.now(), updatedAt: Date.now() };
      await set(ref(fbDb, `users/${uid}`), profile);
      await set(ref(fbDb, `usernames/${cleanUser}`), uid);
      return profile;
    }

    const db = readLocalDB();
    if (db.usernames[cleanUser]) throw new Error('اليوزرنيم ده مستخدم بالفعل — جرّب يوزرنيم تاني');
    const existsEmail = Object.values(db.users).some((u) => u.email === cleanEmail);
    if (existsEmail) throw new Error('الإيميل ده مسجل بالفعل — جرّب تسجيل الدخول');

    const uid = makeId('u');
    const profile = { uid, displayName: cleanName, username: cleanUser, email: cleanEmail, password, avatarColor: color, stats, createdAt: Date.now(), updatedAt: Date.now() };
    db.users[uid] = profile;
    db.usernames[cleanUser] = uid;
    db.friends[uid] = {};
    db.friendRequests[uid] = {};
    db.userKhatmahs[uid] = {};
    writeLocalDB(db);
    window.AppStorage.setJSON(SESSION_KEY, uid);
    emitAuth(sanitizePublicUser(profile));
    refreshLocalSnapshot();
    return sanitizePublicUser(profile);
  }

  async function login({ email, password }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) throw new Error('ادخل الإيميل وكلمة المرور');

    if (mode === 'firebase') {
      const cred = await fbMods.authMod.signInWithEmailAndPassword(fbAuth, cleanEmail, password);
      return cred.user;
    }

    const db = readLocalDB();
    const user = Object.values(db.users).find((u) => u.email === cleanEmail || u.username === normalizeUsername(cleanEmail));
    if (!user) throw new Error('الحساب غير موجود — تأكد من الإيميل أو أنشئ حساباً جديداً');
    if (user.password !== password) throw new Error('كلمة المرور غير صحيحة');
    window.AppStorage.setJSON(SESSION_KEY, user.uid);
    emitAuth(sanitizePublicUser(user));
    refreshLocalSnapshot();
    return sanitizePublicUser(user);
  }

  async function quickDemoLogin(username = 'ahmed') {
    if (mode === 'firebase') throw new Error('التجربة السريعة متاحة في الوضع المحلي فقط');
    const db = readLocalDB();
    const uid = db.usernames[username];
    if (!uid || !db.users[uid]) throw new Error('الحساب التجريبي غير موجود');
    window.AppStorage.setJSON(SESSION_KEY, uid);
    emitAuth(sanitizePublicUser(db.users[uid]));
    refreshLocalSnapshot();
  }

  async function logout() {
    if (mode === 'firebase' && fbAuth) {
      await fbMods.authMod.signOut(fbAuth);
      return;
    }
    window.AppStorage.remove(SESSION_KEY);
    emitAuth(null);
  }

  // ===== Friends System =====
  async function findUserByUsername(rawUsername) {
    const clean = normalizeUsername(rawUsername);
    if (!clean) throw new Error('اكتب اليوزرنيم أولاً');

    if (mode === 'firebase') {
      const { ref, get } = fbMods.dbMod;
      const uSnap = await get(ref(fbDb, `usernames/${clean}`));
      if (!uSnap.exists()) return null;
      const pSnap = await get(ref(fbDb, `users/${uSnap.val()}`));
      return pSnap.exists() ? pSnap.val() : null;
    }

    const db = readLocalDB();
    const uid = db.usernames[clean];
    return uid ? sanitizePublicUser(db.users[uid]) : null;
  }

  async function sendFriendRequest(targetUid) {
    if (!currentUser || !targetUid || targetUid === currentUser.uid) {
      throw new Error('لا يمكنك إضافة نفسك');
    }
    if (mode === 'firebase') {
      const { ref, set } = fbMods.dbMod;
      await set(ref(fbDb, `friendRequests/${targetUid}/${currentUser.uid}`), {
        fromUid: currentUser.uid,
        at: Date.now()
      });
      return true;
    }

    const db = readLocalDB();
    if (!db.friendRequests[targetUid]) db.friendRequests[targetUid] = {};
    if (db.friends[currentUser.uid] && db.friends[currentUser.uid][targetUid]) {
      throw new Error('أنتما أصدقاء بالفعل!');
    }
    db.friendRequests[targetUid][currentUser.uid] = { fromUid: currentUser.uid, at: Date.now() };
    writeLocalDB(db);
    return true;
  }

  async function respondFriendRequest(fromUid, accept) {
    if (!currentUser) return;
    if (mode === 'firebase') {
      const { ref, update } = fbMods.dbMod;
      const patch = { [`friendRequests/${currentUser.uid}/${fromUid}`]: null };
      if (accept) {
        patch[`friends/${currentUser.uid}/${fromUid}`] = true;
        patch[`friends/${fromUid}/${currentUser.uid}`] = true;
      }
      await update(ref(fbDb), patch);
      return true;
    }

    const db = readLocalDB();
    if (db.friendRequests[currentUser.uid]) {
      delete db.friendRequests[currentUser.uid][fromUid];
    }
    if (accept) {
      if (!db.friends[currentUser.uid]) db.friends[currentUser.uid] = {};
      if (!db.friends[fromUid]) db.friends[fromUid] = {};
      db.friends[currentUser.uid][fromUid] = true;
      db.friends[fromUid][currentUser.uid] = true;
    }
    writeLocalDB(db);
    return true;
  }

  // ===== Khatmahs & Progress =====
  async function createKhatmah({ title, memberUids = [], goalPagesPerDay = 20, durationDays = 30 }) {
    if (!currentUser) throw new Error('سجّل الدخول أولاً');
    const cleanTitle = String(title || '').trim() || 'ختمة قراءة مشتركة';
    const allMembers = Array.from(new Set([currentUser.uid, ...memberUids]));
    const now = Date.now();
    const id = makeId('khatma');
    const membersObj = {};
    for (const uid of allMembers) {
      membersObj[uid] = {
        uid,
        currentPage: 1,
        currentJuz: 1,
        juzs: {},
        bookmark: null,
        updatedAt: now
      };
    }

    const khatmah = {
      id,
      title: cleanTitle,
      goalPagesPerDay: Math.max(1, Number(goalPagesPerDay) || 20),
      durationDays: Math.max(1, Number(durationDays) || 30),
      createdBy: currentUser.uid,
      createdAt: now,
      members: membersObj,
      activity: {
        [makeId('act')]: { uid: currentUser.uid, type: 'system', text: `${currentUser.displayName} أنشأ "${cleanTitle}"`, at: now }
      }
    };

    if (mode === 'firebase') {
      const { ref, update } = fbMods.dbMod;
      const patch = { [`khatmahs/${id}`]: khatmah };
      for (const uid of allMembers) {
        patch[`userKhatmahs/${uid}/${id}`] = true;
      }
      await update(ref(fbDb), patch);
      return id;
    }

    const db = readLocalDB();
    db.khatmahs[id] = khatmah;
    for (const uid of allMembers) {
      if (!db.userKhatmahs[uid]) db.userKhatmahs[uid] = {};
      db.userKhatmahs[uid][id] = true;
    }
    writeLocalDB(db);
    return id;
  }

  function calcNextStats(prevStats, deltaPages = 0, deltaJuz = 0) {
    const today = todayStr();
    const yday = yesterdayStr();
    const s = {
      totalPagesRead: prevStats.totalPagesRead || 0,
      totalJuzCompleted: prevStats.totalJuzCompleted || 0,
      streakDays: prevStats.streakDays || 0,
      pagesReadToday: prevStats.lastReadDate === today ? (prevStats.pagesReadToday || 0) : 0,
      lastReadDate: prevStats.lastReadDate || '',
      khatmahsFinished: prevStats.khatmahsFinished || 0
    };

    if (deltaPages > 0 || deltaJuz > 0) {
      if (s.lastReadDate === today) {
        s.streakDays = Math.max(1, s.streakDays);
      } else if (s.lastReadDate === yday) {
        s.streakDays += 1;
      } else {
        s.streakDays = 1;
      }
      s.lastReadDate = today;
    }

    s.totalPagesRead = Math.max(0, s.totalPagesRead + deltaPages);
    s.pagesReadToday = Math.max(0, s.pagesReadToday + deltaPages);
    s.totalJuzCompleted = Math.max(0, s.totalJuzCompleted + deltaJuz);
    return s;
  }

  async function setReadingBookmark(khatmahId, { page, juz, surahNumber, surahName, ayahNumber = null }, prevPage = 0) {
    if (!currentUser || !khatmahId) return;
    const now = Date.now();
    const uid = currentUser.uid;
    const bm = { page: Number(page), juz: Number(juz), surahNumber: Number(surahNumber), surahName, ayahNumber, updatedAt: now };
    const deltaPages = prevPage && page > prevPage ? Math.min(20, page - prevPage) : (prevPage === page ? 0 : 1);
    const actText = ayahNumber
      ? `${currentUser.displayName} وقف في القراءة عند ${surahName} — آية ${window.QuranAPI.toArabicDigits(ayahNumber)} (ص ${window.QuranAPI.toArabicDigits(page)})`
      : `${currentUser.displayName} وصل في القراءة إلى صفحة ${window.QuranAPI.toArabicDigits(page)} (${surahName})`;

    if (mode === 'firebase') {
      const { ref, update, get } = fbMods.dbMod;
      const sSnap = await get(ref(fbDb, `users/${uid}/stats`));
      const nextStats = calcNextStats(sSnap.exists() ? sSnap.val() : {}, deltaPages, 0);
      await update(ref(fbDb), {
        [`khatmahs/${khatmahId}/members/${uid}/bookmark`]: bm,
        [`khatmahs/${khatmahId}/members/${uid}/currentPage`]: bm.page,
        [`khatmahs/${khatmahId}/members/${uid}/currentJuz`]: bm.juz,
        [`khatmahs/${khatmahId}/members/${uid}/updatedAt`]: now,
        [`khatmahs/${khatmahId}/activity/${makeId('act')}`]: { uid, type: 'bookmark', text: actText, at: now },
        [`users/${uid}/stats`]: nextStats,
        [`users/${uid}/updatedAt`]: now
      });
      return;
    }

    const db = readLocalDB();
    const k = db.khatmahs[khatmahId];
    if (!k) return;
    if (!k.members[uid]) k.members[uid] = { uid, juzs: {} };
    k.members[uid].bookmark = bm;
    k.members[uid].currentPage = bm.page;
    k.members[uid].currentJuz = bm.juz;
    k.members[uid].updatedAt = now;
    if (!k.activity) k.activity = {};
    k.activity[makeId('act')] = { uid, type: 'bookmark', text: actText, at: now };
    db.users[uid].stats = calcNextStats(db.users[uid].stats || {}, deltaPages, 0);
    db.users[uid].updatedAt = now;
    writeLocalDB(db);
  }

  async function toggleKhatmahJuz(khatmahId, juzNum, isNowDone) {
    if (!currentUser || !khatmahId) return;
    const now = Date.now();
    const uid = currentUser.uid;
    const jMeta = window.QURAN_JUZS[juzNum - 1];
    const text = isNowDone
      ? `${currentUser.displayName} أتمّ قراءة ${jMeta.title}`
      : `${currentUser.displayName} ألغى تحديد ${jMeta.title}`;

    if (mode === 'firebase') {
      const { ref, update, get } = fbMods.dbMod;
      const sSnap = await get(ref(fbDb, `users/${uid}/stats`));
      const nextStats = calcNextStats(sSnap.exists() ? sSnap.val() : {}, isNowDone ? 20 : 0, isNowDone ? 1 : -1);
      const patch = {
        [`khatmahs/${khatmahId}/members/${uid}/juzs/${juzNum}`]: isNowDone ? now : null,
        [`khatmahs/${khatmahId}/members/${uid}/updatedAt`]: now,
        [`khatmahs/${khatmahId}/activity/${makeId('act')}`]: { uid, type: isNowDone ? 'juz_done' : 'juz_undo', text, at: now },
        [`users/${uid}/stats`]: nextStats,
        [`users/${uid}/updatedAt`]: now
      };
      if (isNowDone && jMeta) {
        patch[`khatmahs/${khatmahId}/members/${uid}/currentPage`] = jMeta.endPage;
        patch[`khatmahs/${khatmahId}/members/${uid}/currentJuz`] = Math.min(30, juzNum + 1);
      }
      await update(ref(fbDb), patch);
      return;
    }

    const db = readLocalDB();
    const k = db.khatmahs[khatmahId];
    if (!k) return;
    if (!k.members[uid]) k.members[uid] = { uid, juzs: {} };
    if (!k.members[uid].juzs) k.members[uid].juzs = {};
    if (isNowDone) {
      k.members[uid].juzs[juzNum] = now;
      if (jMeta) {
        k.members[uid].currentPage = Math.max(k.members[uid].currentPage || 1, jMeta.endPage);
        k.members[uid].currentJuz = Math.min(30, juzNum + 1);
      }
    } else {
      delete k.members[uid].juzs[juzNum];
    }
    k.members[uid].updatedAt = now;
    if (!k.activity) k.activity = {};
    k.activity[makeId('act')] = { uid, type: isNowDone ? 'juz_done' : 'juz_undo', text, at: now };
    db.users[uid].stats = calcNextStats(db.users[uid].stats || {}, isNowDone ? 20 : 0, isNowDone ? 1 : -1);
    db.users[uid].updatedAt = now;
    writeLocalDB(db);
  }

  async function bulkMarkJuzs(khatmahId, untilJuz) {
    if (!currentUser || !khatmahId) return;
    const now = Date.now();
    const uid = currentUser.uid;
    const jMeta = window.QURAN_JUZS[untilJuz - 1];
    const text = `${currentUser.displayName} أتمّ القراءة من الجزء ١ حتى ${jMeta.title}`;

    if (mode === 'firebase') {
      const { ref, update, get } = fbMods.dbMod;
      const mSnap = await get(ref(fbDb, `khatmahs/${khatmahId}/members/${uid}/juzs`));
      const existing = mSnap.exists() ? mSnap.val() : {};
      let added = 0;
      const patch = {
        [`khatmahs/${khatmahId}/members/${uid}/updatedAt`]: now,
        [`khatmahs/${khatmahId}/members/${uid}/currentPage`]: jMeta.endPage,
        [`khatmahs/${khatmahId}/members/${uid}/currentJuz`]: Math.min(30, untilJuz + 1),
        [`khatmahs/${khatmahId}/activity/${makeId('act')}`]: { uid, type: 'juz_done', text, at: now }
      };
      for (let i = 1; i <= untilJuz; i++) {
        if (!existing[i]) {
          patch[`khatmahs/${khatmahId}/members/${uid}/juzs/${i}`] = now;
          added++;
        }
      }
      const sSnap = await get(ref(fbDb, `users/${uid}/stats`));
      patch[`users/${uid}/stats`] = calcNextStats(sSnap.exists() ? sSnap.val() : {}, added * 20, added);
      patch[`users/${uid}/updatedAt`] = now;
      await update(ref(fbDb), patch);
      return;
    }

    const db = readLocalDB();
    const k = db.khatmahs[khatmahId];
    if (!k) return;
    if (!k.members[uid].juzs) k.members[uid].juzs = {};
    let added = 0;
    for (let i = 1; i <= untilJuz; i++) {
      if (!k.members[uid].juzs[i]) {
        k.members[uid].juzs[i] = now;
        added++;
      }
    }
    k.members[uid].currentPage = Math.max(k.members[uid].currentPage || 1, jMeta.endPage);
    k.members[uid].currentJuz = Math.min(30, untilJuz + 1);
    k.members[uid].updatedAt = now;
    k.activity[makeId('act')] = { uid, type: 'juz_done', text, at: now };
    db.users[uid].stats = calcNextStats(db.users[uid].stats || {}, added * 20, added);
    db.users[uid].updatedAt = now;
    writeLocalDB(db);
  }

  async function sendNudge(toUid, message, khatmahId = '') {
    if (!currentUser || !toUid) return;
    const nudge = {
      id: makeId('nudge'),
      fromUid: currentUser.uid,
      fromName: currentUser.displayName,
      fromUsername: currentUser.username,
      message,
      khatmahId,
      read: false,
      at: Date.now()
    };

    if (mode === 'firebase') {
      const { ref, set } = fbMods.dbMod;
      await set(ref(fbDb, `nudges/${toUid}/${nudge.id}`), nudge);
      return true;
    }

    const db = readLocalDB();
    if (!db.nudges[toUid]) db.nudges[toUid] = {};
    db.nudges[toUid][nudge.id] = nudge;
    writeLocalDB(db);
    return true;
  }

  async function updateProfile({ displayName, avatarColor }) {
    if (!currentUser) return;
    const cleanName = String(displayName || '').trim();
    if (cleanName.length < 2) throw new Error('الاسم قصير جداً');
    if (mode === 'firebase') {
      const { ref, update } = fbMods.dbMod;
      await update(ref(fbDb, `users/${currentUser.uid}`), {
        displayName: cleanName,
        avatarColor: avatarColor || currentUser.avatarColor,
        updatedAt: Date.now()
      });
      return;
    }
    const db = readLocalDB();
    db.users[currentUser.uid].displayName = cleanName;
    if (avatarColor) db.users[currentUser.uid].avatarColor = avatarColor;
    db.users[currentUser.uid].updatedAt = Date.now();
    writeLocalDB(db);
  }

  window.Backend = {
    AVATAR_COLORS,
    normalizeUsername,
    parseFirebaseConfig,
    getSavedFirebaseConfig,
    saveFirebaseConfig,
    init,
    register,
    login,
    quickDemoLogin,
    logout,
    findUserByUsername,
    sendFriendRequest,
    respondFriendRequest,
    createKhatmah,
    setReadingBookmark,
    toggleKhatmahJuz,
    bulkMarkJuzs,
    sendNudge,
    updateProfile,
    getMode: () => mode,
    getStatus: () => status,
    getCurrentUser: () => currentUser,
    onAuth: (cb) => { listeners.auth.add(cb); return () => listeners.auth.delete(cb); },
    onData: (cb) => { listeners.data.add(cb); return () => listeners.data.delete(cb); },
    onStatus: (cb) => { listeners.status.add(cb); return () => listeners.status.delete(cb); },
    onNudge: (cb) => { listeners.nudge.add(cb); return () => listeners.nudge.delete(cb); }
  };
})();
