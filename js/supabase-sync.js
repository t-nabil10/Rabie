// Synchronisation temps réel entre appareils via Supabase.
// Table DÉDIÉE : sync_facturation (distincte de celle de l'application « Suivi Heures »). Voir supabase-facturation.sql.
// Principe : une ligne par utilisateur contenant un instantané de toutes les données. Chaque appareil FUSIONNE (enregistrement par
// enregistrement, le plus récent gagne, suppressions propagées par « pierres tombales ») puis envoie ; le temps réel (WebSocket)
// prévient les autres appareils dès qu'une version est écrite.
import * as db from './database.js';
import { makeBackup, stable, sha256 } from './backup-core.js';
import { esc, toast, modal, confirmDlg } from './ui.js';

import { SB_URL, SB_KEY, readCfg, patchCfg, accessToken, setRefreshListener } from './sb-auth.js';
const TABLE = 'sync_facturation';
const LS = 'facturationSB'; // jamais inclus dans les sauvegardes
const TOMB_DAYS = 90;

// cfg ne garde ici que les réglages propres à la synchro ; les JETONS sont toujours lus dans localStorage (session unique : sb-auth.js).
let cfg = readCfg();
if (typeof cfg.sync !== 'boolean') cfg.sync = true;
const save = () => patchCfg({ email: cfg.email, sync: cfg.sync, ...(cfg.userId ? { userId: cfg.userId } : {}) });
export const sbConnected = () => !!(readCfg().refresh && cfg.sync);
export const sbEmail = () => cfg.email || '';

// ---------- état affiché ----------
let st = { state: 'off', msg: '', at: +localStorage.getItem(LS + 'Last') || 0 }; // off | ok | sync | pending | offline | error
export const getSbStatus = () => st;
function setSt(state, msg = '') {
  st = { state, msg, at: state === 'ok' ? Date.now() : st.at };
  if (state === 'ok') try { localStorage.setItem(LS + 'Last', String(st.at)); } catch {}
  dispatchEvent(new CustomEvent('sb-status', { detail: st }));
}
export const hhmm = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// ---------- Auth + REST ----------
const err = async (r, fb) => { let m = ''; try { const j = await r.json(); m = j.error_description || j.msg || j.message || j.error || ''; } catch {} return Object.assign(new Error(m || `${fb} (${r.status})`), { status: r.status }); };
function session(j) {
  const userId = j.user?.id || cfg.userId || '';
  cfg.userId = userId;
  patchCfg({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, userId });
  save(); rtAuth(j.access_token);
}
const token = accessToken;
setRefreshListener(t => rtAuth(t));
async function rest(method, query, body, prefer) {
  const h = { apikey: SB_KEY, Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' };
  if (prefer) h.Prefer = prefer;
  const r = await fetch(`${SB_URL}/rest/v1/${TABLE}${query}`, { method, cache: 'no-store', headers: h, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw await err(r, 'erreur');
  return method === 'GET' || prefer === 'return=representation' ? r.json() : null;
}
// URL unique à chaque lecture (filtre toujours vrai) : le service worker / un cache ne peut pas renvoyer une réponse périmée.
const bust = () => '&user_id=neq.' + crypto.randomUUID();
const getVer = async () => { const a = await rest('GET', '?select=version&limit=1' + bust()); return a[0] ? a[0].version : null; };
const getFull = async () => { const a = await rest('GET', '?select=data,version&limit=1' + bust()); return a[0] ? { data: a[0].data, version: a[0].version } : null; };
let lastW = -1, curVer = -1; // lastW : version écrite par CET appareil (ignorer l'écho temps réel)
async function put(snap, cur) { // concurrence optimiste : n'écrit que si la version distante n'a pas changé
  if (!cur) {
    try { await rest('POST', '', { data: snap }); lastW = 1; return 1; }
    catch (e) { if (e.status !== 409) throw e; throw Object.assign(new Error('conflit'), { status: 409, conflict: true }); }
  }
  const a = await rest('PATCH', '?version=eq.' + cur.version, { data: snap, version: cur.version + 1, updated_at: new Date().toISOString() }, 'return=representation');
  if (a.length) { lastW = cur.version + 1; return lastW; }
  throw Object.assign(new Error('conflit'), { status: 409, conflict: true });
}

// ---------- Fusion ----------
const idOf = r => r.id ?? r.key;
const ts = r => r?.updatedAt || r?.createdAt || '';
const cmp = (x, y) => x < y ? -1 : x > y ? 1 : 0;
const norm = d => Object.fromEntries(db.DATA_STORES.map(s => [s, [...(d?.[s] || [])].sort((a, b) => cmp(String(idOf(a)), String(idOf(b))))]));
const digest = d => sha256(stable(norm(d)));
function lww(l, r) { const a = ts(l), b = ts(r); if (a !== b) return a > b ? l : r; return stable(l) >= stable(r) ? l : r; } // déterministe : même résultat sur tous les appareils
function pick(store, l, r) {
  const w = lww(l, r);
  return store === 'counters' ? { ...w, value: Math.max(l.value || 0, r.value || 0) } : w; // un numéro de facture n'est jamais réutilisé : on garde le plus grand compteur
}
function mergeTombs(a, b) {
  const out = {}, lim = new Date(Date.now() - TOMB_DAYS * 864e5).toISOString();
  for (const t of [a || {}, b || {}]) for (const [k, v] of Object.entries(t)) if (v > lim && (!out[k] || v > out[k])) out[k] = v;
  return out;
}
function mergeData(L, R, T) {
  const out = {};
  for (const s of db.DATA_STORES) {
    const m = new Map();
    for (const r of (R?.[s] || [])) m.set(idOf(r), r);
    for (const r of (L?.[s] || [])) { const o = m.get(idOf(r)); m.set(idOf(r), o ? pick(s, r, o) : r); }
    out[s] = [...m.values()].filter(r => !(T[s + '/' + idOf(r)] > ts(r)));
  }
  return norm(out);
}

// ---------- Synchronisation ----------
let busy = false, again = false, timer = null;
const snapshot = (data, tombs, epoch) => ({ app: 'facturation', v: 1, epoch, savedAt: new Date().toISOString(), data, tombs });
export function schedule(ms = 1500) {
  if (!sbConnected()) return;
  clearTimeout(timer); setSt(navigator.onLine === false ? 'offline' : 'pending');
  timer = setTimeout(() => syncNow(true), ms);
}

export async function syncNow(quiet = false) {
  if (!sbConnected()) { if (!quiet) toast('Connectez-vous à Supabase (page Sauvegarde).', true); return; }
  if (!cfg.userId || db.getAccountScope() !== cfg.userId) {
    if (!quiet) toast('Le compte local n’est pas encore initialisé. Reconnectez-vous.', true);
    return;
  }
  if (busy) { again = true; return; }
  if (navigator.onLine === false) return setSt('offline');
  clearTimeout(timer); busy = true; setSt('sync');
  let mergedAny = false;
  try {
    let done = false;
    for (let i = 0; i < 5 && !done; i++) {
      const rev = (await db.getMeta('revision')) || 0, force = !!(await db.getMeta('sbForce'));
      const sv = await db.getMeta('sbVer'), srev = await db.getMeta('sbRev');
      let cur;
      if (i === 0 && !force) { // rien de changé ici et la version distante est la même : on s'arrête sans rien télécharger
        const v = await getVer(); curVer = v ?? -1;
        if (v != null && v === sv && rev === srev) { done = true; break; }
      }
      cur = await getFull(); curVer = cur ? cur.version : -1;
      const remote = cur && cur.data && cur.data.app === 'facturation' ? cur.data : null;
      const local = await db.exportAll(), ltombs = (await db.getMeta('tombs')) || {};
      const lEpoch = (await db.getMeta('sbEpoch')) || 0, seen = !!(await db.getMeta('sbSeen'));
      let merged, tombs, epoch = lEpoch, adopt = false;
      if (force || !remote) { merged = norm(local); tombs = ltombs; }                                   // restauration locale (ou 1er envoi) : cet appareil fait foi
      else if ((remote.epoch || 0) > lEpoch && seen) { merged = norm(remote.data); tombs = remote.tombs || {}; epoch = remote.epoch; adopt = true; } // un autre appareil a restauré une sauvegarde : on s'aligne
      else { tombs = mergeTombs(ltombs, remote.tombs); merged = mergeData(local, remote.data, tombs); epoch = Math.max(lEpoch, remote.epoch || 0); }

      const nl = norm(local), changedStores = db.DATA_STORES.filter(s => stable(nl[s]) !== stable(merged[s]));
      if (changedStores.length) {
        if (adopt) await db.setMeta('safety', { at: new Date().toISOString(), source: 'synchro-temps-reel', backup: await makeBackup(local, { revision: rev, deviceId: await db.deviceId() }) });
        if (!await db.applyMerged(merged, rev, changedStores)) continue; // une saisie locale vient d'avoir lieu : on recommence avec les données à jour
        mergedAny = true;
      }
      await db.setMeta('tombs', tombs); await db.setMeta('sbEpoch', epoch);

      let ver = cur ? cur.version : null;
      const remoteSame = remote && await digest(remote.data) === await digest(merged) && stable(remote.tombs || {}) === stable(tombs) && (remote.epoch || 0) === epoch;
      if (!remoteSame) {
        try { ver = await put(snapshot(merged, tombs, epoch), cur); }
        catch (e) { if (e.conflict) continue; throw e; } // un autre appareil a écrit entre-temps : on refusionne
      }
      curVer = ver ?? curVer;
      await db.setMeta('sbVer', ver); await db.setMeta('sbRev', rev); await db.setMeta('sbSeen', true); await db.setMeta('sbForce', false);
      done = true;
    }
    if (!done) throw new Error('Trop de conflits successifs : nouvel essai automatique. Si cela persiste, vérifiez les policies (relancez supabase-facturation.sql).');
    setSt('ok');
    if (mergedAny) dispatchEvent(new CustomEvent('sb-merged'));
    if (!quiet) toast(mergedAny ? 'Synchronisé : données mises à jour depuis un autre appareil.' : 'Synchronisation terminée.');
  } catch (e) {
    console.warn('Synchro Supabase', e);
    const net = navigator.onLine === false || e instanceof TypeError;
    if (!sbConnected()) { setSt('off', 'Session expirée : reconnectez-vous'); if (!quiet) toast('Session Supabase expirée : reconnectez-vous.', true); }
    else if (net) setSt('offline');
    else {
      const m = /sync_facturation|relation|schema cache/i.test(e.message) || e.status === 404 ? 'Table « sync_facturation » absente : exécutez supabase-facturation.sql dans Supabase' : e.message;
      setSt('error', m); if (!quiet) toast('Synchro : ' + m, true);
      clearTimeout(timer); timer = setTimeout(() => syncNow(true), 30000);
    }
  } finally { busy = false; if (again) { again = false; schedule(1000); } }
}

// Restauration locale (GitHub, fichier JSON, annulation) : elle devient la référence — suppressions comprises — et écrase la version distante.
async function onRestored() {
  if (!sbConnected() || !(await db.getMeta('sbSeen'))) return;
  await db.setMeta('sbEpoch', Date.now()); await db.setMeta('tombs', {}); await db.setMeta('sbForce', true);
  schedule(500);
}

// ---------- Création de compte ----------
export async function signup(email, password, fullName = '') {
  if (!email || !password) throw new Error('Saisissez votre e-mail et votre mot de passe.');
  if (password.length < 8) throw new Error('Le mot de passe doit contenir au moins 8 caractères.');
  const r = await fetch(SB_URL + '/auth/v1/signup', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, data: { full_name: fullName } }) });
  if (!r.ok) throw await err(r, 'création du compte refusée');
  const data = await r.json();
  if (data.user?.id) fetch(SB_URL + '/functions/v1/admin-notify', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'signup', userId: data.user.id }) }).catch(() => {});
  if (data.access_token && data.refresh_token && data.user?.id) {
    const previousEmail = String(cfg.email || '').trim().toLowerCase();
    cfg.email = email; cfg.sync = true; session(data);
    await db.setAccountScope(data.user.id, !!previousEmail && previousEmail === email.trim().toLowerCase());
    location.reload();
    return 'connected';
  }
  return 'confirm'; // confirmation par e-mail activée dans Supabase
}

// ---------- Connexion ----------
export async function login(email, password) {
  if (!email || !password) throw new Error('Saisissez votre e-mail et votre mot de passe.');
  const previousEmail = String(cfg.email || '').trim().toLowerCase();
  const r = await fetch(SB_URL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  if (!r.ok) throw await err(r, 'connexion refusée');
  const data = await r.json();
  if (!data.user?.id) throw new Error('Supabase n’a pas retourné l’identifiant du compte.');
  cfg.email = email; cfg.sync = true; session(data); save();
  // Migration de l'ancienne base uniquement si l'e-mail mémorisé correspond au compte.
  await db.setAccountScope(data.user.id, !!previousEmail && previousEmail === email.trim().toLowerCase());
  rtStop();
  // Redémarrage propre : toutes les pages et sauvegardes utiliseront la base de ce compte.
  location.reload();
}
// Vérifie le mot de passe du compte (sans ouvrir de session) : sert à réinitialiser le code PIN oublié.
export async function verifyPassword(password) {
  const r = await fetch(SB_URL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: cfg.email, password }) });
  if (!r.ok) throw await err(r, 'mot de passe incorrect');
  return true;
}
// ---------- Mot de passe oublié ----------
export async function requestPasswordReset(email) {
  email = String(email || '').trim();
  if (!email) throw new Error('Saisissez d’abord votre e-mail.');
  const redirect = location.origin + location.pathname; // l'adresse de l'application (à autoriser dans Supabase > Authentication > URL Configuration)
  const r = await fetch(SB_URL + '/auth/v1/recover?redirect_to=' + encodeURIComponent(redirect), { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
  if (!r.ok) { const e = await err(r, 'envoi impossible'); throw new Error(e.status === 429 ? 'Trop de demandes : patientez quelques minutes avant de réessayer.' : e.message); }
}
// Au démarrage : traite le retour des e-mails Supabase (réinitialisation du mot de passe, confirmation d'inscription).
// Le jeton arrive dans l'adresse (#access_token=…) : on l'efface tout de suite et on ne le garde pas.
export function handleAuthRedirect() {
  const raw = location.hash.slice(1);
  if (!/(^|&)(access_token|error)=/.test(raw)) return false;
  const p = new URLSearchParams(raw);
  history.replaceState(null, '', location.pathname + location.search + '#sauvegarde');
  if (p.get('error')) { toast(p.get('error_code') === 'otp_expired' ? 'Ce lien a expiré ou a déjà été utilisé : redemandez un e-mail de réinitialisation.' : (p.get('error_description') || 'Lien invalide.'), true); return true; }
  if (p.get('type') === 'recovery') { newPasswordDialog(p.get('access_token')); return true; }
  toast('Adresse e-mail confirmée. Vous pouvez maintenant vous connecter.');
  return true;
}
function newPasswordDialog(tk) {
  const m = modal('Nouveau mot de passe', `<form id="npf" class="fg"><div class="full"><label for="np1">Nouveau mot de passe (8 caractères minimum)</label><input id="np1" type="password" autocomplete="new-password" minlength="8" required></div>
    <div class="full"><label for="np2">Confirmer le mot de passe</label><input id="np2" type="password" autocomplete="new-password" minlength="8" required></div>
    <div class="full err" id="nperr" role="alert"></div><div class="full foot" style="margin-top:0"><button class="btn p">Enregistrer et me connecter</button></div></form>`);
  const $ = id => m.el.querySelector('#' + id);
  $('npf').onsubmit = async e => {
    e.preventDefault(); $('nperr').textContent = '';
    const a = $('np1').value, b = $('np2').value;
    if (a.length < 8) return $('nperr').textContent = 'Le mot de passe doit contenir au moins 8 caractères.';
    if (a !== b) return $('nperr').textContent = 'Les deux mots de passe sont différents.';
    try {
      const r = await fetch(SB_URL + '/auth/v1/user', { method: 'PUT', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: a }) });
      if (!r.ok) throw await err(r, 'modification refusée');
      const u = await r.json(); toast('Mot de passe modifié.');
      await login(u.email, a); // ouvre la session et recharge l'application
    } catch (x) { $('nperr').textContent = x.status === 422 ? 'Ce mot de passe est refusé (trop simple ou identique à l’ancien).' : (x.message || 'Opération impossible.'); }
  };
}

// ---------- Suppression des données du cloud (droit à l'effacement) ----------
export async function deleteCloudData() {
  const uid = readCfg().userId; if (!uid) throw new Error('Compte introuvable : reconnectez-vous.');
  const r = await fetch(`${SB_URL}/rest/v1/${TABLE}?user_id=eq.${encodeURIComponent(uid)}`, { method: 'DELETE', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + await token() } });
  if (!r.ok) throw await err(r, 'suppression impossible');
  await db.setMeta('sbVer', null); await db.setMeta('sbSeen', false);
  setAuto(false); // sinon la prochaine synchronisation renverrait tout aussitôt
}

export function logout() { cfg.userId = ''; patchCfg({ access: '', refresh: '', exp: 0, userId: '' }); try { localStorage.removeItem('facturationAccess'); } catch {} rtStop(); setSt('off'); location.hash = '#abonnements'; location.reload(); }
export function setAuto(on) { cfg.sync = !!on; save(); if (on) { rtConnect(); syncNow(true); } else { rtStop(); setSt('off'); } dispatchEvent(new CustomEvent('sb-status')); }

// ---------- Temps réel (WebSocket, protocole Phoenix) ----------
let ws = null, hb = null, retryT = null, kickT = null, tokT = null, ref = 0, tries = 0, rtState = 'off', rtMsg = '', topic = '', joinRef = '';
export const rtLabel = () => ({ on: 'Temps réel actif', connecting: 'Temps réel : connexion…', off: 'Temps réel inactif', error: 'Temps réel indisponible' + (rtMsg ? ' (' + rtMsg + ')' : '') }[rtState] || '');
function rtSet(s, m) { rtState = s; rtMsg = m || ''; dispatchEvent(new CustomEvent('sb-status')); }
const send = (w, tp, event, payload, jr) => { if (w && w.readyState === 1) w.send(JSON.stringify({ topic: tp, event, payload, ref: String(++ref), join_ref: jr })); };
const kick = d => { clearTimeout(kickT); kickT = setTimeout(() => syncNow(true), d); };
function rtRetry(slow) { clearTimeout(retryT); if (!sbConnected()) return; retryT = setTimeout(rtConnect, slow ? 60000 : Math.min(30000, 1000 * 2 ** Math.min(tries++, 5)) + Math.random() * 500); }
function rtStop() {
  clearTimeout(retryT); clearTimeout(kickT); clearInterval(hb); clearInterval(tokT);
  if (ws) { const w = ws; ws = null; w.onclose = w.onerror = w.onmessage = null; try { w.close(); } catch {} }
  tries = 0; rtSet('off');
}
function rtAuth(t) { if (ws && ws.readyState === 1 && topic) send(ws, topic, 'access_token', { access_token: t }, joinRef); }
async function rtConnect() {
  if (ws || !sbConnected() || navigator.onLine === false || document.hidden || typeof WebSocket === 'undefined') return;
  rtSet('connecting');
  let tk; try { tk = await token(); } catch { return rtRetry(); }
  if (ws) return;
  let w; try { w = new WebSocket(SB_URL.replace(/^http/i, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(SB_KEY) + '&vsn=1.0.0'); } catch { return rtRetry(); }
  ws = w; topic = 'realtime:' + TABLE + '-live';
  w.onopen = () => {
    joinRef = String(ref + 1);
    send(w, topic, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, postgres_changes: [{ event: '*', schema: 'public', table: TABLE }], private: false }, access_token: tk }, joinRef);
    clearInterval(hb); hb = setInterval(() => send(w, 'phoenix', 'heartbeat', {}), 25000);
    clearInterval(tokT); tokT = setInterval(() => { token().catch(() => {}); }, 300000);
  };
  w.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.topic !== topic) return;
    const pl = m.payload || {};
    if (m.event === 'phx_reply' && m.ref === joinRef) {
      if (pl.status === 'ok') { tries = 0; rtSet('on'); kick(0); } // rattrapage de ce qui a pu arriver pendant une coupure
      else { rtSet('error', 'abonnement refusé'); w.close(); rtRetry(true); }
    } else if (m.event === 'system' && pl.status === 'error') {
      console.warn('Temps réel non activé côté Supabase (publication supabase_realtime).'); rtSet('error', 'service indisponible'); try { w.close(); } catch {} rtRetry(true);
    } else if (m.event === 'postgres_changes') {
      const rec = pl.data && pl.data.record;
      if (rec && (rec.version === lastW || rec.version <= curVer)) return; // écho de notre propre écriture
      kick(300);
    } else if (m.event === 'phx_error' || m.event === 'phx_close') { try { w.close(); } catch {} }
  };
  w.onclose = () => { if (ws !== w) return; ws = null; clearInterval(hb); clearInterval(tokT); if (rtState !== 'error') rtSet(sbConnected() ? 'connecting' : 'off'); rtRetry(rtState === 'error'); };
  w.onerror = () => { try { w.close(); } catch {} };
}

export async function initSync() {
  addEventListener('data-changed', () => schedule(1500));
  addEventListener('data-restored', onRestored);
  addEventListener('online', () => { rtConnect(); syncNow(true); });
  addEventListener('offline', () => { if (sbConnected()) setSt('offline'); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { rtConnect(); syncNow(true); } });
  setInterval(() => { if (!document.hidden) syncNow(true); }, 60000);
  if (sbConnected()) {
    try {
      if (!cfg.userId) {
        const access = await token();
        const r = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + access } });
        if (!r.ok) throw await err(r, 'impossible de vérifier le compte');
        const user = await r.json();
        if (!user.id) throw new Error('Identifiant utilisateur Supabase introuvable.');
        cfg.userId = user.id; save();
        // Ancienne version : la base locale existante appartient au compte dont l'e-mail est mémorisé.
        await db.setAccountScope(user.id, !!cfg.email);
        location.reload();
        return;
      }
      if (db.getAccountScope() !== cfg.userId) {
        await db.setAccountScope(cfg.userId, false);
        location.reload();
        return;
      }
      setSt('pending'); syncNow(true); rtConnect();
    } catch (e) {
      console.warn('Initialisation du compte Supabase', e);
      setSt('error', e.message || 'Vérification du compte impossible');
    }
  } else setSt('off');
}

// ---------- Carte « Synchronisation » (page Sauvegarde) ----------
export function renderSyncCard(root) {
  const LBL = { ok: st.at ? 'À jour — dernière synchro à ' + hhmm(st.at) : 'À jour', sync: 'Synchronisation en cours…', pending: 'Modifications en attente d\'envoi…', offline: 'Hors ligne : envoi dès le retour d\'internet', error: 'Erreur' , off: 'Non connecté' };
  const draw = () => {
    if (!root.isConnected) { removeEventListener('sb-status', draw); return; }
    const on = sbConnected(), s = getSbStatus();
    if (!on && root.firstChild && root.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // saisie en cours : on ne vide pas le formulaire
    root.innerHTML = `<div class="card"><h3>Synchronisation temps réel entre appareils (Supabase)</h3>
      <p style="color:var(--muted);font-size:13px;margin-top:0">Une modification faite sur un appareil apparaît sur les autres en quelques secondes. Utilisez le même compte sur tous vos appareils.</p>
      ${on ? `<p style="font-weight:600;margin:6px 0" data-s="${esc(s.state)}">${esc(LBL[s.state] || '')}${s.state === 'error' ? ' — ' + esc(s.msg) : ''}</p>
        <p style="color:var(--muted);margin:0 0 10px">Compte : ${esc(sbEmail())} · ${esc(rtLabel())}</p>
        <label class="chk"><input type="checkbox" id="sbauto" ${cfg.sync ? 'checked' : ''}> Synchronisation automatique</label>
        <div class="bar" style="margin-top:10px"><button class="btn p" id="sbnow">Synchroniser maintenant</button><button class="btn d" id="sbout">Se déconnecter</button></div>
        <details style="margin-top:12px"><summary>Supprimer mes données du cloud</summary><p style="color:var(--muted);font-size:13px">Efface la copie synchronisée de vos données sur le serveur et désactive la synchronisation. Vos données restent sur cet appareil. Pour supprimer aussi votre compte, contactez le support (page Aide).</p><button class="btn d" id="sbdel">Supprimer mes données du cloud</button></details>`
      : `<form id="sbf" class="fg">
          <div class="full"><label for="sbname">Nom complet (création de compte)</label><input id="sbname" autocomplete="name" placeholder="Nom et prénom"></div>
          <div class="full"><label for="sbe">E-mail</label><input id="sbe" type="email" autocomplete="username" required value="${esc(cfg.email || '')}"></div>
          <div class="full"><label for="sbp">Mot de passe (8 caractères minimum)</label><input id="sbp" type="password" autocomplete="new-password" minlength="8" required></div>
          <div class="full err" id="sberr" role="alert"></div>
          <div class="full bar"><button class="btn p" type="submit" name="mode" value="login">Se connecter</button><button class="btn" type="button" id="sbsignup">Créer mon compte</button></div>
          <div class="full"><button class="btn s" type="button" id="sbforgot">Mot de passe oublié ?</button></div></form>
        ${s.msg ? `<p class="warn">${esc(s.msg)}</p>` : ''}`}</div>`;
    const $ = id => root.querySelector('#' + id);
    if ($('sbf')) $('sbf').onsubmit = async e => { e.preventDefault(); $('sberr').textContent = ''; try { await login($('sbe').value.trim(), $('sbp').value); } catch (x) { $('sberr').textContent = x.message || 'Connexion impossible : vérifiez votre accès Internet.'; } };
    if ($('sbsignup')) $('sbsignup').onclick = async () => { $('sberr').textContent = ''; try { const r = await signup($('sbe').value.trim(), $('sbp').value, $('sbname').value.trim()); if (r === 'confirm') $('sberr').textContent = 'Compte créé. Consultez votre e-mail pour confirmer l’inscription, puis connectez-vous.'; } catch (x) { $('sberr').textContent = x.message || 'Création du compte impossible.'; } };
    if ($('sbforgot')) $('sbforgot').onclick = async () => { $('sberr').textContent = ''; try { await requestPasswordReset($('sbe').value); toast('Si un compte existe pour cet e-mail, un lien de réinitialisation vient d’être envoyé (vérifiez aussi les courriers indésirables).'); } catch (x) { $('sberr').textContent = x.message || 'Envoi impossible.'; } };
    if ($('sbdel')) $('sbdel').onclick = async () => { if (!await confirmDlg('Supprimer définitivement vos données synchronisées sur le serveur ? Elles resteront sur cet appareil mais ne seront plus synchronisées.', 'Supprimer')) return; try { await deleteCloudData(); toast('Données du cloud supprimées.'); } catch (x) { toast(x.message || 'Suppression impossible.', true); } };
    if ($('sbnow')) $('sbnow').onclick = () => syncNow(false);
    if ($('sbout')) $('sbout').onclick = () => { logout(); toast('Déconnecté de Supabase.'); };
    if ($('sbauto')) $('sbauto').onchange = () => setAuto($('sbauto').checked);
  };
  addEventListener('sb-status', draw); draw();
}
