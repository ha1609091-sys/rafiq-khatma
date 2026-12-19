// المنطق الرئيسي لرفيق الختمة v2 — ختمات القراءة، الحسابات والأصدقاء، التحدي، ومصحف المدينة
(function () {
  const PREFS_KEY = 'rafiq_v2_prefs';
  const toAr = (n) => window.QuranAPI.toArabicDigits(n);

  const defaultPrefs = {
    theme: 'cream', // white | cream | sepia | sage | dark
    mushafMode: 'image', // image | text
    zoom: 1,
    lastPage: 1,
    activeKhatmahId: '',
    autoTrackPage: false,
    nightInvertImage: true,
    showBookEdge: true
  };

  let prefs = { ...defaultPrefs, ...(window.AppStorage.getJSON(PREFS_KEY, {}) || {}) };
  let appData = { me: null, friends: [], friendRequests: [], khatmahs: [], nudges: [] };
  let currentView = 'dashboard';
  let currentJuzFilter = 'all';
  let currentPage = prefs.lastPage || 1;
  let currentPageData = null;
  let selectedAyah = null;
  let selectedRegColor = window.Backend.AVATAR_COLORS[0];
  let selectedProfileColor = window.Backend.AVATAR_COLORS[0];
  let pendingAddUsername = null;
  let touchStartX = 0;

  function savePrefs() {
    window.AppStorage.setJSON(PREFS_KEY, prefs);
  }

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  }

  function firstChar(name) {
    const clean = String(name || '').trim();
    return clean ? clean.charAt(0) : 'ق';
  }

  function fmtRelTime(ts) {
    if (!ts) return 'لم يبدأ بعد';
    const diff = Math.max(0, Date.now() - Number(ts));
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'الآن';
    if (min === 1) return 'منذ دقيقة';
    if (min === 2) return 'منذ دقيقتين';
    if (min < 11) return `منذ ${toAr(min)} دقائق`;
    if (min < 60) return `منذ ${toAr(min)} دقيقة`;
    const hr = Math.floor(min / 60);
    if (hr === 1) return 'منذ ساعة';
    if (hr < 11) return `منذ ${toAr(hr)} ساعات`;
    if (hr < 24) return `منذ ${toAr(hr)} ساعة`;
    const days = Math.floor(hr / 24);
    if (days === 1) return 'منذ يوم';
    if (days < 11) return `منذ ${toAr(days)} أيام`;
    return new Date(ts).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
  }

  function toast(msg, variant = '') {
    const stack = document.getElementById('toastContainer');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = `toast ${variant}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = '0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  async function copyText(str, okMsg) {
    try {
      await navigator.clipboard.writeText(str);
      toast(okMsg);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = str;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast(okMsg);
    }
  }

  function getActiveKhatmah() {
    const list = appData.khatmahs || [];
    if (!list.length) return null;
    const found = list.find((k) => k.id === prefs.activeKhatmahId);
    if (found) return found;
    prefs.activeKhatmahId = list[0].id;
    savePrefs();
    return list[0];
  }

  function countMemberJuz(member) {
    if (!member || !member.juzs) return 0;
    return Object.keys(member.juzs).filter((k) => member.juzs[k]).length;
  }

  function getTodayPages(user) {
    if (!user || !user.stats) return 0;
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return user.stats.lastReadDate === today ? (user.stats.pagesReadToday || 0) : 0;
  }

  // ===== Appearance & Options =====
  function applyVisualPrefs() {
    document.documentElement.setAttribute('data-theme', prefs.theme || 'cream');
    document.documentElement.style.setProperty('--mushaf-zoom', String(prefs.zoom || 1));
    document.body.classList.toggle('invert-mushaf-img', Boolean(prefs.nightInvertImage));
    document.body.classList.toggle('show-book-edge', Boolean(prefs.showBookEdge));

    document.querySelectorAll('.theme-swatch').forEach((b) => {
      b.classList.toggle('active', b.dataset.setTheme === prefs.theme);
    });
    const zoomEl = document.getElementById('zoomValueLabel');
    if (zoomEl) zoomEl.textContent = `${toAr(Math.round((prefs.zoom || 1) * 100))}%`;

    const autoT = document.getElementById('autoTrackPageToggle');
    const invT = document.getElementById('nightInvertImageToggle');
    const edgeT = document.getElementById('showBookEdgeToggle');
    if (autoT) autoT.checked = Boolean(prefs.autoTrackPage);
    if (invT) invT.checked = Boolean(prefs.nightInvertImage);
    if (edgeT) edgeT.checked = Boolean(prefs.showBookEdge);

    document.getElementById('modeImageBtn').classList.toggle('active', prefs.mushafMode === 'image');
    document.getElementById('modeTextBtn').classList.toggle('active', prefs.mushafMode === 'text');
    document.getElementById('mushafImageWrap').hidden = prefs.mushafMode !== 'image';
    document.getElementById('mushafTextWrap').hidden = prefs.mushafMode !== 'text';
  }

  function renderColorPicker(containerId, currentColor, onSelect) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = window.Backend.AVATAR_COLORS.map(
      (c) => `<button type="button" class="color-dot-btn ${c === currentColor ? 'active' : ''}" data-color="${c}" style="background:${c}" aria-label="لون"></button>`
    ).join('');
    el.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        onSelect(btn.dataset.color);
        renderColorPicker(containerId, btn.dataset.color, onSelect);
      });
    });
  }

  // ===== Navigation =====
  function switchView(name) {
    currentView = name;
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
    document.querySelectorAll('[data-nav]').forEach((b) => {
      if (b.classList.contains('nav-tab') || b.classList.contains('bottom-nav-item')) {
        b.classList.toggle('active', b.dataset.nav === name);
      }
    });
    if (name !== 'mushaf') {
      document.body.classList.remove('zen-mode');
      hideAyahBar();
    } else {
      loadMushafPage(currentPage);
    }
    if (name === 'profile') {
      refreshOfflineCounter();
      renderProfileView();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ===== Topbar =====
  function renderTopbar() {
    const me = appData.me;
    if (!me) return;
    document.getElementById('topbarAvatar').textContent = firstChar(me.displayName);
    document.getElementById('topbarAvatar').style.background = me.avatarColor || 'var(--primary)';
    document.getElementById('topbarUsername').textContent = `@${me.username}`;
    document.getElementById('topbarStreakCount').textContent = toAr((me.stats && me.stats.streakDays) || 0);

    const k = getActiveKhatmah();
    document.getElementById('topbarKhatmaLabel').textContent = k ? k.title : 'ابدأ ختمة قراءة';

    const reqCount = (appData.friendRequests || []).length;
    const badge = document.getElementById('friendsReqBadge');
    badge.hidden = reqCount === 0;
    badge.textContent = toAr(reqCount);

    const mode = window.Backend.getMode();
    const status = window.Backend.getStatus();
    const dot = document.getElementById('syncStatusDot');
    const lbl = document.getElementById('syncStatusLabel');
    const fBadge = document.getElementById('firebaseConnBadge');
    dot.className = 'status-dot';
    fBadge.className = 'conn-badge';
    if (mode === 'local') {
      lbl.textContent = 'وضع محلي';
      fBadge.textContent = 'وضع محلي (تجريبي)';
    } else if (status === 'online') {
      dot.classList.add('online');
      lbl.textContent = 'متصل أونلاين';
      fBadge.classList.add('online');
      fBadge.textContent = 'متصل أونلاين (Firebase)';
    } else {
      dot.classList.add('error');
      lbl.textContent = 'تنبيه مزامنة';
      fBadge.classList.add('error');
      fBadge.textContent = 'تحقق من إعدادات Firebase';
    }
  }

  // ===== Dashboard & Challenge =====
  function renderDashboard() {
    const me = appData.me;
    if (!me) return;
    const khatmahs = appData.khatmahs || [];
    const activeK = getActiveKhatmah();

    const sel = document.getElementById('activeKhatmahSelect');
    if (khatmahs.length) {
      sel.innerHTML = khatmahs.map((k) => `<option value="${k.id}" ${activeK && k.id === activeK.id ? 'selected' : ''}>${esc(k.title)}</option>`).join('');
      sel.hidden = false;
    } else {
      sel.hidden = true;
    }

    const goal = activeK ? (activeK.goalPagesPerDay || 20) : 20;
    const todayPages = getTodayPages(me);
    const myMember = activeK && activeK.members && activeK.members[me.uid];
    const myPage = (myMember && (myMember.currentPage || (myMember.bookmark && myMember.bookmark.page))) || 1;
    const myJuzDone = countMemberJuz(myMember);

    document.getElementById('continueReadingLabel').textContent = myPage > 1 ? `كمّل من صفحة ${toAr(myPage)}` : 'ابدأ القراءة من ص ١';
    document.getElementById('raceGoalChip').textContent = `ورد اليوم: ${toAr(goal)} صفحة`;
    document.getElementById('mushafWirdPill').textContent = `ورد اليوم: ${toAr(todayPages)} / ${toAr(goal)} ص`;

    document.getElementById('dashboardStatsStrip').innerHTML = `
      <div class="mini-stat">
        <div class="mini-stat-label">ورد اليوم</div>
        <div class="mini-stat-value">${toAr(todayPages)} / ${toAr(goal)} ص</div>
      </div>
      <div class="mini-stat">
        <div class="mini-stat-label">سلسلة الاستمرار</div>
        <div class="mini-stat-value">🔥 ${toAr((me.stats && me.stats.streakDays) || 0)} يوم</div>
      </div>
      <div class="mini-stat">
        <div class="mini-stat-label">مكانك في الختمة</div>
        <div class="mini-stat-value">ص ${toAr(myPage)} · ${toAr(myJuzDone)}/٣٠ ج</div>
      </div>
      <div class="mini-stat">
        <div class="mini-stat-label">إجمالي صفحاتك</div>
        <div class="mini-stat-value">${toAr((me.stats && me.stats.totalPagesRead) || 0)} ص</div>
      </div>
    `;

    // Race Lanes
    const lanesEl = document.getElementById('raceLanes');
    const headlineEl = document.getElementById('raceHeadline');
    if (!activeK) {
      headlineEl.textContent = 'اعمل أول ختمة قراءة مع صديقك من زرار "+ ختمة جديدة" فوق وابدأوا السباق!';
      lanesEl.innerHTML = `<div class="empty-state">لا توجد ختمة نشطة بعد — أضف صديقك أو أنشئ ختمة جديدة الآن.</div>`;
    } else {
      const membersList = Object.entries(activeK.members || {}).map(([uid, m]) => {
        const prof = (activeK.memberProfiles && activeK.memberProfiles[uid]) || { uid, displayName: 'قارئ', username: 'user', avatarColor: '#1e6580' };
        const page = Number(m.currentPage || (m.bookmark && m.bookmark.page) || 1);
        const juzDone = countMemberJuz(m);
        return { uid, m, prof, page, juzDone };
      }).sort((a, b) => b.page - a.page || b.juzDone - a.juzDone);

      const leader = membersList[0];
      const meEntry = membersList.find((x) => x.uid === me.uid);
      if (membersList.length === 1) {
        headlineEl.textContent = `أنت في ${activeK.title} — عند صفحة ${toAr(myPage)}. أضف أصدقاءك للمنافسة معك!`;
      } else if (leader.uid === me.uid) {
        const second = membersList[1];
        const gap = Math.max(0, leader.page - second.page);
        headlineEl.textContent = gap > 0
          ? `أنت في المركز الأول 🏆 متقدم عن ${second.prof.displayName} بـ ${toAr(gap)} صفحة — استمر!`
          : `تعادل جميل في الصدارة مع ${second.prof.displayName} عند صفحة ${toAr(leader.page)}!`;
      } else {
        const gap = Math.max(0, leader.page - (meEntry ? meEntry.page : 1));
        headlineEl.textContent = `${leader.prof.displayName} متصدر عند صفحة ${toAr(leader.page)} — باقي ${toAr(gap)} صفحة وتلحقه!`;
      }

      lanesEl.innerHTML = membersList.map((entry, idx) => {
        const pct = Math.min(100, Math.round((entry.page / 604) * 100));
        const isMe = entry.uid === me.uid;
        const meta = window.QuranAPI.getPageMeta(entry.page);
        const rankLabel = idx === 0 ? '🥇 الأول' : idx === 1 ? '🥈 الثاني' : `#${toAr(idx + 1)}`;
        const color = entry.prof.avatarColor || (isMe ? '#145a47' : '#1e6580');
        return `
          <div class="race-lane">
            <div class="race-lane-top">
              <div class="lane-user">
                <div class="user-avatar-sm" style="background:${color}">${esc(firstChar(entry.prof.displayName))}</div>
                <div>
                  <div class="lane-name">${esc(entry.prof.displayName)} ${isMe ? '(أنت)' : ''} <span class="rank-badge">${rankLabel}</span></div>
                  <div class="lane-meta">صفحة ${toAr(entry.page)} / ٦٠٤ · ${esc(meta.surah.name)} · ${toAr(entry.juzDone)} أجزاء مكتملة</div>
                </div>
              </div>
              <div class="lane-actions">
                <button class="btn btn-outline btn-sm" type="button" data-open-page="${entry.page}">افتح ص ${toAr(entry.page)}</button>
                ${!isMe ? `<button class="btn btn-gold btn-sm" type="button" data-nudge-uid="${entry.uid}" data-nudge-name="${esc(entry.prof.displayName)}">شجّعه 💪</button>` : ''}
              </div>
            </div>
            <div class="race-track-bar">
              <div class="race-track-fill" style="width:${Math.max(2, pct)}%; background:${color}"></div>
              <div class="race-runner" style="right:calc(${Math.max(2, pct)}% - 9px); background:${color}"></div>
            </div>
            <div class="race-scale">
              <span>بداية المصحف (ص ١)</span>
              <span>${toAr(pct)}%</span>
              <span>الختم (ص ٦٠٤)</span>
            </div>
          </div>
        `;
      }).join('');

      lanesEl.querySelectorAll('[data-open-page]').forEach((b) => {
        b.addEventListener('click', () => {
          currentPage = Number(b.dataset.openPage) || 1;
          switchView('mushaf');
        });
      });
      lanesEl.querySelectorAll('[data-nudge-uid]').forEach((b) => {
        b.addEventListener('click', async () => {
          await window.Backend.sendNudge(
            b.dataset.nudgeUid,
            `${me.displayName} بيشجعك: يلا نقرا وردنا النهارده ونكمل التحدي!`,
            activeK.id
          );
          toast(`تم إرسال تشجيع لـ ${b.dataset.nudgeName}!`, 'gold');
        });
      });
    }

    // Friends Challenge Leaderboard
    const rivals = [me, ...(appData.friends || [])].sort((a, b) => {
      const ja = (a.stats && a.stats.totalJuzCompleted) || 0;
      const jb = (b.stats && b.stats.totalJuzCompleted) || 0;
      if (jb !== ja) return jb - ja;
      return ((b.stats && b.stats.totalPagesRead) || 0) - ((a.stats && a.stats.totalPagesRead) || 0);
    });

    document.getElementById('leaderboardList').innerHTML = rivals.map((u, idx) => {
      const isMe = u.uid === me.uid;
      const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : toAr(idx + 1);
      const st = u.stats || {};
      return `
        <div class="lb-row ${isMe ? 'is-me' : ''}">
          <div class="lb-left">
            <span class="lb-rank">${medal}</span>
            <div class="user-avatar-sm" style="background:${u.avatarColor || '#145a47'}">${esc(firstChar(u.displayName))}</div>
            <div class="lb-info">
              <span class="lb-name">${esc(u.displayName)} ${isMe ? '(أنت)' : ''}</span>
              <span class="lb-sub">@${esc(u.username)}</span>
            </div>
          </div>
          <div class="lb-right">
            <div class="lb-score">
              ${toAr(st.totalJuzCompleted || 0)} جزء
              <small>${toAr(st.totalPagesRead || 0)} ص · 🔥 ${toAr(st.streakDays || 0)}</small>
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Motivational Badges
    const st = me.stats || {};
    const badges = [
      { icon: '🌱', title: 'بداية طيبة', desc: 'اقرأ أول صفحة', earned: (st.totalPagesRead || 0) >= 1 },
      { icon: '🔥', title: 'قارئ مثابر', desc: '٣ أيام متتالية', earned: (st.streakDays || 0) >= 3 },
      { icon: '📘', title: 'أتممت جزءاً', desc: 'أكمل جزءاً كاملاً', earned: (st.totalJuzCompleted || 0) >= 1 },
      { icon: '🌟', title: 'أسبوع من نور', desc: '٧ أيام متتالية', earned: (st.streakDays || 0) >= 7 },
      { icon: '🌙', title: 'نصف المصحف', desc: 'أكمل ١٥ جزءاً', earned: (st.totalJuzCompleted || 0) >= 15 },
      { icon: '👑', title: 'بطل الختمة', desc: 'أكمل ٣٠ جزءاً', earned: (st.totalJuzCompleted || 0) >= 30 }
    ];
    document.getElementById('badgesGrid').innerHTML = badges.map((b) => `
      <div class="badge-tile ${b.earned ? 'earned' : ''}">
        <div class="badge-icon">${b.icon}</div>
        <div class="badge-title">${b.title}</div>
        <div class="badge-desc">${b.desc}</div>
      </div>
    `).join('');

    // Activity Feed
    const actEl = document.getElementById('dashboardActivityList');
    const acts = activeK && activeK.activity ? Object.values(activeK.activity).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 8) : [];
    if (!acts.length) {
      actEl.innerHTML = `<div class="empty-state">لا توجد تحديثات قراءة بعد.</div>`;
    } else {
      actEl.innerHTML = acts.map((a) => {
        const prof = activeK.memberProfiles && activeK.memberProfiles[a.uid];
        const color = (prof && prof.avatarColor) || '#b88e38';
        return `
          <div class="activity-item">
            <div class="activity-dot" style="background:${color}">${a.type === 'juz_done' ? '✓' : '📖'}</div>
            <div>
              <div class="activity-text">${esc(a.text)}</div>
              <div class="activity-time">${fmtRelTime(a.at)}</div>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  // ===== Mushaf (Printed Madinah Pages + Uthmani Text + Options) =====
  function populateMushafSelects() {
    document.getElementById('surahSelect').innerHTML = window.QURAN_SURAHS.map(
      (s) => `<option value="${s.page}">${toAr(s.n)}. ${esc(s.name)}</option>`
    ).join('');
    document.getElementById('juzSelect').innerHTML = window.QURAN_JUZS.map(
      (j) => `<option value="${j.startPage}">${j.title}</option>`
    ).join('');
    document.getElementById('hizbSelect').innerHTML = (window.QURAN_HIZBS || []).map(
      (h) => `<option value="${h.startPage}">الحزب ${toAr(h.n)}</option>`
    ).join('');
    document.getElementById('bulkUntilSelect').innerHTML =
      `<option value="">تحديد سريع من ١ إلى…</option>` +
      window.QURAN_JUZS.map((j) => `<option value="${j.n}">حتى ${j.title}</option>`).join('');
  }

  function renderFriendsOnMushafStrip(pageNum) {
    const strip = document.getElementById('friendsBmStrip');
    const activeK = getActiveKhatmah();
    if (!activeK || !appData.me) {
      strip.innerHTML = '';
      return;
    }
    const items = Object.entries(activeK.members || {}).map(([uid, m]) => {
      const prof = (activeK.memberProfiles && activeK.memberProfiles[uid]) || { displayName: 'قارئ', avatarColor: '#1e6580' };
      const p = Number(m.currentPage || (m.bookmark && m.bookmark.page) || 1);
      const isMe = uid === appData.me.uid;
      const same = p === pageNum;
      return `<button type="button" class="bm-pill-jump ${same ? 'same-page' : ''}" data-bm-jump="${p}">
        <span class="bm-pill-dot" style="background:${prof.avatarColor || '#145a47'}"></span>
        <span>${isMe ? 'فاصلي' : esc(prof.displayName)}: ص ${toAr(p)}${same && !isMe ? ' (هنا الآن!)' : ''}</span>
      </button>`;
    });
    strip.innerHTML = items.join('');
    strip.querySelectorAll('[data-bm-jump]').forEach((b) => {
      b.addEventListener('click', () => loadMushafPage(Number(b.dataset.bmJump)));
    });
  }

  async function loadMushafPage(pageNum, userTriggered = false) {
    const prev = currentPage;
    const p = Math.max(1, Math.min(604, Number(pageNum) || 1));
    currentPage = p;
    prefs.lastPage = p;
    savePrefs();
    hideAyahBar();

    const meta = window.QuranAPI.getPageMeta(p);
    document.getElementById('pageNumberInput').value = p;
    document.getElementById('surahSelect').value = String(meta.surah.page);
    document.getElementById('juzSelect').value = String(meta.juz.startPage);
    if (meta.hizb) document.getElementById('hizbSelect').value = String(meta.hizb.startPage);

    document.getElementById('prevPageBtn').disabled = p <= 1;
    document.getElementById('nextPageBtn').disabled = p >= 604;
    document.getElementById('mobilePrevPageBtn').disabled = p <= 1;
    document.getElementById('mobileNextPageBtn').disabled = p >= 604;

    const activeK = getActiveKhatmah();
    const myM = activeK && appData.me && activeK.members[appData.me.uid];
    const juzDone = Boolean(myM && myM.juzs && myM.juzs[meta.juz.n]);
    const mobileMark = document.getElementById('mobileMarkJuzBtn');
    mobileMark.textContent = juzDone ? `✓ الجزء ${toAr(meta.juz.n)}` : `تمم الجزء ${toAr(meta.juz.n)}`;
    mobileMark.dataset.juzNum = String(meta.juz.n);

    renderFriendsOnMushafStrip(p);

    if (userTriggered && prefs.autoTrackPage && activeK && p > prev) {
      window.Backend.setReadingBookmark(activeK.id, {
        page: p, juz: meta.juz.n, surahNumber: meta.surah.n, surahName: meta.surah.name
      }, prev);
    }

    if (prefs.mushafMode === 'image') {
      document.getElementById('imgHeaderJuz').textContent = meta.juz.title;
      document.getElementById('imgHeaderHizb').textContent = meta.hizb ? `الحزب ${toAr(meta.hizb.n)}` : '';
      document.getElementById('imgHeaderSurah').textContent = meta.surah.name;
      document.getElementById('imgFooterPage').textContent = toAr(p);

      const img = document.getElementById('mushafPageImg');
      const loader = document.getElementById('mushafImgLoader');
      const urls = window.QuranAPI.getPageImageUrls(p);
      let attempt = 0;

      loader.hidden = false;
      img.style.opacity = '0.25';

      img.onload = () => {
        if (currentPage !== p) return;
        loader.hidden = true;
        img.style.opacity = '1';
        window.QuranAPI.preloadImagePages(p);
      };
      img.onerror = () => {
        if (currentPage !== p) return;
        attempt++;
        if (attempt < urls.length) {
          img.src = urls[attempt];
        } else {
          loader.innerHTML = `<p>تعذر تحميل صورة الصفحة — جرّب التحويل لوضع "نص عثماني".</p>`;
        }
      };
      img.src = urls[0];
    } else {
      const body = document.getElementById('mushafBody');
      document.getElementById('pageHeaderJuz').textContent = meta.juz.title;
      document.getElementById('pageHeaderSurah').textContent = meta.surah.name;
      document.getElementById('pageFooterNumber').textContent = toAr(p);
      body.innerHTML = `<div class="mushaf-loading"><div class="spinner"></div><p>جاري تحميل الصفحة ${toAr(p)}…</p></div>`;
      try {
        const data = await window.QuranAPI.fetchPage(p);
        if (currentPage !== p) return;
        currentPageData = data;
        renderTextPage(data);
        window.QuranAPI.prefetchAround(p);
      } catch {
        body.innerHTML = `<div class="mushaf-loading"><p>تعذر تحميل الصفحة حالياً — تأكد من الاتصال أو حمّل النص أوفلاين.</p></div>`;
      }
    }
  }

  function renderTextPage(data) {
    const activeK = getActiveKhatmah();
    const myBm = activeK && appData.me && activeK.members[appData.me.uid] && activeK.members[appData.me.uid].bookmark;
    const bmIcon = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 3a2 2 0 0 0-2 2v16l8-4 8 4V5a2 2 0 0 0-2-2H6z"/></svg>`;

    let html = '';
    let lastSurah = null;
    for (const a of data.ayahs) {
      if (a.numberInSurah === 1 && a.surahNumber !== lastSurah) {
        html += `<div class="surah-banner"><span class="surah-banner-meta">${a.revelationType}</span><span class="surah-banner-title">${esc(a.surahName)}</span><span class="surah-banner-meta">${toAr(a.surahAyahCount)} آية</span></div>`;
        if (a.surahNumber !== 1 && a.surahNumber !== 9) {
          html += `<div class="bismillah-line">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>`;
        }
      }
      lastSurah = a.surahNumber;
      const isMine = myBm && myBm.surahNumber === a.surahNumber && myBm.ayahNumber === a.numberInSurah;
      const tag = isMine ? `<span class="bm-tag">${bmIcon}<span>فاصلي</span></span>` : '';
      const sajda = a.sajda && !a.text.includes('۩') ? '<span style="color:var(--gold)">۩</span>' : '';
      html += `<span class="ayah-span ${isMine ? 'bm-mine' : ''}" data-s="${a.surahNumber}" data-a="${a.numberInSurah}" data-p="${a.page}" data-j="${a.juz}" data-sn="${esc(a.surahName)}">${esc(a.text)}${sajda}<span class="ayah-end">﴿${toAr(a.numberInSurah)}﴾</span>${tag}</span> `;
    }

    const body = document.getElementById('mushafBody');
    body.innerHTML = html;
    body.querySelectorAll('.ayah-span').forEach((el) => {
      el.addEventListener('click', () => {
        body.querySelectorAll('.ayah-span.selected').forEach((n) => n.classList.remove('selected'));
        el.classList.add('selected');
        const found = data.ayahs.find((x) => x.surahNumber === Number(el.dataset.s) && x.numberInSurah === Number(el.dataset.a));
        selectedAyah = {
          surahNumber: Number(el.dataset.s),
          ayahNumber: Number(el.dataset.a),
          page: Number(el.dataset.p),
          juz: Number(el.dataset.j),
          surahName: el.dataset.sn,
          text: found ? found.text : ''
        };
        document.getElementById('selectedAyahRef').textContent = `${selectedAyah.surahName} — آية ${toAr(selectedAyah.ayahNumber)}`;
        document.getElementById('selectedAyahMeta').textContent = `صفحة ${toAr(selectedAyah.page)} · ${window.QURAN_JUZS[selectedAyah.juz - 1].title}`;
        document.getElementById('ayahActionBar').hidden = false;
      });
    });
  }

  function hideAyahBar() {
    document.getElementById('ayahActionBar').hidden = true;
    document.querySelectorAll('.ayah-span.selected').forEach((n) => n.classList.remove('selected'));
    selectedAyah = null;
  }

  // ===== 30 Juz Tracker =====
  function renderJuzView() {
    const activeK = getActiveKhatmah();
    const overview = document.getElementById('juzOverviewCard');
    const grid = document.getElementById('juzGrid');
    if (!activeK || !appData.me) {
      overview.innerHTML = `<div class="empty-state">اختر أو أنشئ ختمة أولاً لمتابعة الأجزاء.</div>`;
      grid.innerHTML = '';
      return;
    }

    document.getElementById('juzViewSubtitle').textContent = `الختمة النشطة: ${activeK.title} — اضغط على أي جزء لتحديث قراءتك فوراً.`;
    const members = Object.entries(activeK.members || {});
    overview.innerHTML = `<div class="juz-overview-bars">` + members.map(([uid, m]) => {
      const prof = (activeK.memberProfiles && activeK.memberProfiles[uid]) || { displayName: 'قارئ', avatarColor: '#145a47' };
      const cnt = countMemberJuz(m);
      return `<div>
        <div class="bar-block-head"><span>${esc(prof.displayName)} ${uid === appData.me.uid ? '(أنت)' : ''}</span><span>${toAr(cnt)} / ٣٠ (${toAr(Math.round((cnt / 30) * 100))}%)</span></div>
        <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${(cnt / 30) * 100}%; background:${prof.avatarColor || 'var(--primary)'}"></div></div>
      </div>`;
    }).join('') + `</div>`;

    const myM = activeK.members[appData.me.uid] || { juzs: {} };
    const others = members.filter(([uid]) => uid !== appData.me.uid);

    const list = window.QURAN_JUZS.filter((j) => {
      const mDone = Boolean(myM.juzs && myM.juzs[j.n]);
      const anyFriendDone = others.some(([, om]) => om.juzs && om.juzs[j.n]);
      if (currentJuzFilter === 'pending') return !mDone;
      if (currentJuzFilter === 'done') return mDone;
      if (currentJuzFilter === 'shared') return mDone && anyFriendDone;
      return true;
    });

    grid.innerHTML = list.map((j) => {
      const mDone = Boolean(myM.juzs && myM.juzs[j.n]);
      const friendChips = others.map(([uid, om]) => {
        const prof = (activeK.memberProfiles && activeK.memberProfiles[uid]) || { displayName: 'صديق' };
        const d = Boolean(om.juzs && om.juzs[j.n]);
        return `<span class="juz-chip ${d ? 'friend' : ''}">${esc(prof.displayName.split(' ')[0])}: ${d ? '✓' : '—'}</span>`;
      }).join('');
      return `
        <article class="juz-card ${mDone ? 'mine-done' : ''}">
          <div class="juz-card-head">
            <div>
              <div class="juz-title">${j.title}</div>
              <div class="juz-range">${esc(j.startSurahName)} · ص ${toAr(j.startPage)}–${toAr(j.endPage)}</div>
            </div>
            <div class="juz-number-badge">${toAr(j.n)}</div>
          </div>
          <div class="juz-status-chips">
            <span class="juz-chip ${mDone ? 'mine' : ''}">${mDone ? '✓ قرأته' : 'لم يُقرأ'}</span>
            ${friendChips}
          </div>
          <div class="juz-card-actions">
            <button class="juz-toggle-btn ${mDone ? 'done' : ''}" type="button" data-toggle-juz="${j.n}">${mDone ? '✓ مكتمل' : 'تمت القراءة'}</button>
            <button class="juz-read-btn" type="button" data-read-juz="${j.startPage}">اقرأ</button>
          </div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('[data-toggle-juz]').forEach((b) => {
      b.addEventListener('click', async () => {
        const jn = Number(b.dataset.toggleJuz);
        const nowDone = !(myM.juzs && myM.juzs[jn]);
        await window.Backend.toggleKhatmahJuz(activeK.id, jn, nowDone);
        if (nowDone) toast(`ممتاز! تم تعليم ${window.QURAN_JUZS[jn - 1].title} كمقروء`);
      });
    });
    grid.querySelectorAll('[data-read-juz]').forEach((b) => {
      b.addEventListener('click', () => {
        currentPage = Number(b.dataset.readJuz);
        switchView('mushaf');
      });
    });
  }

  // ===== Friends View =====
  function renderFriendsView() {
    const me = appData.me;
    if (!me) return;

    const inviteUrl = `${location.origin}${location.pathname}?add=${encodeURIComponent(me.username)}`;
    document.getElementById('myUsernameCard').innerHTML = `
      <div>
        <div class="field-hint">اليوزرنيم الخاص بك — ابعته لأصحابك عشان يضيفوك</div>
        <span class="username-handle">@${esc(me.username)}</span>
      </div>
      <div class="btn-row">
        <button class="btn btn-outline btn-sm" id="copyMyUsernameBtn" type="button">نسخ اليوزرنيم</button>
        <button class="btn btn-primary btn-sm" id="copyMyInviteBtn" type="button">نسخ رابط إضافتي</button>
      </div>
    `;
    document.getElementById('copyMyUsernameBtn').addEventListener('click', () => copyText(`@${me.username}`, 'تم نسخ اليوزرنيم!'));
    document.getElementById('copyMyInviteBtn').addEventListener('click', () => copyText(inviteUrl, 'تم نسخ رابط إضافتك كصديق!'));

    // Friend Requests
    const reqs = appData.friendRequests || [];
    const reqCard = document.getElementById('friendRequestsCard');
    reqCard.hidden = reqs.length === 0;
    document.getElementById('friendRequestsList').innerHTML = reqs.map((r) => `
      <div class="friend-row">
        <div class="friend-info">
          <div class="user-avatar-sm" style="background:${r.user.avatarColor || '#1e6580'}">${esc(firstChar(r.user.displayName))}</div>
          <div>
            <div class="friend-name">${esc(r.user.displayName)}</div>
            <div class="friend-sub" style="direction:ltr;text-align:right">@${esc(r.user.username)}</div>
          </div>
        </div>
        <div class="btn-row">
          <button class="btn btn-primary btn-sm" type="button" data-accept-uid="${r.fromUid}">قبول ✓</button>
          <button class="btn btn-ghost btn-sm" type="button" data-reject-uid="${r.fromUid}">رفض</button>
        </div>
      </div>
    `).join('');

    reqCard.querySelectorAll('[data-accept-uid]').forEach((b) => {
      b.addEventListener('click', async () => {
        await window.Backend.respondFriendRequest(b.dataset.acceptUid, true);
        toast('تم قبول طلب الصداقة! تقدر تبدأ معاه ختمة الآن');
      });
    });
    reqCard.querySelectorAll('[data-reject-uid]').forEach((b) => {
      b.addEventListener('click', () => window.Backend.respondFriendRequest(b.dataset.rejectUid, false));
    });

    // Friends List
    const friends = appData.friends || [];
    document.getElementById('friendsCountLabel').textContent = toAr(friends.length);
    const listEl = document.getElementById('friendsList');
    if (!friends.length) {
      listEl.innerHTML = `<div class="empty-state">لسه ما ضفتش أصدقاء — ابحث فوق باليوزرنيم (في الوضع المحلي جرّب <code>@youssef</code>).</div>`;
      return;
    }

    listEl.innerHTML = friends.map((f) => {
      const st = f.stats || {};
      return `
        <div class="friend-row">
          <div class="friend-info">
            <div class="user-avatar-sm" style="background:${f.avatarColor || '#1e6580'}">${esc(firstChar(f.displayName))}</div>
            <div>
              <div class="friend-name">${esc(f.displayName)}</div>
              <div class="friend-sub"><span style="direction:ltr;display:inline-block">@${esc(f.username)}</span> · ${toAr(st.totalJuzCompleted || 0)} جزء · 🔥 ${toAr(st.streakDays || 0)} يوم</div>
            </div>
          </div>
          <div class="btn-row">
            <button class="btn btn-outline btn-sm" type="button" data-start-k-with="${f.uid}">+ ختمة معاه</button>
            <button class="btn btn-gold btn-sm" type="button" data-nudge-friend="${f.uid}" data-fname="${esc(f.displayName)}">تشجيع</button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-start-k-with]').forEach((b) => {
      b.addEventListener('click', () => openCreateKhatmahModal([b.dataset.startKWith]));
    });
    listEl.querySelectorAll('[data-nudge-friend]').forEach((b) => {
      b.addEventListener('click', async () => {
        await window.Backend.sendNudge(b.dataset.nudgeFriend, `${me.displayName} بعتلك تشجيع: يلا نكمل قراءة القرآن النهارده!`);
        toast(`تم إرسال تشجيع لـ ${b.dataset.fname}!`, 'gold');
      });
    });
  }

  // ===== Profile & Khatmahs View =====
  function renderProfileView() {
    const me = appData.me;
    if (!me) return;

    const kList = appData.khatmahs || [];
    const activeK = getActiveKhatmah();
    document.getElementById('myKhatmahsList').innerHTML = kList.length
      ? kList.map((k) => {
        const membersCount = Object.keys(k.members || {}).length;
        const isActive = activeK && k.id === activeK.id;
        return `
          <div class="khatmah-row ${isActive ? 'active' : ''}">
            <div>
              <strong>${esc(k.title)}</strong>
              <div class="field-hint">${toAr(membersCount)} مشاركين · ورد اليوم: ${toAr(k.goalPagesPerDay || 20)} صفحة</div>
            </div>
            <button class="btn ${isActive ? 'btn-primary' : 'btn-outline'} btn-sm" type="button" data-select-k="${k.id}">
              ${isActive ? 'نشطة حالياً ✓' : 'تفعيل'}
            </button>
          </div>
        `;
      }).join('')
      : `<div class="empty-state">لا توجد ختمات بعد — اضغط "+ ختمة جديدة مع صديق" للبدء.</div>`;

    document.querySelectorAll('[data-select-k]').forEach((b) => {
      b.addEventListener('click', () => {
        prefs.activeKhatmahId = b.dataset.selectK;
        savePrefs();
        renderAll();
        toast('تم التبديل للختمة المحددة');
      });
    });

    document.getElementById('profileNameInput').value = me.displayName;
    document.getElementById('profileUsernameReadonly').value = `@${me.username}`;
    document.getElementById('profileEmailReadonly').value = me.email || '';
    selectedProfileColor = me.avatarColor || window.Backend.AVATAR_COLORS[0];
    renderColorPicker('profileColorPicker', selectedProfileColor, (c) => { selectedProfileColor = c; });

    const savedCfg = window.Backend.getSavedFirebaseConfig();
    if (savedCfg && document.activeElement !== document.getElementById('firebaseConfigInput')) {
      document.getElementById('firebaseConfigInput').value = JSON.stringify(savedCfg, null, 2);
    }
  }

  function openCreateKhatmahModal(preselectUids = []) {
    const friends = appData.friends || [];
    const listEl = document.getElementById('createKFriendsChecklist');
    listEl.innerHTML = friends.length
      ? friends.map((f) => `
        <label class="check-item">
          <input type="checkbox" value="${f.uid}" ${preselectUids.includes(f.uid) ? 'checked' : ''} />
          <div class="user-avatar-sm" style="background:${f.avatarColor || '#1e6580'}; width:28px; height:28px; font-size:0.78rem;">${esc(firstChar(f.displayName))}</div>
          <span><strong>${esc(f.displayName)}</strong> <small style="color:var(--text-muted);direction:ltr;display:inline-block">@${esc(f.username)}</small></span>
        </label>
      `).join('')
      : `<div class="field-hint">تقدر تبدأ الختمة لوحدك دلوقتي وتضيف أصدقاء لاحقاً من تبويب الأصدقاء.</div>`;

    document.getElementById('newKTitle').value = '';
    document.getElementById('createKhatmahModal').hidden = false;
  }

  async function refreshOfflineCounter() {
    const count = await window.AppStorage.countCachedPages();
    const el = document.getElementById('offlineStatusText');
    if (!el) return;
    el.textContent = count >= 604
      ? '✓ نص المصحف كاملاً (٦٠٤ صفحة) محفوظ جاهز أوفلاين.'
      : count > 0 ? `محفوظ ${toAr(count)} من ٦٠٤ صفحة بدون نت.` : 'الصفحات اللي بتفتحها بتتحفظ تلقائياً.';
  }

  function renderAll() {
    if (!appData.me) return;
    renderTopbar();
    renderDashboard();
    renderJuzView();
    renderFriendsView();
    if (currentView === 'profile') renderProfileView();
    if (currentView === 'mushaf') renderFriendsOnMushafStrip(currentPage);
  }

  // ===== Event Wiring =====
  function bindEvents() {
    // Auth Tabs
    document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const isLogin = btn.dataset.authTab === 'login';
        document.querySelectorAll('[data-auth-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('loginForm').hidden = !isLogin;
        document.getElementById('registerForm').hidden = isLogin;
      });
    });

    renderColorPicker('regColorPicker', selectedRegColor, (c) => { selectedRegColor = c; });

    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.Backend.login({
          email: document.getElementById('loginEmail').value,
          password: document.getElementById('loginPassword').value
        });
      } catch (err) {
        toast(err.message || 'فشل تسجيل الدخول', 'error');
      }
    });

    document.getElementById('registerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.Backend.register({
          displayName: document.getElementById('regName').value,
          username: document.getElementById('regUsername').value,
          email: document.getElementById('regEmail').value,
          password: document.getElementById('regPassword').value,
          avatarColor: selectedRegColor
        });
        toast('أهلاً بيك في رفيق الختمة! 🎉');
      } catch (err) {
        toast(err.message || 'فشل إنشاء الحساب', 'error');
      }
    });

    document.getElementById('demoLoginAhmed').addEventListener('click', () => window.Backend.quickDemoLogin('ahmed'));
    document.getElementById('demoLoginMohamed').addEventListener('click', () => window.Backend.quickDemoLogin('mohamed'));

    // Firebase modal from Auth screen
    document.getElementById('openFirebaseFromAuth').addEventListener('click', () => {
      const saved = window.Backend.getSavedFirebaseConfig();
      if (saved) document.getElementById('modalFirebaseInput').value = JSON.stringify(saved, null, 2);
      document.getElementById('firebaseModal').hidden = false;
    });
    ['closeFirebaseModal', 'cancelFirebaseModal'].forEach((id) => {
      document.getElementById(id).addEventListener('click', () => { document.getElementById('firebaseModal').hidden = true; });
    });
    document.getElementById('saveModalFirebaseBtn').addEventListener('click', () => {
      const cfg = window.Backend.parseFirebaseConfig(document.getElementById('modalFirebaseInput').value);
      if (!cfg) return toast('كائن firebaseConfig غير صحيح (تأكد من وجود apiKey و databaseURL)', 'error');
      window.Backend.saveFirebaseConfig(cfg);
      location.reload();
    });

    // Global Navigation
    document.addEventListener('click', (e) => {
      const navBtn = e.target.closest('[data-nav]');
      if (navBtn) switchView(navBtn.dataset.nav);
    });
    document.getElementById('syncStatusBtn').addEventListener('click', () => {
      switchView('profile');
      setTimeout(() => document.getElementById('firebaseSettingsCard').scrollIntoView({ behavior: 'smooth' }), 150);
    });

    // Dashboard
    document.getElementById('activeKhatmahSelect').addEventListener('change', (e) => {
      prefs.activeKhatmahId = e.target.value;
      savePrefs();
      renderAll();
    });
    document.getElementById('newKhatmahHeroBtn').addEventListener('click', () => openCreateKhatmahModal());
    document.getElementById('openCreateKhatmahBtn').addEventListener('click', () => openCreateKhatmahModal());
    document.getElementById('continueReadingBtn').addEventListener('click', () => {
      const activeK = getActiveKhatmah();
      const myM = activeK && appData.me && activeK.members[appData.me.uid];
      currentPage = (myM && myM.currentPage) || prefs.lastPage || 1;
      switchView('mushaf');
    });

    // Create Khatmah Modal
    ['closeCreateKhatmahModal', 'cancelCreateKhatmahBtn'].forEach((id) => {
      document.getElementById(id).addEventListener('click', () => { document.getElementById('createKhatmahModal').hidden = true; });
    });
    document.getElementById('createKhatmahForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const checked = Array.from(document.querySelectorAll('#createKFriendsChecklist input:checked')).map((i) => i.value);
      const id = await window.Backend.createKhatmah({
        title: document.getElementById('newKTitle').value,
        goalPagesPerDay: document.getElementById('newKGoal').value,
        durationDays: document.getElementById('newKDays').value,
        memberUids: checked
      });
      prefs.activeKhatmahId = id;
      savePrefs();
      document.getElementById('createKhatmahModal').hidden = true;
      toast('تم إنشاء الختمة الجديدة بنجاح! يلا نبدأ القراءة 🏁', 'gold');
    });

    // Mushaf Mode & Controls
    document.getElementById('modeImageBtn').addEventListener('click', () => {
      prefs.mushafMode = 'image';
      savePrefs();
      applyVisualPrefs();
      loadMushafPage(currentPage);
    });
    document.getElementById('modeTextBtn').addEventListener('click', () => {
      prefs.mushafMode = 'text';
      savePrefs();
      applyVisualPrefs();
      loadMushafPage(currentPage);
    });
    document.getElementById('toggleReadingOptionsBtn').addEventListener('click', () => {
      const p = document.getElementById('readingOptionsPanel');
      p.hidden = !p.hidden;
    });
    document.querySelectorAll('.theme-swatch').forEach((b) => {
      b.addEventListener('click', () => {
        prefs.theme = b.dataset.setTheme;
        savePrefs();
        applyVisualPrefs();
      });
    });
    document.getElementById('zoomInBtn').addEventListener('click', () => {
      prefs.zoom = Math.min(2, Math.round(((prefs.zoom || 1) + 0.12) * 100) / 100);
      savePrefs(); applyVisualPrefs();
    });
    document.getElementById('zoomOutBtn').addEventListener('click', () => {
      prefs.zoom = Math.max(0.75, Math.round(((prefs.zoom || 1) - 0.12) * 100) / 100);
      savePrefs(); applyVisualPrefs();
    });
    document.getElementById('zoomResetBtn').addEventListener('click', () => {
      prefs.zoom = 1; savePrefs(); applyVisualPrefs();
    });
    document.getElementById('autoTrackPageToggle').addEventListener('change', (e) => {
      prefs.autoTrackPage = e.target.checked; savePrefs();
    });
    document.getElementById('nightInvertImageToggle').addEventListener('change', (e) => {
      prefs.nightInvertImage = e.target.checked; savePrefs(); applyVisualPrefs();
    });
    document.getElementById('showBookEdgeToggle').addEventListener('change', (e) => {
      prefs.showBookEdge = e.target.checked; savePrefs(); applyVisualPrefs();
    });

    document.getElementById('pageNumberInput').addEventListener('change', (e) => loadMushafPage(e.target.value, true));
    document.getElementById('surahSelect').addEventListener('change', (e) => loadMushafPage(e.target.value, true));
    document.getElementById('juzSelect').addEventListener('change', (e) => loadMushafPage(e.target.value, true));
    document.getElementById('hizbSelect').addEventListener('change', (e) => loadMushafPage(e.target.value, true));
    document.getElementById('prevPageBtn').addEventListener('click', () => loadMushafPage(currentPage - 1, true));
    document.getElementById('nextPageBtn').addEventListener('click', () => loadMushafPage(currentPage + 1, true));
    document.getElementById('mobilePrevPageBtn').addEventListener('click', () => loadMushafPage(currentPage - 1, true));
    document.getElementById('mobileNextPageBtn').addEventListener('click', () => loadMushafPage(currentPage + 1, true));
    document.getElementById('mobileMarkJuzBtn').addEventListener('click', async (e) => {
      const k = getActiveKhatmah();
      const jn = Number(e.currentTarget.dataset.juzNum);
      if (!k || !jn) return;
      const myM = k.members[appData.me.uid];
      await window.Backend.toggleKhatmahJuz(k.id, jn, !(myM && myM.juzs && myM.juzs[jn]));
    });

    document.getElementById('setPageBookmarkBtn').addEventListener('click', async () => {
      const k = getActiveKhatmah();
      if (!k) return toast('أنشئ ختمة أولاً لحفظ فاصل القراءة فيها', 'gold');
      const myM = k.members[appData.me.uid];
      const meta = window.QuranAPI.getPageMeta(currentPage);
      await window.Backend.setReadingBookmark(k.id, {
        page: currentPage, juz: meta.juz.n, surahNumber: meta.surah.n, surahName: meta.surah.name
      }, (myM && myM.currentPage) || 0);
      toast(`تم حفظ فاصل قراءتك عند صفحة ${toAr(currentPage)} — ظاهر الآن عند أصدقائك!`, 'gold');
    });

    document.getElementById('zenModeBtn').addEventListener('click', () => document.body.classList.add('zen-mode'));
    document.getElementById('zenExitBtn').addEventListener('click', () => document.body.classList.remove('zen-mode'));

    // Text Ayah Bar
    document.getElementById('saveAyahBookmarkBtn').addEventListener('click', async () => {
      if (!selectedAyah) return;
      const k = getActiveKhatmah();
      if (!k) return toast('أنشئ ختمة أولاً', 'gold');
      const myM = k.members[appData.me.uid];
      await window.Backend.setReadingBookmark(k.id, selectedAyah, (myM && myM.currentPage) || 0);
      toast(`تم حفظ فاصل قراءتك عند ${selectedAyah.surahName} آية ${toAr(selectedAyah.ayahNumber)}`, 'gold');
      hideAyahBar();
      if (currentPageData) renderTextPage(currentPageData);
    });
    document.getElementById('toggleAyahJuzBtn').addEventListener('click', async () => {
      if (!selectedAyah) return;
      const k = getActiveKhatmah();
      if (!k) return;
      const myM = k.members[appData.me.uid];
      await window.Backend.toggleKhatmahJuz(k.id, selectedAyah.juz, !(myM && myM.juzs && myM.juzs[selectedAyah.juz]));
      toast('تم تحديث حالة الجزء!');
    });
    document.getElementById('copyAyahBtn').addEventListener('click', () => {
      if (selectedAyah) copyText(`${selectedAyah.text} ﴿${selectedAyah.surahName}: ${toAr(selectedAyah.ayahNumber)}﴾`, 'تم نسخ الآية');
    });
    document.getElementById('closeAyahBarBtn').addEventListener('click', hideAyahBar);

    // Keyboard & Swipe
    document.addEventListener('keydown', (e) => {
      if (currentView !== 'mushaf' || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
      if (e.key === 'ArrowLeft') loadMushafPage(currentPage + 1, true);
      if (e.key === 'ArrowRight') loadMushafPage(currentPage - 1, true);
      if (e.key === 'Escape') { document.body.classList.remove('zen-mode'); hideAyahBar(); }
    });
    const mCard = document.getElementById('mushafPage');
    mCard.addEventListener('touchstart', (e) => { if (e.touches.length === 1) touchStartX = e.touches[0].clientX; }, { passive: true });
    mCard.addEventListener('touchend', (e) => {
      if (!e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) > 75) loadMushafPage(dx > 0 ? currentPage + 1 : currentPage - 1, true);
    }, { passive: true });

    // Juz Filters & Bulk
    document.querySelectorAll('.filter-pill').forEach((p) => {
      p.addEventListener('click', () => {
        document.querySelectorAll('.filter-pill').forEach((x) => x.classList.remove('active'));
        p.classList.add('active');
        currentJuzFilter = p.dataset.juzFilter;
        renderJuzView();
      });
    });
    document.getElementById('applyBulkBtn').addEventListener('click', async () => {
      const k = getActiveKhatmah();
      const val = Number(document.getElementById('bulkUntilSelect').value);
      if (!k || !val) return;
      await window.Backend.bulkMarkJuzs(k.id, val);
      toast(`تم تحديد الأجزاء من ١ حتى ${toAr(val)} كمقروءة!`);
      document.getElementById('bulkUntilSelect').value = '';
    });

    // Friend Search
    document.getElementById('friendSearchForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const query = document.getElementById('friendSearchInput').value;
      const out = document.getElementById('friendSearchResult');
      out.innerHTML = '';
      try {
        const found = await window.Backend.findUserByUsername(query);
        if (!found) {
          out.innerHTML = `<div class="empty-state">لم يتم العثور على مستخدم بهذا اليوزرنيم.</div>`;
          return;
        }
        const isMe = found.uid === appData.me.uid;
        const already = (appData.friends || []).some((f) => f.uid === found.uid);
        out.innerHTML = `
          <div class="friend-row">
            <div class="friend-info">
              <div class="user-avatar-sm" style="background:${found.avatarColor || '#1e6580'}">${esc(firstChar(found.displayName))}</div>
              <div>
                <div class="friend-name">${esc(found.displayName)}</div>
                <div class="friend-sub" style="direction:ltr;text-align:right">@${esc(found.username)}</div>
              </div>
            </div>
            <div>
              ${isMe ? '<span class="juz-chip">هذا حسابك</span>' : already ? '<span class="juz-chip mine">صديقك بالفعل ✓</span>' : `<button class="btn btn-primary btn-sm" id="sendFriendReqBtn" type="button">+ إرسال طلب صداقة</button>`}
            </div>
          </div>
        `;
        const sendBtn = document.getElementById('sendFriendReqBtn');
        if (sendBtn) {
          sendBtn.addEventListener('click', async () => {
            try {
              await window.Backend.sendFriendRequest(found.uid);
              sendBtn.disabled = true;
              sendBtn.textContent = 'تم الإرسال ✓';
              toast(`تم إرسال طلب صداقة إلى @${found.username}!`);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    // Profile Save & Logout
    document.getElementById('profileForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.Backend.updateProfile({
          displayName: document.getElementById('profileNameInput').value,
          avatarColor: selectedProfileColor
        });
        toast('تم تحديث بيانات حسابك بنجاح!');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    document.getElementById('logoutBtn').addEventListener('click', () => window.Backend.logout());

    // Offline Quran Download
    document.getElementById('downloadFullQuranBtn').addEventListener('click', async () => {
      const btn = document.getElementById('downloadFullQuranBtn');
      const wrap = document.getElementById('offlineProgressWrap');
      const fill = document.getElementById('offlineProgressFill');
      const textEl = document.getElementById('offlineStatusText');
      btn.disabled = true;
      wrap.hidden = false;
      try {
        await window.QuranAPI.downloadFullQuran(({ percent, text }) => {
          fill.style.width = `${percent}%`;
          textEl.textContent = text;
        });
        toast('تم تحميل نص المصحف كاملاً للقراءة بدون نت!');
      } catch (err) {
        toast(err.message || 'فشل التحميل', 'error');
      } finally {
        btn.disabled = false;
        refreshOfflineCounter();
      }
    });

    // Firebase Save / Clear
    document.getElementById('saveFirebaseConfigBtn').addEventListener('click', () => {
      const cfg = window.Backend.parseFirebaseConfig(document.getElementById('firebaseConfigInput').value);
      if (!cfg) return toast('الصق كائن firebaseConfig كامل يحتوي على apiKey و databaseURL', 'error');
      window.Backend.saveFirebaseConfig(cfg);
      location.reload();
    });
    document.getElementById('clearFirebaseConfigBtn').addEventListener('click', () => {
      window.Backend.saveFirebaseConfig(null);
      location.reload();
    });
  }

  // ===== Boot =====
  async function init() {
    applyVisualPrefs();
    populateMushafSelects();
    bindEvents();

    const params = new URLSearchParams(window.location.search);
    pendingAddUsername = params.get('add');

    window.Backend.onStatus(() => {
      if (appData.me) renderTopbar();
      document.getElementById('demoLoginBox').hidden = window.Backend.getMode() !== 'local';
    });

    window.Backend.onNudge((n) => {
      toast(n.message || `${n.fromName} بعتلك تشجيع!`, 'gold');
    });

    window.Backend.onAuth((user) => {
      const authScreen = document.getElementById('authScreen');
      const mainApp = document.getElementById('mainApp');
      if (user) {
        appData.me = user;
        authScreen.hidden = true;
        mainApp.hidden = false;
        document.getElementById('demoLoginBox').hidden = window.Backend.getMode() !== 'local';
        if (pendingAddUsername) {
          switchView('friends');
          document.getElementById('friendSearchInput').value = '@' + pendingAddUsername;
          document.getElementById('friendSearchForm').dispatchEvent(new Event('submit'));
          pendingAddUsername = null;
        }
      } else {
        appData = { me: null, friends: [], friendRequests: [], khatmahs: [], nudges: [] };
        authScreen.hidden = false;
        mainApp.hidden = true;
        document.getElementById('demoLoginBox').hidden = window.Backend.getMode() !== 'local';
      }
    });

    window.Backend.onData((snapshot) => {
      appData = snapshot;
      renderAll();
    });

    await window.Backend.init();
    refreshOfflineCounter();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
