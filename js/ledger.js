import * as db from './database.js';
import { esc, toast } from './ui.js';
import { fmtMAD, fmtDate, todayISO } from './invoice-logic.js';
import { toCSV, download } from './csv.js';
import { renderBalanceGeneralPdf, renderFinancialStatementPdf } from './pdf-generator.js';
import { renderBankReconciliation } from './bank-reconciliation.js';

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
    <details open style="margin-top:18px" id="vat-management">
      <summary><b>Gestion de la TVA — collectée, déductible et solde</b></summary>
      <p style="font-size:13px;color:var(--muted)">Synthèse issue des factures réelles, avoirs, achats et charges. Le statut de l’écriture comptable liée détermine son inclusion. Les règlements ne modifient pas la TVA de la pièce.</p>
      <div class="filters" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-top:12px">
        <div><label for="vat-from">Du</label><input id="vat-from" type="date"></div>
        <div><label for="vat-to">Au</label><input id="vat-to" type="date"></div>
        <div><label for="vat-company">Entreprise</label><select id="vat-company"><option value="">Toutes les entreprises</option>${companies.map(c=>`<option value="${esc(c.id)}">${esc(`${c.nom||''} ${c.prenom||''}`.trim())}</option>`).join('')}</select></div>
        <div><label for="vat-status">Écritures prises en compte</label><select id="vat-status"><option value="validée">Validées uniquement</option><option value="all">Toutes (validées + brouillons)</option><option value="brouillon">Brouillons uniquement</option></select></div>
      </div>
      <div class="bar" style="margin-top:10px"><button class="btn s" id="vat-month">Mois en cours</button><button class="btn s" id="vat-quarter">Trimestre en cours</button><button class="btn s" id="vat-year">Année en cours</button><button class="btn p" id="vat-csv">Exporter TVA (CSV)</button><button class="btn" id="vat-pdf">Exporter TVA (PDF)</button></div>
      <div id="vat-summary"></div><div id="vat-table"></div>
      <details style="margin-top:12px"><summary><b>Configurer les taux TVA proposés à la saisie</b></summary><p style="font-size:12px;color:var(--muted)">Saisissez les taux séparés par des virgules (ex. 0, 7, 10, 14, 20). Cette liste sera utilisée pour les prochaines saisies d’articles/factures, achats et charges ; les anciennes pièces conservent leurs taux.</p><div class="bar"><input id="vat-rates" aria-label="Taux TVA" style="max-width:260px"><button class="btn" id="vat-rates-save">Enregistrer les taux</button></div></details>
      <p style="font-size:12px;color:var(--muted);margin-bottom:0">Le solde affiché = TVA collectée − TVA déductible. Un solde positif indique une TVA nette à payer ; un solde négatif indique un crédit théorique. La déductibilité dépend des justificatifs et règles fiscales applicables : vérifiez avec votre comptable avant déclaration.</p>
    </details>
    <details open style="margin-top:18px" id="fixed-assets-work">
      <summary><b>Gestion des immobilisations — registre et amortissements</b></summary>
      <p style="font-size:13px;color:var(--muted)">Enregistrez les immobilisations de chaque entreprise et consultez leur plan d’amortissement linéaire. Les calculs sont indicatifs, au prorata temporis à partir de la date de mise en service. Vérifiez les valeurs, durées, comptes et règles fiscales/comptables avant validation.</p>
      <div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-top:10px">
        <div><label for="fa-company">Entreprise</label><select id="fa-company"><option value="">— Choisir —</option>${companies.map(c=>`<option value="${esc(c.id)}">${esc(`${c.nom||''} ${c.prenom||''}`.trim())}</option>`).join('')}</select></div>
        <div><label for="fa-name">Désignation</label><input id="fa-name" maxlength="120" placeholder="Ordinateur, véhicule…"></div>
        <div><label for="fa-ref">Référence / facture</label><input id="fa-ref" maxlength="80" placeholder="N° facture d’achat"></div>
        <div><label for="fa-acq">Date d’acquisition</label><input id="fa-acq" type="date"></div>
        <div><label for="fa-start">Date de mise en service</label><input id="fa-start" type="date"></div>
        <div><label for="fa-cost">Valeur d’origine (DH)</label><input id="fa-cost" type="number" min="0.01" step="0.01" placeholder="0,00"></div>
        <div><label for="fa-residual">Valeur résiduelle (DH)</label><input id="fa-residual" type="number" min="0" step="0.01" value="0"></div>
        <div><label for="fa-life">Durée (années)</label><input id="fa-life" type="number" min="1" max="100" step="1" placeholder="5"></div>
        <div><label for="fa-asset-account">Compte d’immobilisation</label><select id="fa-asset-account"><option value="">— Compte classe 2 —</option>${[...glAccounts.entries()].filter(([c])=>String(c).startsWith('2')).sort((a,b)=>a[0].localeCompare(b[0],'fr',{numeric:true})).map(([c,t])=>`<option value="${esc(c)}">${esc(c)} — ${esc(t)}</option>`).join('')}</select></div>
        <div><label for="fa-expense-account">Compte de dotation</label><select id="fa-expense-account"><option value="">— Compte classe 6 —</option>${[...glAccounts.entries()].filter(([c])=>String(c).startsWith('6')).sort((a,b)=>a[0].localeCompare(b[0],'fr',{numeric:true})).map(([c,t])=>`<option value="${esc(c)}">${esc(c)} — ${esc(t)}</option>`).join('')}</select></div>
        <div><label for="fa-depr-account">Compte amortissements</label><select id="fa-depr-account"><option value="">— Compte classe 2 —</option>${[...glAccounts.entries()].filter(([c])=>String(c).startsWith('2')).sort((a,b)=>a[0].localeCompare(b[0],'fr',{numeric:true})).map(([c,t])=>`<option value="${esc(c)}">${esc(c)} — ${esc(t)}</option>`).join('')}</select></div>
      </div>
      <div class="bar" style="margin-top:10px"><button class="btn p" id="fa-save">Ajouter l’immobilisation</button><span style="font-size:12px;color:var(--muted)">Méthode disponible : linéaire. Les comptes doivent exister dans le plan comptable.</span></div>
      <div id="fa-summary"></div><div id="fa-table"></div>
    </details>
    <details open style="margin-top:18px" id="year-end-work">
      <summary><b>Travaux de fin d’exercice — inventaire et régularisations</b></summary>
      <p style="font-size:13px;color:var(--muted)">Préparez les écritures d’inventaire en brouillon : variation de stock, amortissements, provisions, charges constatées d’avance, produits constatés d’avance, factures non parvenues et factures à établir. Chaque écriture est équilibrée automatiquement (débit = crédit), reste modifiable uniquement avant validation et est conservée dans le journal. Les comptes proposés doivent être définis et vérifiés selon le PCGE de votre entreprise.</p>
      <div class="filters" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-top:12px">
        <div><label for="ye-year">Exercice</label><input id="ye-year" type="number" min="2000" max="2100" step="1"></div>
        <div><label for="ye-company">Entreprise</label><select id="ye-company"><option value="">Toutes les entreprises</option>${companies.map(c=>`<option value="${esc(c.id)}">${esc(`${c.nom||''} ${c.prenom||''}`.trim())}</option>`).join('')}</select></div>
        <div><label for="ye-type">Nature de l’opération</label><select id="ye-type"><option value="stock">Inventaire / variation des stocks</option><option value="depreciation">Amortissements</option><option value="provision">Provisions pour risques / dépréciation</option><option value="cca">Charges constatées d’avance (CCA)</option><option value="pca">Produits constatés d’avance (PCA)</option><option value="fnp">Factures non parvenues (FNP)</option><option value="fae">Factures à établir (FAE)</option><option value="regularisation">Autre régularisation / correction</option></select></div>
        <div><label for="ye-date">Date de l’écriture</label><input id="ye-date" type="date" required></div>
        <div><label for="ye-reference">Référence / justificatif</label><input id="ye-reference" maxlength="80" placeholder="Inventaire, facture, calcul…"></div>
      </div>
      <div id="ye-specific-fields" class="card" style="margin-top:10px;padding:12px;background:var(--surface, #f8fafc)"></div>
      <div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));margin-top:10px">
        <div><label for="ye-description">Libellé détaillé</label><input id="ye-description" maxlength="220" placeholder="Ex. Dotation amortissement matériel" required></div>
        <div><label for="ye-debit">Compte à débiter</label><select id="ye-debit"><option value="">— Choisir un compte —</option></select></div>
        <div><label for="ye-credit">Compte à créditer</label><select id="ye-credit"><option value="">— Choisir un compte —</option></select></div>
        <div><label for="ye-amount">Montant (DH)</label><input id="ye-amount" type="number" min="0.01" step="0.01" placeholder="0,00" required></div>
      </div>
      <div class="bar" style="margin-top:10px"><button class="btn p" id="ye-add">Créer l’écriture brouillon</button><span style="font-size:12px;color:var(--muted)">Une écriture par paire de comptes ; créez plusieurs écritures si l’opération comporte plusieurs comptes.</span></div>
      <div id="ye-summary"></div><div id="ye-table"></div>
      <p style="font-size:12px;color:var(--muted);margin-bottom:0">Cette étape ne ferme pas définitivement l’exercice, ne reporte pas automatiquement les soldes et ne remplace pas les justificatifs d’inventaire. La clôture et la réouverture seront une étape séparée après contrôle des écritures.</p>
    </details>
    <details open style="margin-top:18px" id="financial-statements">
      <summary><b>Bilan comptable + CPC — états financiers</b></summary>
      <p style="font-size:13px;color:var(--muted)">Rapports calculés à partir des écritures comptables sélectionnées. Par défaut, seules les écritures validées sont prises en compte. Ces états sont simplifiés et doivent être complétés (inventaire, amortissements, provisions, régularisations et à-nouveaux) puis vérifiés par votre comptable avant usage officiel.</p>
      <div class="filters" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-top:12px">
        <div><label for="fs-company">Entreprise</label><select id="fs-company"><option value="">Toutes les entreprises</option>${companies.map(c=>`<option value="${esc(c.id)}">${esc(`${c.nom||''} ${c.prenom||''}`.trim())}</option>`).join('')}</select></div>
        <div><label for="fs-status">Écritures prises en compte</label><select id="fs-status"><option value="validée">Validées uniquement</option><option value="all">Toutes (validées + brouillons)</option><option value="brouillon">Brouillons uniquement</option></select></div>
      </div>
      <div class="bar" style="margin-top:12px"><b>Bilan à la date du :</b><input id="fs-bilan-date" type="date" style="max-width:180px"><button class="btn p" id="fs-bilan-csv">Bilan CSV</button><button class="btn" id="fs-bilan-pdf">Bilan PDF</button></div>
      <div id="fs-bilan-summary"></div><div id="fs-bilan-table"></div>
      <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
      <div class="bar"><b>CPC — du</b><input id="fs-cpc-from" type="date" style="max-width:170px"><b>au</b><input id="fs-cpc-to" type="date" style="max-width:170px"><button class="btn p" id="fs-cpc-csv">CPC CSV</button><button class="btn" id="fs-cpc-pdf">CPC PDF</button></div>
      <div id="fs-cpc-summary"></div><div id="fs-cpc-table"></div>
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
  const yearEndAccountOptions=[...glAccounts.entries()].sort((a,b)=>a[0].localeCompare(b[0],'fr',{numeric:true})).map(([code,title])=>`<option value="${esc(code)}">${esc(code)} — ${esc(title)}</option>`).join('');
  ['ye-debit','ye-credit'].forEach(id=>$ (id).insertAdjacentHTML('beforeend',yearEndAccountOptions));
  // Registre des immobilisations et plans d’amortissement linéaire.
  let fixedAssets = await getArraySetting('accounting_fixed_assets');
  const faRound = n => Math.round((Number(n||0)+Number.EPSILON)*100)/100;
  const faEsc = v => esc(String(v??''));
  const faPlan = (asset, year) => {
    const start = new Date(`${asset.startDate}T00:00:00Z`), y0 = new Date(`${year}-01-01T00:00:00Z`), y1 = new Date(`${Number(year)+1}-01-01T00:00:00Z`);
    const end = new Date(start); end.setUTCFullYear(end.getUTCFullYear()+Number(asset.life)); end.setUTCDate(end.getUTCDate()-1);
    const periodStart = new Date(Math.max(start.getTime(), y0.getTime())), periodEnd = new Date(Math.min(end.getTime(), y1.getTime()-86400000));
    const days = periodEnd >= periodStart ? Math.floor((periodEnd-periodStart)/86400000)+1 : 0;
    const daysYear = (y1-y0)/86400000, base = Math.max(0, Number(asset.cost)-Number(asset.residual||0));
    const annual = base/Number(asset.life), priorEnd = new Date(`${Number(year)-1}-12-31T00:00:00Z`);
    const priorDays = priorEnd >= start ? Math.min(Number(asset.life)*daysYear, Math.floor((Math.min(priorEnd,end)-start)/86400000)+1) : 0;
    const prior = faRound(Math.min(base, annual*Math.max(0,priorDays/daysYear)));
    const amount = faRound(Math.min(Math.max(0,base-prior), annual*days/daysYear));
    return {amount,prior,cumulative:faRound(Math.min(base,prior+amount)),vnc:faRound(Math.max(Number(asset.residual||0),Number(asset.cost)-Math.min(base,prior+amount))),days,annual:faRound(annual)};
  };
  const drawFixedAssets = () => {
    const companyId=$('fa-company').value, list=fixedAssets.filter(a=>!companyId||a.companyId===companyId);
    $('fa-summary').innerHTML=`<div class="stats"><div class="stat"><b>${list.length}</b><span>Immobilisations</span></div><div class="stat"><b>${fmtMAD(list.reduce((n,a)=>n+Number(a.cost||0),0))} DH</b><span>Valeur d’origine</span></div></div>`;
    $('fa-table').innerHTML=list.length?`<div class="tw"><table style="min-width:1050px"><thead><tr><th>Entreprise</th><th>Immobilisation</th><th>Acquisition / mise en service</th><th>Valeur</th><th>Durée</th><th>Exercice</th><th>Dotation</th><th>Cumul</th><th>VNC</th><th>Action</th></tr></thead><tbody>${list.flatMap(a=>{const endDate=new Date(`${a.startDate}T00:00:00Z`);endDate.setUTCFullYear(endDate.getUTCFullYear()+Number(a.life));endDate.setUTCDate(endDate.getUTCDate()-1);const count=Math.max(1,Math.min(101,endDate.getUTCFullYear()-Number(a.startDate.slice(0,4))+1));const years=Array.from({length:count},(_,i)=>Number(a.startDate.slice(0,4))+i);return years.map(y=>{const plan=faPlan(a,y),company=companies.find(c=>c.id===a.companyId),posted=existing.some(e=>e.fixedAssetId===a.id&&e.fixedAssetYear===y);return `<tr><td>${faEsc(`${company?.nom||''} ${company?.prenom||''}`.trim())}</td><td><b>${faEsc(a.name)}</b><br><small>${faEsc(a.reference||'')}</small></td><td>${faEsc(a.acquisitionDate)} / ${faEsc(a.startDate)}</td><td>${fmtMAD(a.cost)} DH</td><td>${a.life} ans</td><td>${y}</td><td>${fmtMAD(plan.amount)} DH</td><td>${fmtMAD(plan.cumulative)} DH</td><td>${fmtMAD(plan.vnc)} DH</td><td>${plan.amount>0?(posted?'<b>Écriture créée</b>':`<button class="btn s" data-fa-post="${faEsc(a.id)}" data-fa-year="${y}">Créer OD brouillon</button>`):'—'}</td></tr>`})}).join('')}</tbody></table></div>`:'<p class="empty">Aucune immobilisation enregistrée pour cette entreprise.</p>';
  };
  $('fa-save').onclick=async()=>{
    const companyId=$('fa-company').value,name=$('fa-name').value.trim(),reference=$('fa-ref').value.trim(),acq=$('fa-acq').value,startDate=$('fa-start').value,cost=faRound($('fa-cost').value),residual=faRound($('fa-residual').value),life=Number($('fa-life').value),assetAccount=$('fa-asset-account').value,expenseAccount=$('fa-expense-account').value,deprAccount=$('fa-depr-account').value;
    if(!companyId||!name||!acq||!startDate||acq>startDate||!(cost>0)||residual<0||residual>=cost||!Number.isInteger(life)||life<1||life>100||!assetAccount||!expenseAccount||!deprAccount||assetAccount===deprAccount)return toast('Complétez les informations, dates, valeurs et trois comptes distincts/appropriés.',true);
    const company=companies.find(c=>c.id===companyId),stamp=new Date().toISOString();
    fixedAssets.push({id:`fa-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,companyId,company:`${company?.nom||''} ${company?.prenom||''}`.trim(),name,reference,acquisitionDate:acq,startDate,cost,residual,life,assetAccount,expenseAccount,deprAccount,method:'lineaire',createdAt:stamp});
    await setSetting('accounting_fixed_assets',fixedAssets);['fa-name','fa-ref','fa-acq','fa-start','fa-cost','fa-residual','fa-life'].forEach(id=>$(id).value='');drawFixedAssets();toast('Immobilisation enregistrée. Consultez le plan avant de créer une OD.');
  };
  $('fa-company').addEventListener('change',drawFixedAssets);
  $('fa-table').addEventListener('click',async e=>{
    const b=e.target.closest('[data-fa-post]');if(!b)return;const asset=fixedAssets.find(a=>a.id===b.dataset.faPost),year=Number(b.dataset.faYear);if(!asset)return;
    if(existing.some(x=>x.fixedAssetId===asset.id&&x.fixedAssetYear===year))return toast('Une écriture existe déjà pour cette immobilisation et cet exercice.',true);
    const plan=faPlan(asset,year);if(!(plan.amount>0))return toast('Aucune dotation à comptabiliser pour cet exercice.',true);
    const company=companies.find(c=>c.id===asset.companyId),stamp=new Date().toISOString(),id=`fa-depr-${asset.id}-${year}`;
    const lines=[{account:asset.expenseAccount,label:label(asset.expenseAccount)||'Dotation aux amortissements',debit:plan.amount,credit:0},{account:asset.deprAccount,label:label(asset.deprAccount)||'Amortissements cumulés',debit:0,credit:plan.amount}];
    existing.push({id,sourceId:id,sourceNumber:asset.reference||'',date:`${year}-12-31`,journal:'OD',description:`Dotation amortissement — ${asset.name} (${year})`,companyId:asset.companyId,company:`${company?.nom||''} ${company?.prenom||''}`.trim(),status:'brouillon',auto:false,fixedAssetId:asset.id,fixedAssetYear:year,lines,debit:plan.amount,credit:plan.amount,createdAt:stamp,updatedAt:stamp});
    await setSetting('accounting_entries',existing);draw();drawFinancialStatements();drawGeneralBalance();drawFixedAssets();toast('OD créée en brouillon. Vérifiez le compte et le tableau avant validation.');
  });
  drawFixedAssets();
  const yeToday=todayISO(); $('ye-year').value=yeToday.slice(0,4); $('ye-date').value=`${yeToday.slice(0,4)}-12-31`;
  const yeTypes={stock:'Inventaire / variation des stocks',depreciation:'Amortissements',provision:'Provisions',cca:'Charges constatées d’avance (CCA)',pca:'Produits constatés d’avance (PCA)',fnp:'Factures non parvenues (FNP)',fae:'Factures à établir (FAE)',regularisation:'Autre régularisation / correction'};
  const yeField=(id,title,type='number',extra='')=>`<div><label for="${id}">${title}</label><input id="${id}" type="${type}" ${extra}></div>`;
  const yeSpecific=()=>{
    const type=$('ye-type').value, year=$('ye-year').value;
    let html='';
    if(type==='depreciation') html=`<b>Calcul de l’amortissement linéaire</b><p class="muted" style="font-size:12px">Renseignez les données de la fiche immobilisation. La dotation est calculée au prorata temporis sur l’exercice sélectionné. Vérifiez la durée, la date de mise en service et les comptes avec votre comptable.</p><div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">${yeField('ye-asset-name','Immobilisation','text','placeholder="Ordinateur, véhicule…"')}${yeField('ye-acq-date','Date d’acquisition','date')}${yeField('ye-start-date','Date de mise en service','date')}${yeField('ye-gross','Valeur d’origine (DH)')}${yeField('ye-life','Durée (années)')}${yeField('ye-prior-depr','Amortissements antérieurs cumulés (DH)')}</div><div class="bar"><button type="button" class="btn s" id="ye-calc">Calculer la dotation</button><span id="ye-calc-result" style="font-size:12px;color:var(--muted)">Le montant calculé sera reporté dans Montant (DH).</span></div>`;
    else if(type==='stock') html=`<b>Inventaire physique des stocks</b><p style="font-size:12px;color:var(--muted)">Saisissez les valeurs justifiées par l’inventaire d’ouverture et l’inventaire physique de clôture. Le système calcule l’écart absolu ; choisissez ensuite les comptes adaptés au type de stock et au sens de variation.</p><div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">${yeField('ye-stock-open','Stock initial valorisé (DH)')}${yeField('ye-stock-close','Stock final valorisé (DH)')}</div><div class="bar"><button type="button" class="btn s" id="ye-calc">Calculer la variation</button><span id="ye-calc-result" style="font-size:12px;color:var(--muted)"></span></div>`;
    else if(type==='cca'||type==='pca') html=`<b>Régularisation temporelle — ${type.toUpperCase()}</b><p style="font-size:12px;color:var(--muted)">Indiquez le montant HT concerné et la période couverte. Le calcul estime la part rattachée à l’exercice suivant, au prorata des jours. Vérifiez le traitement TVA et les règles de rattachement.</p><div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">${yeField('ye-period-amount','Montant à répartir (DH)')}${yeField('ye-period-start','Début de période','date')}${yeField('ye-period-end','Fin de période','date')}</div><div class="bar"><button type="button" class="btn s" id="ye-calc">Calculer la part à régulariser</button><span id="ye-calc-result" style="font-size:12px;color:var(--muted)"></span></div>`;
    else if(type==='provision') html=`<b>Évaluation de la provision</b><p style="font-size:12px;color:var(--muted)">Saisissez le montant estimé et documenté du risque ou de la dépréciation. Joignez une référence justificative et faites valider l’estimation par votre comptable.</p>${yeField('ye-provision-reason','Nature du risque / élément','text','placeholder="Litige, créance douteuse…"')}${yeField('ye-provision-amount','Montant estimé (DH)')}`;
    else if(type==='fnp'||type==='fae') html=`<b>${type.toUpperCase()} — pièce justificative</b><p style="font-size:12px;color:var(--muted)">Saisissez le montant HT justifié par la réception de biens / services (${type==='fnp'?'facture fournisseur non reçue':'prestation réalisée ou livraison effectuée non facturée'}). La TVA éventuelle doit être traitée séparément selon les justificatifs et règles applicables.</p>${yeField('ye-support-amount','Montant HT justifié (DH)')}${yeField('ye-support-party','Fournisseur / client','text','placeholder="Nom du tiers"')}`;
    else html=`<b>Régularisation manuelle</b><p style="font-size:12px;color:var(--muted)">Décrivez le calcul et conservez la pièce justificative. Le montant doit être déterminé avant saisie.</p>`;
    $('ye-specific-fields').innerHTML=html;
    const calc=$('ye-calc'); if(calc) calc.onclick=()=>{
      const yearNow=String($('ye-year').value||'');
      let amount=0, detail='';
      if(type==='depreciation'){
        const gross=round($('ye-gross').value),life=Number($('ye-life').value),start=$('ye-start-date').value,prior=round($('ye-prior-depr').value),from=`${yearNow}-01-01`,to=`${yearNow}-12-31`;
        if(!gross||!life||life<=0||!start||!$('ye-acq-date').value||$('ye-acq-date').value>start||prior<0){toast('Vérifiez valeur, dates, durée et amortissements antérieurs.',true);return;}
        const begin=new Date(Math.max(Date.parse(start+'T00:00:00Z'),Date.parse(from+'T00:00:00Z'))),finish=new Date(to+'T00:00:00Z');
        const days=Math.max(0,Math.floor((finish-begin)/86400000)+1),yearDays=(new Date(Number(yearNow)+1,0,1)-new Date(Number(yearNow),0,1))/86400000;
        const annuity=round(gross/life),remaining=Math.max(0,round(gross-prior)); amount=round(Math.min(annuity*days/yearDays,remaining));detail=`Annuité théorique ${annuity.toFixed(2)} DH × ${days}/${yearDays} jours; cumul antérieur ${prior.toFixed(2)} DH.`;
        $('ye-description').value=`Dotation amortissement — ${$('ye-asset-name').value||'immobilisation'} (${life} ans)`;
      } else if(type==='stock'){
        const a=round($('ye-stock-open').value),b=round($('ye-stock-close').value);if(a<0||b<0||(!a&&!b)){toast('Saisissez les valeurs de stock initial et final.',true);return;}amount=round(Math.abs(b-a));detail=`Écart de valorisation : ${b.toFixed(2)} − ${a.toFixed(2)} DH.`;$('ye-description').value='Variation des stocks — inventaire de clôture';
      } else {
        const total=round($('ye-period-amount').value),start=$('ye-period-start').value,end=$('ye-period-end').value;
        if(!total||!start||!end||start>end){toast('Vérifiez le montant et les dates de la période.',true);return;}
        const nextStart=new Date(`${Number(yearNow)+1}-01-01T00:00:00Z`),periodStart=new Date(start+'T00:00:00Z'),periodEnd=new Date(end+'T00:00:00Z');
        const overlapStart=Math.max(periodStart.getTime(),nextStart.getTime()),overlapEnd=periodEnd.getTime();
        const overlapDays=Math.max(0,Math.floor((overlapEnd-overlapStart)/86400000)+1),totalDays=Math.floor((periodEnd-periodStart)/86400000)+1;
        amount=round(total*overlapDays/totalDays);detail=`Part postérieure au ${yearNow}-12-31 : ${overlapDays}/${totalDays} jours.`;
        $('ye-description').value=`Régularisation ${type.toUpperCase()} — période ${start} au ${end}`;
      }
      if(!(amount>0)){toast('Le montant calculé est nul. Vérifiez les dates et les valeurs.',true);return;}
      $('ye-amount').value=amount.toFixed(2);$('ye-calc-result').textContent=`${fmtMAD(amount)} DH — ${detail}`;
    };
    const copyAmount=(source)=>{const el=$(source);if(el)el.addEventListener('input',()=>{if(['ye-provision-amount','ye-support-amount'].includes(source))$('ye-amount').value=round(el.value).toFixed(2);});};
    copyAmount('ye-provision-amount');copyAmount('ye-support-amount');
  };
  $('ye-type').addEventListener('change',yeSpecific); yeSpecific();
  const drawYearEnd=()=>{
    const year=String($('ye-year').value||''),companyId=$('ye-company').value;
    const list=existing.filter(e=>e.yearEnd&&String(e.date||'').startsWith(year)&&(!companyId||e.companyId===companyId)).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    const total=list.reduce((a,e)=>a+Number(e.debit||0),0);
    $('ye-summary').innerHTML=`<div class="stats"><div class="stat"><b>${list.length}</b><span>Écritures de fin d’exercice</span></div><div class="stat"><b>${list.filter(e=>e.status==='brouillon').length}</b><span>Brouillons à contrôler</span></div><div class="stat"><b>${list.filter(e=>e.status==='validée').length}</b><span>Écritures validées</span></div><div class="stat"><b>${fmtMAD(total)} DH</b><span>Total des débits (mouvements)</span></div></div>`;
    $('ye-table').innerHTML=list.length?`<div class="tw"><table style="min-width:850px"><thead><tr><th>Date</th><th>Nature</th><th>Libellé / justificatif</th><th>Comptes</th><th style="text-align:right">Montant</th><th>Statut</th></tr></thead><tbody>${list.map(e=>`<tr><td>${esc(e.date)}</td><td>${esc(yeTypes[e.adjustmentType]||'Régularisation')}</td><td>${esc(e.description)}<br><small>${esc(e.reference||'')}</small></td><td>${esc(e.lines?.[0]?.account||'')} → ${esc(e.lines?.[1]?.account||'')}</td><td style="text-align:right">${fmtMAD(e.debit)} DH</td><td>${e.status==='validée'?'<b>Validée</b>':'Brouillon <button class="btn s d" data-ye-delete="'+esc(e.id)+'">Supprimer</button>'}</td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">Aucune écriture de fin d’exercice pour cet exercice et cette entreprise.</p>';
  };
  $('ye-year').addEventListener('change',()=>{if(/^\d{4}$/.test($('ye-year').value))$('ye-date').value=`${$('ye-year').value}-12-31`;drawYearEnd();}); $('ye-company').addEventListener('change',drawYearEnd);
  $('ye-add').onclick=async()=>{
    const year=String($('ye-year').value||''),date=$('ye-date').value,description=$('ye-description').value.trim(),reference=$('ye-reference').value.trim(),debitAccount=$('ye-debit').value,creditAccount=$('ye-credit').value,amount=round($('ye-amount').value),type=$('ye-type').value,companyId=$('ye-company').value;
    if(!/^\d{4}$/.test(year)||Number(year)<2000||Number(year)>2100)return toast('Saisissez un exercice valide.',true);
    if(!date||!date.startsWith(year))return toast('La date de l’écriture doit appartenir à l’exercice sélectionné.',true);
    if(!description||!debitAccount||!creditAccount||debitAccount===creditAccount||!(amount>0))return toast('Complétez le libellé, deux comptes différents et un montant positif.',true);
    const company=companies.find(c=>c.id===companyId);
    const lines=[{account:debitAccount,label:glAccounts.get(debitAccount)||label(debitAccount)||'Compte',debit:amount,credit:0},{account:creditAccount,label:glAccounts.get(creditAccount)||label(creditAccount)||'Compte',debit:0,credit:amount}];
    const stamp=new Date().toISOString(),id=`yearend-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
    existing.push({id,sourceId:id,sourceNumber:reference,date,journal:'OD',description:`${yeTypes[type]} — ${description}`,reference,companyId,company:`${company?.nom||''} ${company?.prenom||''}`.trim(),status:'brouillon',yearEnd:true,adjustmentType:type,lines,debit:amount,credit:amount,createdAt:stamp,updatedAt:stamp});
    await setSetting('accounting_entries',existing);draw();drawFinancialStatements();drawGeneralBalance();drawYearEnd();$('ye-description').value='';$('ye-reference').value='';$('ye-amount').value='';toast('Écriture créée en brouillon. Vérifiez le justificatif et les comptes avant validation.');
  };
  $('ye-table').addEventListener('click',async e=>{const b=e.target.closest('[data-ye-delete]');if(!b)return;const item=existing.find(x=>x.id===b.dataset.yeDelete);if(!item||!item.yearEnd||item.status!=='brouillon')return toast('Seules les écritures brouillon peuvent être supprimées.',true);if(!confirm('Supprimer cette écriture brouillon de fin d’exercice ?'))return;const idx=existing.findIndex(x=>x.id===item.id);if(idx>=0)existing.splice(idx,1);await setSetting('accounting_entries',existing);draw();drawFinancialStatements();drawGeneralBalance();drawYearEnd();toast('Brouillon supprimé.');});
  drawYearEnd();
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

  const vatToday=todayISO(); $('vat-from').value=`${vatToday.slice(0,4)}-01-01`; $('vat-to').value=vatToday;
  const savedVatRates=await getSetting('accounting_vat_rates');
  const normalizeRates=value=>[...new Set(String(value).split(',').map(x=>Number(x.trim())).filter(x=>Number.isFinite(x)&&x>=0&&x<=100).map(x=>round(x)))].sort((a,b)=>b-a);
  $('vat-rates').value=(Array.isArray(savedVatRates)&&savedVatRates.length?savedVatRates:[20,14,10,7,0]).join(', ');
  let vatReport=null;
  const drawVatReport=async()=>{
    const from=$('vat-from').value,to=$('vat-to').value,companyId=$('vat-company').value,status=$('vat-status').value;
    if(from&&to&&from>to){$('vat-summary').innerHTML='<p class="empty">La date de début doit précéder la date de fin.</p>'; $('vat-table').innerHTML='';vatReport=null;return;}
    const entryById=new Map(existing.map(e=>[e.id,e]));
    const include=entry=>!!entry&&(status==='all'||entry.status===status);
    const buckets=new Map(), documents=[];
    const bucket=rate=>{const key=String(rate??'Non ventilé');if(!buckets.has(key))buckets.set(key,{rate:key,salesBase:0,collected:0,purchaseBase:0,deductible:0});return buckets.get(key);};
    const inPeriod=date=>(!from||date>=from)&&(!to||date<=to);
    for(const inv of docs){
      if(!inv.date||!inPeriod(inv.date)||(companyId&&(inv.entrepreneurId||'')!==companyId))continue;
      const entry=entryById.get(`auto-${inv.id}`);if(!include(entry))continue;
      const sign=inv.kind==='avoir'?-1:1;let parts=[];
      if(Array.isArray(inv.tva)&&inv.tva.length){parts=inv.tva.map(x=>({rate:Number(x.rate)||0,base:round(Number(x.base||0)*sign),vat:round(Number(x.amount||0)*sign)}));}
      else {parts=[{rate:inv.exonere?'Exonéré':'Non ventilé',base:round(Number(inv.totalHT??inv.montant??0)*sign),vat:round(Number(inv.totalTVA||0)*sign)}];}
      for(const part of parts){const b=bucket(part.rate);b.salesBase=round(b.salesBase+part.base);b.collected=round(b.collected+part.vat);}
      documents.push({date:inv.date,number:inv.number||'',type:inv.kind==='avoir'?'Avoir':'Vente',party:inv.client?.nom||'',base:round(Number(inv.totalHT??inv.montant??0)*sign),vat:round(Number(inv.totalTVA||0)*sign),status:entry.status,company:entry.company||''});
    }
    for(const purchase of purchases){
      if(!purchase.date||!inPeriod(purchase.date)||(companyId&&(purchase.companyId||'')!==companyId))continue;
      const entry=entryById.get(`auto-buy-${purchase.id}`);if(!include(entry))continue;
      const rate=Number.isFinite(Number(purchase.vatRate))?Number(purchase.vatRate):'Non ventilé';
      const base=round(Number(purchase.ht||0)),vat=round(Number(purchase.vat||0));const b=bucket(rate);b.purchaseBase=round(b.purchaseBase+base);b.deductible=round(b.deductible+vat);
      documents.push({date:purchase.date,number:purchase.number||'',type:purchase.docType==='charge'?'Charge':'Achat',party:purchase.supplierName||suppliers.find(x=>x.id===purchase.supplierId)?.name||'',base,vat,status:entry.status,company:purchase.companyName||''});
    }
    const rows=[...buckets.values()].filter(x=>Math.abs(x.salesBase)+Math.abs(x.collected)+Math.abs(x.purchaseBase)+Math.abs(x.deductible)>.004).sort((a,b)=>{const na=Number(a.rate),nb=Number(b.rate);return Number.isFinite(nb)&&Number.isFinite(na)?nb-na:String(a.rate).localeCompare(String(b.rate));});
    const total=k=>round(rows.reduce((sum,x)=>sum+Number(x[k]||0),0));
    const collected=total('collected'),deductible=total('deductible'),net=round(collected-deductible);
    vatReport={title:'ÉTAT DE SUIVI DE LA TVA',company:$('vat-company').selectedOptions[0]?.textContent||'Toutes les entreprises',from,to,status:$('vat-status').selectedOptions[0]?.textContent||'',sections:[{title:'TVA par taux',rows:rows.map(x=>({label:`${x.rate}${/^\d+(\.\d+)?$/.test(x.rate)?' %':''} — Collectée ${fmtMAD(x.collected)} DH / Déductible ${fmtMAD(x.deductible)} DH`,amount:x.collected-x.deductible}))},{title:'Détail des pièces',rows:documents.map(x=>({label:`${x.date} · ${x.type} ${x.number} · ${x.party} · ${x.status}`,amount:x.vat}))}],totals:[{label:'TVA COLLECTÉE',amount:collected},{label:'TVA DÉDUCTIBLE (À JUSTIFIER)',amount:deductible},{label:net>=0?'TVA NETTE THÉORIQUE À PAYER':'CRÉDIT DE TVA THÉORIQUE',amount:Math.abs(net)}]};
    $('vat-summary').innerHTML=`<div class="stats"><div class="stat"><b>${fmtMAD(collected)} DH</b><span>TVA collectée</span></div><div class="stat"><b>${fmtMAD(deductible)} DH</b><span>TVA déductible</span></div><div class="stat"><b>${fmtMAD(Math.abs(net))} DH</b><span>${net>=0?'TVA nette théorique à payer':'Crédit de TVA théorique'}</span></div><div class="stat"><b>${documents.length}</b><span>Pièces comptabilisées</span></div></div>`;
    $('vat-table').innerHTML=rows.length?`<div class="tw"><table style="min-width:780px"><thead><tr><th>Taux / régime</th><th style="text-align:right">Base ventes HT</th><th style="text-align:right">TVA collectée</th><th style="text-align:right">Base achats HT</th><th style="text-align:right">TVA déductible</th><th style="text-align:right">Solde</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.rate)}${/^\d+(\.\d+)?$/.test(x.rate)?' %':''}</b></td><td style="text-align:right">${fmtMAD(x.salesBase)}</td><td style="text-align:right">${fmtMAD(x.collected)}</td><td style="text-align:right">${fmtMAD(x.purchaseBase)}</td><td style="text-align:right">${fmtMAD(x.deductible)}</td><td style="text-align:right"><b>${fmtMAD(round(x.collected-x.deductible))}</b></td></tr>`).join('')}<tr><td><b>TOTAUX</b></td><td style="text-align:right"><b>${fmtMAD(total('salesBase'))}</b></td><td style="text-align:right"><b>${fmtMAD(collected)}</b></td><td style="text-align:right"><b>${fmtMAD(total('purchaseBase'))}</b></td><td style="text-align:right"><b>${fmtMAD(deductible)}</b></td><td style="text-align:right"><b>${fmtMAD(net)}</b></td></tr></tbody></table></div>`:'<p class="empty">Aucune pièce comptable correspondant à ces filtres. Les pièces sans écriture correspondante sont exclues.</p>';
    vatReport.documents=documents;vatReport.rows=rows;vatReport.collected=collected;vatReport.deductible=deductible;vatReport.net=net;
  };
  ['vat-from','vat-to','vat-company','vat-status'].forEach(id=>$(id).addEventListener('change',drawVatReport));
  const setVatPeriod=kind=>{const d=new Date(`${todayISO()}T12:00:00`),year=d.getFullYear(),month=d.getMonth();let start;if(kind==='month')start=new Date(year,month,1);else if(kind==='quarter')start=new Date(year,Math.floor(month/3)*3,1);else start=new Date(year,0,1);const iso=x=>`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`;$('vat-from').value=iso(start);$('vat-to').value=todayISO();drawVatReport();};
  $('vat-month').onclick=()=>setVatPeriod('month');$('vat-quarter').onclick=()=>setVatPeriod('quarter');$('vat-year').onclick=()=>setVatPeriod('year');
  $('vat-csv').onclick=()=>{if(!vatReport)return toast('Aucune donnée TVA à exporter.',true);const out=vatReport.rows.map(x=>({taux:x.rate,base_ventes_ht:x.salesBase.toFixed(2),tva_collectee:x.collected.toFixed(2),base_achats_ht:x.purchaseBase.toFixed(2),tva_deductible:x.deductible.toFixed(2),solde:(x.collected-x.deductible).toFixed(2)}));out.push({taux:'TOTAL',base_ventes_ht:vatReport.rows.reduce((a,x)=>a+x.salesBase,0).toFixed(2),tva_collectee:vatReport.collected.toFixed(2),base_achats_ht:vatReport.rows.reduce((a,x)=>a+x.purchaseBase,0).toFixed(2),tva_deductible:vatReport.deductible.toFixed(2),solde:vatReport.net.toFixed(2)});download(`suivi-tva_${$('vat-from').value}_${$('vat-to').value}.csv`,toCSV(out,[{key:'taux',label:'Taux'},{key:'base_ventes_ht',label:'Base ventes HT'},{key:'tva_collectee',label:'TVA collectée'},{key:'base_achats_ht',label:'Base achats HT'},{key:'tva_deductible',label:'TVA déductible'},{key:'solde',label:'Solde'}]));};
  $('vat-pdf').onclick=()=>{if(!vatReport)return toast('Aucune donnée TVA à exporter.',true);download(`suivi-tva_${$('vat-from').value}_${$('vat-to').value}.pdf`,renderFinancialStatementPdf(vatReport),'application/pdf');};
  $('vat-rates-save').onclick=async()=>{const rates=normalizeRates($('vat-rates').value);if(!rates.length)return toast('Saisissez au moins un taux entre 0 et 100.',true);await setSetting('accounting_vat_rates',rates);$('vat-rates').value=rates.join(', ');toast('Taux TVA enregistrés. Ils seront proposés aux prochaines saisies. Rechargez les écrans de saisie déjà ouverts.');};
  await drawVatReport();

  const fsDate = todayISO();
  $('fs-bilan-date').value = fsDate;
  $('fs-cpc-to').value = fsDate;
  $('fs-cpc-from').value = `${fsDate.slice(0,4)}-01-01`;
  let bilanReport = null, cpcReport = null;
  const moneyRows = rows => rows.map(r => ({compte:r.account, intitule:r.label, montant:Number(r.amount||0).toFixed(2)}));
  const fsCompany = () => $('fs-company').selectedOptions[0]?.textContent || 'Toutes les entreprises';
  const fsStatus = () => $('fs-status').selectedOptions[0]?.textContent || '';
  const drawFinancialStatements = () => {
    const end = $('fs-bilan-date').value, from = $('fs-cpc-from').value, to = $('fs-cpc-to').value;
    const companyId = $('fs-company').value;
    const selected = existing.filter(e => e.date && (!companyId || e.companyId === companyId) && ($('fs-status').value === 'all' || e.status === $('fs-status').value));
    const balances = new Map();
    for (const entry of selected.filter(e => !end || e.date <= end)) for (const line of (entry.lines || [])) {
      const code=String(line.account||'').trim(); if(!code) continue;
      if(!balances.has(code)) balances.set(code,{account:code,label:line.label||label(code)||'Compte',debit:0,credit:0});
      const a=balances.get(code); a.debit=round(a.debit+Number(line.debit||0)); a.credit=round(a.credit+Number(line.credit||0));
    }
    const bilanAccounts=[...balances.values()].map(a=>({...a,net:round(a.debit-a.credit)})).filter(a=>Math.abs(a.net)>=0.005 && /^[1-5]/.test(a.account));
    const section = (title, predicate, side) => ({title,rows:bilanAccounts.filter(predicate).map(a=>({account:a.account,label:a.label,amount:side==='debit'?Math.max(0,a.net):Math.max(0,-a.net)})).filter(a=>a.amount>=0.005)});
    const assets=[section('Actif immobilisé — classe 2',a=>a.account.startsWith('2'),'debit'),section('Actif circulant et créances — classes 3 et 4',a=>a.account.startsWith('3')||(a.account.startsWith('4')&&a.net>0),'debit'),section('Trésorerie et autres soldes débiteurs — classe 5',a=>a.account.startsWith('5'),'debit'),section('Autres soldes débiteurs — classe 1',a=>a.account.startsWith('1'),'debit')].filter(x=>x.rows.length);
    const liabilities=[section('Financement permanent — classe 1',a=>a.account.startsWith('1'),'credit'),section('Dettes et autres soldes créditeurs — classes 4',a=>a.account.startsWith('4'),'credit'),section('Trésorerie passive et autres soldes créditeurs — classe 5',a=>a.account.startsWith('5'),'credit'),section('Autres soldes créditeurs — classes 2 et 3',a=>(a.account.startsWith('2')||a.account.startsWith('3')),'credit')].filter(x=>x.rows.length);
    const exerciseStart = end ? `${end.slice(0,4)}-01-01` : `${fsDate.slice(0,4)}-01-01`;
    const resultEntries=selected.filter(e=>e.date>=exerciseStart && (!end||e.date<=end));
    let products=0, charges=0;
    for(const e of resultEntries) for(const l of (e.lines||[])) { const c=String(l.account||''); if(c.startsWith('7')) products=round(products+Number(l.credit||0)-Number(l.debit||0)); if(c.startsWith('6')) charges=round(charges+Number(l.debit||0)-Number(l.credit||0)); }
    const result=round(products-charges);
    if(Math.abs(result)>=0.005) liabilities.push({title:'Résultat de l’exercice (provisoire)',rows:[{account:'Résultat',label:result>=0?'Bénéfice de l’exercice':'Perte de l’exercice',amount:Math.abs(result)*(result>=0?1:-1)}]});
    const sumSections=ss=>round(ss.reduce((v,s)=>v+s.rows.reduce((w,r)=>w+Number(r.amount||0),0),0));
    const totalAssets=sumSections(assets), totalLiabilities=sumSections(liabilities), gap=round(totalAssets-totalLiabilities);
    bilanReport={title:'BILAN COMPTABLE SIMPLIFIÉ',company:fsCompany(),date:end,status:fsStatus(),sections:[{title:'ACTIF',rows:assets.flatMap(s=>[{label:s.title,amount:null},...s.rows])},{title:'PASSIF',rows:liabilities.flatMap(s=>[{label:s.title,amount:null},...s.rows])}],totals:[{label:'TOTAL ACTIF',amount:totalAssets},{label:'TOTAL PASSIF (avec résultat)',amount:totalLiabilities}],gap};
    const fmt=n=>`${fmtMAD(n)} DH`;
    $('fs-bilan-summary').innerHTML=`<div class="stats"><div class="stat"><b>${fmt(totalAssets)}</b><span>Total Actif</span></div><div class="stat"><b>${fmt(totalLiabilities)}</b><span>Total Passif</span></div><div class="stat"><b>${fmt(result)}</b><span>Résultat provisoire de l’exercice</span></div></div><p class="${Math.abs(gap)<0.02?'':'warn'}" style="font-size:13px">${Math.abs(gap)<0.02?'Bilan équilibré sur les écritures disponibles.':`Écart Actif / Passif : ${fmt(Math.abs(gap))}. Vérifiez les comptes, les à-nouveaux et les écritures manquantes.`}</p>`;
    const bilanRows=[...assets.flatMap(s=>[{account:'',label:s.title,amount:''},...s.rows]),{account:'',label:'TOTAL ACTIF',amount:totalAssets},...liabilities.flatMap(s=>[{account:'',label:s.title,amount:''},...s.rows]),{account:'',label:'TOTAL PASSIF',amount:totalLiabilities}];
    $('fs-bilan-table').innerHTML=`<div class="tw"><table style="min-width:650px"><thead><tr><th>Compte</th><th>Rubrique</th><th style="text-align:right">Montant (DH)</th></tr></thead><tbody>${bilanRows.map(r=>`<tr><td>${esc(r.account||'')}</td><td>${r.amount===''?`<b>${esc(r.label)}</b>`:esc(r.label)}</td><td style="text-align:right">${r.amount===''?'':`<b>${fmtMAD(r.amount)}</b>`}</td></tr>`).join('')}</tbody></table></div>`;
    if(from&&to&&from>to){$('fs-cpc-summary').innerHTML='<p class="empty">La date de début doit précéder la date de fin.</p>'; $('fs-cpc-table').innerHTML=''; cpcReport=null; return;}
    const cpcBalances=new Map();
    for(const e of selected.filter(e=>(!from||e.date>=from)&&(!to||e.date<=to))) for(const l of (e.lines||[])) { const code=String(l.account||''); if(!/^[67]/.test(code)) continue; if(!cpcBalances.has(code)) cpcBalances.set(code,{account:code,label:l.label||label(code)||'Compte',debit:0,credit:0}); const a=cpcBalances.get(code); a.debit=round(a.debit+Number(l.debit||0));a.credit=round(a.credit+Number(l.credit||0)); }
    const expenses=[...cpcBalances.values()].filter(a=>a.account.startsWith('6')).map(a=>({...a,amount:round(a.debit-a.credit)})).filter(a=>Math.abs(a.amount)>=0.005);
    const revenues=[...cpcBalances.values()].filter(a=>a.account.startsWith('7')).map(a=>({...a,amount:round(a.credit-a.debit)})).filter(a=>Math.abs(a.amount)>=0.005);
    const totalCharges=round(expenses.reduce((v,a)=>v+a.amount,0)), totalProducts=round(revenues.reduce((v,a)=>v+a.amount,0)), net=round(totalProducts-totalCharges);
    cpcReport={title:'COMPTE DE PRODUITS ET CHARGES (CPC) SIMPLIFIÉ',company:fsCompany(),from,to,status:fsStatus(),sections:[{title:'CHARGES — CLASSE 6',rows:expenses.map(a=>({account:a.account,label:a.label,amount:a.amount}))},{title:'PRODUITS — CLASSE 7',rows:revenues.map(a=>({account:a.account,label:a.label,amount:a.amount}))}],totals:[{label:'TOTAL DES CHARGES',amount:totalCharges},{label:'TOTAL DES PRODUITS',amount:totalProducts},{label:net>=0?'BÉNÉFICE':'PERTE',amount:Math.abs(net)}],result:net};
    $('fs-cpc-summary').innerHTML=`<div class="stats"><div class="stat"><b>${fmt(totalProducts)}</b><span>Total Produits</span></div><div class="stat"><b>${fmt(totalCharges)}</b><span>Total Charges</span></div><div class="stat"><b>${fmt(Math.abs(net))}</b><span>${net>=0?'Bénéfice':'Perte'}</span></div></div>`;
    const cpcRows=[{account:'',label:'CHARGES — CLASSE 6',amount:''},...expenses.map(a=>({account:a.account,label:a.label,amount:a.amount})),{account:'',label:'TOTAL CHARGES',amount:totalCharges},{account:'',label:'PRODUITS — CLASSE 7',amount:''},...revenues.map(a=>({account:a.account,label:a.label,amount:a.amount})),{account:'',label:'TOTAL PRODUITS',amount:totalProducts},{account:'',label:net>=0?'BÉNÉFICE':'PERTE',amount:Math.abs(net)}];
    $('fs-cpc-table').innerHTML=`<div class="tw"><table style="min-width:650px"><thead><tr><th>Compte</th><th>Rubrique</th><th style="text-align:right">Montant (DH)</th></tr></thead><tbody>${cpcRows.map(r=>`<tr><td>${esc(r.account||'')}</td><td>${r.amount===''?`<b>${esc(r.label)}</b>`:esc(r.label)}</td><td style="text-align:right">${r.amount===''?'':`<b>${fmtMAD(r.amount)}</b>`}</td></tr>`).join('')}</tbody></table></div>`;
  };
  ['fs-bilan-date','fs-cpc-from','fs-cpc-to','fs-company','fs-status'].forEach(id=>$(id).addEventListener('change',drawFinancialStatements));
  $('fs-bilan-csv').onclick=()=>{if(!bilanReport)return;const rows=[...bilanReport.sections.flatMap(s=>[{compte:'',intitule:s.title,montant:''},...s.rows.map(r=>({compte:r.account||'',intitule:r.label,montant:r.amount==null?'':Number(r.amount).toFixed(2)}))]),...bilanReport.totals.map(t=>({compte:'',intitule:t.label,montant:Number(t.amount).toFixed(2)})),{compte:'',intitule:'Écart Actif / Passif',montant:Number(bilanReport.gap||0).toFixed(2)}];download(`bilan_${$('fs-bilan-date').value}.csv`,toCSV(rows,[{key:'compte',label:'Compte'},{key:'intitule',label:'Rubrique'},{key:'montant',label:'Montant DH'}]));};
  $('fs-bilan-pdf').onclick=()=>{if(!bilanReport)return;download(`bilan_${$('fs-bilan-date').value}.pdf`,renderFinancialStatementPdf(bilanReport),'application/pdf');};
  $('fs-cpc-csv').onclick=()=>{if(!cpcReport)return;const rows=[...cpcReport.sections.flatMap(s=>[{compte:'',intitule:s.title,montant:''},...s.rows.map(r=>({compte:r.account||'',intitule:r.label,montant:Number(r.amount).toFixed(2)}))]),...cpcReport.totals.map(t=>({compte:'',intitule:t.label,montant:Number(t.amount).toFixed(2)}))];download(`cpc_${$('fs-cpc-from').value}_${$('fs-cpc-to').value}.csv`,toCSV(rows,[{key:'compte',label:'Compte'},{key:'intitule',label:'Rubrique'},{key:'montant',label:'Montant DH'}]));};
  $('fs-cpc-pdf').onclick=()=>{if(!cpcReport)return;download(`cpc_${$('fs-cpc-from').value}_${$('fs-cpc-to').value}.pdf`,renderFinancialStatementPdf(cpcReport),'application/pdf');};
  drawFinancialStatements();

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
  await renderBankReconciliation(root, existing, mapping);
}
