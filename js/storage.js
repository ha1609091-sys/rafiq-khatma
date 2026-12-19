// التخزين المحلي (localStorage للإعدادات + IndexedDB لصفحات المصحف أوفلاين)
(function () {
  const DB_NAME = 'rafiq_khatma_db';
  const DB_VERSION = 1;
  const STORE_PAGES = 'pages';

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PAGES)) {
          db.createObjectStore(STORE_PAGES);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  async function getPageCache(pageNum) {
    const db = await openDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_PAGES, 'readonly');
        const req = tx.objectStore(STORE_PAGES).get(Number(pageNum));
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function setPageCache(pageNum, data) {
    const db = await openDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_PAGES, 'readwrite');
        tx.objectStore(STORE_PAGES).put(data, Number(pageNum));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function setManyPages(pagesMap, onProgress) {
    const db = await openDB();
    if (!db) return false;
    const keys = Object.keys(pagesMap).map(Number).sort((a, b) => a - b);
    const total = keys.length;
    const chunkSize = 40;

    for (let i = 0; i < total; i += chunkSize) {
      const slice = keys.slice(i, i + chunkSize);
      await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_PAGES, 'readwrite');
          const store = tx.objectStore(STORE_PAGES);
          for (const k of slice) {
            store.put(pagesMap[k], k);
          }
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
      if (onProgress) onProgress(Math.min(i + chunkSize, total), total);
    }
    return true;
  }

  async function countCachedPages() {
    const db = await openDB();
    if (!db) return 0;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_PAGES, 'readonly');
        const req = tx.objectStore(STORE_PAGES).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      } catch {
        resolve(0);
      }
    });
  }

  async function clearPagesCache() {
    const db = await openDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_PAGES, 'readwrite');
        tx.objectStore(STORE_PAGES).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  // Safe localStorage helpers
  function getJSON(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function setJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch {
      return false;
    }
  }

  function remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }

  window.AppStorage = {
    getPageCache,
    setPageCache,
    setManyPages,
    countCachedPages,
    clearPagesCache,
    getJSON,
    setJSON,
    remove
  };
})();
