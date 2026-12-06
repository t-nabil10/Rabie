import { esc, toast, confirmDlg } from './ui.js';
import { billingConfig, invalidateBillingConfig, getAccess, invalidateAccess } from './plan-limits.js';
import { SB_URL, SB_KEY, readCfg, accessToken } from './sb-auth.js';

const DEFAULTS = {monthly_price:99,annual_price:999,trial_hours:24,limits:{invoices:5,delivery:5,credit_notes:5,stock:2,clients:2,companies:2}};
const cfg = readCfg, auth = accessToken;
async function api(path, options={}) {
  const t=await auth(), headers={apikey:SB_KEY,Authorization:'Bearer '+t,...(options.headers||{})};
  const r=await fetch(SB_URL+path,{...options,headers});
  if(!r.ok){let j={};try{j=await r.json()}catch{};throw new Error(j.message||j.error_description||j.error||`Erreur serveur (${r.status})`)}
  if(r.status===204)return null; const ct=r.headers.get('content-type')||'';return ct.includes('json')?r.json():r;
}
const fmt = d => d ? new Date(d).toLocaleDateString('fr-FR') : '—';
const money = n => Number(n||0).toLocaleString('fr-FR',{maximumFractionDigits:2})+' DH';
export async function accessState(){
  const a = await getAccess();
  return { logged: a.logged, active: a.logged, paid: a.paid, admin: a.admin, subscription: a.subscription, trial: a.trial, trialExpired: a.trialExpired, config: a.config, stale: !!a.stale, error: a.error };
}
export async function renderSubscriptions(root){
  invalidateAccess();
  await renderSubscriptionsInner(root);
  const a = await getAccess();
  if (a.error && root.isConnected) root.insertAdjacentHTML('afterbegin', `<div class="card"><p class="warn" style="margin:0"><b>Serveur injoignable (hors ligne ou indisponible).</b> Dernier état connu affiché — vos données restent utilisables. <small>(${esc(a.error)})</small></p></div>`);
}
async function renderSubscriptionsInner(root){
  root.innerHTML='<div class="card"><h3>Abonnement</h3><p>Chargement…</p></div>';
  let state=await accessState();
  if(!root.isConnected)return;
  if(!state.logged){root.innerHTML='<div class="card"><h3>Créer un compte / Se connecter</h3><p>Ouvrez <b>Sauvegarde</b>, puis créez votre compte. Une période d’essai gratuite commencera automatiquement après la création du compte.</p><a class="btn p" href="#sauvegarde">Ouvrir la connexion</a></div>';return;}
  if(state.admin){await renderAdmin(root);return;}
  const sub=state.subscription, trial=state.trial, config=state.config||DEFAULTS;
  const MONTHLY=Number(config.monthly_price||99), ANNUAL=Number(config.annual_price||999);
  let accessLabel=trial?`<p class="ok"><b>Période d’essai de ${Number(config.trial_hours||24)} heures en cours.</b></p><p>Limites pendant l’essai : ${config.limits.invoices} factures · ${config.limits.delivery} bons de livraison · ${config.limits.credit_notes} avoirs · ${config.limits.stock} articles en stock · ${config.limits.clients} clients · ${config.limits.companies} entreprises. Votre essai expire le ${new Date(trial.ends_at).toLocaleString('fr-FR')}.</p>`:state.paid?`<p class="ok"><b>Abonnement actif</b></p><p>Formule : ${sub.plan==='annual'?'Annuel':'Mensuel'} · Expire le ${fmt(sub.ends_at)}</p>`:`<p class="warn"><b>Période d’essai terminée.</b></p><p>L’accès à l’application est suspendu jusqu’à l’activation d’un abonnement. Vos données ne sont pas supprimées.</p>`;
  let bank={}; try { const b=await api('/rest/v1/app_payment_settings?select=account_holder,bank_name,rib,iban,instructions&id=eq.true&limit=1'); bank=b?.[0]||{}; } catch {}
  root.innerHTML=`<div class="card"><h3>Votre accès Facturation</h3>${accessLabel}<p>Après la période d’essai, choisissez une formule et effectuez un virement bancaire. L’accès sera activé après vérification du reçu.</p></div>
  <div class="stats"><div class="stat"><span>Abonnement mensuel</span><b>${money(MONTHLY)}</b><span>30 jours après validation</span></div><div class="stat"><span>Abonnement annuel</span><b>${money(ANNUAL)}</b><span>365 jours après validation</span></div></div>
  <div class="card"><h3>Coordonnées bancaires</h3>${bank.account_holder?`<p><b>Titulaire :</b> ${esc(bank.account_holder)}</p>`:''}${bank.bank_name?`<p><b>Banque :</b> ${esc(bank.bank_name)}</p>`:''}${bank.rib?`<p><b>RIB :</b> <code>${esc(bank.rib)}</code></p>`:''}${bank.iban?`<p><b>IBAN :</b> <code>${esc(bank.iban)}</code></p>`:''}${bank.instructions?`<p>${esc(bank.instructions)}</p>`:''}${!bank.account_holder&&!bank.bank_name&&!bank.rib&&!bank.iban?'<p>Les coordonnées bancaires seront ajoutées prochainement.</p>':''}</div>
  <form class="card" id="payform"><h3>Envoyer une preuve de virement</h3><div class="fg"><div><label>Formule</label><select id="plan"><option value="monthly">Mensuel — ${MONTHLY} DH</option><option value="annual">Annuel — ${ANNUAL} DH</option></select></div><div class="full"><label>Référence / Nom sur le reçu (facultatif)</label><input id="reference" maxlength="120" placeholder="Référence de transaction"></div><div class="full"><label>Photo du reçu (JPG, PNG ou PDF, 5 Mo maximum)</label><input id="proof" type="file" accept="image/jpeg,image/png,application/pdf" required></div></div><p class="err" id="payerr" role="alert"></p><button class="btn p" id="paysend">Envoyer pour validation</button></form>
  <div class="card"><h3>Historique de vos demandes</h3><div id="myrequests">Chargement…</div></div>`;
  root.querySelector('#payform').onsubmit=async e=>{e.preventDefault();const err=root.querySelector('#payerr'),btn=root.querySelector('#paysend');err.textContent='';const file=root.querySelector('#proof').files[0];if(!file)return;if(file.size>5*1024*1024){err.textContent='Le fichier dépasse 5 Mo.';return;}if(!['image/jpeg','image/png','application/pdf'].includes(file.type)){err.textContent='Format non accepté.';return;}btn.disabled=true;try{
    const c=cfg(),uid=c.userId;if(!uid)throw new Error('Identifiant du compte introuvable. Reconnectez-vous.');
    const plan=root.querySelector('#plan').value,price=plan==='annual'?ANNUAL:MONTHLY;
    const path=`${uid}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
    const token=await auth();const up=await fetch(`${SB_URL}/storage/v1/object/payment-proofs/${path}`,{method:'POST',headers:{apikey:SB_KEY,Authorization:'Bearer '+token,'Content-Type':file.type,'x-upsert':'false'},body:file});if(!up.ok){let j={};try{j=await up.json()}catch{};throw new Error(j.message||'Échec de l’envoi du justificatif.');}
    const created=await api('/rest/v1/payment_requests',{method:'POST',headers:{'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({user_id:uid,plan,amount_dh:price,payment_method:'bank_transfer',reference:root.querySelector('#reference').value.trim(),proof_path:path,status:'pending'})});
    const requestId=Array.isArray(created)?created[0]?.id:null;
    if(requestId) fetch(SB_URL + '/functions/v1/admin-notify',{method:'POST',headers:{apikey:SB_KEY,Authorization:'Bearer '+await auth(),'Content-Type':'application/json'},body:JSON.stringify({event:'payment',userId:uid,requestId})}).catch(()=>{});
    toast('Demande envoyée. Elle sera activée après vérification.');await renderSubscriptions(root);
  }catch(x){err.textContent=x.message||'Erreur lors de l’envoi.';btn.disabled=false;}};
  await paintRequests(root);
}
async function paintRequests(root){try{const rows=await api('/rest/v1/payment_requests?select=id,plan,amount_dh,payment_method,status,created_at,admin_note&order=created_at.desc&limit=20');const el=root.querySelector('#myrequests');if(!el)return;el.innerHTML=rows.length?`<div class="tw"><table><thead><tr><th>Date</th><th>Formule</th><th>Montant</th><th>Mode</th><th>Statut</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${fmt(x.created_at)}</td><td>${x.plan==='annual'?'Annuel':'Mensuel'}</td><td>${money(x.amount_dh)}</td><td>Virement bancaire</td><td>${x.status==='approved'?'<span class="ok">Validé</span>':x.status==='rejected'?'<span class="warn">Refusé</span>':'En attente'}</td></tr>`).join('')}</tbody></table></div>`:'Aucune demande pour le moment.';}catch(e){const el=root.querySelector('#myrequests');if(el)el.textContent=e.message;}}
async function renderAdmin(root){
  root.innerHTML='<div class="card"><h3>Administration</h3><p>Chargement des paramètres…</p></div>';
  try{const [rows,cfg]=await Promise.all([api('/rest/v1/payment_requests?select=id,user_id,plan,amount_dh,payment_method,reference,proof_path,status,created_at,admin_note&order=created_at.desc&limit=100'),billingConfig(true)]);
    const lim=cfg.limits||DEFAULTS.limits;
    root.innerHTML=`<div class="card"><h3>Paramètres des forfaits</h3><p>Modifiez ici les tarifs, la durée d’essai et les quotas appliqués pendant la période d’essai.</p><form id="billingform"><div class="fg">
    <div><label>Prix mensuel (DH)</label><input id="monthly_price" type="number" min="1" required value="${Number(cfg.monthly_price)}"></div><div><label>Prix annuel (DH)</label><input id="annual_price" type="number" min="1" required value="${Number(cfg.annual_price)}"></div>
    <div><label>Durée d’essai (heures)</label><input id="trial_hours" type="number" min="0" max="8760" required value="${Number(cfg.trial_hours)}"></div><div></div>
    <div><label>Factures pendant l’essai</label><input id="lim_invoices" type="number" min="0" value="${Number(lim.invoices)}"></div><div><label>Bons de livraison</label><input id="lim_delivery" type="number" min="0" value="${Number(lim.delivery)}"></div>
    <div><label>Factures avoir</label><input id="lim_credit_notes" type="number" min="0" value="${Number(lim.credit_notes)}"></div><div><label>Articles en stock</label><input id="lim_stock" type="number" min="0" value="${Number(lim.stock)}"></div>
    <div><label>Clients</label><input id="lim_clients" type="number" min="0" value="${Number(lim.clients)}"></div><div><label>Entreprises</label><input id="lim_companies" type="number" min="0" value="${Number(lim.companies)}"></div>
    </div><p class="err" id="billingerr"></p><button class="btn p">Enregistrer les paramètres</button></form></div>
    <div class="card"><h3>Demandes de paiement</h3><p>Vérifiez chaque reçu avant validation.</p><div class="stats"><div class="stat"><span>Demandes</span><b>${rows.length}</b></div><div class="stat"><span>En attente</span><b>${rows.filter(x=>x.status==='pending').length}</b></div><div class="stat"><span>Validées</span><b>${rows.filter(x=>x.status==='approved').length}</b></div></div></div><div id="adminrows"></div>`;
    root.querySelector('#billingform').onsubmit=async e=>{e.preventDefault();const val=id=>Number(root.querySelector('#'+id).value);const next={monthly_price:val('monthly_price'),annual_price:val('annual_price'),trial_hours:val('trial_hours'),limits:{invoices:val('lim_invoices'),delivery:val('lim_delivery'),credit_notes:val('lim_credit_notes'),stock:val('lim_stock'),clients:val('lim_clients'),companies:val('lim_companies')}};const err=root.querySelector('#billingerr');try{if(next.monthly_price<1||next.annual_price<1||next.trial_hours<0||Object.values(next.limits).some(x=>x<0||!Number.isInteger(x)))throw new Error('Vérifiez les valeurs : les limites doivent être des nombres entiers positifs ou nuls.');await api('/rest/v1/app_billing_config?id=eq.true',{method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify(next)});invalidateBillingConfig();toast('Paramètres enregistrés.');await renderAdmin(root);}catch(x){err.textContent=x.message;}};
    const box=root.querySelector('#adminrows');
    if(!rows.length){box.innerHTML='<div class="card empty">Aucune demande reçue.</div>';return;}
    for(const x of rows){let proof='';try{const signed=await api('/storage/v1/object/sign/payment-proofs/'+x.proof_path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:600})});proof=SB_URL+'/storage/v1'+signed.signedURL;}catch{}
      const card=document.createElement('div');card.className='card';card.innerHTML=`<h3>Demande #${esc(x.id.slice(0,8))} — ${x.plan==='annual'?'Annuel':'Mensuel'}</h3><p>${money(x.amount_dh)} · Virement bancaire · ${fmt(x.created_at)}</p><p>Utilisateur : <code>${esc(x.user_id)}</code></p><p>Référence : ${esc(x.reference||'—')} · Statut : <b>${esc(x.status)}</b></p>${proof?`<p><a href="${esc(proof)}" target="_blank" rel="noopener">Voir le justificatif</a></p>`:'<p class="warn">Justificatif indisponible</p>'}<label>Note administrative</label><input id="note-${esc(x.id)}" maxlength="300" value="${esc(x.admin_note||'')}" placeholder="Motif de refus ou note"><div class="bar" style="margin-top:10px"><button class="btn p" data-approve="${esc(x.id)}" ${x.status==='approved'?'disabled':''}>Valider et activer</button><button class="btn d" data-reject="${esc(x.id)}" ${x.status!=='pending'?'disabled':''}>Refuser</button></div>`;box.append(card);
    }
    box.querySelectorAll('[data-approve]').forEach(b=>b.onclick=async()=>{if(!await confirmDlg('Confirmer le paiement et activer cet abonnement ?','Valider'))return;b.disabled=true;try{await api('/rest/v1/rpc/approve_payment_request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_request_id:b.dataset.approve})});toast('Abonnement activé.');await renderAdmin(root);}catch(e){toast(e.message,true);b.disabled=false;}});
    box.querySelectorAll('[data-reject]').forEach(b=>b.onclick=async()=>{const id=b.dataset.reject,note=root.querySelector('#note-'+CSS.escape(id)).value.trim();if(!await confirmDlg('Refuser cette demande de paiement ?','Refuser'))return;b.disabled=true;try{await api('/rest/v1/payment_requests?id=eq.'+encodeURIComponent(id),{method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({status:'rejected',admin_note:note})});toast('Demande refusée.');await renderAdmin(root);}catch(e){toast(e.message,true);b.disabled=false;}});
  }catch(e){root.innerHTML=`<div class="card"><h3>Administration</h3><p class="warn">${esc(e.message)}</p></div>`;}
}
