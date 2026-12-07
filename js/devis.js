// Devis et factures d'acompte — les pièces sont conservées dans le store invoices pour
// réutiliser la synchronisation, les sauvegardes et les contrôles d'accès existants.
import * as db from './database.js';
import { reserveDocumentNumber } from './numbering.js';
import { computeTotals, fmtMAD, fmtDate, fmtPlain, montantEnLettres, parties } from './invoice-logic.js';
import { esc, toast, confirmDlg, modal } from './ui.js';
import { showPdf, getModel, getCity, getLegal, createCommercial } from './invoices.js';
import { applyInvoiceStock, stockMap, restockInvoice } from './stock.js';
import { SB_URL, SB_KEY, accessToken } from './sb-auth.js';

async function actionRPC(name, args) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, { method:'POST', cache:'no-store', headers:{ apikey:SB_KEY, Authorization:`Bearer ${await accessToken()}`, 'Content-Type':'application/json' }, body:JSON.stringify(args) });
  if (!res.ok) { let msg=''; try { const j=await res.json(); msg=j.message||j.details||j.hint||''; } catch {} throw new Error(msg || `Réservation serveur impossible (${res.status}).`); }
  return res.json();
}

const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`; };
const full = e => `${e.nom} ${e.prenom || ''}`.trim();
const RATES = [20,14,10,7,0];
const totals = q => computeTotals(q.lines, { exonere: !!q.exonere });
const issued = async (q, series, kind, extra={}) => {
  const [y,m] = q.date.split('-').map(Number);
  const existing = await db.getAll('invoices');
  const used = existing.filter(x => x.entrepreneurId === q.entrepreneurId).map(x => x.number);
  const number = await reserveDocumentNumber({ entrepreneurId:q.entrepreneurId, date:q.date, series, usedNumbers:used });
  const at = new Date().toISOString();
  return db.put('invoices', { ...q, ...extra, id:crypto.randomUUID(), kind, number, year:y, month:m, issuedAt:at, documentMode:q.documentMode || 'real',
    auditTrail:[...(q.auditTrail||[]), {at, action:'Création et émission', detail:`${kind==='devis'?'Devis':kind==='acompte'?'Facture d’acompte':'Document'} ${number} créé`} ] });
};

export async function renderDevis(root) {
  let docs = [];
  const load = async () => { docs=(await db.getAll('invoices')).filter(x=>['devis','acompte'].includes(x.kind)).sort((a,b)=>b.date.localeCompare(a.date)||b.number.localeCompare(a.number)); };
  const list = async () => {
    await load();
    const quotes=docs.filter(x=>x.kind==='devis'), deposits=docs.filter(x=>x.kind==='acompte');
    root.innerHTML = `<div class="bar"><button class="btn p" id="newq">+ Nouveau devis</button><span style="color:var(--muted)">${quotes.length} devis · ${deposits.length} factures d’acompte</span></div>
      <div class="card"><h3>Devis</h3><div class="tw">${quotes.length?`<table style="min-width:780px"><thead><tr><th>N°</th><th>Date</th><th>Entreprise</th><th>Client</th><th style="text-align:right">TTC</th><th>État</th><th></th></tr></thead><tbody>${quotes.map(q=>`<tr><td><b>${esc(q.number)}</b></td><td>${fmtDate(q.date)}</td><td>${esc(full(q.entrepreneur))}</td><td>${esc(q.client.nom)}</td><td style="text-align:right">${fmtMAD(q.totalTTC)} DH</td><td>${q.documentMode==='test'?'<b class="warn">TEST</b> · ':q.documentMode==='real'?'<b>RÉEL</b> · ':''}${q.convertedTo?`Converti : ${esc(q.convertedToNumero||'Facture')}`:'En attente'}</td><td class="act"><button class="btn s" data-view="${q.id}">PDF</button>${q.convertedTo?'':` <button class="btn s" data-deposit="${q.id}">Acompte</button> <button class="btn s p" data-convert="${q.id}">Convertir en facture</button>`} ${q.documentMode==='real'?'':`<button class="btn s d" data-delete-devis="${q.id}">${q.documentMode==='test'?'Supprimer le test':'Classer test + supprimer'}</button>`}</td></tr>`).join('')}</tbody></table>`:'<div class="empty">Aucun devis. Cliquez sur « Nouveau devis ».</div>'}</div></div>
      <div class="card"><h3>Factures d’acompte</h3><div class="tw">${deposits.length?`<table style="min-width:650px"><thead><tr><th>N°</th><th>Date</th><th>Devis lié</th><th>Client</th><th style="text-align:right">Montant TTC</th><th></th></tr></thead><tbody>${deposits.map(a=>`<tr><td>${esc(a.number)}</td><td>${fmtDate(a.date)}</td><td>${esc(a.devisNumero||'—')}</td><td>${esc(a.client.nom)}</td><td style="text-align:right">${fmtMAD(a.totalTTC)} DH</td><td><button class="btn s" data-view="${a.id}">PDF</button></td></tr>`).join('')}</tbody></table>`:'<div class="empty">Aucune facture d’acompte enregistrée.</div>'}</div></div>`;
    root.querySelector('#newq').onclick=()=>form();
    root.onclick = async e=>{
      const b=e.target.closest('button'); if(!b)return;
      const id=b.dataset.view||b.dataset.deposit||b.dataset.convert||b.dataset.deleteDevis, q=docs.find(x=>x.id===id);
      if(b.dataset.view) showPdf([q],`${q.number}.pdf`);
      if(b.dataset.deposit) await depositForm(q);
      if(b.dataset.convert) await convert(q);
      if(b.dataset.deleteDevis) {
        const fresh=await db.get('invoices',q.id), allNow=await db.getAll('invoices');
        if(!fresh||fresh.kind!=='devis') return toast('Devis introuvable.',true);
        const chain=allNow.filter(x=>x.id===fresh.id || x.devisId===fresh.id || x.sourceDevisId===fresh.id || (fresh.convertedTo && x.id===fresh.convertedTo));
        const finalInv=chain.find(x=>x.id===fresh.convertedTo);
        const linkedAvoir=finalInv && allNow.some(x=>x.kind==='avoir'&&x.avoirDe===finalInv.id);
        if(linkedAvoir) return toast('Nettoyage impossible : la facture finale possède un avoir lié.',true);
        if(chain.some(x=>x.documentMode==='real')) return toast('Suppression refusée : la chaîne contient un document marqué Réel.',true);
        const ask=await new Promise(resolve=>{ const mm=modal('Nettoyage des documents de test', `<p>Cette opération supprimera le devis <b>${esc(fresh.number)}</b>, ses factures d’acompte et la facture finale liée (${chain.length} document(s)).</p><p class="warn"><b>Réservé aux essais :</b> confirmez que ces documents ne correspondent à aucune opération réelle et n’ont pas été transmis à un client. Les numéros ne seront jamais réutilisés.</p><p>Pour confirmer, tapez <b>SUPPRIMER TEST</b> :</p><input id="test-confirm" autocomplete="off"><div class="foot"><button class="btn" data-cancel>Annuler</button><button class="btn d" id="test-ok" disabled>Supprimer les tests</button></div>`); const inp=mm.el.querySelector('#test-confirm'), ok=mm.el.querySelector('#test-ok'); inp.oninput=()=>ok.disabled=inp.value.trim().toUpperCase()!=='SUPPRIMER TEST'; mm.el.addEventListener('click',ev=>{if(ev.target.closest('[data-cancel]')){mm.close();resolve(false);}if(ev.target===ok&&!ok.disabled){mm.close();resolve(true);}}); });
        if(!ask)return;
        try {
          // Documents historiques sans marqueur : la confirmation explicite de l’utilisateur les classe comme tests.
          for(const doc of chain) if(doc.stockOut) await restockInvoice(doc);
          await db.delMany('invoices',chain.map(x=>x.id));
          toast(`${chain.length} document(s) de test supprimé(s).`); await list();
        } catch(err) { toast('Nettoyage impossible : '+err.message,true); }
      }
    };
  };
  async function form() {
    const es=(await db.getAll('entrepreneurs')).sort((a,b)=>full(a).localeCompare(full(b))), cs=(await db.getAll('clients')).sort((a,b)=>a.nom.localeCompare(b.nom));
    if(!es.length||!cs.length)return toast('Ajoutez d’abord une entreprise et un client.',true);
    const logos=(await db.get('settings','logos'))?.value||[], arts=(await db.getAll('articles')).sort((a,b)=>a.designation.localeCompare(b.designation)), sm=await stockMap();
    const m=modal('Nouveau devis',`<form id="qf"><div class="fg"><div><label>Entreprise</label><select id="qe">${es.map(x=>`<option value="${x.id}">${esc(full(x))}</option>`).join('')}</select></div><div><label>Client</label><select id="qc">${cs.map(x=>`<option value="${x.id}">${esc(x.nom)}</option>`).join('')}</select></div><div><label>Date du devis</label><input id="qd" type="date" value="${today()}" required></div><div><label>Validité jusqu’au</label><input id="qv" type="date"></div><div><label>Type de document</label><select id="qmode"><option value="real">Réel — document officiel</option><option value="test">Test — supprimable</option></select></div><div><label>TVA</label><select id="qx"><option value="tva">Soumis à TVA (par article)</option><option value="exo">Exonéré</option></select></div><div><label>Logo</label><select id="ql">${logos.map(l=>`<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}<option value="ae">Logo auto-entrepreneur</option><option value="none">Aucun logo</option></select></div></div>
      <h4>Articles et prestations</h4><div class="tw"><table style="min-width:650px"><thead><tr><th>Article du stock / Désignation</th><th>Qté</th><th>Prix HT</th><th>TVA</th><th></th></tr></thead><tbody id="qlines"></tbody></table></div><div class="bar"><button type="button" class="btn s" id="qadd">+ Ajouter une ligne</button></div><p id="qtotal"></p><label>Conditions / observations</label><textarea id="qcond" rows="2" placeholder="Validité, délai, conditions…"></textarea><div class="err" id="qerr"></div><div class="foot"><button type="button" class="btn" id="qcancel">Annuler</button><button class="btn p">Créer le devis et afficher le PDF</button></div></form>`);
    const $=s=>m.el.querySelector(s), body=$('#qlines');
    const add=()=>{body.insertAdjacentHTML('beforeend',`<tr><td>${arts.length?`<select class="qa" aria-label="Article du stock"><option value="">Article libre (hors catalogue)</option>${arts.map(a=>`<option value="${a.id}">${esc(a.ref?a.ref+' — ':'')}${esc(a.designation)}</option>`).join('')}</select>`:''}<input class="qd" placeholder="Désignation"><small class="qstock" style="color:var(--muted)"></small></td><td><input class="qq" type="number" min="0.001" step="0.001" value="1"></td><td><input class="qp" type="number" min="0" step="0.01" value="0"></td><td><select class="qt">${RATES.map(r=>`<option value="${r}">${r}%</option>`).join('')}</select></td><td><button type="button" class="btn s d qr">✕</button></td></tr>`); recalc();};
    const read=()=>[...body.rows].map(r=>({designation:r.querySelector('.qd').value.trim(),quantite:Number(r.querySelector('.qq').value),prixHT:Number(r.querySelector('.qp').value),tva:Number(r.querySelector('.qt').value),articleId:r.querySelector('.qa')?.value||''}));
    const recalc=()=>{const ex=$('#qx').value==='exo', lines=read();const t=computeTotals(lines,{exonere:ex});$('#qtotal').innerHTML=`Total HT : <b>${fmtMAD(t.totalHT)} DH</b> · TVA : <b>${fmtMAD(t.totalTVA)} DH</b> · Total TTC : <b>${fmtMAD(t.totalTTC)} DH</b>`;};
    const syncQuoteTax=()=>{const ent=es.find(x=>x.id===$('#qe').value);const ae=ent?.typeEntreprise==='auto-entrepreneur';$('#qx').value=ae?'exo':'tva';$('#qx').disabled=ae;$('#qx').title=ae?'Auto-entrepreneur : TVA non applicable dans le cadre du régime.':'';recalc();};$('#qe').onchange=syncQuoteTax;syncQuoteTax();
    $('#qadd').onclick=add; body.addEventListener('change',e=>{if(!e.target.classList.contains('qa'))return;const tr=e.target.closest('tr'),a=arts.find(x=>x.id===e.target.value),hint=tr.querySelector('.qstock');if(a){tr.querySelector('.qd').value=a.designation;tr.querySelector('.qp').value=a.prixVente??'';if(RATES.includes(Number(a.tva)))tr.querySelector('.qt').value=a.tva;const st=sm[a.id];hint.textContent=st?`Stock disponible : ${String(st.qty).replace('.',',')} ${a.unite||''}`:'';}else hint.textContent='';recalc();}); body.addEventListener('input',recalc); $('#qx').onchange=recalc; body.addEventListener('click',e=>{if(e.target.closest('.qr')&&body.rows.length>1){e.target.closest('tr').remove();recalc();}}); $('#qcancel').onclick=m.close; add();
    $('#qf').onsubmit=async e=>{e.preventDefault(); const lines=read(),err=$('#qerr'); if(!lines.length||lines.some(l=>!l.designation||!(l.quantite>0)||!(l.prixHT>=0))){err.textContent='Vérifiez les désignations, quantités et prix.';return;}
      const date=$('#qd').value;if(!date){err.textContent='Indiquez la date du devis.';return;} const ex=$('#qx').value==='exo',t=computeTotals(lines,{exonere:ex}),ent=es.find(x=>x.id===$('#qe').value),cli=cs.find(x=>x.id===$('#qc').value),[y,mo]=date.split('-').map(Number),at=new Date().toISOString();
      try{const q=await issued({date,entrepreneurId:ent.id,clientId:cli.id,...parties(ent,cli),lines:t.lines.map((l,i)=>({...l,...(read()[i]?.articleId?{articleId:read()[i].articleId}:{})})),exonere:ex,totalHT:t.totalHT,tva:t.tva,totalTVA:t.totalTVA,totalTTC:t.totalTTC,montant:t.totalTTC,conditions:$('#qcond').value.trim(),validUntil:$('#qv').value,logoId:$('#ql').value,model:await getModel(),city:await getCity(),documentMode:$('#qmode').value,legal:ex?await getLegal():'',auditTrail:[{at,action:'Création du devis',detail:'Devis créé'}]},'DV','devis');m.close();toast(`Devis ${q.number} créé.`);showPdf([q],`${q.number}.pdf`);await list();}catch(err2){err.textContent=err2.message;}
    };
  }
  async function depositForm(q){
    if (q.convertedTo) return toast('Ce devis est déjà converti en facture.',true);
    const all=await db.getAll('invoices'), deps=all.filter(x=>x.kind==='acompte'&&x.devisId===q.id), already=deps.reduce((s,x)=>s+Number(x.depositPercent||0),0), remaining=Math.max(0,100-already);
    if(remaining<0.005)return toast('Le devis est déjà intégralement couvert par les acomptes.',true);
    const m=modal('Créer une facture d’acompte',`<p>Devis <b>${esc(q.number)}</b> · Total : <b>${fmtMAD(q.totalTTC)} DH</b><br>Acomptes déjà facturés : ${already.toFixed(2)} % · Disponible : ${remaining.toFixed(2)} %</p><form id="af"><div class="fg"><div><label>Date de l’acompte</label><input id="ad" type="date" value="${today()}" required></div><div><label>Pourcentage du devis (%)</label><input id="ap" type="number" min="0.01" max="${remaining}" step="0.01" value="${Math.min(30,remaining)}" required></div><div><label>Mode d’encaissement</label><select id="am"><option>Virement</option><option>Espèces</option><option>Chèque</option><option>Effet</option><option>Autre</option></select></div><div><label>Référence / note</label><input id="an" placeholder="Référence du paiement"></div></div><p id="aprev"></p><div class="err" id="aerr"></div><div class="foot"><button type="button" class="btn" id="ax">Annuler</button><button class="btn p">Émettre la facture d’acompte</button></div></form>`);
    const $=s=>m.el.querySelector(s), preview=()=>{$('#aprev').textContent=`Montant estimé : ${fmtMAD(q.totalTTC*Number($('#ap').value||0)/100)} DH TTC`;};$('#ap').oninput=preview;preview();$('#ax').onclick=m.close;
    $('#af').onsubmit=async e=>{e.preventDefault();const pct=Number($('#ap').value),err=$('#aerr');if(!(pct>0&&pct<=remaining+0.0001)){err.textContent=`Pourcentage invalide. Maximum disponible : ${remaining.toFixed(2)} %.`;return;}
      const operationId=crypto.randomUUID(); let reserved=false, createdDeposit=false;
      try{const ok=await actionRPC('reserve_facturation_devis_deposit',{p_devis_id:q.id,p_operation_id:operationId,p_percent:pct});if(ok!==true)throw new Error('Le cumul des acomptes sur ce devis dépasse 100 % ou une opération identique est déjà en cours. Actualisez la page.');reserved=true;
        const ratio=pct/100, lines=q.lines.map(l=>({...l,quantite:Math.round(Number(l.quantite)*ratio*100000)/100000,designation:`Acompte ${pct.toFixed(2)} % — ${l.designation}`})),t=computeTotals(lines,{exonere:q.exonere});const target=Math.round(q.totalTTC*ratio*100)/100;if(Math.abs(t.totalTTC-target)>0.02)throw new Error('Écart d’arrondi détecté. Réduisez légèrement le pourcentage puis réessayez.');
        const at=new Date().toISOString(),a=await issued({...q,date:$('#ad').value,lines,totalHT:t.totalHT,tva:t.tva,totalTVA:t.totalTVA,totalTTC:t.totalTTC,montant:t.totalTTC,conditions:`Acompte sur devis ${q.number} (${pct.toFixed(2)} %). ${$('#an').value.trim()}`,devisId:q.id,devisNumero:q.number,depositPercent:pct,paiements:[{id:crypto.randomUUID().slice(0,8),date:$('#ad').value,montant:t.totalTTC,mode:$('#am').value,note:$('#an').value.trim()}],auditTrail:[{at,action:'Facture d’acompte émise',detail:`${pct.toFixed(2)} % du devis ${q.number}`} ]},'AC','acompte');createdDeposit=true;m.close();toast(`Facture d’acompte ${a.number} créée.`);showPdf([a],`${a.number}.pdf`);await list();
      }catch(er){if(reserved&&!createdDeposit)try{await actionRPC('release_facturation_devis_deposit',{p_operation_id:operationId});}catch{}err.textContent=er.message;}
    };
  }
  async function convert(q){
    if (q.convertedTo) return toast(`Ce devis est déjà converti en facture ${q.convertedToNumero || ''}.`,true);
    const fresh = await db.get('invoices',q.id); if (fresh?.convertedTo) return toast(`Ce devis est déjà converti en facture ${fresh.convertedToNumero || ''}.`,true);
    const all=await db.getAll('invoices'),deps=all.filter(x=>x.kind==='acompte'&&x.devisId===q.id),paid=deps.reduce((s,x)=>s+Number(x.totalTTC),0),remaining=Math.max(0,Number(q.totalTTC)-paid);
    const m=modal('Convertir le devis en facture',`<p>Le devis <b>${esc(q.number)}</b> sera converti en facture sans ressaisie des articles ni des prix.</p><div class="stats"><div class="stat"><b>${fmtMAD(q.totalTTC)} DH</b><span>Total TTC</span></div><div class="stat"><b>${fmtMAD(paid)} DH</b><span>Acomptes facturés</span></div><div class="stat"><b>${fmtMAD(remaining)} DH</b><span>Reste à encaisser</span></div></div><p>Les acomptes seront repris comme paiements sur la facture finale. Le stock ne sera sorti qu’à la conversion.</p><label class="chk"><input id="stockout" type="checkbox" checked> Sortir du stock les articles liés au catalogue</label><div class="foot"><button class="btn" id="cx">Annuler</button><button class="btn p" id="go">Confirmer la conversion</button></div>`);
    m.el.querySelector('#cx').onclick=m.close;m.el.querySelector('#go').onclick=async()=>{const b=m.el.querySelector('#go');b.disabled=true;let claimed=false, createdInvoice=false;try{
      const lock=await actionRPC('claim_facturation_devis_conversion',{p_devis_id:q.id});if(lock!==true)throw new Error('La conversion de ce devis a déjà été réservée depuis un autre appareil. Actualisez l’historique.');claimed=true;
      const e=(await db.getAll('entrepreneurs')).find(x=>x.id===q.entrepreneurId),c=(await db.getAll('clients')).find(x=>x.id===q.clientId);if(!e||!c)throw new Error('Entreprise ou client introuvable.');
      const inv=await createCommercial({e,c,date:today(),lines:q.lines,exonere:q.exonere,conditions:`Facture issue du devis ${q.number}. ${q.conditions||''}`.trim(),logoId:q.logoId,model:q.model,stockOut:q.documentMode!=='test'&&m.el.querySelector('#stockout').checked&&q.lines.some(l=>l.articleId),documentMode:q.documentMode||'real',echeance:'' ,sourceDevisId:q.id});createdInvoice=true;
      const payments=deps.map(a=>({id:crypto.randomUUID().slice(0,8),date:a.date,montant:a.totalTTC,mode:'Acompte',note:`Facture d’acompte ${a.number}`}));
      const updated={...inv,paiements:payments,acompteDocs:deps.map(a=>({id:a.id,number:a.number,montant:a.totalTTC,date:a.date})),auditTrail:[...(inv.auditTrail||[]),{at:new Date().toISOString(),action:'Conversion du devis',detail:`Devis ${q.number} · ${deps.length} acompte(s) · ${fmtMAD(paid)} DH`}]};await db.put('invoices',updated);
      await db.put('invoices',{...q,convertedTo:inv.id,convertedToNumero:inv.number,auditTrail:[...(q.auditTrail||[]),{at:new Date().toISOString(),action:'Converti en facture',detail:`Facture ${inv.number}`} ]});if(updated.stockOut)await applyInvoiceStock(updated);
      m.close();toast(`Devis converti en facture ${inv.number}.`);showPdf([updated],`${updated.number}.pdf`);await list();
    }catch(er){if(claimed&&!createdInvoice)try{await actionRPC('release_facturation_devis_conversion',{p_devis_id:q.id});}catch{}b.disabled=false;toast('Conversion impossible : '+er.message,true);}};
  }
  await list();
}
