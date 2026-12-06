// Accès utilisateur : administrateur, abonnement actif ou période d’essai limitée. Aucun forfait gratuit permanent.
// IMPORTANT : ce contrôle côté navigateur sert à l'expérience (messages clairs). La protection réelle des données du cloud est côté serveur
// (voir v17-2-limites-serveur-facturation.sql) : un utilisateur qui modifierait le code de l'application ne peut pas synchroniser plus que son forfait.
import { SB_URL, SB_KEY, readCfg, accessToken } from './sb-auth.js';

export const DEFAULT_CONFIG = { monthly_price: 99, annual_price: 999, trial_hours: 24, limits: { invoices: 5, delivery: 5, credit_notes: 5, stock: 2, clients: 2, companies: 2 } };
const CACHE_KEY = 'facturationAccess';   // dernier état connu : l'application reste utilisable hors ligne
const OFFLINE_GRACE = 14 * 864e5;        // 14 jours hors ligne avec le dernier état connu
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
  const paid = !!(sub && sub.status === 'active' && sub.ends_at && new Date(sub.ends_at).getTime() > now);
  const trialEnd = trial ? new Date(trial.starts_at).getTime() + Number(config.trial_hours ?? 24) * 3600000 : 0;
  const trialActive = !!(trial && new Date(trial.starts_at).getTime() <= now && trialEnd > now);
  return { logged: true, admin: !!raw.admin, paid, subscription: sub, trial: trialActive && !paid ? { ...trial, ends_at: new Date(trialEnd).toISOString() } : null, trialExpired: !!trial && !trialActive && !paid, config };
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
      memo = { ...derive(cache ? cache.raw : {}), logged: !!readCfg().refresh, stale: true, error: e.message || 'Serveur injoignable' };
      memoAt = Date.now() - (TTL - 15000); // nouvel essai dans ~15 s
      return memo;
    } finally { pending = null; }
  })();
  return pending;
}
export const billingConfig = async (force = false) => (await getAccess({ force })).config;

const KINDS = { invoices: ['invoices', 'factures'], delivery: ['bl', 'bons de livraison'], credit_notes: ['invoices', 'avoirs'], stock: ['articles', 'articles en stock'], clients: ['clients', 'clients'], companies: ['entrepreneurs', 'entreprises'] };
// Appelée par database.js avant toute CRÉATION d'enregistrement.
export async function assertCreateAllowed(store, count, record = {}, requested = 1) {
  const a = await getAccess();
  if (!a.logged) return; // Le mode local reste géré par le module de connexion.
  if (a.admin || a.paid) return;
  if (!a.trial) throw new Error('Votre période d’essai de 24 heures est terminée. Vos données restent conservées sur cet appareil. Pour continuer à utiliser Facturation et synchroniser vos données, choisissez un abonnement dans le menu « Abonnement ».');
  const key = store === 'invoices' ? (record.kind === 'avoir' ? 'credit_notes' : 'invoices') : store === 'bl' ? 'delivery' : store === 'articles' ? 'stock' : store === 'clients' ? 'clients' : store === 'entrepreneurs' ? 'companies' : '';
  if (!key) return;
  const limit = Number(a.config.limits?.[key]);
  if (Number.isFinite(limit) && count + Math.max(1, Number(requested) || 1) > limit) {
    throw new Error(`Limite de la période d’essai atteinte : ${limit} ${KINDS[key][1]}. Vos données sont conservées. Pour continuer, choisissez un abonnement dans le menu « Abonnement ».`);
  }
}
