// Actions sur une facture existante : paiements, avoirs, modification d'une facture simple.
import { reserveDocumentNumber } from './numbering.js';
import * as db from './database.js';
import { esc, toast, modal, confirmDlg } from './ui.js';
import { formModal, num, today } from './forms.js';
import { solde, payStatus, STATUS_LABELS, fmtMAD, fmtDate, computeTotals, parties, pad, formatNumber } from './invoice-logic.js';
import { getLegal, getCity, showPdf } from './invoices.js';
import { restockLines } from './stock.js';

const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const MODES = ['Espèces', 'Virement', 'Chèque', 'Effet', 'Autre'];

// ---------------- Paiements ----------------
export async function openPayments(invId, onChange) {
  const m = modal('Paiements', '<div id="pbody"></div>'); m.el.style.maxWidth = '680px';
  async function draw() {
    const all = await db.getAll('invoices'), inv = all.find(i => i.id === invId); if (!inv) return m.close();
    const s = solde(inv, all), [lb, cl] = STATUS_LABELS[payStatus(inv, all)], ps = inv.paiements || [];
    m.el.querySelector('#pbody').innerHTML = `<p>Facture <b>${esc(inv.number)}</b> — ${esc(inv.client.nom)}</p>
      <div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(110px,1fr))"><div class="stat"><b>${fmtMAD(inv.montant)}</b><span>Montant</span></div><div class="stat"><b>${fmtMAD(s.avoirs)}</b><span>Avoirs</span></div><div class="stat"><b>${fmtMAD(s.paye)}</b><span>Payé</span></div><div class="stat"><b class="${s.reste > 0.005 ? 'warn' : 'ok'}">${fmtMAD(s.reste)}</b><span>Reste à payer</span></div></div>
      <p>Statut : <b class="${cl}">${lb}</b> · Échéance : <input type="date" id="pec" value="${esc(inv.echeance || '')}" style="width:auto;display:inline-block"> <button class="btn s" id="pecs">Enregistrer</button></p>
      <div class="tw">${ps.length ? `<table style="min-width:0"><thead><tr><th>Date</th><th>Mode</th><th>Note</th><th style="text-align:right">Montant</th><th></th></tr></thead><tbody>${ps.map(p => `<tr><td>${fmtDate(p.date)}</td><td>${esc(p.mode)}</td><td>${esc(p.note || '')}</td><td style="text-align:right">${fmtMAD(p.montant)}</td><td class="act"><button class="btn s d" data-delp="${p.id}">Supprimer</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Aucun paiement enregistré.</div>'}</div>
      ${s.reste > 0.005 ? `<h3 style="margin:14px 0 8px;font-size:15px">Ajouter un paiement</h3><div class="fg"><div><label for="pd">Date</label><input id="pd" type="date" value="${today()}"></div><div><label for="pm">Montant (MAD)</label><input id="pm" type="number" step="0.01" min="0" value="${s.reste}"></div>
      <div><label for="pmo">Mode</label><select id="pmo">${MODES.map(x => `<option>${x}</option>`).join('')}</select></div><div><label for="pn">Référence / note</label><input id="pn" placeholder="N° de chèque, virement…"></div></div>
      <div class="err" id="perr" role="alert"></div><div class="foot"><button class="btn" id="pfull">Solder (payer le reste)</button><button class="btn p" id="padd">Ajouter le paiement</button></div>` : ''}
      <div class="foot"><button class="btn" id="pclose">Fermer</button></div>`;
  }
  async function save(mutator, action, detail = '') { const inv = await db.get('invoices', invId); mutator(inv); const at = new Date().toISOString(); inv.auditTrail = [...(inv.auditTrail || []), { at, action, detail }]; await db.put('invoices', inv); await onChange?.(); await draw(); }
  m.el.addEventListener('click', async e => {
    const id = e.target.id, q = x => m.el.querySelector(x);
    if (id === 'pclose') return m.close();
    if (id === 'pecs') return save(i => { i.echeance = q('#pec').value; }, 'Échéance modifiée', q('#pec').value || 'Aucune échéance');
    if (e.target.dataset.delp) { if (await confirmDlg('Supprimer ce paiement ?')) await save(i => { i.paiements = (i.paiements || []).filter(p => p.id !== e.target.dataset.delp); }, 'Paiement supprimé', `Référence ${e.target.dataset.delp}`); return; }
    if (id === 'padd' || id === 'pfull') {
      const all = await db.getAll('invoices'), inv = all.find(i => i.id === invId), reste = solde(inv, all).reste;
      const montant = id === 'pfull' ? reste : num(q('#pm').value), err = t => { q('#perr').textContent = t; };
      if (!(montant > 0)) return err('Indiquez un montant supérieur à 0.');
      if (montant > reste + 0.005) return err(`Le montant dépasse le reste à payer (${fmtMAD(reste)} MAD).`);
      await save(i => { (i.paiements ||= []).push({ id: crypto.randomUUID().slice(0, 8), date: q('#pd').value || today(), montant: r2(montant), mode: q('#pmo').value, note: q('#pn').value.trim() }); }, 'Paiement ajouté', `${r2(montant)} MAD — ${q('#pmo').value}`);
      toast('Paiement enregistré.');
    }
  });
  await draw();
}

// ---------------- Avoirs ----------------
export async function createAvoir(inv, { lines, exonere, motif, date }) {
  const t = computeTotals(lines, { exonere }), [y, m] = date.split('-').map(Number);
  const used = new Set((await db.getAll('invoices')).filter(i => i.entrepreneurId === inv.entrepreneurId).map(i => i.number));
  const number = await reserveDocumentNumber({ entrepreneurId: inv.entrepreneurId, date, series: 'AV', usedNumbers: [...used] });
  const issuedAt = new Date().toISOString();
  const av = await db.put('invoices', { kind: 'avoir', number, date, year: y, month: m, entrepreneurId: inv.entrepreneurId, clientId: inv.clientId, entrepreneur: inv.entrepreneur, client: inv.client, issuedAt, auditTrail: [{ at: issuedAt, action: 'Création et émission', detail: `Avoir ${number} créé pour ${inv.number}` }],
    lines: t.lines, exonere: !!exonere, totalHT: t.totalHT, tva: t.tva, totalTVA: t.totalTVA, totalTTC: t.totalTTC, montant: -t.totalTTC, avoirDe: inv.id, avoirDeNumero: inv.number, avoirDeDate: inv.date,
    conditions: motif, legal: exonere ? (inv.legal || await getLegal()) : '', city: await getCity(), logoId: inv.logoId || 'ae', model: inv.model });
  await db.put('invoices', { ...inv, auditTrail: [...(inv.auditTrail || []), { at: issuedAt, action: 'Avoir émis', detail: `Avoir ${number} lié à cette facture — ${motif}` }] });
  return av;
}

export async function openAvoir(invId, onDone) {
  const all = await db.getAll('invoices'), inv = all.find(i => i.id === invId); if (!inv || inv.kind === 'avoir') return;
  const prev = all.filter(a => a.kind === 'avoir' && a.avoirDe === inv.id), creditable = r2(Number(inv.montant) - prev.reduce((s, a) => s + Math.abs(a.montant), 0));
  if (creditable <= 0.005) return toast('Cette facture est déjà entièrement créditée.', true);
  const structured = !!inv.lines, done = {}; prev.forEach(a => a.lines.forEach(l => { done[l.srcIndex] = (done[l.srcIndex] || 0) + Number(l.quantite); }));
  const rem = i => r2(Number(inv.lines[i].quantite) - (done[i] || 0));
  const body = `<p>Avoir sur la facture <b>${esc(inv.number)}</b> (${fmtMAD(inv.montant)} MAD) — encore créditable : <b>${fmtMAD(creditable)} MAD</b></p><form id="af"><div class="fg"><div><label for="adt">Date de l'avoir</label><input id="adt" type="date" value="${today()}" required></div><div><label for="amo">Motif *</label><input id="amo" placeholder="Ex. retour de marchandise, erreur de prix" required></div></div>
    ${structured ? `<div class="tw" style="margin-top:10px"><table style="min-width:480px"><thead><tr><th>Article</th><th style="text-align:right">Facturé</th><th style="text-align:right">Déjà crédité</th><th style="width:120px">À créditer</th></tr></thead><tbody>${inv.lines.map((l, i) => `<tr><td>${esc(l.designation)}</td><td style="text-align:right">${l.quantite}</td><td style="text-align:right">${done[i] || 0}</td><td><input type="number" class="aq" data-i="${i}" min="0" max="${rem(i)}" step="0.01" value="${rem(i)}" ${rem(i) <= 0 ? 'disabled' : ''}></td></tr>`).join('')}</tbody></table></div>
      ${inv.stockOut ? '<label class="chk" style="margin-top:8px"><input type="checkbox" id="ars" checked> Remettre en stock les articles crédités</label>' : ''}`
      : `<div class="fg" style="margin-top:10px"><div><label for="aam">Montant à créditer (MAD)</label><input id="aam" type="number" step="0.01" min="0" max="${creditable}" value="${creditable}"></div></div>`}
    <div class="err" id="aerr" role="alert"></div><div class="foot"><button type="button" class="btn" id="ax">Annuler</button><button class="btn p">Créer l'avoir</button></div></form>`;
  const m = modal("Créer un avoir", body); m.el.style.maxWidth = '700px'; m.el.querySelector('#ax').onclick = m.close;
  m.el.querySelector('#af').onsubmit = async e => {
    e.preventDefault(); const err = t => { m.el.querySelector('#aerr').textContent = t; };
    const motif = m.el.querySelector('#amo').value.trim(), date = m.el.querySelector('#adt').value; if (!motif) return err('Le motif est obligatoire.');
    let lines, exonere;
    if (structured) {
      lines = []; for (const inp of m.el.querySelectorAll('.aq')) { const i = +inp.dataset.i, q = Math.min(num(inp.value) || 0, rem(i)); if (q > 0) lines.push({ ...inv.lines[i], quantite: q, srcIndex: i }); }
      if (!lines.length) return err('Indiquez au moins une quantité à créditer.'); exonere = inv.exonere;
    } else { const a = num(m.el.querySelector('#aam').value); if (!(a > 0) || a > creditable + 0.005) return err(`Montant invalide (maximum ${fmtMAD(creditable)} MAD).`); lines = [{ designation: `Avoir sur : ${inv.description || 'prestation de service'}`, quantite: 1, prixHT: r2(a), tva: 0, srcIndex: 0 }]; exonere = true; }
    const av = await createAvoir(inv, { lines, exonere, motif, date });
    if (structured && m.el.querySelector('#ars')?.checked) await restockLines(av.lines, `Avoir ${av.number}`, 'avoir');
    m.close(); toast(`Avoir ${av.number} créé.`); showPdf([av], `${av.number}.pdf`); await onDone?.();
  };
}

// ---------------- Modification d'une facture simple (groupe) ----------------
export async function editSimple(invId, onDone) {
  toast('Modification directe désactivée pour une facture émise. Créez un avoir puis une nouvelle facture.', true);
  return;
  const all = await db.getAll('invoices'), inv = all.find(i => i.id === invId), clients = (await db.getAll('clients')).sort((a, b) => a.nom.localeCompare(b.nom));
  const v = await formModal(`Modifier la facture ${inv.number}`, [
    { k: 'date', label: 'Date de facture', type: 'date', req: true }, { k: 'clientId', label: 'Client', options: clients.map(c => ({ v: c.id, l: c.nom })) },
    { k: 'description', label: 'Description', req: true, full: true }, { k: 'jours', label: 'Nombre de jours', type: 'number', step: '0.5', min: 0, req: true, check: x => x > 0 ? '' : 'Doit être supérieur à 0.' },
    { k: 'montant', label: 'Montant (MAD)', type: 'number', step: '0.01', min: 0, req: true, check: x => x > 0 ? '' : 'Doit être supérieur à 0.' }, { k: 'echeance', label: 'Échéance', type: 'date' }],
    { date: inv.date, clientId: inv.clientId, description: inv.description, jours: inv.jours, montant: inv.montant, echeance: inv.echeance || '' }, 'Enregistrer les modifications');
  if (!v) return; const c = clients.find(x => x.id === v.clientId);
  await db.put('invoices', { ...inv, date: v.date, clientId: c.id, client: parties({}, c).client, description: v.description, jours: v.jours, montant: v.montant, prixUnitaire: r2(v.montant / v.jours), echeance: v.echeance,
    modifie: [...(inv.modifie || []), { at: new Date().toISOString(), ancienTTC: inv.montant, ancienneDate: inv.date }] });
  toast('Facture modifiée (numéro inchangé).'); await onDone?.();
}
