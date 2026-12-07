// Accès utilisateur : admin / abonné / essai limité / lecture seule après expiration.
// IMPORTANT : ce contrôle côté navigateur sert à l'expérience (messages clairs). La protection réelle des données du cloud est côté serveur
// (voir v17-2-limites-serveur-facturation.sql) : un utilisateur qui modifierait le code de l'application ne peut pas synchroniser plus que son forfait.
import { SB_URL, SB_KEY, readCfg, accessToken } from './sb-auth.js';

export const DEFAULT_CONFIG = { monthly_price: 99, annual_price: 999, trial_hours: 24, monthly_days: 30, annual_days: 365, max_pending_requests: 3, limits: { invoices: 5, delivery: 5, credit_notes: 5, stock: 2, clients: 2, companies: 2 } };
const CACHE_KEY = 'facturationAccess';   // dernier état connu, utilisé pour afficher l'état hors ligne
const OFFLINE_GRACE = 14 * 864e5;        // cache d'affichage ; toute écriture est bloquée si la vérification échoue
const OFFLINE_WRITE_GRACE = 72 * 3600e3; // hors ligne : modifications autorisées 72 h après la dernière vérification serveur réussie (0 = lecture seule dès la perte de connexion)
const TTL = 60000;                       // pas plus d'une vérification serveur par minute

const noUser = () => ({ logged: false, admin: false, paid: false, subscription: null, trial: null, trialExpired: false, config: DEFAULT_CONFIG });
async function rest(path, token) {
  const r = await fetch(SB_URL + '/rest/v1/' + path, { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + token }, cache: 'no-store' });
  if (!r.ok) throw Object.assign(new Error(`Erreur serveur (${r.status})`), { status: r.status });
  return r.json();
}
// État calculé à partir des données brutes : recalculé à chaque lecture (un abonnement expiré le reste même sans réseau).
function derive(raw) {
  const now = Date.now(), config = { ...DEFAULT_CONFIG, ...(raw.config || {}), limits: { ...DEFAULT_CONFIG.limits, ...(raw.config?.limits || {}) } };
  const sub = raw.sub || null, trial = raw.trial || null;
  const suspended = !!(sub && sub.status === 'suspended');
  const paid = !!(sub && sub.status === 'active' && sub.ends_at && new Date(sub.ends_at).getTime() > now);
  const trialEnd = trial ? new Date(trial.starts_at).getTime() + Number(config.trial_hours ?? 24) * 3600000 : 0;
  const trialActive = !suspended && !!(trial && new Date(trial.starts_at).getTime() <= now && trialEnd > now);
  const admin = !!raw.admin;
  const entitled = admin || paid || trialActive;
  return { logged: true, admin, paid, suspended, entitled, writeAllowed: entitled, readOnly: !entitled,
    subscription: sub, trial: trialActive && !paid ? { ...trial, ends_at: new Date(trialEnd).toISOString() } : null,
    trialActive: trialActive && !paid, trialExpired: !!trial && !trialActive && !paid, config };
}
const readCache = uid => { try { const c = JSON.parse(localStorage.getItem(CACHE_KEY)); return c && c.uid === (uid || '') && Date.now() - c.at < OFFLINE_GRACE ? c : null; } catch { return null; } };

let memo = null, memoAt = 0, pending = null;
export function invalidateAccess() { memo = null; memoAt = 0; }
export const invalidateBillingConfig = invalidateAccess;

export async function getAccess({ force = false } = {}) {
  const cfg = readCfg(); if (!cfg.refresh) return noUser();
  if (!force && memo && Date.now() - memoAt < TTL) return memo;
  if (pending) return pending;
  pending = (async () => {
    try {
      const t = await accessToken();
      const [a, s, tr, cf] = await Promise.all([rest('app_admins?select=user_id&limit=1', t), rest('user_subscriptions?select=status,plan,starts_at,ends_at&limit=1', t), rest('user_trials?select=starts_at,ends_at&limit=1', t), rest('app_billing_config?select=*&id=eq.true&limit=1', t)]);
      const raw = { admin: a.length > 0, sub: s[0] || null, trial: tr[0] || null, config: cf[0] || null };
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ uid: cfg.userId || '', at: Date.now(), raw })); } catch {}
      memo = { ...derive(raw), stale: false }; memoAt = Date.now(); return memo;
    } catch (e) {
      // Hors ligne, serveur indisponible, session expirée… : on ne bloque JAMAIS l'accès aux données de l'utilisateur.
      const cache = readCache(readCfg().userId);
      // Hors ligne : on garde les droits du dernier état VÉRIFIÉ (dates d'essai / d'abonnement recalculées localement, donc un essai expiré le reste),
      // mais seulement pendant OFFLINE_WRITE_GRACE ; au-delà, ou sans état vérifié, lecture seule.
      const base = derive(cache ? cache.raw : {}), grace = !!cache && base.entitled && Date.now() - cache.at < OFFLINE_WRITE_GRACE;
      memo = { ...base, logged: !!readCfg().refresh, stale: true, offlineGrace: grace, writeAllowed: grace, readOnly: !grace, error: e.message || 'Serveur injoignable' };
      memoAt = Date.now() - (TTL - 15000); // nouvel essai dans ~15 s
      return memo;
    } finally { pending = null; }
  })();
  return pending;
}
export const billingConfig = async (force = false) => (await getAccess({ force })).config;

// Toutes les mutations locales passent par cette garde. En cas d'absence de vérification serveur,
// on passe en lecture seule par sécurité : la lecture et l'export restent disponibles.
const USER_STORES = new Set(['entrepreneurs','clients','groups','invoices','counters','settings','articles','stockMoves','bl']);
const INTERNAL_STORES = new Set(['meta','backupLog','restoreLog']);
export async function assertWriteAllowed(store = '') {
  if (!USER_STORES.has(store)) return;
  let a = await getAccess();
  // Ne pas laisser le cache d'une minute prolonger un essai ou un abonnement déjà expiré.
  const timeExpired = (a.trial?.ends_at && Date.parse(a.trial.ends_at) <= Date.now()) ||
    (a.subscription?.ends_at && Date.parse(a.subscription.ends_at) <= Date.now());
  if (timeExpired) { invalidateAccess(); a = await getAccess({ force: true }); }
  if (!a.logged) throw new Error('Connectez-vous pour modifier vos données.');
  if (a.stale && !a.offlineGrace) throw new Error('Vérification de l’abonnement impossible depuis trop longtemps. Connectez-vous à Internet pour pouvoir modifier vos données.');
  if (!a.writeAllowed) throw new Error(a.suspended ? 'Votre abonnement a été suspendu par l’administrateur. Accès en lecture seule : vous pouvez consulter et exporter vos données.' : 'Votre période d’essai est terminée. Accès en lecture seule : vous pouvez consulter et exporter vos données, mais pas les créer, modifier ou supprimer.');
}
const KINDS = { invoices: ['invoices', 'factures'], delivery: ['bl', 'bons de livraison'], credit_notes: ['invoices', 'avoirs'], stock: ['articles', 'articles en stock'], clients: ['clients', 'clients'], companies: ['entrepreneurs', 'entreprises'] };
function quotaKey(store, record = {}) {
  return store === 'invoices' ? (record.kind === 'avoir' ? 'credit_notes' : 'invoices') : store === 'bl' ? 'delivery' : store === 'articles' ? 'stock' : store === 'clients' ? 'clients' : store === 'entrepreneurs' ? 'companies' : '';
}
export async function assertCreateAllowed(store, count, record = {}) {
  await assertWriteAllowed(store);
  const a = await getAccess();
  if (!a.trialActive || a.admin || a.paid) return;
  const key = quotaKey(store, record);
  if (!key) return;
  const limit = Number(a.config.limits?.[key]);
  if (Number.isFinite(limit) && count >= limit) throw new Error(`Quota de l’essai atteint : ${limit} ${KINDS[key][1]}. Choisissez un abonnement pour continuer.`);
}
export async function assertDatasetAllowed(data = {}) {
  const a = await getAccess();
  if (!a.logged || a.stale || !a.writeAllowed) {
    if (a.stale) throw new Error('Vérification de l’abonnement impossible. Connectez-vous à Internet avant toute restauration.');
    throw new Error('Accès en lecture seule : la restauration et la modification des données nécessitent un abonnement actif ou un essai en cours.');
  }
  if (!a.trialActive || a.admin || a.paid) return;
  const rows = data || {};
  const counts = {
    invoices: (rows.invoices || []).filter(x => x.kind !== 'avoir').length,
    credit_notes: (rows.invoices || []).filter(x => x.kind === 'avoir').length,
    delivery: (rows.bl || []).length, stock: (rows.articles || []).length,
    clients: (rows.clients || []).length, companies: (rows.entrepreneurs || []).length
  };
  for (const [key, count] of Object.entries(counts)) {
    const limit = Number(a.config.limits?.[key]);
    if (Number.isFinite(limit) && count > limit) throw new Error(`La sauvegarde dépasse le quota d’essai (${KINDS[key][1]} : maximum ${limit}).`);
  }
}
