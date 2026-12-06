import { assertCreateAllowed, assertWriteAllowed, assertDatasetAllowed } from './plan-limits.js';
// Couche IndexedDB. Chaque écriture "normale" incrémente la révision locale
// (meta/revision) et marque les données comme non sauvegardées (meta/dirty) :
// github-backup.js et restore-manager.js s'appuieront dessus (lot 3).
let DB_NAME = (() => {
  try {
    const c = JSON.parse(localStorage.getItem('facturationSB') || '{}');
    return c.userId ? `facturation_user_${String(c.userId).replace(/[^a-zA-Z0-9_-]/g, '')}` : 'facturation';
  } catch { return 'facturation'; }
})();
const VERSION = 3;
let activeScope = (() => { try { return JSON.parse(localStorage.getItem('facturationSB') || '{}').userId || null; } catch { return null; } })();
export const STORES = ['entrepreneurs','clients','groups','invoices','counters','settings','backupLog','restoreLog','meta','articles','stockMoves','bl'];
const KEYED = new Set(['settings','meta','counters']); // keyPath "key", sinon "id"
const NO_TOUCH = new Set(['meta','backupLog','restoreLog']);
let dbp;

export function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, VERSION);
    r.onupgradeneeded = () => {
      for (const s of STORES)
        if (!r.result.objectStoreNames.contains(s))
          r.result.createObjectStore(s, { keyPath: KEYED.has(s) ? 'key' : 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}


// Suppression locale de la base appartenant au compte courant (après suppression cloud réussie).
export async function deleteCurrentAccountDB() {
  const name = DB_NAME;
  if (dbp) {
    try { const db = await dbp; db.close(); } catch {}
  }
  dbp = null;
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Impossible de supprimer les données locales.'));
    req.onblocked = () => reject(new Error('Fermez les autres onglets de Facturation puis réessayez.'));
  });
  DB_NAME = 'facturation';
  activeScope = null;
}

// Chaque compte Supabase dispose de sa propre base IndexedDB sur cet appareil.
// Les données historiques ne sont migrées que si l'adresse déjà mémorisée correspond
// au compte qui se connecte (évite de transférer les données du propriétaire à un ami).
export function getAccountScope() { return activeScope; }

function openNamedDB(name) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name, VERSION);
    r.onupgradeneeded = () => {
      for (const s of STORES)
        if (!r.result.objectStoreNames.contains(s))
          r.result.createObjectStore(s, { keyPath: KEYED.has(s) ? 'key' : 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function setAccountScope(userId, migrateLegacy = false) {
  if (!userId) throw new Error('Identifiant du compte Supabase manquant.');
  const cleanId = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) throw new Error('Identifiant du compte invalide.');
  const nextName = `facturation_user_${cleanId}`;
  if (DB_NAME === nextName && activeScope === userId) return;
  const oldName = DB_NAME;
  const oldDb = await openDB();
  oldDb.close();
  dbp = null;
  DB_NAME = nextName;
  activeScope = userId;
  const target = await openDB();

  if (migrateLegacy && oldName === 'facturation') {
    const source = await openNamedDB('facturation');
    const counts = await new Promise((resolve, reject) => {
      const t = target.transaction(STORES, 'readonly');
      const reqs = STORES.map(name => t.objectStore(name).count());
      t.oncomplete = () => resolve(reqs.map(r => r.result).reduce((a, b) => a + b, 0));
      t.onerror = t.onabort = () => reject(t.error);
    });
    if (counts === 0) {
      await new Promise((resolve, reject) => {
        const read = source.transaction(STORES, 'readonly');
        const rows = {};
        for (const name of STORES) {
          const req = read.objectStore(name).getAll();
          req.onsuccess = () => { rows[name] = req.result || []; };
        }
        read.oncomplete = () => {
          const write = target.transaction(STORES, 'readwrite');
          for (const name of STORES) for (const row of (rows[name] || [])) {
            if (name === 'meta' && ['sbVer','sbRev','sbSeen','sbEpoch','sbForce'].includes(row.key)) continue;
            write.objectStore(name).put(row);
          }
          write.oncomplete = resolve;
          write.onerror = write.onabort = () => reject(write.error || new Error('Migration locale impossible'));
        };
        read.onerror = read.onabort = () => reject(read.error || new Error('Lecture des anciennes données impossible'));
      });
    }
    source.close();
    // La nouvelle base doit effectuer sa propre première synchronisation.
    await tx('meta', 'readwrite', o => o.put({ key: 'sbSeen', value: false }));
    await tx('meta', 'readwrite', o => o.put({ key: 'sbVer', value: null }));
    await tx('meta', 'readwrite', o => o.put({ key: 'sbRev', value: -1 }));
  }
}

function tx(store, mode, fn) {
  return openDB().then(db => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req && req.result);
    t.onerror = t.onabort = () => rej(t.error);
  }));
}

export const getAll = s => tx(s, 'readonly', o => o.getAll());
export const get = (s, k) => tx(s, 'readonly', o => o.get(k));

async function touch() {
  const cur = (await get('meta', 'revision')) || { value: 0 };
  await tx('meta', 'readwrite', o => o.put({ key: 'revision', value: cur.value + 1, modifiedAt: new Date().toISOString() }));
  await tx('meta', 'readwrite', o => o.put({ key: 'dirty', value: true }));
  window.dispatchEvent(new CustomEvent('data-changed'));
}

export async function put(store, rec, { silent = false } = {}) {
  if (!['meta','backupLog','restoreLog'].includes(store)) {
    if (['entrepreneurs','clients','invoices','bl','articles'].includes(store)) {
      const isNew = !rec.id || !(await get(store, rec.id));
      if (isNew) { const rows = await getAll(store); const count = store === 'invoices' ? rows.filter(x => (rec.kind === 'avoir' ? x.kind === 'avoir' : x.kind !== 'avoir')).length : rows.length; await assertCreateAllowed(store, count, rec); }
      else await assertWriteAllowed(store);
    } else await assertWriteAllowed(store);
  }
  if (!KEYED.has(store) && !rec.id) { rec.id = crypto.randomUUID(); rec.createdAt = new Date().toISOString(); }
  rec.updatedAt = new Date().toISOString();
  await tx(store, 'readwrite', o => o.put(rec));
  if (!silent && !NO_TOUCH.has(store)) await touch();
  return rec;
}

export async function del(store, id, { silent = false } = {}) {
  if (!['meta','backupLog','restoreLog'].includes(store)) await assertWriteAllowed(store);
  await tx(store, 'readwrite', o => o.delete(id));
  if (!silent && !NO_TOUCH.has(store)) { await tomb(store, [id]); await touch(); }
}

// ---- Lot 3 : export/restauration atomiques et métadonnées ----
export const DATA_STORES = ['entrepreneurs','clients','groups','invoices','counters','settings','articles','stockMoves','bl'];
const ID = r => r.id ?? r.key;

// Lecture cohérente (une seule transaction). La config GitHub (token) n'est JAMAIS exportée.
export async function exportAll() {
  const db = await openDB();
  return new Promise((res, rej) => {
    const t = db.transaction(DATA_STORES, 'readonly'), reqs = DATA_STORES.map(s => [s, t.objectStore(s).getAll()]);
    t.oncomplete = () => { const out = {}; for (const [s, r] of reqs) out[s] = r.result.sort((a, b) => String(ID(a)).localeCompare(String(ID(b)))); out.settings = out.settings.filter(x => x.key !== 'github'); res(out); };
    t.onerror = t.onabort = () => rej(t.error);
  });
}

// Remplacement ATOMIQUE : tout ou rien (une seule transaction). La config GitHub locale est conservée.
export async function replaceAll(data) {
  await assertDatasetAllowed(data);
  const db = await openDB();
  return new Promise((res, rej) => {
    const t = db.transaction(DATA_STORES, 'readwrite');
    for (const s of DATA_STORES) {
      const o = t.objectStore(s);
      if (s === 'settings') { const kr = o.getAllKeys(); kr.onsuccess = () => { for (const k of kr.result) if (k !== 'github') o.delete(k); for (const r of data.settings) if (r.key !== 'github') o.put(r); }; }
      else { o.clear(); for (const r of (data[s] || [])) o.put(r); }
    }
    t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error || new Error('Transaction annulée'));
  });
}

// Suppression groupée : une seule transaction et une seule révision (rapide même pour des centaines de documents).
export async function delMany(store, ids) { await assertWriteAllowed(store); await tx(store, 'readwrite', o => { for (const id of ids) o.delete(id); }); await tomb(store, ids); await touch(); }

export const getMeta = async k => (await get('meta', k))?.value;
export const setMeta = (k, value) => put('meta', { key: k, value }, { silent: true });
export async function deviceId() { let d = await getMeta('deviceId'); if (!d) { d = crypto.randomUUID(); await setMeta('deviceId', d); } return d; }

// ---- Synchro temps réel (Supabase) : voir supabase-sync.js ----
// Pierre tombale = « cet enregistrement a été supprimé à telle date » : sans elle, la fusion ferait revenir une facture supprimée depuis un autre appareil.
async function tomb(store, ids) {
  if (!DATA_STORES.includes(store)) return;
  const cur = (await getMeta('tombs')) || {}, at = new Date().toISOString();
  for (const id of ids) cur[store + '/' + id] = at;
  await setMeta('tombs', cur);
}

// Applique le résultat d'une fusion dans UNE transaction, seulement si aucune écriture locale n'a eu lieu depuis la lecture (revision inchangée).
// Renvoie false si les données locales ont bougé entre-temps (l'appelant recommence) : on n'écrase jamais une saisie en cours.
export async function applyMerged(data, rev, stores) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const t = db.transaction([...DATA_STORES, 'meta'], 'readwrite'); let stale = false;
    const rr = t.objectStore('meta').get('revision');
    rr.onsuccess = () => {
      if (((rr.result && rr.result.value) || 0) !== rev) { stale = true; t.abort(); return; }
      for (const s of stores) {
        const o = t.objectStore(s);
        if (s === 'settings') { const kr = o.getAllKeys(); kr.onsuccess = () => { for (const k of kr.result) if (k !== 'github') o.delete(k); for (const r of data.settings) if (r.key !== 'github') o.put(r); }; }
        else { o.clear(); for (const r of (data[s] || [])) o.put(r); }
      }
    };
    t.oncomplete = () => res(true);
    t.onabort = () => stale ? res(false) : rej(t.error || new Error('Transaction annulée'));
  });
}

// La synchro Supabase est-elle active sur cet appareil ? (config dans localStorage, jamais dans les sauvegardes)
export function syncActive() { try { const c = JSON.parse(localStorage.getItem('facturationSB') || '{}'); return !!(c.refresh && c.sync !== false); } catch { return false; } }
