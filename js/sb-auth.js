// Session Supabase UNIQUE pour toute l'application (synchro, abonnement, limites du forfait).
// Avant, 3 modules renouvelaient chacun le jeton : Supabase invalide le « refresh token » déjà utilisé, ce qui pouvait déconnecter l'utilisateur au hasard.
// Ici : une seule lecture de localStorage à chaque appel + un seul renouvellement à la fois (partagé).
export const SB_URL = 'https://xziuvncznegzmlavgprs.supabase.co';
export const SB_KEY = 'sb_publishable_EHXpGaTevQPvl_Fz8jQe4A_dl6UHnm0'; // clé publique : la sécurité repose sur la RLS côté Supabase
const LS = 'facturationSB'; // jamais inclus dans les sauvegardes

export const readCfg = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
export function patchCfg(patch) { const c = { ...readCfg(), ...patch }; try { localStorage.setItem(LS, JSON.stringify(c)); } catch {} return c; }

const errOf = async (r, fb) => { let m = ''; try { const j = await r.json(); m = j.error_description || j.msg || j.message || j.error || ''; } catch {} return Object.assign(new Error(m || `${fb} (${r.status})`), { status: r.status }); };
let inflight = null, onRefresh = null;
export const setRefreshListener = fn => { onRefresh = fn; }; // la synchro temps réel doit connaître le nouveau jeton

export async function accessToken() {
  const c = readCfg();
  if (!c.refresh) throw Object.assign(new Error('Non connecté.'), { status: 401 });
  if (c.access && c.exp - 60000 > Date.now()) return c.access;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const r = await fetch(SB_URL + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: c.refresh }) });
      if (!r.ok) {
        // Une autre fenêtre a peut-être déjà renouvelé le jeton : on ne déconnecte que si le jeton stocké est toujours celui qui vient d'échouer.
        if (r.status >= 400 && r.status < 500 && readCfg().refresh === c.refresh) patchCfg({ access: '', refresh: '', exp: 0 });
        throw await errOf(r, 'Session expirée, reconnectez-vous');
      }
      const j = await r.json();
      patchCfg({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, ...(j.user?.id ? { userId: j.user.id } : {}) });
      onRefresh?.(j.access_token);
      return j.access_token;
    } finally { inflight = null; }
  })();
  return inflight;
}
