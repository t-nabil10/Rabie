import * as db from './database.js';
import { esc, toast } from './ui.js';
import { fmtMAD, fmtDate, todayISO } from './invoice-logic.js';
import { toCSV, download } from './csv.js';
import { renderBalanceGeneralPdf } from './pdf-generator.js';

let ACTIVE_CHART = [];
const round = n => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const CHART = [
  ['1','Comptes de financement permanent','1111','Capital social'],['1','Comptes de financement permanent','1481','Emprunts auprès des établissements de crédit'],
  ['2','Comptes d’actif immobilisé','2340','Matériel de transport'],['2','Comptes d’actif immobilisé','2355','Matériel informatique'],
  ['3','Comptes d’actif circulant','3111','Marchandises'],['3','Comptes d’actif circulant','3421','Clients'],['3','Comptes d’actif circulant','34552','TVA récupérable sur charges'],
  ['4','Comptes de passif circulant','4411','Fournisseurs'],['4','Comptes de passif circulant','4455','État — TVA facturée'],
  ['5','Comptes de trésorerie','5111','Chèques et valeurs à encaisser'],['5','Comptes de trésorerie','5113','Effets à encaisser'],['5','Comptes de trésorerie','5141','Banques'],['5','Comptes de trésorerie','5161','Caisses'],
  ['6','Comptes de charges','6111','Achats de marchandises'],['6','Comptes de charges','6122','Achats consommés de matières et fournitures'],['6','Comptes de charges','6131','Locations et charges locatives'],['6','Comptes de charges','614','Autres charges externes'],['6','Comptes de charges','61455','Frais de téléphone'],['6','Comptes de charges','6171','Charges de personnel'],
  ['7','Comptes de produits','7111','Ventes de marchandises au Maroc'],['7','Comptes de produits','71243','Prestations de service au Maroc'],
];
const getSetting = async key => (await db.get('settings', key))?.value;
const getArraySetting = async key => (await getSetting(key)) || [];
const treasuryAccount = (mode, mapping) => ({ 'Espèces': mapping.cash, 'Virement': mapping.bank, 'Chèque': mapping.cheque, 'Effet': mapping.effect, 'Acompte': mapping.bank, 'Autre': mapping.bank }[mode] || mapping.bank);
const setSetting = async (key, value) => db.put('settings', { key, value });
const label = code => ACTIVE_CHART.find(x => x[2] === code)?.[3] || '';
const valid = i => i && !['bl','devis','acompte'].includes(i.kind) && i.documentMode !== 'test' && /^\d{4}-\d{2}-\d{2}$/.test(String(i.date || ''));
function buildEntry(inv, mapping) {
  const isCredit = inv.kind === 'avoir';
  const structured = inv.kind === 'commerciale' || isCredit;
  const ht = round(structured ? inv.totalHT : inv.montant);
  const tva = round(structured ? inv.totalTVA : 0);
  const ttc = round(structured ? (inv.totalTTC ?? ht + tva) : (inv.totalTTC ?? ht));
  if (!(ttc > 0) || Math.abs(round(ht + tva - ttc)) > 0.02) return null;
  const sign = isCredit ? -1 : 1;
  const lines = [
    { account: mapping.client, label: label(mapping.client) || 'Clients', debit: isCredit ? 0 : ttc, credit: isCredit ? ttc : 0 },
    { account: mapping.sales, label: label(mapping.sales) || 'Ventes', debit: isCredit ? ht : 0, credit: isCredit ? 0 : ht },
  ];
  if (tva > 0) lines.push({ account: mapping.vat, label: label(mapping.vat) || 'TVA facturée', debit: isCredit ? tva : 0, credit: isCredit ? 0 : tva });
  return { id: `auto-${inv.id}`, sourceId: inv.id, sourceNumber: inv.number || '', date: inv.date, journal: 'VE', description: `${isCredit ? 'Avoir' : 'Facture'} ${inv.number || ''} — ${inv.client?.nom || ''}`.trim(), companyId: inv.entrepreneurId || '', company: `${inv.entrepreneur?.nom || ''} ${inv.entrepreneur?.prenom || ''}`.trim(), status: 'brouillon', auto: true, lines, debit: round(lines.reduce((s,l)=>s+l.debit,0)), credit: round(lines.reduce((s,l)=>s+l.credit,0)), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
}
function buildPurchaseEntry(purchase, supplier, mapping) {
  const ht=round(purchase.ht), vat=round(purchase.vat), ttc=round(purchase.ttc);
  if (!(ht>0) || Math.abs(round(ht+vat-ttc))>.02) return null;
  const account=String(purchase.account||'6111');
  const lines=[{account,label:label(account)||'Charge / immobilisation',debit:ht,credit:0}];
  if(vat>0) lines.push({account:mapping.purchaseVat||'34552',label:label(mapping.purchaseVat||'34552')||'TVA récupérable',debit:vat,credit:0});
  lines.push({account:mapping.supplier||'4411',label:label(mapping.supplier||'4411')||'Fournisseurs',debit:0,credit:ttc});
  return {id:`auto-buy-${purchase.id}`,sourceId:`purchase:${purchase.id}`,sourceNumber:purchase.number||'',date:purchase.date,journal:'AC',description:`Achat ${purchase.number||''} — ${supplier?.name||purchase.supplierName||''} — ${purchase.description||''}`.trim(),companyId:purchase.companyId||'',company:purchase.companyName||'',status:'brouillon',auto:true,purchase:true,lines,debit:ttc,credit:ttc,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
}
function buildSupplierPaymentEntry(purchase, payment, supplier, mapping) {
  const amount=round(payment.amount); if(!(amount>0)) return null;
  const account=treasuryAccount(payment.mode,mapping), isCash=payment.mode==='Espèces';
  const supplierAccount=mapping.supplier||'4411';
  const lines=[{account:supplierAccount,label:label(supplierAccount)||'Fournisseurs',debit:amount,credit:0},{account,label:label(account)||'Banque / caisse',debit:0,credit:amount}];
  const id=payment.id||`${purchase.id}-${payment.date}-${amount}`;
  return {id:`auto-buy-pay-${purchase.id}-${id}`,sourceId:`purchase-payment:${purchase.id}:${id}`,sourcePurchaseId:purchase.id,sourceNumber:purchase.number||'',paymentId:id,date:payment.date||purchase.date,journal:isCash?'CA':'BQ',description:`Règlement achat ${purchase.number||''} — ${supplier?.name||purchase.supplierName||'Bénéficiaire'} (${payment.mode||'Autre'})`,companyId:purchase.companyId||'',company:purchase.companyName||'',status:'brouillon',auto:true,purchasePayment:true,lines,debit:amount,credit:amount,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
}

function buildPaymentEntry(inv, payment, mapping) {
  const amount = round(payment.montant); if (!(amount > 0) || inv.kind === 'avoir') return null;
  const account = treasuryAccount(payment.mode, mapping);
  const isCash = payment.mode === 'Espèces';
  const lines = [
    { account, label: label(account) || (isCash ? 'Caisse' : 'Banque / trésorerie'), debit: amount, credit: 0 },
    { account: mapping.client, label: label(mapping.client) || 'Clients', debit: 0, credit: amount }
  ];
  const id = payment.id || `${inv.id}-${payment.date}-${amount}`;
  return { id: `auto-pay-${inv.id}-${id}`, sourceId: `payment:${inv.id}:${id}`, sourceInvoiceId: inv.id, sourceNumber: inv.number || '', paymentId: id, date: payment.date || inv.date, journal: isCash ? 'CA' : 'BQ', description: `Règlement facture ${inv.number || ''} — ${inv.client?.nom || ''} (${payment.mode || 'Autre'})`.trim(), companyId: inv.entrepreneurId || '', company: `${inv.entrepreneur?.nom || ''} ${inv.entrepreneur?.prenom || ''}`.trim(), status: 'brouillon', auto: true, payment: true, lines, debit: amount, credit: amount, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
}
export async function renderLedger(root, invoices, companies) {
  const customAccounts = await getArraySetting('accounting_chart_custom');
  ACTIVE_CHART = [...CHART, ...customAccounts.map(a => [String(a.code).charAt(0), `Comptes personnalisés — classe ${String(a.code).charAt(0)}`, String(a.code), String(a.title)])];
  const chart = ACTIVE_CHART;
  const existing = await getSetting('accounting_entries') || [];
  const mapping = await getSetting('accounting_mapping') || { client:'3421', sales:'71243', vat:'4455', cash:'5161', bank:'5141', cheque:'5111', effect:'5113' };
  Object.assign(mapping, { cash: mapping.cash || '5161', bank: mapping.bank || '5141', cheque: mapping.cheque || '5111', effect: mapping.effect || '5113' });
  const docs = invoices.filter(valid);
  const purchases = await getArraySetting('accounting_purchases');
  const suppliers = await getArraySetting('accounting_suppliers');
  const byId = new Map(existing.map(x=>[x.id,x]));
  let changed = false;
  const desired = [];
  for (const inv of docs) {
    const invoiceEntry = buildEntry(inv, mapping); if (invoiceEntry) desired.push(invoiceEntry);
    for (const payment of (inv.paiements || [])) { const paymentEntry = buildPaymentEntry(inv, payment, mapping); if (paymentEntry) desired.push(paymentEntry); }
  }
  for (const purchase of purchases) {
    const supplier=suppliers.find(s=>s.id===purchase.supplierId);
    const entry=buildPurchaseEntry(purchase,supplier,mapping); if(entry) desired.push(entry);
    for(const payment of (purchase.payments||[])){const pe=buildSupplierPaymentEntry(purchase,payment,supplier,mapping);if(pe)desired.push(pe);}
  }
  const desiredIds = new Set(desired.map(x=>x.id));
  // Les brouillons automatiques devenus obsolètes (paiement supprimé) sont retirés ; les écritures validées restent intouchées.
  for (let n=existing.length-1;n>=0;n--) { const old=existing[n]; if (old.auto && old.status==='brouillon' && !desiredIds.has(old.id)) { existing.splice(n,1); changed=true; } }
  for (const next of desired) {
    const old = byId.get(next.id);
    if (old?.status === 'validée') continue;
    if (old?.createdAt) next.createdAt = old.createdAt;
    if (!old || JSON.stringify({...old,status:'brouillon',updatedAt:''}) !== JSON.stringify({...next,updatedAt:''})) {
      if (old) { const idx=existing.findIndex(x=>x.id===old.id); if(idx>=0) existing.splice(idx,1); }
      existing.push(next); changed = true;
    }
  }
  if (changed) await setSetting('accounting_entries', existing);
  root.insertAdjacentHTML('beforeend', `<section class="card" id="ledger-zone"><div class="bar" style="justify-content:space-between;align-items:center"><div><h3 style="margin:0">Journal des écritures comptables</h3><p style="margin:5px 0 0;color:var(--muted);font-size:13px">Écritures générées depuis les ventes, règlements, achats, charges et fournisseurs — validation manuelle</p></div><span class="tag">Partie double</span></div>
    <details style="margin:12px 0"><summary><b>Plan comptable marocain — comptes utilisés</b></summary><p style="font-size:13px;color:var(--muted)">Base PCGE/CGNC avec comptes usuels. La liste affichée est un extrait de démarrage, pas un plan exhaustif. Adaptez les comptes à l’activité de chaque entreprise.</p><div class="tw"><table style="min-width:540px"><thead><tr><th>Classe</th><th>Compte</th><th>Intitulé</th></tr></thead><tbody>${chart.map(x=>`<tr><td>${x[0]}</td><td><b>${x[2]}</b></td><td>${esc(x[3])}</td></tr>`).join('')}</tbody></table></div></details>
    <div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))"><div><label for="lm-client">Compte client (débit)</label><select id="lm-client">${chart.filter(x=>x[2]==='3421').map(x=>`<option value="${x[2]}" ${mapping.client===x[2]?'selected':''}>${x[2]} — ${esc(x[3])}</option>`).join('')}</select></div><div><label for="lm-sales">Compte ventes (crédit)</label><select id="lm-sales">${chart.filter(x=>x[0]==='7').map(x=>`<option value="${x[2]}" ${mapping.sales===x[2]?'selected':''}>${x[2]} — ${esc(x[3])}</option>`).join('')}</select></div><div><label for="lm-vat">Compte TVA (crédit)</label><select id="lm-vat">${chart.filter(x=>x[2]==='4455').map(x=>`<option value="${x[2]}" ${mapping.vat===x[2]?'selected':''}>${x[2]} — ${esc(x[3])}</option>`).join('')}</select></div><div><label for="lm-cash">Compte caisse (espèces)</label><select id="lm-cash">${chart.filter(x=>x[0]==='5').map(x=>`<option value="${x[2]}" ${mapping.cash===x[2]?'selected':''}>${x[2]} — ${esc(x[3])}</option>`).join('')}</select></div><div><label for="lm-bank">Compte banque (virement)</label><select id="lm-bank">${chart.filter(x=>x[0]==='5').map(x=>`<option value="${x[2]}" ${mapping.bank===x[2]?'selected':''}>${x[2]} — ${esc(x[3])}</option>`).join('')}</select></div><div><label for="lm-cheque">Compte chèques</label><select id="lm-cheque">${chart.filter(x=>x[0]==='5').map(x=>`<option value="${x[2]}" ${mapping.cheque===x[2]?'selected':''}>${x[2]} — ${esc(x[3])}</option>`).join('')}</select></div><div><label for="lm-effect">Compte effets</label><select id="lm-effect">${chart.filter(x=>x[0]==='5').map(x=>`<option value="${x[2]}" ${mapping.effect===x[2]?'selected':''}>${x[2]} — ${esc(x[3])}</option>`).join('')}</select></div></div>
    <details style="margin:12px 0" id="chart-manager"><summary><b>Gérer le plan comptable — ajouter un compte</b></summary><p style="font-size:13px;color:var(--muted)">Ajoutez les sous-comptes adaptés à votre activité. Les comptes personnalisés seront disponibles dans les achats et charges. Vérifiez leur codification dans le PCGE appliqué à votre entreprise.</p><form id="chart-form" class="fg"><div><label for="chart-code">Numéro du compte</label><input id="chart-code" inputmode="numeric" pattern="[1-7][0-9]{2,7}" maxlength="8" placeholder="Ex. 61456" required></div><div><label for="chart-title">Intitulé du compte</label><input id="chart-title" maxlength="100" placeholder="Ex. Frais Internet" required></div><div style="align-self:end"><button class="btn p">Ajouter au plan</button></div></form><div id="chart-custom-list"></div></details>
    <div class="bar"><button class="btn" id="lm-save">Enregistrer les comptes</button><button class="btn p" id="lm-export">Exporter les écritures (CSV)</button></div>
    <div id="ledger-stats"></div><div id="ledger-table"></div>
    <details open style="margin-top:18px" id="general-ledger"><summary><b>Grand livre — consultation par compte</b></summary>
      <p style="font-size:13px;color:var(--muted)">Consultez les mouvements d’un compte, son solde reporté avant la période et son solde progressif. Les brouillons sont inclus par défaut mais restent identifiés comme non validés.</p>
      <div class="filters" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-top:12px">
        <div><label for="gl-account">Compte comptable</label><select id="gl-account"><option value="">— Choisir un compte —</option></select></div>
        <div><label for="gl-from">Du</label><input id="gl-from" type="date"></div>
        <div><label for="gl-to">Au</label><input id="gl-to" type="date"></div>
        <div><label for="gl-status">Écritures</label><select id="gl-status"><option value="all">Toutes (brouillons + validées)</option><option value="validée">Validées uniquement</option><option value="brouillon">Brouillons uniquement</option></select></div>
      </div>
      <div class="bar"><button class="btn p" id="gl-export">Exporter le grand livre (CSV)</button></div>
      <div id="gl-summary"></div><div id="gl-table"></div>
    </details>
    <details open style="margin-top:18px" id="general-balance">
      <summary><b>Balance générale — tous les comptes</b></summary>
      <p style="font-size:13px;color:var(--muted)">Synthèse des mouvements Débit/Crédit et des soldes de chaque compte. Par défaut, seules les écritures validées sont prises en compte. Vous pouvez inclure les brouillons pour contrôler les écritures en attente.</p>
      <div class="filters" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-top:12px">
        <div><label for="bg-from">Du</label><input id="bg-from" type="date"></div>
        <div><label for="bg-to">Au</label><input id="bg-to" type="date"></div>
        <div><label for="bg-company">Entreprise</label><select id="bg-company"><option value="">Toutes les entreprises</option>${companies.map(c=>`<option value="${esc(c.id)}">${esc(`${c.nom||''} ${c.prenom||''}`.trim())}</option>`).join('')}</select></div>
        <div><label for="bg-status">Écritures prises en compte</label><select id="bg-status"><option value="validée">Validées uniquement</option><option value="all">Toutes (validées + brouillons)</option><option value="brouillon">Brouillons uniquement</option></select></div>
      </div>
      <div class="bar"><button class="btn p" id="bg-csv">Exporter la balance (CSV)</button><button class="btn" id="bg-pdf">Exporter la balance (PDF)</button></div>
      <div id="bg-summary"></div><div id="bg-table"></div>
    </details>
    <p style="font-size:12px;color:var(--muted);margin-bottom:0">Les brouillons sont recalculés si la facture source change. Une écriture validée est conservée et ne se modifie pas automatiquement. Les paiements enregistrés sur les factures génèrent aussi un brouillon de règlement : débit caisse/banque selon le mode, crédit clients (3421). Les factures d'achat et les charges génèrent un débit du compte sélectionné et de TVA récupérable, avec crédit fournisseurs (4411). Les règlements fournisseurs débitent 4411 et créditent la trésorerie.</p></section>`);
  const zone = root.querySelector('#ledger-zone');
  const $ = id => zone.querySelector('#'+id);
  const drawChartCustom = () => {
    const host = $('chart-custom-list');
    if (!host) return;
    host.innerHTML = customAccounts.length ? `<div class="tw"><table style="min-width:480px"><thead><tr><th>Compte</th><th>Intitulé</th><th></th></tr></thead><tbody>${customAccounts.map(a=>`<tr><td><b>${esc(a.code)}</b></td><td>${esc(a.title)}</td><td><button class="btn s d" data-chart-del="${esc(a.code)}">Supprimer</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Aucun compte personnalisé.</p>';
  };
  const draw = () => {
    const entries = existing.filter(e => e.date && e.date >= '0000-01-01').sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    const drafts=entries.filter(e=>e.status==='brouillon'), posted=entries.filter(e=>e.status==='validée');
    $('ledger-stats').innerHTML=`<div class="stats"><div class="stat"><b>${entries.length}</b><span>Écritures générées</span></div><div class="stat"><b>${drafts.length}</b><span>Brouillons à vérifier</span></div><div class="stat"><b>${posted.length}</b><span>Écritures validées</span></div></div>`;
    $('ledger-table').innerHTML=entries.length?`<div class="tw"><table style="min-width:900px"><thead><tr><th>Date</th><th>Journal</th><th>Pièce</th><th>Libellé</th><th style="text-align:right">Débit</th><th style="text-align:right">Crédit</th><th>Équilibre</th><th>Statut / action</th></tr></thead><tbody>${entries.map(e=>{const balanced=Math.abs(round(e.debit-e.credit))<0.01;return `<tr><td>${fmtDate(e.date)}</td><td>${e.journal}</td><td>${esc(e.sourceNumber||'—')}${e.payment?' · Règlement':''}</td><td><details><summary>${esc(e.description)}</summary><div class="tw"><table style="min-width:480px"><thead><tr><th>Compte</th><th>Intitulé</th><th>Débit</th><th>Crédit</th></tr></thead><tbody>${e.lines.map(l=>`<tr><td>${esc(l.account)}</td><td>${esc(l.label)}</td><td>${fmtMAD(l.debit)}</td><td>${fmtMAD(l.credit)}</td></tr>`).join('')}</tbody></table></div></details></td><td style="text-align:right">${fmtMAD(e.debit)}</td><td style="text-align:right">${fmtMAD(e.credit)}</td><td>${balanced?'Équilibrée':'Déséquilibrée'}</td><td>${e.status==='validée'?'<b>Validée</b>':`<button class="btn s p" data-post="${esc(e.id)}" ${!balanced?'disabled':''}>Valider</button>`}</td></tr>`}).join('')}</tbody></table></div>`:'<div class="empty">Aucune écriture. Les factures réelles éligibles apparaîtront ici sous forme de brouillons.</div>';
  };
  drawChartCustom();
  $('chart-form').onsubmit=async e=>{e.preventDefault();const code=$('chart-code').value.trim(),title=$('chart-title').value.trim();if(!/^[1-7][0-9]{2,7}$/.test(code))return toast('Le compte doit commencer par une classe de 1 à 7 et contenir 3 à 8 chiffres.',true);if(chart.some(x=>x[2]===code))return toast('Ce numéro de compte existe déjà.',true);customAccounts.push({code,title});await setSetting('accounting_chart_custom',customAccounts);toast('Compte ajouté. Actualisez la page pour le retrouver dans les formulaires de saisie.');root.querySelector('#ledger-zone')?.remove();await renderLedger(root, invoices, companies);};
  $('chart-custom-list').addEventListener('click',async e=>{const b=e.target.closest('[data-chart-del]');if(!b)return;const code=b.dataset.chartDel;const used=existing.some(entry=>entry.lines?.some(line=>String(line.account)===code));const purchasesNow=await getArraySetting('accounting_purchases');if(used||purchasesNow.some(x=>String(x.account)===code))return toast('Ce compte est déjà utilisé. Conservez-le pour préserver les écritures.',true);if(!confirm('Supprimer ce compte personnalisé du plan ?'))return;const next=customAccounts.filter(x=>String(x.code)!==code);await setSetting('accounting_chart_custom',next);toast('Compte supprimé.');root.querySelector('#ledger-zone')?.remove();await renderLedger(root,invoices,companies);});
  $('lm-save').onclick=async()=>{mapping.client=$('lm-client').value;mapping.sales=$('lm-sales').value;mapping.vat=$('lm-vat').value;mapping.cash=$('lm-cash').value;mapping.bank=$('lm-bank').value;mapping.cheque=$('lm-cheque').value;mapping.effect=$('lm-effect').value;await setSetting('accounting_mapping',mapping);toast('Comptes comptables enregistrés.');};
  $('ledger-table').addEventListener('click',async e=>{const b=e.target.closest('[data-post]');if(!b)return;const item=existing.find(x=>x.id===b.dataset.post);if(!item)return;if(Math.abs(round(item.debit-item.credit))>=0.01)return toast('Écriture déséquilibrée : validation impossible.',true);if(!confirm(`Valider définitivement l’écriture ${item.sourceNumber} ?`))return;item.status='validée';item.validatedAt=new Date().toISOString();item.updatedAt=item.validatedAt;await setSetting('accounting_entries',existing);toast('Écriture validée.');draw();});
  $('lm-export').onclick=()=>{if(!existing.length)return toast('Aucune écriture à exporter.',true);const rows=existing.flatMap(e=>e.lines.map(l=>({date:e.date,journal:e.journal,number:e.sourceNumber,description:e.description,account:l.account,accountLabel:l.label,debit:l.debit.toFixed(2),credit:l.credit.toFixed(2),status:e.status})));download('journal-ecritures-comptables.csv',toCSV(rows,[{key:'date',label:'Date'},{key:'journal',label:'Journal'},{key:'number',label:'Pièce'},{key:'description',label:'Libellé'},{key:'account',label:'Compte'},{key:'accountLabel',label:'Intitulé'},{key:'debit',label:'Débit'},{key:'credit',label:'Crédit'},{key:'status',label:'Statut'}]));};
  const glAccount = $('gl-account');
  const glAccounts = new Map();
  for (const entry of existing) for (const line of (entry.lines || [])) {
    const code = String(line.account || '');
    if (code) glAccounts.set(code, line.label || label(code) || 'Compte');
  }
  for (const item of chart) if (!glAccounts.has(String(item[2]))) glAccounts.set(String(item[2]), item[3]);
  glAccount.insertAdjacentHTML('beforeend', [...glAccounts.entries()].sort((a,b)=>a[0].localeCompare(b[0],'fr',{numeric:true})).map(([code,title])=>`<option value="${esc(code)}">${esc(code)} — ${esc(title)}</option>`).join(''));
  let glExportRows = [];
  let balanceRows = [], balanceTotals = null;
  const balanceToday = todayISO(); $('bg-from').value = `${balanceToday.slice(0,4)}-01-01`; $('bg-to').value = balanceToday;
  const drawGeneralBalance = () => {
    const from = $('bg-from').value, to = $('bg-to').value, companyId = $('bg-company').value, status = $('bg-status').value;
    if (from && to && from > to) { $('bg-summary').innerHTML='<p class="empty">La date de début doit précéder la date de fin.</p>'; $('bg-table').innerHTML=''; balanceRows=[]; balanceTotals=null; return; }
    const selected = existing.filter(e => e.date && (!companyId || e.companyId === companyId) && (status === 'all' || e.status === status));
    const accounts = new Map();
    for (const entry of selected) for (const line of (entry.lines || [])) {
      const code=String(line.account||'').trim(); if(!code) continue;
      if(!accounts.has(code)) accounts.set(code,{account:code,label:line.label||label(code)||'Compte',openingDebit:0,openingCredit:0,debit:0,credit:0});
      const a=accounts.get(code), d=round(line.debit), c=round(line.credit);
      if(from && entry.date < from){a.openingDebit=round(a.openingDebit+d);a.openingCredit=round(a.openingCredit+c);}
      else if((!from || entry.date>=from) && (!to || entry.date<=to)){a.debit=round(a.debit+d);a.credit=round(a.credit+c);}
    }
    balanceRows=[...accounts.values()].map(a=>{const net=round(a.openingDebit-a.openingCredit+a.debit-a.credit);return {...a,openingNet:round(a.openingDebit-a.openingCredit),closingDebit:Math.max(0,net),closingCredit:Math.max(0,-net),closing:net};})
      .filter(a=>a.openingDebit||a.openingCredit||a.debit||a.credit)
      .sort((a,b)=>a.account.localeCompare(b.account,'fr',{numeric:true}));
    const sum=k=>round(balanceRows.reduce((v,a)=>v+Number(a[k]||0),0));
    balanceTotals={openingDebit:sum('openingDebit'),openingCredit:sum('openingCredit'),debit:sum('debit'),credit:sum('credit'),closingDebit:sum('closingDebit'),closingCredit:sum('closingCredit')};
    const diff=round(balanceTotals.closingDebit-balanceTotals.closingCredit), fmt=n=>fmtMAD(n)+' DH';
    $('bg-summary').innerHTML=`<div class="stats"><div class="stat"><b>${balanceRows.length}</b><span>Comptes mouvementés</span></div><div class="stat"><b>${fmt(balanceTotals.debit)}</b><span>Total débit période</span></div><div class="stat"><b>${fmt(balanceTotals.credit)}</b><span>Total crédit période</span></div><div class="stat"><b>${fmt(balanceTotals.closingDebit)}</b><span>Soldes débiteurs</span></div><div class="stat"><b>${fmt(balanceTotals.closingCredit)}</b><span>Soldes créditeurs</span></div></div><p class="${Math.abs(diff)<0.01?'':'warn'}" style="font-size:13px">${Math.abs(diff)<0.01?'Balance équilibrée (soldes débiteurs = soldes créditeurs).':`Écart de balance : ${fmt(Math.abs(diff))}. Vérifiez les écritures et les filtres.`}</p>`;
    $('bg-table').innerHTML=balanceRows.length?`<div class="tw"><table style="min-width:920px"><thead><tr><th>Compte</th><th>Intitulé</th><th style="text-align:right">Débit période</th><th style="text-align:right">Crédit période</th><th style="text-align:right">Solde débiteur</th><th style="text-align:right">Solde créditeur</th></tr></thead><tbody>${balanceRows.map(a=>`<tr><td><b>${esc(a.account)}</b></td><td>${esc(a.label)}</td><td style="text-align:right">${fmtMAD(a.debit)}</td><td style="text-align:right">${fmtMAD(a.credit)}</td><td style="text-align:right">${fmtMAD(a.closingDebit)}</td><td style="text-align:right">${fmtMAD(a.closingCredit)}</td></tr>`).join('')}<tr><td colspan="2"><b>TOTAUX</b></td><td style="text-align:right"><b>${fmtMAD(balanceTotals.debit)}</b></td><td style="text-align:right"><b>${fmtMAD(balanceTotals.credit)}</b></td><td style="text-align:right"><b>${fmtMAD(balanceTotals.closingDebit)}</b></td><td style="text-align:right"><b>${fmtMAD(balanceTotals.closingCredit)}</b></td></tr></tbody></table></div>`:'<p class="empty">Aucun mouvement comptable pour ces filtres.</p>';
  };
  const balanceExportData = () => balanceRows.map(a=>({account:a.account,label:a.label,openingDebit:a.openingDebit.toFixed(2),openingCredit:a.openingCredit.toFixed(2),debit:a.debit.toFixed(2),credit:a.credit.toFixed(2),closingDebit:a.closingDebit.toFixed(2),closingCredit:a.closingCredit.toFixed(2)}));
  ['bg-from','bg-to','bg-company','bg-status'].forEach(id=>$(id).addEventListener('change',drawGeneralBalance));
  $('bg-csv').onclick=()=>{if(!balanceRows.length)return toast('Aucun compte à exporter pour cette période.',true);download(`balance-generale_${$('bg-from').value||'debut'}_${$('bg-to').value||'fin'}.csv`,toCSV(balanceExportData(),[{key:'account',label:'Compte'},{key:'label',label:'Intitulé'},{key:'openingDebit',label:'Solde antérieur débit'},{key:'openingCredit',label:'Solde antérieur crédit'},{key:'debit',label:'Débit période'},{key:'credit',label:'Crédit période'},{key:'closingDebit',label:'Solde débiteur'},{key:'closingCredit',label:'Solde créditeur'}]));};
  $('bg-pdf').onclick=()=>{if(!balanceRows.length)return toast('Aucun compte à exporter pour cette période.',true);const bytes=renderBalanceGeneralPdf({from:$('bg-from').value,to:$('bg-to').value,company:$('bg-company').selectedOptions[0]?.textContent||'Toutes les entreprises',status:$('bg-status').selectedOptions[0]?.textContent||'',rows:balanceRows,totals:balanceTotals});download(`balance-generale_${$('bg-from').value||'debut'}_${$('bg-to').value||'fin'}.pdf`,bytes,'application/pdf');};
  drawGeneralBalance();

  const drawGeneralLedger = () => {
    const code = glAccount.value, from = $('gl-from').value, to = $('gl-to').value, status = $('gl-status').value;
    if (from && to && from > to) { $('gl-summary').innerHTML = '<p class="empty">La date de début doit précéder la date de fin.</p>'; $('gl-table').innerHTML=''; glExportRows=[]; return; }
    if (!code) { $('gl-summary').innerHTML = '<p class="empty">Choisissez un compte pour afficher son grand livre.</p>'; $('gl-table').innerHTML=''; glExportRows=[]; return; }
    const matches = existing.flatMap(entry => (entry.lines || []).filter(line => String(line.account) === code).map(line => ({entry,line})))
      .filter(x => status === 'all' || x.entry.status === status)
      .sort((a,b) => String(a.entry.date).localeCompare(String(b.entry.date)) || String(a.entry.createdAt||'').localeCompare(String(b.entry.createdAt||'')) || String(a.entry.id).localeCompare(String(b.entry.id)));
    const before = matches.filter(x => from && x.entry.date < from);
    const period = matches.filter(x => (!from || x.entry.date >= from) && (!to || x.entry.date <= to));
    const sum = list => list.reduce((a,x)=>({debit:round(a.debit+Number(x.line.debit||0)),credit:round(a.credit+Number(x.line.credit||0))}),{debit:0,credit:0});
    const opening = sum(before), movements = sum(period);
    let running = round(opening.debit-opening.credit);
    const rows = period.map(({entry,line}) => {
      const debit=round(line.debit), credit=round(line.credit); running=round(running+debit-credit);
      return {date:entry.date,journal:entry.journal||'',number:entry.sourceNumber||'',description:entry.description||'',debit,credit,balance:running,status:entry.status||'brouillon'};
    });
    const finalBalance = round(running), fmtBalance = value => value > 0.004 ? `${fmtMAD(value)} DH débiteur` : value < -0.004 ? `${fmtMAD(Math.abs(value))} DH créditeur` : '0,00 DH';
    $('gl-summary').innerHTML = `<div class="stats"><div class="stat"><b>${fmtBalance(round(opening.debit-opening.credit))}</b><span>Solde reporté</span></div><div class="stat"><b>${fmtMAD(movements.debit)} DH</b><span>Total débit période</span></div><div class="stat"><b>${fmtMAD(movements.credit)} DH</b><span>Total crédit période</span></div><div class="stat"><b>${fmtBalance(finalBalance)}</b><span>Solde final</span></div></div>`;
    $('gl-table').innerHTML = `<div class="tw"><table style="min-width:1050px"><thead><tr><th>Date</th><th>Journal</th><th>Pièce</th><th>Libellé</th><th style="text-align:right">Débit</th><th style="text-align:right">Crédit</th><th style="text-align:right">Solde progressif</th><th>Statut</th></tr></thead><tbody><tr><td colspan="6"><b>Solde reporté</b></td><td style="text-align:right"><b>${fmtBalance(round(opening.debit-opening.credit))}</b></td><td>—</td></tr>${rows.map(r=>`<tr><td>${fmtDate(r.date)}</td><td>${esc(r.journal)}</td><td>${esc(r.number||'—')}</td><td>${esc(r.description)}</td><td style="text-align:right">${fmtMAD(r.debit)}</td><td style="text-align:right">${fmtMAD(r.credit)}</td><td style="text-align:right"><b>${fmtBalance(r.balance)}</b></td><td>${r.status==='validée'?'<b>Validée</b>':'Brouillon'}</td></tr>`).join('')}<tr><td colspan="4"><b>Total mouvements</b></td><td style="text-align:right"><b>${fmtMAD(movements.debit)}</b></td><td style="text-align:right"><b>${fmtMAD(movements.credit)}</b></td><td style="text-align:right"><b>${fmtBalance(finalBalance)}</b></td><td>—</td></tr></tbody></table></div>${rows.length?'':'<p class="empty">Aucun mouvement pour ce compte sur la période sélectionnée.</p>'}`;
    glExportRows = [
      {date:from||'',journal:'',number:'',description:'Solde reporté',debit:'',credit:'',balance:round(opening.debit-opening.credit).toFixed(2),status:''},
      ...rows.map(r=>({date:r.date,journal:r.journal,number:r.number,description:r.description,debit:r.debit.toFixed(2),credit:r.credit.toFixed(2),balance:r.balance.toFixed(2),status:r.status})),
      {date:to||'',journal:'',number:'',description:'Solde final',debit:movements.debit.toFixed(2),credit:movements.credit.toFixed(2),balance:finalBalance.toFixed(2),status:''}
    ];
  };
  ['gl-account','gl-from','gl-to','gl-status'].forEach(id=>$(id).addEventListener('change',drawGeneralLedger));
  $('gl-export').onclick=()=>{if(!glAccount.value)return toast('Choisissez d’abord un compte.',true);download(`grand-livre-${glAccount.value}.csv`,toCSV(glExportRows,[{key:'date',label:'Date'},{key:'journal',label:'Journal'},{key:'number',label:'Pièce'},{key:'description',label:'Libellé'},{key:'debit',label:'Débit'},{key:'credit',label:'Crédit'},{key:'balance',label:'Solde'},{key:'status',label:'Statut'}]));};
  drawGeneralLedger();
  draw();
}
