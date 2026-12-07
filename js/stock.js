// Module Stock : catalogue d'articles, entrées/sorties, inventaire, historique, valorisation (CMP).
import * as db from './database.js';
import { esc, toast, modal, confirmDlg } from './ui.js';
import { timeline, stockStatus, MOVE_LABELS } from './stock-logic.js';
import { download, toCSV } from './csv.js';
import { formModal, num, today } from './forms.js';
import { openStockImport, downloadStockTemplate } from './stock-import.js';
import { fmtMAD, fmtDate } from './invoice-logic.js';

let RATES = [20, 14, 10, 7, 0];
const fq = n => String(Number(n)).replace('.', ',');

export async function stockData() {
  const [arts, moves] = await Promise.all([db.getAll('articles'), db.getAll('stockMoves')]);
  return arts.sort((a, b) => a.designation.localeCompare(b.designation)).map(a => ({ a, ...timeline(a, moves) }));
}
export async function stockMap() { return Object.fromEntries((await stockData()).map(x => [x.a.id, { qty: x.qty, cmp: x.cmp, unite: x.a.unite }])); }

// Sorties / retours de stock liés aux documents (facture commerciale, bon de livraison, avoir).
export async function sortieLines(lines, { date, source, refId, note }) {
  for (const l of lines) if (l.articleId) await db.put('stockMoves', { articleId: l.articleId, type: 'sortie', qty: -Number(l.quantite), date, source, ...(refId ? { invoiceId: refId } : {}), note });
}
export const applyInvoiceStock = inv => sortieLines(inv.lines, { date: inv.date, source: 'facture', refId: inv.id, note: `Facture ${inv.number}` });
export async function restockLines(lines, note, source = 'annulation') {
  const map = await stockMap();
  for (const l of lines) if (l.articleId && map[l.articleId]) await db.put('stockMoves', { articleId: l.articleId, type: 'retour', qty: Number(l.quantite), coutUnitaire: map[l.articleId].cmp, date: today(), source, note });
}
export const restockInvoice = inv => restockLines(inv.lines, `Facture ${inv.number} supprimée`);
// Modification d'une facture : ne corrige que la différence de quantités par article.
export async function adjustStockForEdit(oldInv, newInv) {
  const qty = inv => { const m = {}; if (inv.stockOut) for (const l of inv.lines) if (l.articleId) m[l.articleId] = (m[l.articleId] || 0) + Number(l.quantite); return m; };
  const o = qty(oldInv), n = qty(newInv), map = await stockMap();
  for (const id of new Set([...Object.keys(o), ...Object.keys(n)])) {
    const d = Math.round(((n[id] || 0) - (o[id] || 0)) * 1000) / 1000; if (!d) continue;
    await db.put('stockMoves', d > 0 ? { articleId: id, type: 'sortie', qty: -d, date: newInv.date, source: 'facture', note: `Modification facture ${newInv.number}` }
      : { articleId: id, type: 'retour', qty: -d, coutUnitaire: map[id]?.cmp, date: today(), source: 'modification', note: `Modification facture ${newInv.number}` });
  }
}
export function askRestock(inv) {
  return new Promise(res => {
    const m = modal('Stock', `<p>Le document ${esc(inv.number)} avait sorti des articles du stock. Les remettre en stock ?</p><div class="foot"><button class="btn" data-x="0">Ne pas remettre</button><button class="btn p" data-x="1">Remettre en stock</button></div>`);
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-x]'); if (b) { m.close(); res(b.dataset.x === '1'); } });
  });
}

export async function renderStock(root) {
  const configuredRates=(await db.get('settings','accounting_vat_rates'))?.value;
  if(Array.isArray(configuredRates)&&configuredRates.length) RATES=[...new Set(configuredRates.map(Number).filter(n=>Number.isFinite(n)&&n>=0&&n<=100))];
  let data = await stockData(), q = '', fs = 'all';
  root.innerHTML = `<div class="stats" id="ss"></div>
    <div class="bar"><input class="grow" id="q" type="search" placeholder="Rechercher un article (référence ou désignation)…" aria-label="Rechercher"><select id="fs" style="width:auto" aria-label="Filtre"><option value="all">Tous les articles</option><option value="alert">En alerte ou rupture</option></select>
      <button class="btn p" id="addA">Ajouter un article</button><button class="btn" id="inv">Inventaire</button><button class="btn" id="exp">Exporter CSV</button><button class="btn" id="imp">Importer Excel / CSV</button><button class="btn" id="tpl">Modèle d'import</button><input type="file" id="file" accept=".xlsx,.csv,.txt,text/csv" hidden></div><div class="tw" id="list"></div>`;
  const $ = id => root.querySelector('#' + id);
  const reload = async () => { data = await stockData(); draw(); };
  const BADGE = { ok: ['OK', 'ok'], bas: ['Stock bas', 'warn'], rupture: ['Rupture', 'warn'] };

  function draw() {
    const valCout = data.reduce((s, x) => s + x.valeur, 0), valVente = data.reduce((s, x) => s + Math.max(x.qty, 0) * (Number(x.a.prixVente) || 0), 0), alertes = data.filter(x => stockStatus(x.qty, x.a.seuil) !== 'ok').length;
    const st = (n, l) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`;
    $('ss').innerHTML = st(data.length, 'Articles') + st(fmtMAD(valCout) + ' MAD', 'Valeur du stock (coût moyen)') + st(fmtMAD(valVente) + ' MAD', 'Valeur de vente HT') + st(alertes, 'En alerte ou rupture');
    const n = q.toLowerCase(), rows = data.filter(x => (!n || `${x.a.ref || ''} ${x.a.designation}`.toLowerCase().includes(n)) && (fs === 'all' || stockStatus(x.qty, x.a.seuil) !== 'ok'));
    $('list').innerHTML = rows.length ? `<table style="min-width:900px"><thead><tr><th>Réf.</th><th>Désignation</th><th style="text-align:right">Stock</th><th style="text-align:right">Coût moyen</th><th style="text-align:right">Valeur</th><th style="text-align:right">Prix vente HT</th><th>Statut</th><th></th></tr></thead><tbody>` +
      rows.map(x => { const s = stockStatus(x.qty, x.a.seuil), [lb, cl] = BADGE[s]; return `<tr><td>${esc(x.a.ref)}</td><td>${esc(x.a.designation)}</td><td style="text-align:right;white-space:nowrap"><b>${fq(x.qty)}</b> ${esc(x.a.unite)}</td><td style="text-align:right;white-space:nowrap">${fmtMAD(x.cmp)}</td><td style="text-align:right;white-space:nowrap">${fmtMAD(x.valeur)}</td><td style="text-align:right;white-space:nowrap">${fmtMAD(x.a.prixVente || 0)}</td><td class="${cl}" style="white-space:nowrap">${lb}</td>
        <td class="act"><button class="btn s" data-in="${x.a.id}">Entrée</button> <button class="btn s" data-out="${x.a.id}">Sortie</button> <button class="btn s" data-h="${x.a.id}">Historique</button> <button class="btn s" data-e="${x.a.id}">Modifier</button> <button class="btn s d" data-d="${x.a.id}">Supprimer</button></td></tr>`; }).join('') + '</tbody></table>'
      : `<div class="empty">${data.length ? 'Aucun article ne correspond.' : 'Aucun article. Cliquez sur « Ajouter un article » pour créer votre catalogue.'}</div>`;
  }
  draw();
  $('q').oninput = e => { q = e.target.value.trim(); draw(); }; $('fs').onchange = e => { fs = e.target.value; draw(); };

  const articleFields = cur => [
    { k: 'ref', label: 'Référence', check: v => v && data.some(x => x.a.id !== cur?.id && (x.a.ref || '').toLowerCase() === v.toLowerCase()) ? 'Cette référence existe déjà.' : '' },
    { k: 'designation', label: 'Désignation', req: true, full: true }, { k: 'unite', label: 'Unité', req: true },
    { k: 'prixVente', label: 'Prix de vente HT (MAD)', type: 'number', step: '0.01', min: 0, req: true },
    { k: 'tva', label: 'TVA', options: [...new Set([...RATES, ...(cur?.tva!==undefined?[Number(cur.tva)]:[])])].map(r => ({ v: r, l: r + ' %' })) },
    { k: 'prixAchat', label: "Prix d'achat par défaut (MAD)", type: 'number', step: '0.01', min: 0 },
    { k: 'seuil', label: "Seuil d'alerte (quantité)", type: 'number', step: '0.001', min: 0 }];
  async function editArticle(cur) {
    const v = await formModal(cur ? "Modifier l'article" : 'Nouvel article', articleFields(cur), cur ? { ...cur } : { unite: 'pièce', tva: RATES.includes(20)?20:RATES[0], seuil: 0, prixAchat: 0 }); if (!v) return;
    v.tva = Number(v.tva); await db.put('articles', { ...(cur || {}), ...v }); await reload(); toast(cur ? 'Article modifié.' : 'Article ajouté.');
  }
  async function move(x, type) {
    const sortie = type === 'sortie';
    const v = await formModal(`${sortie ? 'Sortie' : 'Entrée'} — ${x.a.designation}`, [
      { k: 'date', label: 'Date', type: 'date', req: true }, { k: 'qty', label: `Quantité (${x.a.unite})`, type: 'number', step: '0.001', min: 0, req: true, check: v => v > 0 ? '' : 'La quantité doit être supérieure à 0.' },
      ...(sortie ? [] : [{ k: 'coutUnitaire', label: "Coût d'achat unitaire (MAD)", type: 'number', step: '0.01', min: 0, req: true }]),
      { k: 'note', label: sortie ? 'Motif (vente, casse, usage interne…)' : 'Note (fournisseur, bon de livraison…)', full: true }],
      { date: today(), coutUnitaire: x.a.prixAchat || x.cmp || 0 });
    if (!v) return;
    if (sortie && v.qty > x.qty && !(await confirmDlg(`Stock disponible : ${fq(x.qty)} ${x.a.unite}. Le stock deviendra négatif. Continuer ?`, 'Continuer'))) return;
    await db.put('stockMoves', { articleId: x.a.id, type, qty: sortie ? -v.qty : v.qty, date: v.date, note: v.note, source: 'manuel', ...(sortie ? {} : { coutUnitaire: v.coutUnitaire }) });
    await reload(); toast(sortie ? 'Sortie enregistrée.' : 'Entrée enregistrée.');
  }
  function history(x) {
    const rows = [...x.rows].reverse();
    const m = modal(`Historique — ${x.a.designation}`, `<p>Stock : <b>${fq(x.qty)} ${esc(x.a.unite)}</b> · Coût moyen : <b>${fmtMAD(x.cmp)} MAD</b> · Valeur : <b>${fmtMAD(x.valeur)} MAD</b></p>
      <div class="tw">${rows.length ? `<table style="min-width:560px"><thead><tr><th>Date</th><th>Type</th><th>Détail</th><th style="text-align:right">Qté</th><th style="text-align:right">Stock après</th></tr></thead><tbody>${rows.map(r => `<tr><td>${fmtDate(r.date)}</td><td>${MOVE_LABELS[r.type] || r.type}</td><td>${esc(r.note || '')}${r.type === 'entree' && r.coutUnitaire !== undefined ? ` (coût ${fmtMAD(r.coutUnitaire)})` : ''}</td><td style="text-align:right" class="${r.qty < 0 ? 'warn' : 'ok'}">${r.qty > 0 ? '+' : ''}${fq(r.qty)}</td><td style="text-align:right">${fq(r.qtyAfter)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Aucun mouvement.</div>'}</div>
      <div class="foot"><button class="btn" id="hx">Fermer</button></div>`);
    m.el.style.maxWidth = '760px'; m.el.querySelector('#hx').onclick = m.close;
  }
  function inventory() {
    if (!data.length) return toast("Ajoutez d'abord des articles.", true);
    const m = modal('Inventaire', `<p style="color:var(--muted)">Saisissez la quantité comptée. Laissez vide pour ne rien changer. Les écarts créent des mouvements « Inventaire ».</p>
      <div class="fg"><div><label for="idt">Date de l'inventaire</label><input id="idt" type="date" value="${today()}"></div></div>
      <div class="tw" style="margin-top:10px"><table style="min-width:520px"><thead><tr><th>Article</th><th style="text-align:right">Théorique</th><th style="width:130px">Compté</th><th style="text-align:right">Écart</th></tr></thead><tbody>${data.map(x => `<tr data-id="${x.a.id}" data-q="${x.qty}"><td>${esc(x.a.designation)}</td><td style="text-align:right">${fq(x.qty)} ${esc(x.a.unite)}</td><td><input type="number" step="0.001" min="0" class="ic" aria-label="Quantité comptée"></td><td class="ie" style="text-align:right">—</td></tr>`).join('')}</tbody></table></div>
      <div class="foot"><button class="btn" id="ix">Annuler</button><button class="btn p" id="iok">Valider l'inventaire</button></div>`);
    m.el.style.maxWidth = '720px'; m.el.querySelector('#ix').onclick = m.close;
    m.el.addEventListener('input', e => { if (!e.target.classList.contains('ic')) return; const tr = e.target.closest('tr'), c = e.target.value; const d = c === '' ? null : Math.round((num(c) - Number(tr.dataset.q)) * 1000) / 1000; const td = tr.querySelector('.ie'); td.textContent = d === null ? '—' : (d > 0 ? '+' : '') + fq(d); td.className = 'ie ' + (d ? (d < 0 ? 'warn' : 'ok') : ''); td.style.textAlign = 'right'; });
    m.el.querySelector('#iok').onclick = async () => {
      const date = m.el.querySelector('#idt').value || today(); let n = 0;
      for (const tr of m.el.querySelectorAll('tbody tr')) { const c = tr.querySelector('.ic').value; if (c === '') continue; const diff = Math.round((num(c) - Number(tr.dataset.q)) * 1000) / 1000; if (!diff) continue;
        await db.put('stockMoves', { articleId: tr.dataset.id, type: 'inventaire', qty: diff, date, source: 'manuel', note: `Inventaire du ${fmtDate(date)} : compté ${fq(num(c))}` }); n++; }
      m.close(); await reload(); toast(n ? `Inventaire enregistré : ${n} écart(s) corrigé(s).` : 'Inventaire : aucun écart.');
    };
  }

  $('addA').onclick = () => editArticle(); $('inv').onclick = inventory;
  $('imp').onclick = () => $('file').click(); $('tpl').onclick = downloadStockTemplate;
  $('file').onchange = () => { const f = $('file').files[0]; $('file').value = ''; if (f) openStockImport(f, reload); };
  $('exp').onclick = () => { if (!data.length) return toast('Rien à exporter.', true);
    download(`stock-${today()}.csv`, toCSV(data.map(x => ({ ref: x.a.ref, d: x.a.designation, u: x.a.unite, q: x.qty, c: x.cmp.toFixed(2), v: x.valeur.toFixed(2), p: Number(x.a.prixVente || 0).toFixed(2), s: x.a.seuil, st: BADGE[stockStatus(x.qty, x.a.seuil)][0] })),
      [['ref', 'Référence'], ['d', 'Désignation'], ['u', 'Unité'], ['q', 'Stock'], ['c', 'Coût moyen'], ['v', 'Valeur au coût'], ['p', 'Prix de vente HT'], ['s', "Seuil d'alerte"], ['st', 'Statut']].map(([key, label]) => ({ key, label })))); };
  $('list').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return; const id = b.dataset.in || b.dataset.out || b.dataset.h || b.dataset.e || b.dataset.d, x = data.find(r => r.a.id === id);
    if (b.dataset.in) move(x, 'entree'); if (b.dataset.out) move(x, 'sortie'); if (b.dataset.h) history(x); if (b.dataset.e) editArticle(x.a);
    if (b.dataset.d) {
      // La présence de mouvements (entrées, sorties ou inventaires) ne doit pas
      // bloquer la suppression : seul le stock net doit être nul.
      // La tolérance correspond à la précision de stock utilisée (3 décimales).
      if (Math.abs(Number(x.qty) || 0) >= 0.0005) {
        return toast(`Suppression impossible : le stock de cet article est de ${fq(x.qty)} ${x.a.unite}. Faites un inventaire à zéro avant de le supprimer.`, true);
      }
      if (await confirmDlg(`Supprimer l'article « ${x.a.designation} » ? Son historique de mouvements sera conservé dans les données.`)) {
        await db.del('articles', x.a.id);
        await reload();
        toast('Article supprimé.');
      }
    }
  };
}
