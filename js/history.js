import * as db from './database.js';
import { esc, toast, confirmDlg, modal } from './ui.js';
import { MONTHS, fmtMAD, fmtDate, pad, payStatus, STATUS_LABELS, solde } from './invoice-logic.js';
import { deleteInvoices, showPdf, downloadPdf } from './invoices.js';
import { restockInvoice, askRestock } from './stock.js';
import { openPayments, openAvoir, editSimple } from './invoice-actions.js';
import { setPrefill } from './commercial.js';
import { renderInvoices } from './pdf-generator.js';
import { makeZip } from './zip.js';
import { toCSV, download } from './csv.js';

const nm = i => `${i.entrepreneur.nom} ${i.entrepreneur.prenom || ''}`.trim();
const low = s => String(s ?? '').toLowerCase();
const safe = s => String(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_');
const sortDocs = a => a.slice().sort((x, y) => nm(x).localeCompare(nm(y)) || x.date.localeCompare(y.date) || x.number.localeCompare(y.number));
const pdfBytes = invs => renderInvoices(invs);
const saveZip = (name, files) => { const used = new Set(); files = files.map(f => { let n = f.name, k = 1; while (used.has(n)) n = f.name.replace(/(\.[^.]+)?$/, `-${++k}$1`); used.add(n); return { ...f, name: n }; }); download(name, makeZip(files), 'application/zip'); };

function confirmTyped(message, word) {
  return new Promise(res => {
    const m = modal('Confirmation', `<p>${esc(message)}</p><p>Pour confirmer, tapez <b>${word}</b> :</p><input id="ct" autocomplete="off"><div class="foot"><button class="btn" data-x="0">Annuler</button><button class="btn d" id="cok" disabled data-x="1">Supprimer définitivement</button></div>`);
    m.el.querySelector('#ct').oninput = e => { m.el.querySelector('#cok').disabled = e.target.value.trim().toUpperCase() !== word; };
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-x]'); if (b && !b.disabled) { m.close(); res(b.dataset.x === '1'); } });
  });
}
const askRestockBulk = n => new Promise(res => {
  const m = modal('Stock', `<p>${n} facture(s) avaient sorti des articles du stock. Les remettre en stock ?</p><div class="foot"><button class="btn" data-x="0">Ne pas remettre</button><button class="btn p" data-x="1">Remettre en stock</button></div>`);
  m.el.addEventListener('click', e => { const b = e.target.closest('[data-x]'); if (b) { m.close(); res(b.dataset.x === '1'); } });
});

export async function renderHistory(root) {
  let all = [], f = {}; const sel = new Set();
  const load = async () => { all = (await db.getAll('invoices')).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); for (const id of [...sel]) if (!all.some(i => i.id === id)) sel.delete(id); };
  await load();
  root.innerHTML = `<div class="filters">
    <select id="fe" aria-label="Entreprise"></select><input id="fei" placeholder="ICE entreprise">
    <input id="fc" placeholder="Client"><input id="fci" placeholder="ICE client">
    <input id="fm" type="month" aria-label="Mois"><input id="fn" placeholder="N° de facture">
    <select id="fs" aria-label="Statut"><option value="">Tous les statuts</option>${Object.entries(STATUS_LABELS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="bar"><button class="btn" id="csv">Exporter CSV</button><button class="btn" id="asm">Assembler en un PDF</button><button class="btn p" id="pem">PDF par émetteur…</button><button class="btn" id="cnt">Compteurs</button><span id="count" style="color:var(--muted)"></span></div>
    <div class="bar" id="selbar"><button class="btn" id="bsel">Tout sélectionner</button><button class="btn" id="bclr">Tout désélectionner</button><button class="btn d" id="bdel" disabled>Supprimer la sélection (0)</button><span id="selinfo" style="color:var(--muted)"></span></div>
    <div class="tw" id="list"></div>`;
  const $ = id => root.querySelector('#' + id);
  const st = i => payStatus(i, all);
  const filtered = () => all.filter(i => (!f.e || i.entrepreneurId === f.e) && (!f.ei || i.entrepreneur.ice.includes(f.ei)) && (!f.c || low(i.client.nom).includes(low(f.c)))
    && (!f.ci || (i.client.ice || '').includes(f.ci)) && (!f.m || `${i.year}-${pad(i.month)}` === f.m) && (!f.n || low(i.number).includes(low(f.n))) && (!f.s || st(i) === f.s));
  const selected = () => [...sel].map(id => all.find(i => i.id === id)).filter(Boolean);
  const scope = () => selected().length ? selected() : filtered();     // la sélection a priorité sur les filtres
  const fillEnt = () => { const seen = new Map(all.map(i => [i.entrepreneurId, nm(i)])); $('fe').innerHTML = '<option value="">Toutes les entreprises</option>' + [...seen].map(([id, n]) => `<option value="${id}"${f.e === id ? ' selected' : ''}>${esc(n)}</option>`).join(''); };

  function updateSel() {
    const rows = filtered(), n = rows.filter(i => sel.has(i.id)).length, all_ = $('selall');
    if (all_) { all_.checked = rows.length > 0 && n === rows.length; all_.indeterminate = n > 0 && n < rows.length; }
    $('bdel').textContent = `Supprimer la sélection (${sel.size})`; $('bdel').disabled = !sel.size; $('bsel').textContent = `Tout sélectionner (${rows.length})`;
    $('selinfo').textContent = sel.size ? `${sel.size} document(s) sélectionné(s) — les boutons PDF s'appliquent à la sélection` : '';
    $('asm').textContent = sel.size ? `Assembler la sélection en un PDF (${sel.size})` : 'Assembler en un PDF';
  }
  const draw = () => {
    const rows = filtered(), reste = rows.filter(i => i.kind !== 'avoir').reduce((s, i) => s + solde(i, all).reste, 0);
    $('count').textContent = `${rows.length} document(s) · Reste à encaisser sur la sélection : ${fmtMAD(reste)} MAD`;
    $('list').innerHTML = rows.length ? `<table class="nw" style="min-width:1450px"><thead><tr><th><input type="checkbox" id="selall" aria-label="Tout sélectionner"></th><th>N°</th><th>Entreprise</th><th>ICE entreprise</th><th>Client</th><th>ICE client</th><th>Mois</th><th>Année</th><th style="text-align:right">Montant</th><th style="text-align:right">Reste</th><th>Statut</th><th>Créée le</th><th></th></tr></thead><tbody>` +
      rows.map(i => { const s = st(i), [lb, cl] = STATUS_LABELS[s];
        return `<tr><td><input type="checkbox" data-sel="${i.id}" ${sel.has(i.id) ? 'checked' : ''} aria-label="Sélectionner ${esc(i.number)}"></td><td>${esc(i.number)}</td><td>${esc(nm(i))}</td><td>${esc(i.entrepreneur.ice)}</td><td>${esc(i.client.nom)}</td><td>${esc(i.client.ice)}</td><td>${MONTHS[i.month - 1]}</td><td>${i.year}</td><td style="text-align:right" class="${i.kind === 'avoir' ? 'warn' : ''}">${fmtMAD(i.montant)}</td><td style="text-align:right">${i.kind === 'avoir' ? '—' : fmtMAD(solde(i, all).reste)}</td><td class="${cl}">${lb}</td><td>${fmtDate(i.createdAt.slice(0, 10))}</td>
        <td class="act"><button class="btn s" data-v="${i.id}">Consulter</button> ${i.kind === 'avoir' ? '' : `<button class="btn s" data-pay="${i.id}">Paiements</button> `}<button class="btn s" data-more="${i.id}">Plus ▾</button></td></tr>`; }).join('') + '</tbody></table>'
      : `<div class="empty">${all.length ? 'Aucun document ne correspond aux filtres.' : 'Aucune facture générée pour le moment.'}</div>`;
    updateSel();
  };
  const reload = async () => { await load(); fillEnt(); draw(); };
  fillEnt(); draw();
  const map = { fe: 'e', fei: 'ei', fc: 'c', fci: 'ci', fm: 'm', fn: 'n', fs: 's' };
  root.querySelector('.filters').addEventListener('input', e => { f[map[e.target.id]] = e.target.value.trim(); draw(); });

  // ---- sélection ----
  $('list').addEventListener('change', e => {
    if (e.target.id === 'selall') { for (const i of filtered()) e.target.checked ? sel.add(i.id) : sel.delete(i.id); $('list').querySelectorAll('[data-sel]').forEach(c => { c.checked = e.target.checked; }); }
    else if (e.target.dataset.sel) e.target.checked ? sel.add(e.target.dataset.sel) : sel.delete(e.target.dataset.sel);
    updateSel();
  });
  $('bsel').onclick = () => { filtered().forEach(i => sel.add(i.id)); draw(); }; $('bclr').onclick = () => { sel.clear(); draw(); };

  // ---- suppression (unitaire ou en masse) ----
  async function deleteDocs(list, label) {
    const ids = new Set(list.map(i => i.id));
    const blocked = list.filter(i => i.kind !== 'avoir' && all.some(a => a.kind === 'avoir' && a.avoirDe === i.id && !ids.has(a.id))), todo = list.filter(i => !blocked.includes(i));
    if (!todo.length) return toast("Suppression impossible : ces factures ont des avoirs qui ne sont pas dans la sélection (supprimez d'abord les avoirs).", true);
    const msg = `${label} ${todo.length} document(s) de l'historique ?${blocked.length ? ` ${blocked.length} facture(s) ignorée(s) car elles ont des avoirs non sélectionnés.` : ''} L'opération est journalisée et les numéros ne seront jamais réattribués.`;
    if (!(todo.length >= 10 ? await confirmTyped(msg, 'SUPPRIMER') : await confirmDlg(msg, 'Supprimer'))) return;
    const withStock = todo.filter(i => i.stockOut && !all.some(a => a.kind === 'avoir' && a.avoirDe === i.id));
    if (withStock.length && (withStock.length === 1 ? await askRestock(withStock[0]) : await askRestockBulk(withStock.length))) for (const i of withStock) await restockInvoice(i);
    await deleteInvoices(todo); todo.forEach(i => sel.delete(i.id)); await reload();
    toast(`${todo.length} document(s) supprimé(s) (journalisé).${blocked.length ? ` ${blocked.length} ignoré(s).` : ''}`);
  }
  $('bdel').onclick = () => deleteDocs(selected(), 'Supprimer');

  // ---- assemblage / téléchargement par émetteur ----
  $('asm').onclick = () => { const r = sortDocs(scope()); r.length ? showPdf(r, `factures_assemblees_${r.length}.pdf`) : toast('Aucun document à assembler.', true); };
  $('pem').onclick = () => {
    const docs = scope(); if (!docs.length) return toast('Aucun document.', true);
    const groups = new Map(); for (const i of docs) { const g = groups.get(i.entrepreneurId) ?? { name: nm(i), ice: i.entrepreneur.ice, invs: [] }; g.invs.push(i); groups.set(i.entrepreneurId, g); }
    const G = [...groups.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name));
    const m = modal('PDF par émetteur', `<p style="color:var(--muted)">${sel.size ? `Sur la <b>sélection</b> (${docs.length} document(s))` : `Sur les <b>résultats filtrés</b> (${docs.length} document(s))`} — ${G.length} émetteur(s). Les factures sont classées par date puis par numéro, une page par document.</p>
      <div class="bar"><button class="btn p" id="zall">ZIP : un PDF assemblé par émetteur</button><button class="btn" id="zdir">ZIP : un dossier par émetteur (un PDF par facture)</button></div>
      <div class="tw"><table style="min-width:620px"><thead><tr><th>Émetteur</th><th style="text-align:right">Documents</th><th style="text-align:right">Total</th><th></th></tr></thead><tbody>${G.map(([id, g]) => `<tr><td>${esc(g.name)}<br><small style="color:var(--muted)">ICE ${esc(g.ice)}</small></td><td style="text-align:right">${g.invs.length}</td><td style="text-align:right;white-space:nowrap">${fmtMAD(g.invs.reduce((s, i) => s + Number(i.montant), 0))} MAD</td>
        <td class="act"><button class="btn s" data-pdf="${id}">PDF assemblé</button> <button class="btn s" data-zip="${id}">ZIP (1 PDF / facture)</button></td></tr>`).join('')}</tbody></table></div><div class="foot"><button class="btn" id="px">Fermer</button></div>`);
    m.el.style.maxWidth = '820px'; m.el.querySelector('#px').onclick = m.close;
    m.el.querySelector('#zall').onclick = () => saveZip('factures-par-emetteur.zip', G.map(([, g]) => ({ name: `${safe(g.name)}.pdf`, data: pdfBytes(sortDocs(g.invs)) })));
    m.el.querySelector('#zdir').onclick = () => saveZip('factures-par-emetteur-dossiers.zip', G.flatMap(([, g]) => sortDocs(g.invs).map(i => ({ name: `${safe(g.name)}/${safe(i.number)}.pdf`, data: pdfBytes([i]) }))));
    m.el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; const g = groups.get(b.dataset.pdf || b.dataset.zip); if (!g) return;
      if (b.dataset.pdf) downloadPdf(sortDocs(g.invs), `${safe(g.name)}_${g.invs.length}-documents.pdf`);
      if (b.dataset.zip) saveZip(`${safe(g.name)}_factures.zip`, sortDocs(g.invs).map(i => ({ name: `${safe(i.number)}.pdf`, data: pdfBytes([i]) })));
    });
  };

  function more(inv) {
    const m = modal(inv.number, `<div style="display:grid;gap:8px"><button class="btn" data-a="dl">Télécharger le PDF</button><button class="btn" data-a="sh">Partager (WhatsApp, e-mail…)</button>
      ${inv.kind === 'avoir' ? '' : '<button class="btn" data-a="ed">Modifier la facture</button><button class="btn" data-a="av">Créer un avoir</button>'}<button class="btn d" data-a="rm">Supprimer</button><button class="btn" data-a="x">Fermer</button></div>`);
    m.el.addEventListener('click', async e => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; m.close();
      if (a === 'dl') downloadPdf([inv], `${inv.number}.pdf`); if (a === 'sh') showPdf([inv], `${inv.number}.pdf`); if (a === 'rm') deleteDocs([inv], 'Supprimer');
      if (a === 'av') openAvoir(inv.id, reload);
      if (a === 'ed') {
        if (all.some(x => x.kind === 'avoir' && x.avoirDe === inv.id)) return toast('Cette facture a un avoir : modification impossible (supprimez l\'avoir d\'abord).', true);
        if (inv.kind === 'commerciale') { setPrefill({ mode: 'edit', id: inv.id }); location.hash = '#commerciale'; } else editSimple(inv.id, reload);
      }
    });
  }
  $('list').onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const id = b.dataset.v || b.dataset.pay || b.dataset.more, inv = all.find(i => i.id === id);
    if (b.dataset.v) showPdf([inv], `${inv.number}.pdf`); if (b.dataset.pay) openPayments(inv.id, reload); if (b.dataset.more) more(inv);
  };
  $('csv').onclick = () => {
    const rows = scope().map(i => ({ number: i.number, ent: nm(i), ei: i.entrepreneur.ice, cl: i.client.nom, ci: i.client.ice, mois: MONTHS[i.month - 1], an: i.year, montant: Number(i.montant).toFixed(2), reste: i.kind === 'avoir' ? '' : solde(i, all).reste.toFixed(2), statut: STATUS_LABELS[st(i)][0], ech: i.echeance || '', cree: i.createdAt.slice(0, 10) }));
    if (!rows.length) return toast('Rien à exporter.', true);
    download('historique-factures.csv', toCSV(rows, [['number', 'Numéro'], ['ent', 'Entreprise'], ['ei', 'ICE entreprise'], ['cl', 'Client'], ['ci', 'ICE client'], ['mois', 'Mois'], ['an', 'Année'], ['montant', 'Montant MAD'], ['reste', 'Reste à payer'], ['statut', 'Statut'], ['ech', 'Échéance'], ['cree', 'Date de création']].map(([key, label]) => ({ key, label }))));
  };
  $('cnt').onclick = async () => {
    const names = new Map(all.map(i => [i.entrepreneurId, nm(i)])); (await db.getAll('entrepreneurs')).forEach(e => names.set(e.id, `${e.nom} ${e.prenom || ''}`.trim()));
    const cs = (await db.getAll('counters')).sort((a, b) => a.key.localeCompare(b.key));
    const m = modal('Compteurs de numérotation', cs.length ? `<div class="tw"><table style="min-width:0"><thead><tr><th>Entreprise</th><th>Série / mois</th><th>Dernier n°</th></tr></thead><tbody>${cs.map(c => { const [id, ym] = c.key.split('|'); return `<tr><td>${esc(names.get(id) || id)}</td><td>${esc(ym)}</td><td>${String(c.value).padStart(3, '0')}</td></tr>`; }).join('')}</tbody></table></div><div class="foot"><button class="btn" id="cx">Fermer</button></div>` : '<p>Aucun compteur.</p><div class="foot"><button class="btn" id="cx">Fermer</button></div>');
    m.el.querySelector('#cx').onclick = m.close;
  };
}
