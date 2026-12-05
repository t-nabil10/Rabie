// Quotas du forfait d'essai : les mêmes limites que le forfait gratuit.
const SB_URL='https://xziuvncznegzmlavgprs.supabase.co', SB_KEY='sb_publishable_EHXpGaTevQPvl_Fz8jQe4A_dl6UHnm0', LS='facturationSB';
let cached=null, cachedAt=0;
function credentials(){try{return JSON.parse(localStorage.getItem(LS)||'{}')}catch{return {}}}
async function token(){const c=credentials();if(!c.refresh)throw new Error('Connectez-vous à votre compte pour vérifier votre accès.');if(c.access&&c.exp-60000>Date.now())return c.access;const r=await fetch(SB_URL+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:SB_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:c.refresh})});const j=await r.json();if(!r.ok)throw new Error(j.error_description||j.message||'Session Supabase expirée.');c.access=j.access_token;c.refresh=j.refresh_token;c.exp=Date.now()+(j.expires_in||3600)*1000;localStorage.setItem(LS,JSON.stringify(c));return c.access}
async function get(path,headers){const r=await fetch(SB_URL+path,{headers});const j=await r.json();if(!r.ok)throw new Error(j.message||j.error_description||'Impossible de vérifier votre abonnement.');return j}
export async function billingConfig(force=false){if(!force&&cached&&Date.now()-cachedAt<60000)return cached;const t=await token();const rows=await get('/rest/v1/app_billing_config?select=*&id=eq.true&limit=1',{apikey:SB_KEY,Authorization:'Bearer '+t});cached=rows[0]||{monthly_price:99,annual_price:999,trial_hours:24,limits:{invoices:5,delivery:5,credit_notes:5,stock:2,clients:2,companies:2}};cachedAt=Date.now();return cached}
export function invalidateBillingConfig(){cached=null;cachedAt=0}
export async function assertCreateAllowed(store,count,record={}){
  const t=await token(),headers={apikey:SB_KEY,Authorization:'Bearer '+t};
  const [admins,subs,trials,cfg]=await Promise.all([
    get('/rest/v1/app_admins?select=user_id&limit=1',headers),
    get('/rest/v1/user_subscriptions?select=status,ends_at&limit=1',headers),
    get('/rest/v1/user_trials?select=starts_at,ends_at&limit=1',headers),
    billingConfig()
  ]);
  const admin=admins?.length>0, sub=subs?.[0], paid=!!(sub&&sub.status==='active'&&sub.ends_at&&new Date(sub.ends_at)>new Date());
  if(admin||paid)return;
  const trial=trials?.[0], trialEnds=trial?(trial.ends_at?new Date(trial.ends_at):new Date(new Date(trial.starts_at).getTime()+Number(cfg.trial_hours??24)*3600000)):null;
  if(!trial||!trialEnds||trialEnds<=new Date())throw new Error('Votre période d’essai de 24 heures est terminée. Choisissez un abonnement et envoyez votre preuve de virement pour réactiver l’application.');
  const kind=store==='invoices'?(record.kind==='avoir'?'credit_notes':'invoices'):({bl:'delivery',articles:'stock',clients:'clients',entrepreneurs:'companies'}[store]);
  if(!kind)return;
  const limit=Number(cfg.limits?.[kind]??Infinity);
  if(count>=limit){const labels={invoices:'factures',delivery:'bons de livraison',credit_notes:'avoirs',stock:'articles en stock',clients:'clients',companies:'entreprises'};throw new Error(`Limite de la période d’essai atteinte : ${limit} ${labels[kind]}. Vous pouvez poursuivre après activation d’un abonnement.`)}
}
