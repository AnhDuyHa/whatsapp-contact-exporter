// Reads WhatsApp Web's local database (IndexedDB "model-storage") in read-only mode.
//
// This function is injected into the web.whatsapp.com tab with
// chrome.scripting.executeScript, so it MUST be fully self-contained: it cannot
// reference anything outside its own body. It never writes to the database,
// never touches the message store, and never makes a network request.
async function waxReadStores() {
  const DB_NAME = 'model-storage';
  const WANTED = [
    'contact', 'chat', 'group-metadata', 'participant',
    'lid-pn-mapping', 'lid-display-name-mapping',
    'label', 'label-association', 'blocklist', 'verified-business-name',
  ];
  const out = { ok: false, error: null, readAt: Date.now(), me: [], loggedIn: false, stores: {}, storeNames: [], dbVersion: null };

  // Make values safe to send back to the extension page: drop binary data,
  // very long strings and anything exotic.
  const clean = (v, depth) => {
    if (v === null || v === undefined) return v;
    const t = typeof v;
    if (t === 'string') return v.length > 4000 ? v.slice(0, 4000) : v;
    if (t === 'number' || t === 'boolean') return v;
    if (t === 'bigint') return String(v);
    if (t !== 'object') return undefined;
    if (depth > 6) return undefined;
    if (v instanceof Date) return v.getTime();
    if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return undefined;
    if (typeof Blob !== 'undefined' && v instanceof Blob) return undefined;
    if (v instanceof Map) return undefined;
    if (v instanceof Set) return Array.from(v).map((x) => clean(x, depth + 1));
    if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1));
    const o = {};
    for (const k of Object.keys(v)) {
      const c = clean(v[k], depth + 1);
      if (c !== undefined) o[k] = c;
    }
    return o;
  };

  try {
    for (const key of ['last-wid-md', 'last-wid', 'WALid', 'last-lid']) {
      let raw = null;
      try { raw = localStorage.getItem(key); } catch (e) { /* ignore */ }
      if (!raw) continue;
      try { raw = JSON.parse(raw); } catch (e) { /* keep as is */ }
      if (typeof raw === 'string' && raw.indexOf('@') > 0) out.me.push(raw);
    }
    out.loggedIn = !!document.querySelector('#pane-side, #side');

    // Never create the database ourselves: only open it if WhatsApp already made it.
    if (indexedDB.databases) {
      const list = await indexedDB.databases();
      if (!list.some((d) => d.name === DB_NAME)) {
        out.error = 'NO_DB';
        return out;
      }
    }

    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME);
      req.onupgradeneeded = () => { try { req.transaction.abort(); } catch (e) { /* ignore */ } };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('open failed'));
      req.onblocked = () => reject(new Error('database blocked'));
    });
    // If WhatsApp needs to upgrade its database while we are reading, get out of the way.
    db.onversionchange = () => { try { db.close(); } catch (e) { /* ignore */ } };

    try {
      out.dbVersion = db.version;
      out.storeNames = Array.from(db.objectStoreNames);
      const names = WANTED.filter((n) => db.objectStoreNames.contains(n));
      if (names.length) {
        const tx = db.transaction(names, 'readonly');
        await Promise.all(names.map((name) => new Promise((resolve) => {
          let req;
          try { req = tx.objectStore(name).getAll(); } catch (e) { out.stores[name] = []; resolve(); return; }
          req.onsuccess = () => { out.stores[name] = (req.result || []).map((r) => clean(r, 0)); resolve(); };
          req.onerror = () => { out.stores[name] = []; resolve(); };
        })));
      }
    } finally {
      try { db.close(); } catch (e) { /* ignore */ }
    }
    out.ok = true;
  } catch (e) {
    out.error = String((e && e.message) || e);
  }
  return out;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { waxReadStores };
