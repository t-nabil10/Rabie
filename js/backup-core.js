// Noyau pur de la sauvegarde : format, checksum, validation d'intégrité, décision de synchronisation.
export const SCHEMA = 1, APP = 'facturation';
const STORES = ['entrepreneurs', 'clients', 'groups', 'invoices', 'counters', 'settings', 'articles', 'stockMoves', 'bl'];
const OPTIONAL = ['articles', 'stockMoves', 'bl']; // absentes des sauvegardes créées avant le module Stock
export const normalizeData = d => ({ ...d, articles: d.articles || [], stockMoves: d.stockMoves || [], bl: d.bl || [] });

export function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
export async function sha256(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
export const counts = d => Object.fromEntries(STORES.map(s => [s, (d[s] || []).length]));

export async function makeBackup(data, { revision, deviceId }) {
  return { app: APP, schemaVersion: SCHEMA, revision, deviceId, createdAt: new Date().toISOString(), counts: counts(data), checksum: await sha256(stable(data)), data };
}

// Vérifie format, version, structure, comptages et checksum. Retourne {ok, error}.
export async function validateBackup(b) {
  const bad = error => ({ ok: false, error });
  if (!b || typeof b !== 'object' || b.app !== APP) return bad("Ce fichier n'est pas une sauvegarde de cette application.");
  if (typeof b.schemaVersion !== 'number') return bad('Version de format absente.');
  if (b.schemaVersion > SCHEMA) return bad(`Sauvegarde créée par une version plus récente (format ${b.schemaVersion}) : mettez l'application à jour.`);
  if (!b.data || typeof b.data !== 'object') return bad('Données absentes.');
  for (const s of STORES) {
    if (b.data[s] === undefined && OPTIONAL.includes(s)) continue;
    if (!Array.isArray(b.data[s])) return bad(`Section « ${s} » manquante ou invalide.`);
    if (b.data[s].some(r => !r || typeof r !== 'object' || (r.id ?? r.key) === undefined)) return bad(`Section « ${s} » : enregistrement sans identifiant.`);
  }
  const c = counts(b.data);
  if (b.counts && Object.keys(b.counts).some(s => b.counts[s] !== c[s])) return bad('Nombre d\'enregistrements incohérent : fichier incomplet.');
  if (!b.checksum || b.checksum !== await sha256(stable(b.data))) return bad('Somme de contrôle invalide : fichier corrompu ou modifié.');
  return { ok: true };
}

export async function parseBackup(text) {
  let b; try { b = JSON.parse(text); } catch { return { ok: false, error: 'Fichier illisible (JSON invalide ou tronqué).' }; }
  const v = await validateBackup(b); return v.ok ? { ok: true, backup: b } : v;
}

// Règles : jamais d'écrasement silencieux de données locales ; conflit => décision de l'utilisateur.
export function decideSync(s) {
  const r = s.remote;
  if (!r) return s.localEmpty ? 'none' : 'push';
  if (s.localEmpty) return 'restore-empty';
  if (r.checksum === s.localChecksum) return 'in-sync';
  if (s.syncedChecksum && r.checksum === s.syncedChecksum) return s.dirty ? 'push' : 'none';
  if (!s.dirty && s.syncedChecksum) return r.createdAt > (s.syncedAt || '') ? 'update' : 'none';
  return 'conflict';
}
