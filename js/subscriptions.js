import { esc, toast, confirmDlg } from './ui.js';
import { billingConfig, invalidateBillingConfig, getAccess, invalidateAccess } from './plan-limits.js';
import { SB_URL, SB_KEY, readCfg, accessToken, patchCfg } from './sb-auth.js';
import { deleteCurrentAccountDB } from './database.js';

const DEFAULTS = {monthly_price:99,annual_price:999,trial_hours:24,monthly_days:30,annual_days:365,max_pending_requests:3,limits:{invoices:5,delivery:5,credit_notes:5,stock:2,clients:2,companies:2}};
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
  return { logged: a.logged, active: a.logged, paid: a.paid, suspended: !!a.suspended, admin: a.admin, entitled: !!a.entitled, writeAllowed: !!a.writeAllowed, readOnly: !!a.readOnly, offlineGrace: !!a.offlineGrace, trialActive: !!a.trialActive, subscription: a.subscription, trial: a.trial, trialExpired: a.trialExpired, config: a.config, stale: !!a.stale, error: a.error };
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
  const MONTHLY=Number(config.monthly_price??99), ANNUAL=Number(config.annual_price??999);
  let accessLabel=state.suspended?`<p class="warn"><b>Votre abonnement a été suspendu par l’administrateur.</b></p><p>Vos données restent consultables et exportables. Les modifications et la synchronisation sont désactivées. Contactez l’administrateur pour plus d’informations.</p>`:trial?`<p class="ok"><b>Période d’essai de ${Number(config.trial_hours||24)} heures en cours.</b></p><p>Votre essai expire le ${new Date(trial.ends_at).toLocaleString('fr-FR')}.</p><p>Quotas : ${config.limits.invoices} factures · ${config.limits.delivery} bons de livraison · ${config.limits.credit_notes} avoirs · ${config.limits.stock} articles · ${config.limits.clients} clients · ${config.limits.companies} entreprises.</p>`:state.paid?`<p class="ok"><b>Abonnement actif</b></p><p>Formule : ${sub.plan==='annual'?'Annuel':'Mensuel'} · Expire le ${fmt(sub.ends_at)}</p>`:`<p class="warn"><b>Période d’essai terminée — accès en lecture seule.</b></p><p>Vous pouvez consulter et exporter vos données existantes. La création, la modification et la suppression sont désactivées jusqu’à l’activation d’un abonnement.</p>`;
  let bank={}; try { const b=await api('/rest/v1/app_payment_settings?select=account_holder,bank_name,rib,iban,instructions,support_whatsapp,support_email,support_hours&id=eq.true&limit=1'); bank=b?.[0]||{}; } catch {}
  const supportBlock = state.suspended ? `<div class="card"><h3>Contacter l’administration</h3><p>Votre accès est suspendu. Contactez-nous pour connaître la raison et résoudre le problème.</p>${bank.support_whatsapp?`<p><a class="btn p" target="_blank" rel="noopener" href="https://wa.me/${esc(bank.support_whatsapp.replace(/\D/g,''))}?text=${encodeURIComponent('Bonjour, mon compte Facturation est suspendu. Merci de vérifier ma situation.')}">Contacter par WhatsApp</a></p>`:''}${bank.support_email?`<p><a class="btn s" href="mailto:${esc(bank.support_email)}?subject=${encodeURIComponent('Compte Facturation suspendu')}">Contacter par e-mail</a></p>`:''}${bank.support_hours?`<p><small>${esc(bank.support_hours)}</small></p>`:''}</div>` : '';
  const paymentHint = (state.paid || state.suspended) ? '' : '<p>Après la période d’essai, choisissez une formule et effectuez un virement bancaire. L’accès sera activé après vérification du reçu.</p>';
  const paymentSection = (state.suspended || state.paid) ? '' : `
  <div class="stats"><div class="stat"><span>Abonnement mensuel</span><b>${money(MONTHLY)}</b><span>${Number(config.monthly_days??30)} jours après validation</span></div><div class="stat"><span>Abonnement annuel</span><b>${money(ANNUAL)}</b><span>${Number(config.annual_days??365)} jours après validation</span></div></div>
  <div class="card"><h3>Coordonnées bancaires</h3>${bank.account_holder?`<p><b>Titulaire :</b> ${esc(bank.account_holder)}</p>`:''}${bank.bank_name?`<p><b>Banque :</b> ${esc(bank.bank_name)}</p>`:''}${bank.rib?`<p><b>RIB :</b> <code>${esc(bank.rib)}</code></p>`:''}${bank.iban?`<p><b>IBAN :</b> <code>${esc(bank.iban)}</code></p>`:''}${bank.instructions?`<p>${esc(bank.instructions)}</p>`:''}${!bank.account_holder&&!bank.bank_name&&!bank.rib&&!bank.iban?'<p>Les coordonnées bancaires seront ajoutées prochainement.</p>':''}</div>
  <form class="card" id="payform"><h3>Envoyer une preuve de virement</h3><div class="fg"><div><label>Formule</label><select id="plan"><option value="monthly">Mensuel — ${MONTHLY} DH</option><option value="annual">Annuel — ${ANNUAL} DH</option></select></div><div class="full"><label>Référence / Nom sur le reçu (facultatif)</label><input id="reference" maxlength="120" placeholder="Référence de transaction"></div><div class="full"><label>Photo du reçu (JPG, PNG ou PDF, 5 Mo maximum)</label><input id="proof" type="file" accept="image/jpeg,image/png,application/pdf" required></div></div><p class="err" id="payerr" role="alert"></p><button class="btn p" id="paysend">Envoyer pour validation</button></form>`;
  root.innerHTML=`<div class="card"><h3>Votre accès Facturation</h3>${accessLabel}${paymentHint}</div>${supportBlock}
  ${paymentSection}
  <div class="card"><h3>Historique de vos demandes</h3><div id="myrequests">Chargement…</div></div>
  <div class="card" style="border-color:#d14b55"><h3 class="warn">Zone dangereuse — Supprimer mon compte</h3><p>Cette action supprime votre compte Supabase, votre abonnement, vos demandes de paiement, les données synchronisées et les justificatifs associés. La base locale de cet appareil sera effacée. Les autres appareils et les sauvegardes GitHub privées ne sont pas effacés automatiquement. Exportez vos données et supprimez séparément vos sauvegardes externes si nécessaire.</p><div class="fg"><div class="full"><label for="delete-confirm">Tapez SUPPRIMER pour confirmer</label><input id="delete-confirm" autocomplete="off" placeholder="SUPPRIMER"></div></div><p class="err" id="delete-err" role="alert"></p><button class="btn d" id="delete-account" type="button">Supprimer définitivement mon compte</button></div>`;
  const payform=root.querySelector('#payform');
  if(payform) payform.onsubmit=async e=>{e.preventDefault();const err=root.querySelector('#payerr'),btn=root.querySelector('#paysend');err.textContent='';const file=root.querySelector('#proof').files[0];if(!file)return;if(file.size>5*1024*1024){err.textContent='Le fichier dépasse 5 Mo.';return;}if(!['image/jpeg','image/png','application/pdf'].includes(file.type)){err.textContent='Format non accepté.';return;}btn.disabled=true;try{
    const c=cfg(),uid=c.userId;if(!uid)throw new Error('Identifiant du compte introuvable. Reconnectez-vous.');
    const plan=root.querySelector('#plan').value,price=plan==='annual'?ANNUAL:MONTHLY;
    const path=`${uid}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
    const token=await auth();const up=await fetch(`${SB_URL}/storage/v1/object/payment-proofs/${path}`,{method:'POST',headers:{apikey:SB_KEY,Authorization:'Bearer '+token,'Content-Type':file.type,'x-upsert':'false'},body:file});if(!up.ok){let j={};try{j=await up.json()}catch{};throw new Error(j.message||'Échec de l’envoi du justificatif.');}
    await api('/rest/v1/payment_requests',{method:'POST',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({user_id:uid,plan,amount_dh:price,payment_method:'bank_transfer',reference:root.querySelector('#reference').value.trim(),proof_path:path,status:'pending'})});
    toast('Demande envoyée. Elle sera activée après vérification.');await renderSubscriptions(root);
  }catch(x){err.textContent=x.message||'Erreur lors de l’envoi.';btn.disabled=false;}};
  bindAccountDeletion(root);
  await paintRequests(root);
}
async function paintRequests(root){try{const [rows,subRows]=await Promise.all([api('/rest/v1/payment_requests?select=id,plan,amount_dh,payment_method,status,created_at,admin_note&order=created_at.desc&limit=20'),api('/rest/v1/user_subscriptions?select=status&limit=1')]);const el=root.querySelector('#myrequests');if(!el)return;const suspended=subRows?.[0]?.status==='suspended';el.innerHTML=rows.length?`<div class="tw"><table><thead><tr><th>Date</th><th>Formule</th><th>Montant</th><th>Mode</th><th>Statut</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${fmt(x.created_at)}</td><td>${x.plan==='annual'?'Annuel':'Mensuel'}</td><td>${money(x.amount_dh)}</td><td>Virement bancaire</td><td>${suspended&&x.status==='approved'?'<span class="warn">Accès suspendu</span>':x.status==='approved'?'<span class="ok">Validé</span>':x.status==='rejected'?'<span class="warn">Refusé</span>':'En attente'}</td></tr>`).join('')}</tbody></table></div>`:'Aucune demande pour le moment.';}catch(e){const el=root.querySelector('#myrequests');if(el)el.textContent=e.message;}}
function bindAccountDeletion(root) {
  const btn = root.querySelector('#delete-account');
  if (!btn) return;
  btn.onclick = async () => {
    const err = root.querySelector('#delete-err');
    err.textContent = '';
    if (root.querySelector('#delete-confirm').value.trim() !== 'SUPPRIMER') {
      err.textContent = 'Tapez exactement SUPPRIMER pour confirmer.';
      return;
    }
    if (!await confirmDlg('Suppression définitive : votre compte et les données cloud associées seront supprimés. Cette action est irréversible. Continuer ?', 'Supprimer mon compte')) return;
    btn.disabled = true;
    btn.textContent = 'Suppression en cours…';
    try {
      const token = await auth();
      const r = await fetch(SB_URL + '/functions/v1/delete-account', {
        method: 'POST',
        headers: { apikey: SB_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: 'SUPPRIMER' })
      });
      if (!r.ok) {
        let j = {}; try { j = await r.json(); } catch {}
        throw new Error(j.error || j.message || `Suppression impossible (${r.status})`);
      }
      let localDeleted = true;
      try { await deleteCurrentAccountDB(); } catch (localErr) { localDeleted = false; console.warn('Suppression locale incomplète', localErr); }
      localStorage.removeItem('facturationSB');
      localStorage.removeItem('facturationAccess');
      toast(localDeleted ? 'Compte supprimé.' : 'Compte supprimé du serveur. Fermez les autres onglets puis effacez les données locales de cet appareil.');
      location.hash = '#abonnements';
      location.reload();
    } catch (x) {
      err.textContent = x.message || 'Erreur de suppression.';
      btn.disabled = false;
      btn.textContent = 'Supprimer définitivement mon compte';
    }
  };
}

async function renderAdmin(root){
  root.innerHTML='<div class="card"><h3>Administration</h3><p>Chargement des paramètres…</p></div>';
  try{const [rows,cfg,bankRows,subscriptions,customers]=await Promise.all([api('/rest/v1/payment_requests?select=id,user_id,plan,amount_dh,payment_method,reference,proof_path,status,created_at,admin_note&order=created_at.desc&limit=100'),billingConfig(true),api('/rest/v1/app_payment_settings?select=account_holder,bank_name,rib,iban,instructions,support_whatsapp,support_email,support_hours&id=eq.true&limit=1'),api('/rest/v1/user_subscriptions?select=user_id,plan,status,starts_at,ends_at,updated_at&order=updated_at.desc&limit=500'),api('/rest/v1/rpc/get_admin_customer_overview',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})]);
    const bank=bankRows?.[0]||{};
    const customerById=new Map((customers||[]).map(c=>[c.user_id,c]));
    const lim=cfg.limits||DEFAULTS.limits;
    root.innerHTML=`<div class="card"><h3>Paramètres des forfaits</h3><p>Modifiez ici les tarifs, la durée d’essai et les quotas appliqués pendant l’essai.</p><form id="billingform"><div class="fg">
    <div><label>Prix mensuel (DH)</label><input id="monthly_price" type="number" min="1" required value="${Number(cfg.monthly_price)}"></div><div><label>Prix annuel (DH)</label><input id="annual_price" type="number" min="1" required value="${Number(cfg.annual_price)}"></div>
    <div><label>Durée d’essai (heures)</label><input id="trial_hours" type="number" min="0" max="8760" required value="${Number(cfg.trial_hours)}"></div><div><label>Demandes de paiement en attente max.</label><input id="max_pending_requests" type="number" min="1" max="20" required value="${Number(cfg.max_pending_requests??3)}"></div>
    <div><label>Durée mensuelle (jours)</label><input id="monthly_days" type="number" min="1" max="366" required value="${Number(cfg.monthly_days??30)}"></div><div><label>Durée annuelle (jours)</label><input id="annual_days" type="number" min="1" max="3660" required value="${Number(cfg.annual_days??365)}"></div>
    <div><label>Factures gratuites</label><input id="lim_invoices" type="number" min="0" value="${Number(lim.invoices)}"></div><div><label>Bons de livraison</label><input id="lim_delivery" type="number" min="0" value="${Number(lim.delivery)}"></div>
    <div><label>Factures avoir</label><input id="lim_credit_notes" type="number" min="0" value="${Number(lim.credit_notes)}"></div><div><label>Articles en stock</label><input id="lim_stock" type="number" min="0" value="${Number(lim.stock)}"></div>
    <div><label>Clients</label><input id="lim_clients" type="number" min="0" value="${Number(lim.clients)}"></div><div><label>Entreprises</label><input id="lim_companies" type="number" min="0" value="${Number(lim.companies)}"></div>
    </div><p class="err" id="billingerr"></p><button class="btn p">Enregistrer les paramètres</button></form></div>
    <form class="card" id="paymentsettingsform"><h3>Coordonnées de paiement affichées aux utilisateurs</h3><div class="fg">
      <div><label>Titulaire du compte</label><input id="bank_holder" maxlength="160" value="${esc(bank.account_holder||'')}"></div><div><label>Banque</label><input id="bank_name" maxlength="120" value="${esc(bank.bank_name||'')}"></div>
      <div><label>RIB</label><input id="bank_rib" maxlength="80" value="${esc(bank.rib||'')}"></div><div><label>IBAN</label><input id="bank_iban" maxlength="80" value="${esc(bank.iban||'')}"></div>
      <div class="full"><label>Instructions de paiement</label><textarea id="bank_instructions" rows="3" maxlength="1000">${esc(bank.instructions||'')}</textarea></div>
      <div><label>WhatsApp support (ex. 2126XXXXXXXX)</label><input id="support_whatsapp" maxlength="30" value="${esc(bank.support_whatsapp||'')}" placeholder="2126XXXXXXXX"></div>
      <div><label>E-mail support</label><input id="support_email" type="email" maxlength="160" value="${esc(bank.support_email||'')}" placeholder="support@exemple.ma"></div>
      <div class="full"><label>Horaires du support (facultatif)</label><input id="support_hours" maxlength="160" value="${esc(bank.support_hours||'')}" placeholder="Du lundi au samedi, 9h-18h"></div></div><p class="err" id="bankerr"></p><button class="btn p">Enregistrer les coordonnées</button></form>
    <div class="card"><h3>Comptes clients — essai inclus</h3><p>Tous les comptes sont affichés, même sans demande de paiement.</p><div class="stats"><div class="stat"><span>Comptes</span><b>${customers.length}</b></div><div class="stat"><span>En période d’essai</span><b>${customers.filter(c=>c.trial_status==='En cours').length}</b></div><div class="stat"><span>Sans abonnement</span><b>${customers.filter(c=>!c.subscription_status).length}</b></div></div><div id="admincustomers"></div></div>
    <div class="card"><h3>Gestion des abonnements clients</h3><p>Suspendre un abonnement bloque les modifications et la synchronisation cloud, sans supprimer le compte ni ses données. La réactivation conserve la date de fin initiale.</p><div class="stats"><div class="stat"><span>Abonnements</span><b>${subscriptions.length}</b></div><div class="stat"><span>Actifs</span><b>${subscriptions.filter(x=>x.status==='active'&&x.ends_at&&new Date(x.ends_at)>new Date()).length}</b></div><div class="stat"><span>Suspendus</span><b>${subscriptions.filter(x=>x.status==='suspended').length}</b></div></div><div id="adminsubscriptions"></div></div>
    <div class="card"><h3>Demandes de paiement</h3><p>Vérifiez chaque reçu avant validation.</p><div class="stats"><div class="stat"><span>Demandes</span><b>${rows.length}</b></div><div class="stat"><span>En attente</span><b>${rows.filter(x=>x.status==='pending').length}</b></div><div class="stat"><span>Validées</span><b>${rows.filter(x=>x.status==='approved').length}</b></div></div></div><div id="adminrows"></div>
    <div class="card" style="border-color:#d14b55"><h3 class="warn">Zone dangereuse — Supprimer mon compte administrateur</h3><p>Votre compte et ses données cloud seront supprimés. Si vous êtes le seul administrateur, personne ne pourra ensuite gérer les paramètres SaaS. Les sauvegardes GitHub privées et les données locales des autres appareils ne sont pas supprimées automatiquement.</p><div class="fg"><div class="full"><label for="delete-confirm">Tapez SUPPRIMER pour confirmer</label><input id="delete-confirm" autocomplete="off" placeholder="SUPPRIMER"></div></div><p class="err" id="delete-err" role="alert"></p><button class="btn d" id="delete-account" type="button">Supprimer définitivement mon compte</button></div>`;
    bindAccountDeletion(root);
    root.querySelector('#billingform').onsubmit=async e=>{e.preventDefault();const val=id=>Number(root.querySelector('#'+id).value);const next={monthly_price:val('monthly_price'),annual_price:val('annual_price'),trial_hours:val('trial_hours'),monthly_days:val('monthly_days'),annual_days:val('annual_days'),max_pending_requests:val('max_pending_requests'),limits:{invoices:val('lim_invoices'),delivery:val('lim_delivery'),credit_notes:val('lim_credit_notes'),stock:val('lim_stock'),clients:val('lim_clients'),companies:val('lim_companies')}};const err=root.querySelector('#billingerr');try{if(next.monthly_price<1||next.annual_price<1||next.trial_hours<0||next.monthly_days<1||next.annual_days<1||next.max_pending_requests<1||Object.values(next).filter(x=>typeof x==='number').some(x=>!Number.isInteger(x))||Object.values(next.limits).some(x=>x<0||!Number.isInteger(x)))throw new Error('Vérifiez les valeurs : les limites doivent être des nombres entiers positifs ou nuls.');await api('/rest/v1/app_billing_config?id=eq.true',{method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify(next)});invalidateBillingConfig();toast('Paramètres enregistrés.');await renderAdmin(root);}catch(x){err.textContent=x.message;}};
    root.querySelector('#paymentsettingsform').onsubmit=async e=>{e.preventDefault();const err=root.querySelector('#bankerr');err.textContent='';try{await api('/rest/v1/app_payment_settings?id=eq.true',{method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({account_holder:root.querySelector('#bank_holder').value.trim(),bank_name:root.querySelector('#bank_name').value.trim(),rib:root.querySelector('#bank_rib').value.trim(),iban:root.querySelector('#bank_iban').value.trim(),instructions:root.querySelector('#bank_instructions').value.trim(),support_whatsapp:root.querySelector('#support_whatsapp').value.trim().replace(/\D/g,''),support_email:root.querySelector('#support_email').value.trim(),support_hours:root.querySelector('#support_hours').value.trim()})});toast('Coordonnées bancaires et support enregistrées.');}catch(x){err.textContent=x.message;}};
    const customersBox=root.querySelector('#admincustomers');
    if(!customers.length){customersBox.innerHTML='<p class="empty">Aucun compte client enregistré.</p>';}
    else {customersBox.innerHTML='<div class="tw"><table><thead><tr><th>Client / E-mail</th><th>Création</th><th>Essai</th><th>Abonnement</th><th>Fin</th><th>Dernier paiement</th></tr></thead><tbody>'+customers.map(c=>`<tr><td>${esc(c.email||'—')}<br><small><code>${esc(c.user_id)}</code></small></td><td>${fmt(c.created_at)}</td><td>${esc(c.trial_status||'—')}<br><small>${fmt(c.trial_ends_at)}</small></td><td>${c.subscription_status==='suspended'?'<span class="warn">Suspendu</span>':c.subscription_status==='active'?'<span class="ok">Actif</span>':esc(c.subscription_status||'Sans abonnement')}</td><td>${fmt(c.subscription_ends_at)}</td><td>${c.payment_status==='approved'?(c.subscription_status==='suspended'?'<span class="warn">Accès suspendu</span>':'<span class="ok">Validé</span>'):c.payment_status==='rejected'?'<span class="warn">Refusé</span>':c.payment_status==='pending'?'En attente':'—'}</td></tr>`).join('')+'</tbody></table></div>';}
    const subsBox=root.querySelector('#adminsubscriptions');
    if(!subscriptions.length){subsBox.innerHTML='<p class="empty">Aucun abonnement enregistré.</p>';}
    else {
      subsBox.innerHTML='<div class="tw"><table><thead><tr><th>Utilisateur (ID)</th><th>Formule</th><th>Statut</th><th>Début</th><th>Fin</th><th>Action</th></tr></thead><tbody>'+subscriptions.map(x=>{
        const expired=!x.ends_at||new Date(x.ends_at)<=new Date();
        const status=x.status==='suspended'?'Suspendu':!x.ends_at?'Date de fin manquante':expired?'Expiré':x.status==='active'?'Actif':(x.status||'Inconnu');
        const canSuspend=x.status==='active'&&!expired;
        const canResume=x.status==='suspended'&&!expired;
        const action=canSuspend?`<button class="btn d s" data-sub-action="suspend" data-user="${esc(x.user_id)}">Suspendre</button>`:canResume?`<button class="btn p s" data-sub-action="resume" data-user="${esc(x.user_id)}">Réactiver</button>`:'—';
        return `<tr><td><code>${esc(x.user_id)}</code></td><td>${x.plan==='annual'?'Annuel':x.plan==='monthly'?'Mensuel':esc(x.plan||'—')}</td><td class="${x.status==='active'&&!expired?'ok':x.status==='suspended'?'warn':''}">${status}</td><td>${fmt(x.starts_at)}</td><td>${fmt(x.ends_at)}</td><td>${action}</td></tr>`;
      }).join('')+'</tbody></table></div>';
      subsBox.querySelectorAll('[data-sub-action]').forEach(b=>b.onclick=async()=>{
        const suspend=b.dataset.subAction==='suspend';
        const prompt=suspend?'Suspendre cet abonnement ? Le client passera en lecture seule. Ses données ne seront pas supprimées.':'Réactiver cet abonnement ? La date de fin actuelle sera conservée.';
        if(!await confirmDlg(prompt,suspend?'Suspendre':'Réactiver'))return;
        b.disabled=true;
        try{
          await api('/rest/v1/rpc/set_user_subscription_status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_user_id:b.dataset.user,p_status:suspend?'suspended':'active'})});
          toast(suspend?'Abonnement suspendu.':'Abonnement réactivé.');
          invalidateAccess();
          await renderAdmin(root);
        }catch(e){toast(e.message||'Impossible de modifier cet abonnement.',true);b.disabled=false;}
      });
    }
    const box=root.querySelector('#adminrows');
    if(!rows.length){box.innerHTML='<div class="card empty">Aucune demande reçue.</div>';return;}
    for(const x of rows){let proof='';try{const signed=await api('/storage/v1/object/sign/payment-proofs/'+x.proof_path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:600})});proof=SB_URL+'/storage/v1'+signed.signedURL;}catch{}
      const card=document.createElement('div');card.className='card';const owner=customerById.get(x.user_id);const suspended=owner?.subscription_status==='suspended';const shownStatus=suspended&&x.status==='approved'?'Accès suspendu':x.status;card.innerHTML=`<h3>Demande #${esc(x.id.slice(0,8))} — ${x.plan==='annual'?'Annuel':'Mensuel'}</h3><p>${money(x.amount_dh)} · Virement bancaire · ${fmt(x.created_at)}</p><p>Client : <b>${esc(owner?.email||'E-mail indisponible')}</b><br>Utilisateur : <code>${esc(x.user_id)}</code></p><p>Référence : ${esc(x.reference||'—')} · Statut : <b>${esc(shownStatus)}</b></p>${proof?`<p><a href="${esc(proof)}" target="_blank" rel="noopener">Voir le justificatif</a></p>`:'<p class="warn">Justificatif indisponible</p>'}<label>Note administrative</label><input id="note-${esc(x.id)}" maxlength="300" value="${esc(x.admin_note||'')}" placeholder="Motif de refus ou note"><div class="bar" style="margin-top:10px"><button class="btn p" data-approve="${esc(x.id)}" ${x.status==='approved'?'disabled':''}>Valider et activer</button><button class="btn d" data-reject="${esc(x.id)}" ${x.status!=='pending'?'disabled':''}>Refuser</button></div>`;box.append(card);
    }
    box.querySelectorAll('[data-approve]').forEach(b=>b.onclick=async()=>{if(!await confirmDlg('Confirmer le paiement et activer cet abonnement ?','Valider'))return;b.disabled=true;try{await api('/rest/v1/rpc/approve_payment_request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_request_id:b.dataset.approve})});toast('Abonnement activé.');await renderAdmin(root);}catch(e){toast(e.message,true);b.disabled=false;}});
    box.querySelectorAll('[data-reject]').forEach(b=>b.onclick=async()=>{const id=b.dataset.reject,note=root.querySelector('#note-'+CSS.escape(id)).value.trim();if(!await confirmDlg('Refuser cette demande de paiement ?','Refuser'))return;b.disabled=true;try{await api('/rest/v1/payment_requests?id=eq.'+encodeURIComponent(id),{method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({status:'rejected',admin_note:note})});toast('Demande refusée.');await renderAdmin(root);}catch(e){toast(e.message,true);b.disabled=false;}});
  }catch(e){root.innerHTML=`<div class="card"><h3>Administration</h3><p class="warn">${esc(e.message)}</p></div>`;}
}
