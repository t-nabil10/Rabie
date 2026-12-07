// Première brique du module Comptabilité : journal des ventes et synthèse de TVA.
// Les documents de test, devis, BL et factures d'acompte sont exclus pour éviter les doubles comptes.
import * as db from './database.js';
import { esc, toast } from './ui.js';
import { solde, payStatus, STATUS_LABELS, fmtMAD, fmtDate, todayISO } from './invoice-logic.js';
import { toCSV, download } from './csv.js';
import { renderLedger } from './ledger.js';
import { renderPurchases, renderClientSettlements } from './purchases.js';

const round = n => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const monthOf = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? d.slice(0, 7) : '';
const validSalesDoc = i => i && !['bl', 'devis', 'acompte'].includes(i.kind) && i.documentMode !== 'test' && !!monthOf(i.date);
const amountOf = (i, key) => {
  const structured = i.kind === 'commerciale' || i.kind === 'avoir';
  if (structured) return Number(i[key] ?? 0);
  return key === 'totalHT' || key === 'totalTTC' ? Number(i.montant ?? 0) : 0;
};
const COLS = [
  { key: 'date', label: 'Date' }, { key: 'number', label: 'N° pièce' },
  { key: 'type', label: 'Type' }, { key: 'company', label: 'Entreprise' },
  { key: 'client', label: 'Client' }, { key: 'ice', label: 'ICE client' },
  { key: 'ht', label: 'Total HT' }, { key: 'tva', label: 'TVA' },
  { key: 'ttc', label: 'Total TTC' }, { key: 'paid', label: 'Encaissé' },
  { key: 'remaining', label: 'Reste' }, { key: 'status', label: 'Statut' }
];

export async function renderComptabilite(root) {
  const [all, companies] = await Promise.all([db.getAll('invoices'), db.getAll('entrepreneurs')]);
  const today = todayISO(), current = today.slice(0, 7), startYear = `${today.slice(0, 4)}-01`;
  const docs = all.filter(validSalesDoc).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.number || '').localeCompare(String(b.number || '')));
  root.innerHTML = `
    <div class="card">
      <div class="bar" style="justify-content:space-between;align-items:center"><div><h3 style="margin:0">Comptabilité — Journal des ventes</h3><p style="margin:5px 0 0;color:var(--muted);font-size:13px">Suivi des factures réelles, des avoirs et de la TVA collectée</p></div><span style="font-size:12px;color:var(--muted)">Module comptable</span></div>
      <div class="filters" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-top:14px">
        <div><label for="cf">Du mois</label><input id="cf" type="month" value="${startYear}"></div>
        <div><label for="ct">Au mois</label><input id="ct" type="month" value="${current}"></div>
        <div><label for="ce">Entreprise</label><select id="ce"><option value="">Toutes les entreprises</option>${companies.map(e => `<option value="${esc(e.id)}">${esc(e.nom)}${e.prenom ? ' ' + esc(e.prenom) : ''}</option>`).join('')}</select></div>
      </div>
      <div class="bar"><button class="btn p" id="cex">Exporter le journal (CSV)</button><button class="btn" id="ctx">Exporter le récapitulatif TVA (CSV)</button></div>
    </div>
    <div id="cstats"></div><div id="cvat"></div><div id="cjournal"></div>
    <div class="card" style="border-left:4px solid var(--accent)"><b>Important — première étape</b><p style="margin:6px 0 0;color:var(--muted);font-size:13px">Ce journal présente le suivi des ventes et de la TVA ; les écritures en partie double, le Grand Livre, la Balance générale, le Bilan simplifié et le CPC sont regroupés dans le journal comptable ci-dessous. Il ne constitue pas à lui seul une déclaration fiscale. Le plan comptable, les journaux d’achats, les comptes de trésorerie, le Grand Livre et la Balance générale sont disponibles dans le journal des écritures ci-dessous. Faites valider les traitements fiscaux par votre comptable.</p></div>`;
  const $ = id => root.querySelector('#' + id);
  let rows = [], vat = {};
  function calculate() {
    const from = $('cf').value || '0000-01', to = $('ct').value || '9999-12', company = $('ce').value;
    if (from > to) { toast('Le mois de début doit précéder le mois de fin.', true); return; }
    rows = docs.filter(i => monthOf(i.date) >= from && monthOf(i.date) <= to && (!company || i.entrepreneurId === company)).map(i => {
      const sign = i.kind === 'avoir' ? -1 : 1;
      const structured = i.kind === 'commerciale' || i.kind === 'avoir';
      const ht = round(sign * amountOf(i, 'totalHT'));
      const tva = round(sign * amountOf(i, 'totalTVA'));
      const ttc = round(sign * (structured ? amountOf(i, 'totalTTC') : amountOf(i, 'totalTTC')));
      const balance = i.kind === 'avoir' ? { paye: 0, reste: 0 } : solde(i, all);
      const status = i.kind === 'avoir' ? 'Avoir' : (STATUS_LABELS[payStatus(i, all)]?.[0] || '—');
      return { inv: i, date: i.date, number: i.number || '—', type: i.kind === 'avoir' ? 'Avoir' : (i.kind === 'commerciale' ? 'Facture commerciale' : 'Facture'), company: `${i.entrepreneur?.nom || ''} ${i.entrepreneur?.prenom || ''}`.trim(), client: i.client?.nom || '—', ice: i.client?.ice || '', ht, tva, ttc, paid: round(balance.paye), remaining: round(balance.reste), status };
    });
    vat = {};
    for (const r of rows) {
      const i = r.inv, sign = i.kind === 'avoir' ? -1 : 1;
      if ((i.kind === 'commerciale' || i.kind === 'avoir') && Array.isArray(i.tva) && i.tva.length && !i.exonere) {
        for (const line of i.tva) {
          const key = `${Number(line.rate) || 0}`;
          const v = vat[key] ||= { base: 0, amount: 0 };
          v.base = round(v.base + sign * Number(line.base || 0));
          v.amount = round(v.amount + sign * Number(line.amount || 0));
        }
      } else {
        const key = i.exonere ? 'Exonéré' : 'Sans TVA détaillée';
        const v = vat[key] ||= { base: 0, amount: 0 };
        v.base = round(v.base + r.ht);
      }
    }
    const totals = rows.reduce((a, r) => ({ n: a.n + 1, ht: round(a.ht + r.ht), tva: round(a.tva + r.tva), ttc: round(a.ttc + r.ttc), paid: round(a.paid + r.paid), remaining: round(a.remaining + r.remaining) }), { n: 0, ht: 0, tva: 0, ttc: 0, paid: 0, remaining: 0 });
    $('cstats').innerHTML = `<div class="stats">${stat(totals.n, 'Pièces réelles')}${stat(fmtMAD(totals.ht) + ' DH', 'Ventes nettes HT')}${stat(fmtMAD(totals.tva) + ' DH', 'TVA nette')}${stat(fmtMAD(totals.ttc) + ' DH', 'Total net TTC')}${stat(fmtMAD(totals.paid) + ' DH', 'Encaissé')}${stat(fmtMAD(totals.remaining) + ' DH', 'Reste à encaisser')}</div>`;
    $('cvat').innerHTML = `<div class="card"><h3>TVA collectée par taux</h3>${Object.keys(vat).length ? `<div class="tw"><table style="min-width:420px"><thead><tr><th>Taux / régime</th><th style="text-align:right">Base HT</th><th style="text-align:right">TVA</th></tr></thead><tbody>${Object.entries(vat).sort(([a], [b]) => (a === 'Exonéré' ? -1 : b === 'Exonéré' ? 1 : Number(b) - Number(a))).map(([k, v]) => `<tr><td>${/^\d+(\.\d+)?$/.test(k) ? k + ' %' : esc(k)}</td><td style="text-align:right">${fmtMAD(v.base)}</td><td style="text-align:right"><b>${fmtMAD(v.amount)}</b></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Aucune pièce sur cette période.</div>'}</div>`;
    $('cjournal').innerHTML = `<div class="card"><h3>Journal des ventes (${rows.length})</h3>${rows.length ? `<div class="tw"><table style="min-width:980px"><thead><tr><th>Date</th><th>N° pièce</th><th>Type</th><th>Entreprise</th><th>Client</th><th style="text-align:right">HT</th><th style="text-align:right">TVA</th><th style="text-align:right">TTC</th><th>Statut</th></tr></thead><tbody>${rows.map(r => `<tr><td>${fmtDate(r.date)}</td><td><b>${esc(r.number)}</b></td><td>${esc(r.type)}</td><td>${esc(r.company)}</td><td>${esc(r.client)}</td><td style="text-align:right">${fmtMAD(r.ht)}</td><td style="text-align:right">${fmtMAD(r.tva)}</td><td style="text-align:right"><b>${fmtMAD(r.ttc)}</b></td><td>${esc(r.status)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Aucune facture réelle sur cette période. Les documents de test sont exclus.</div>'}</div>`;
  }
  const stat = (n, label) => `<div class="stat"><b>${n}</b><span>${label}</span></div>`;
  $('cf').addEventListener('change', calculate); $('ct').addEventListener('change', calculate); $('ce').addEventListener('change', calculate);
  $('cex').onclick = () => { if (!rows.length) return toast('Aucune pièce à exporter.', true); download(`journal-ventes_${$('cf').value}_${$('ct').value}.csv`, toCSV(rows.map(r => ({ date: r.date, number: r.number, type: r.type, company: r.company, client: r.client, ice: r.ice, ht: r.ht.toFixed(2), tva: r.tva.toFixed(2), ttc: r.ttc.toFixed(2), paid: r.paid.toFixed(2), remaining: r.remaining.toFixed(2), status: r.status })), COLS)); };
  $('ctx').onclick = () => { const data = Object.entries(vat).map(([rate, v]) => ({ rate, base: v.base.toFixed(2), tva: v.amount.toFixed(2) })); if (!data.length) return toast('Aucune donnée TVA à exporter.', true); download(`tva-collectee_${$('cf').value}_${$('ct').value}.csv`, toCSV(data, [{ key: 'rate', label: 'Taux / régime' }, { key: 'base', label: 'Base HT' }, { key: 'tva', label: 'TVA collectée' }])); };
  calculate();
  await renderLedger(root, all, companies);
  await renderClientSettlements(root, all);
  await renderPurchases(root);
}
