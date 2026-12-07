// Rapports : chiffre d'affaires par mois, TVA collectée par taux, par client, impayés, exports CSV pour le comptable.
import * as db from './database.js';
import { esc, toast } from './ui.js';
import { aggregate, MONTHS, fmtMAD, fmtDate, todayISO, STATUS_LABELS } from './invoice-logic.js';
import { sortDocs, groupByEntreprise, entrepriseFile, pdfBytes, saveZip } from './pdf-assemble.js';
import { openRelances } from './relances.js';
import { toCSV, download } from './csv.js';

const KIND = i => i.kind === 'avoir' ? 'Avoir' : i.kind === 'commerciale' ? 'Facture commerciale' : i.kind === 'acompte' ? 'Facture d’acompte (hors CA)' : 'Facture';
const prevMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const cols = a => a.map(([key, label]) => ({ key, label }));

const journalCSV = A => toCSV(A.rows.slice().sort((a, b) => a.inv.date.localeCompare(b.inv.date) || a.inv.number.localeCompare(b.inv.number)).map(r => ({ n: r.inv.number, t: KIND(r.inv), d: r.inv.date, c: r.inv.client.nom, ci: r.inv.client.ice, ht: r.ht.toFixed(2), tva: r.tva.toFixed(2), ttc: r.ttc.toFixed(2), p: r.paye.toFixed(2), r: r.reste.toFixed(2), s: STATUS_LABELS[r.statut][0], e: r.inv.echeance || '' })),
  cols([['n', 'Numéro'], ['t', 'Type'], ['d', 'Date'], ['c', 'Client'], ['ci', 'ICE client'], ['ht', 'Total HT'], ['tva', 'TVA'], ['ttc', 'Total TTC'], ['p', 'Payé'], ['r', 'Reste'], ['s', 'Statut'], ['e', 'Échéance']]));
const tvaCSV = A => toCSV(Object.entries(A.tvaRates).map(([r, v]) => ({ r: r === 'exo' ? 'Exonéré' : r + ' %', b: v.base.toFixed(2), a: v.amount.toFixed(2) })), cols([['r', 'Taux'], ['b', 'Base HT'], ['a', 'TVA collectée']]));
const impayesCSV = (A, t) => toCSV(A.rows.filter(r => r.inv.kind !== 'avoir' && r.reste > 0.005).map(r => ({ n: r.inv.number, e: `${r.inv.entrepreneur.nom} ${r.inv.entrepreneur.prenom || ''}`.trim(), c: r.inv.client.nom, d: r.inv.date, ech: r.inv.echeance || '', j: r.inv.echeance && r.inv.echeance < t ? Math.floor((new Date(t) - new Date(r.inv.echeance)) / 864e5) : 0, r: r.reste.toFixed(2), s: STATUS_LABELS[r.statut][0] })),
  cols([['n', 'Numéro'], ['e', 'Entreprise'], ['c', 'Client'], ['d', 'Date'], ['ech', 'Échéance'], ['j', 'Jours de retard'], ['r', 'Reste à payer'], ['s', 'Statut']]));

export async function renderReports(root) {
  const all = await db.getAll('invoices'), t = todayISO();
  root.innerHTML = `<div class="filters" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))"><div><label for="rf" style="font-size:13px;color:var(--muted)">Du mois</label><input id="rf" type="month" value="${t.slice(0, 4)}-01"></div><div><label for="rt" style="font-size:13px;color:var(--muted)">Au mois</label><input id="rt" type="month" value="${t.slice(0, 7)}"></div></div>
    <div class="bar"><button class="btn" id="rj">Exporter le journal des factures (CSV)</button><button class="btn" id="rv">Exporter la TVA (CSV)</button><button class="btn" id="rrel">Relancer les impayés</button></div>
    <div class="card"><h3>Export comptable mensuel</h3><p style="color:var(--muted);font-size:13px;margin-top:0">Un seul ZIP à remettre au comptable : journal des factures, TVA, impayés (CSV) et, au choix, les PDF assemblés par entreprise.</p>
      <div class="fg"><div><label for="xm">Mois</label><input id="xm" type="month" value="${prevMonth()}"></div><div class="full"><label class="chk"><input type="checkbox" id="xp" checked> Inclure les PDF des factures (un PDF assemblé par entreprise)</label></div></div>
      <div class="foot"><button class="btn p" id="xz">Télécharger l'export comptable (ZIP)</button></div></div><div id="out"></div>`;
  const $ = id => root.querySelector('#' + id); let A;
  function draw() {
    A = aggregate(all, $('rf').value, $('rt').value); const T = A.tot, mk = Object.keys(A.months).sort(), max = Math.max(1, ...mk.map(k => Math.abs(A.months[k].ttc)));
    const st = (n, l) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`, open = A.rows.filter(r => r.inv.kind !== 'avoir' && r.reste > 0.005).sort((a, b) => (a.inv.echeance || '9999').localeCompare(b.inv.echeance || '9999'));
    $('out').innerHTML = `<div class="stats">${st(T.n, 'Documents')}${st(fmtMAD(T.ht) + ' MAD', "Chiffre d'affaires HT (net d'avoirs)")}${st(fmtMAD(T.tva) + ' MAD', 'TVA collectée')}${st(fmtMAD(T.ttc) + ' MAD', 'Total TTC')}${st(fmtMAD(T.paye) + ' MAD', 'Encaissé')}${st(fmtMAD(T.reste) + ' MAD', 'Reste à encaisser')}</div>
    <div class="card"><h3>Chiffre d'affaires par mois</h3>${mk.length ? `<div class="tw"><table style="min-width:520px"><thead><tr><th>Mois</th><th style="text-align:right">Documents</th><th style="text-align:right">HT</th><th style="text-align:right">TVA</th><th style="text-align:right">TTC</th><th style="width:30%"></th></tr></thead><tbody>${mk.map(k => { const m = A.months[k]; return `<tr><td>${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}</td><td style="text-align:right">${m.n}</td><td style="text-align:right">${fmtMAD(m.ht)}</td><td style="text-align:right">${fmtMAD(m.tva)}</td><td style="text-align:right"><b>${fmtMAD(m.ttc)}</b></td><td><div class="barrow"><i style="width:${Math.max(0, m.ttc) / max * 100}%"></i></div></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">Aucune facture sur cette période.</div>'}</div>
    <div class="card"><h3>TVA collectée par taux</h3>${Object.keys(A.tvaRates).length ? `<div class="tw"><table style="min-width:420px"><thead><tr><th>Taux</th><th style="text-align:right">Base HT</th><th style="text-align:right">TVA</th></tr></thead><tbody>${Object.entries(A.tvaRates).sort(([a], [b]) => (b === 'exo' ? -1 : a === 'exo' ? 1 : b - a)).map(([r, v]) => `<tr><td>${r === 'exo' ? 'Exonéré (auto-entrepreneur)' : r + ' %'}</td><td style="text-align:right">${fmtMAD(v.base)}</td><td style="text-align:right">${fmtMAD(v.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">—</div>'}</div>
    <div class="card"><h3>Par client</h3>${Object.keys(A.clients).length ? `<div class="tw"><table style="min-width:520px"><thead><tr><th>Client</th><th style="text-align:right">Documents</th><th style="text-align:right">TTC</th><th style="text-align:right">Payé</th><th style="text-align:right">Reste</th></tr></thead><tbody>${Object.entries(A.clients).sort(([, a], [, b]) => b.ttc - a.ttc).map(([n, c]) => `<tr><td>${esc(n)}</td><td style="text-align:right">${c.n}</td><td style="text-align:right">${fmtMAD(c.ttc)}</td><td style="text-align:right">${fmtMAD(c.paye)}</td><td style="text-align:right" class="${c.reste > 0.005 ? 'warn' : ''}">${fmtMAD(c.reste)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">—</div>'}</div>
    <div class="card"><h3>Impayés</h3>${open.length ? `<div class="tw"><table style="min-width:620px"><thead><tr><th>N°</th><th>Client</th><th>Échéance</th><th>Retard</th><th style="text-align:right">Reste</th><th>Statut</th></tr></thead><tbody>${open.map(r => { const late = r.inv.echeance && r.inv.echeance < t ? Math.floor((new Date(t) - new Date(r.inv.echeance)) / 86400000) : 0; return `<tr><td>${esc(r.inv.number)}</td><td>${esc(r.inv.client.nom)}</td><td>${r.inv.echeance ? fmtDate(r.inv.echeance) : '—'}</td><td class="${late ? 'warn' : ''}">${late ? late + ' j' : '—'}</td><td style="text-align:right">${fmtMAD(r.reste)}</td><td class="${STATUS_LABELS[r.statut][1]}">${STATUS_LABELS[r.statut][0]}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">Aucun impayé sur cette période.</div>'}</div>`;
  }
  root.querySelector('.filters').addEventListener('input', draw); draw();
  $('rrel').onclick = () => openRelances({ onChange: () => renderReports(root) });
  $('xz').onclick = async e => {
    const m = $('xm').value; if (!m) return toast('Choisissez un mois.', true);
    const X = aggregate(all, m, m); if (!X.rows.length) return toast('Aucun document sur ce mois.', true);
    const btn = e.target, label = btn.textContent; btn.disabled = true; btn.textContent = 'Préparation…'; await new Promise(r => setTimeout(r, 30));
    try {
      const enc = new TextEncoder(), files = [{ name: `journal-factures_${m}.csv`, data: enc.encode(journalCSV(X)) }, { name: `tva_${m}.csv`, data: enc.encode(tvaCSV(X)) }, { name: `impayes_${m}.csv`, data: enc.encode(impayesCSV(X, t)) }];
      const pdf = $('xp').checked; if (pdf) for (const [, g] of groupByEntreprise(X.rows.map(r => r.inv))) files.push({ name: `PDF/${entrepriseFile(g)}`, data: pdfBytes(sortDocs(g.invs)) });
      files.push({ name: 'LISEZMOI.txt', data: enc.encode(`Export comptable ${MONTHS[+m.slice(5) - 1]} ${m.slice(0, 4)}\r\nGénéré le ${fmtDate(t)}\r\n\r\nDocuments : ${X.tot.n}\r\nTotal HT : ${fmtMAD(X.tot.ht)} MAD\r\nTVA collectée : ${fmtMAD(X.tot.tva)} MAD\r\nTotal TTC : ${fmtMAD(X.tot.ttc)} MAD\r\nEncaissé : ${fmtMAD(X.tot.paye)} MAD\r\nReste à encaisser : ${fmtMAD(X.tot.reste)} MAD\r\n\r\nContenu : journal-factures (CSV), tva (CSV), impayes (CSV)${pdf ? ', dossier PDF (un PDF assemblé par entreprise)' : ''}.\r\nLes avoirs sont en négatif. Bons de livraison exclus.\r\n`) });
      saveZip(`Export-comptable_${m}.zip`, files);
      await db.put('settings', { key: 'exportCompta', value: { month: m, at: new Date().toISOString() } });
      toast(`Export comptable ${m} téléchargé (${X.tot.n} documents).`);
    } catch (err) { toast('Export impossible : ' + err.message, true); }
    btn.textContent = label; btn.disabled = false;
  };
  $('rj').onclick = () => { if (!A.rows.length) return toast('Rien à exporter sur cette période.', true); download(`journal-factures-${$('rf').value}_${$('rt').value}.csv`, journalCSV(A)); };
  $('rv').onclick = () => { if (!Object.keys(A.tvaRates).length) return toast('Rien à exporter sur cette période.', true); download(`tva-${$('rf').value}_${$('rt').value}.csv`, tvaCSV(A)); };
}
