// Client GitHub (API Contents) + moteur de sauvegarde automatique.
// Ordre d'écriture sûr : fichier daté -> relecture/vérification -> backup-latest.json -> relecture/vérification.
import * as db from './database.js';
import { makeBackup, validateBackup, parseBackup } from './backup-core.js';

const KEEP = 30, DELAY = 10000;
export const getConfig = async () => (await db.get('settings', 'github'))?.value || null;
export const saveConfig = cfg => db.put('settings', { key: 'github', value: cfg }, { silent: true });
export const clearConfig = () => db.del('settings', 'github', { silent: true });

const enc = encodeURIComponent, encPath = p => p.split('/').map(enc).join('/');
const b64 = s => { const u = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(bin); };

async function call(cfg, path, opt = {}) {
  try {
    return await fetch(`https://api.github.com/repos/${enc(cfg.owner)}/${enc(cfg.repo)}${path}`, { cache: 'no-store', ...opt,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${cfg.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opt.headers || {}) } });
  } catch { const e = new Error('Réseau indisponible'); e.network = true; throw e; }
}
async function fail(r, what) {
  let m = ''; try { m = (await r.json()).message; } catch {}
  const hint = r.status === 401 ? ' — token invalide ou expiré' : r.status === 403 ? ' — accès refusé ou limite d\'API atteinte' : r.status === 404 ? ' — dépôt, branche ou accès introuvable' : '';
  const e = new Error(`GitHub ${r.status} (${what})${hint}${m ? ' : ' + m : ''}`); e.status = r.status; throw e;
}
const q = cfg => `?ref=${enc(cfg.branch)}&t=${Date.now()}`;

export async function testRepo(cfg) { const r = await call(cfg, ''); if (!r.ok) await fail(r, 'dépôt'); return r.json(); }
export async function fileSha(cfg, path) { const r = await call(cfg, `/contents/${encPath(path)}${q(cfg)}`); if (r.status === 404) return null; if (!r.ok) await fail(r, 'lecture'); return (await r.json()).sha; }
export async function readText(cfg, path) { const r = await call(cfg, `/contents/${encPath(path)}${q(cfg)}`, { headers: { Accept: 'application/vnd.github.raw+json' } }); if (r.status === 404) return null; if (!r.ok) await fail(r, 'lecture'); return r.text(); }
export async function writeText(cfg, path, text, message) {
  for (let i = 0; i < 2; i++) {
    const sha = await fileSha(cfg, path), body = { message, content: b64(text), branch: cfg.branch }; if (sha) body.sha = sha;
    const r = await call(cfg, `/contents/${encPath(path)}`, { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    if (r.ok) return; if (i === 0 && (r.status === 409 || r.status === 422)) continue; await fail(r, 'écriture');
  }
}
export async function listBackups(cfg) {
  const r = await call(cfg, `/contents/backups${q(cfg)}`); if (r.status === 404) return []; if (!r.ok) await fail(r, 'liste');
  return (await r.json()).filter(f => /^backup-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}\.json$/.test(f.name)).sort((a, b) => b.name.localeCompare(a.name));
}
async function prune(cfg) {
  for (const f of (await listBackups(cfg)).slice(KEEP)) await call(cfg, `/contents/backups/${f.name}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: `Nettoyage ${f.name}`, sha: f.sha, branch: cfg.branch }) });
}

// ---- état et moteur ----
let status = { state: 'disabled', msg: '' }, timer, busy = false, again = false;
export const getStatus = () => status;
export function setStatus(state, msg = '') { status = { state, msg, at: Date.now() }; dispatchEvent(new CustomEvent('backup-status', { detail: status })); }
export async function refreshStatus() {
  if (!(await getConfig())) return setStatus('disabled');
  if (await db.getMeta('dirty')) return setStatus('pending', navigator.onLine ? 'Modifications à sauvegarder' : 'En attente de connexion');
  setStatus('saved', (await db.getMeta('lastBackup'))?.at || '');
}
export async function handleError(e, what = 'sauvegarde') {
  if (e.network || !navigator.onLine) setStatus('pending', 'En attente de connexion'); else setStatus('error', e.message);
  await db.put('backupLog', { at: new Date().toISOString(), ok: false, error: e.message, what });
}
const stamp = iso => { const d = new Date(iso), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}`; };

async function verifyRemote(cfg, path, checksum) {
  const t = await readText(cfg, path), r = t == null ? { ok: false, error: 'fichier introuvable après écriture' } : await parseBackup(t);
  if (!r.ok || r.backup.checksum !== checksum) throw new Error('Vérification de la sauvegarde GitHub échouée : ' + (r.error || 'contenu différent'));
}

export async function backupNow({ force = false } = {}) {
  if (busy) { again = true; return false; }
  const cfg = await getConfig(); if (!cfg) { setStatus('disabled'); return false; }
  if (!navigator.onLine) { setStatus('pending', 'En attente de connexion'); return false; }
  if (!force && !(await db.getMeta('dirty'))) { await refreshStatus(); return true; }
  busy = true; setStatus('saving');
  try {
    const rev0 = (await db.getMeta('revision')) || 0, data = await db.exportAll();
    const bk = await makeBackup(data, { revision: rev0, deviceId: await db.deviceId() }), v = await validateBackup(bk);
    if (!v.ok) throw new Error('Sauvegarde locale invalide, envoi annulé : ' + v.error);
    // Garde-fou : ne jamais écraser une sauvegarde GitHub plus récente qui n'a pas été vue par cet appareil.
    const rt = await readText(cfg, 'backups/backup-latest.json');
    if (rt != null && !db.syncActive()) { const pr = await parseBackup(rt); if (pr.ok && pr.backup.checksum !== bk.checksum && pr.backup.checksum !== (await db.getMeta('syncedChecksum'))) { setStatus('error', 'Conflit : la sauvegarde GitHub a changé depuis la dernière synchronisation'); dispatchEvent(new CustomEvent('sync-needed')); return false; } }
    const text = JSON.stringify(bk), name = `backups/backup-${stamp(bk.createdAt)}.json`;
    await writeText(cfg, name, text, `Sauvegarde ${bk.createdAt}`); await verifyRemote(cfg, name, bk.checksum);
    await writeText(cfg, 'backups/backup-latest.json', text, `Dernière sauvegarde ${bk.createdAt}`); await verifyRemote(cfg, 'backups/backup-latest.json', bk.checksum);
    const stillDirty = ((await db.getMeta('revision')) || 0) !== rev0;
    await db.setMeta('syncedChecksum', bk.checksum); await db.setMeta('syncedAt', bk.createdAt); await db.setMeta('dirty', stillDirty);
    await db.setMeta('lastBackup', { at: bk.createdAt, name: name.split('/')[1], counts: bk.counts });
    await db.put('backupLog', { at: bk.createdAt, ok: true, name: name.split('/')[1], counts: bk.counts });
    if (stillDirty) { setStatus('pending', 'Modifications à sauvegarder'); schedule(2000); } else setStatus('saved', bk.createdAt);
    prune(cfg).catch(() => {}); return true;
  } catch (e) { await handleError(e); return false; }
  finally { busy = false; if (again) { again = false; schedule(1000); } }
}

export function schedule(ms = DELAY) { clearTimeout(timer); timer = setTimeout(backupNow, ms); }
export function initBackupEngine() {
  addEventListener('data-changed', async () => { if (!(await getConfig())) return; setStatus('pending', navigator.onLine ? 'Modifications à sauvegarder' : 'En attente de connexion'); schedule(); });
  setInterval(async () => { if (document.visibilityState === 'visible' && await db.getMeta('dirty') && await getConfig()) backupNow(); }, 300000);
  document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'hidden' && await db.getMeta('dirty') && await getConfig()) backupNow(); });
  refreshStatus();
}
