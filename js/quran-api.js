// جلب وتنسيق صفحات المصحف العثماني من Al-Quran Cloud مع كاش أوفلاين
(function () {
  const API_BASE = 'https://api.alquran.cloud/v1';
  const memoryCache = new Map();

  // Matches both بِسْمِ and بِّسْمِ (used in surahs 95 & 97 in Uthmani script)
  const BISMILLAH_RE = /^\uFEFF?ب[\u064E-\u0655]*سْمِ\s+ٱللَّهِ\s+ٱلرَّحْمَٰنِ\s+ٱلرَّحِيمِ\s*/;

  const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

  function toArabicDigits(num) {
    return String(num).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)]);
  }

  function cleanAyahText(text, surahNumber, numberInSurah) {
    let cleaned = String(text || '').replace(/^\uFEFF/, '');
    if (numberInSurah === 1 && surahNumber !== 1 && surahNumber !== 9) {
      cleaned = cleaned.replace(BISMILLAH_RE, '');
    }
    return cleaned.trim();
  }

  function normalizePageData(rawPage) {
    const ayahs = (rawPage.ayahs || []).map((a) => ({
      number: a.number,
      numberInSurah: a.numberInSurah,
      juz: a.juz,
      page: a.page,
      hizbQuarter: a.hizbQuarter,
      sajda: Boolean(a.sajda && (a.sajda === true || a.sajda.obligatory || a.sajda.recommended)),
      surahNumber: a.surah.number,
      surahName: a.surah.name,
      revelationType: a.surah.revelationType === 'Meccan' ? 'مكية' : 'مدنية',
      surahAyahCount: a.surah.numberOfAyahs,
      text: cleanAyahText(a.text, a.surah.number, a.numberInSurah)
    }));

    return {
      page: Number(rawPage.number || (ayahs[0] && ayahs[0].page) || 1),
      juz: ayahs[0] ? ayahs[0].juz : 1,
      ayahs
    };
  }

  async function fetchPage(pageNum) {
    const p = Math.max(1, Math.min(604, Number(pageNum) || 1));

    if (memoryCache.has(p)) {
      return memoryCache.get(p);
    }

    const cached = await window.AppStorage.getPageCache(p);
    if (cached && Array.isArray(cached.ayahs) && cached.ayahs.length) {
      memoryCache.set(p, cached);
      return cached;
    }

    const res = await fetch(`${API_BASE}/page/${p}/quran-uthmani`);
    if (!res.ok) {
      throw new Error('تعذر تحميل الصفحة من الخادم');
    }
    const json = await res.json();
    if (!json || json.code !== 200 || !json.data) {
      throw new Error('البيانات الواردة غير مكتملة');
    }

    const normalized = normalizePageData(json.data);
    memoryCache.set(p, normalized);
    window.AppStorage.setPageCache(p, normalized);
    return normalized;
  }

  function prefetchAround(pageNum) {
    [pageNum + 1, pageNum - 1].forEach((p) => {
      if (p >= 1 && p <= 604 && !memoryCache.has(p)) {
        fetchPage(p).catch(() => {});
      }
    });
  }

  async function downloadFullQuran(onProgress) {
    if (onProgress) onProgress({ stage: 'fetch', percent: 10, text: 'جاري تحميل المصحف الكريم كاملاً…' });
    const res = await fetch(`${API_BASE}/quran/quran-uthmani`);
    if (!res.ok) throw new Error('فشل التحميل — تأكد من اتصال الإنترنت');
    const json = await res.json();
    if (!json || json.code !== 200 || !json.data || !Array.isArray(json.data.surahs)) {
      throw new Error('بيانات المصحف غير مكتملة');
    }

    if (onProgress) onProgress({ stage: 'parse', percent: 45, text: 'جاري ترتيب الصفحات الـ ٦٠٤…' });
    const pagesMap = {};
    for (const s of json.data.surahs) {
      const revType = s.revelationType === 'Meccan' ? 'مكية' : 'مدنية';
      for (const a of s.ayahs) {
        const p = Number(a.page);
        if (!pagesMap[p]) {
          pagesMap[p] = { page: p, juz: a.juz, ayahs: [] };
        }
        pagesMap[p].ayahs.push({
          number: a.number,
          numberInSurah: a.numberInSurah,
          juz: a.juz,
          page: p,
          hizbQuarter: a.hizbQuarter,
          sajda: Boolean(a.sajda && (a.sajda === true || a.sajda.obligatory || a.sajda.recommended)),
          surahNumber: s.number,
          surahName: s.name,
          revelationType: revType,
          surahAyahCount: s.ayahs.length,
          text: cleanAyahText(a.text, s.number, a.numberInSurah)
        });
      }
    }

    await window.AppStorage.setManyPages(pagesMap, (done, total) => {
      const pct = 45 + Math.round((done / total) * 55);
      if (onProgress) {
        onProgress({ stage: 'save', percent: pct, text: `جاري الحفظ أوفلاين (${toArabicDigits(done)} / ${toArabicDigits(total)})…` });
      }
    });

    Object.keys(pagesMap).forEach((k) => memoryCache.set(Number(k), pagesMap[k]));
    if (onProgress) onProgress({ stage: 'done', percent: 100, text: 'تم تحميل المصحف كاملاً بنجاح!' });
    return true;
  }

  function clearMemoryCache() {
    memoryCache.clear();
  }

  function getPageImageUrls(pageNum) {
    const p = Math.max(1, Math.min(604, Number(pageNum) || 1));
    const padded = String(p).padStart(3, '0');
    return [
      `https://android.quran.com/data/width_1024/page${padded}.png`,
      `https://quran.islam-db.com/public/data/pages/quranpages_1024/images/page${padded}.png`
    ];
  }

  function getPageMeta(pageNum) {
    const p = Math.max(1, Math.min(604, Number(pageNum) || 1));
    const juz = window.QURAN_JUZS.find((j) => p >= j.startPage && p <= j.endPage) || window.QURAN_JUZS[0];
    let surah = window.QURAN_SURAHS[0];
    for (const s of window.QURAN_SURAHS) {
      if (s.page <= p) surah = s;
      else break;
    }
    let hizb = window.QURAN_HIZBS && window.QURAN_HIZBS[0];
    if (window.QURAN_HIZBS) {
      for (const h of window.QURAN_HIZBS) {
        if (h.startPage <= p) hizb = h;
        else break;
      }
    }
    return { page: p, juz, surah, hizb };
  }

  function preloadImagePages(pageNum) {
    [pageNum + 1, pageNum - 1].forEach((p) => {
      if (p >= 1 && p <= 604) {
        const img = new Image();
        img.src = getPageImageUrls(p)[0];
      }
    });
  }

  window.QuranAPI = {
    fetchPage,
    prefetchAround,
    downloadFullQuran,
    clearMemoryCache,
    toArabicDigits,
    getPageImageUrls,
    getPageMeta,
    preloadImagePages
  };
})();
