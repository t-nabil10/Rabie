import * as db from './database.js';
import { esc, toast } from './ui.js';
import { MONTHS, makeDrafts, dupKey, fmtMAD, fmtDate, monthsRange, parseMonth, pad } from './invoice-logic.js';
import { createInvoices, showPdf, downloadPdf, markSent, getDateOpts, dateSelectsHTML, getModel, modelSelectHTML } from './invoices.js';
import { sortDocs, assembledName, groupByEntreprise, totalOf, zipFilesPerEntreprise, saveZip } from './pdf-assemble.js';

const nowMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const full = e => `${e.nom} ${e.prenom}`.trim();
const opt = (v, l, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;

function checklist(es, cs, gs, all) {
  const row = (n, label, href, add, extra = '') => `<li class="${n ? 'ok' : 'warn'}">${n ? '✓' : '✗'} <b>${n}</b> ${label}${extra} ${n ? '' : `— <a href="#${href}">${add}</a>`}</li>`;
  const inactive = all.length - gs.length;
  return `<div class="card"><p><b>Il manque encore des éléments pour générer des factures :</b></p><ul style="list-style:none;padding:0;line-height:2">${row(es.length, 'entreprise(s)', 'entrepreneurs', 'ajouter une entreprise')}${row(cs.length, 'client(s)', 'clients', 'ajouter un client')}${row(gs.length, 'groupe(s) actif(s)', 'groupes', 'ajouter un groupe', inactive ? ` (${inactive} inactif(s))` : '')}</ul></div>`;
}
async function load() {
  const [es, cs, gs] = await Promise.all(['entrepreneurs', 'clients', 'groups'].map(db.getAll));
  return { all: gs, es: es.sort((a, b) => full(a).localeCompare(full(b))), cs: cs.sort((a, b) => a.nom.localeCompare(b.nom)), gs: gs.filter(g => g.actif !== 'non') };
}

export async function renderGenerate(root) {
  const { es, cs, gs, all } = await load();
  if (!es.length || !cs.length || !gs.length) { root.innerHTML = checklist(es, cs, gs, all); return; }
  root.innerHTML = `<form class="card" id="f"><div class="fg">
    <div><label for="e">Entreprise</label><select id="e">${es.map(e => opt(e.id, full(e))).join('')}</select></div>
    <div><label for="g">Groupe</label><select id="g"></select></div>
    <div><label for="c">Client</label><select id="c">${cs.map(c => opt(c.id, c.nom)).join('')}</select></div>
    <div><label for="m">Mois</label><input id="m" type="month" value="${nowMonth()}" required></div>${dateSelectsHTML(await getDateOpts())}${modelSelectHTML(await getModel())}</div>
    <p id="info" style="color:var(--muted)"></p><div class="foot"><button class="btn p">Générer et prévisualiser</button></div></form>`;
  const $ = id => root.querySelector('#' + id);
  const fillGroups = () => {
    const mine = gs.filter(g => g.entrepreneurId === $('e').value);
    $('g').innerHTML = mine.length ? mine.map(g => opt(g.id, g.description)).join('') : opt('', '— Aucun groupe actif pour cette entreprise —');
    onGroup();
  };
  const onGroup = () => { const g = gs.find(x => x.id === $('g').value); if (g?.clientId) $('c').value = g.clientId; $('info').textContent = g ? `${g.jours} jour(s) · ${fmtMAD(g.montant)} MAD par facture` : ''; };
  $('e').onchange = fillGroups; $('g').onchange = onGroup; fillGroups();
  $('f').onsubmit = async ev => {
    ev.preventDefault();
    const e = es.find(x => x.id === $('e').value), c = cs.find(x => x.id === $('c').value), g = gs.find(x => x.id === $('g').value);
    if (!g) return toast('Choisissez un groupe.', true);
    const { y, m } = parseMonth($('m').value);
    const { created, skipped } = await createInvoices(makeDrafts(e, c, g, y, m, { dateMi: $('dm').value, dateFin: $('df').value }), { model: $('md').value });
    if (!created.length) return toast('Aucune facture créée : elles existent déjà pour cette période.', true);
    if (skipped.length) toast(`${skipped.length} facture(s) déjà existante(s) ignorée(s).`);
    toast(`${created.length} facture(s) créée(s).`);
    showPdf(created, `${created[0].number}${created.length > 1 ? '_et_suivantes' : ''}.pdf`);
  };
}

export async function renderMass(root) {
  const { es, cs, gs, all } = await load();
  if (!es.length || !gs.length) { root.innerHTML = checklist(es, cs, gs, all); return; }
  root.innerHTML = `<div class="card"><h3>1. Sélection</h3>
    <div class="fg"><div class="full"><label>Entreprises</label><div id="es">${es.map(e => `<label class="chk"><input type="checkbox" value="${e.id}" checked> ${esc(full(e))}</label>`).join('')}</div></div>
    <div class="full"><label>Groupes</label><div id="gs"></div></div>
    <div><label for="m">Mois de départ</label><input id="m" type="month" value="${nowMonth()}"></div>
    <div><label for="n">Nombre de mois</label><input id="n" type="number" min="1" max="24" value="1"></div>${dateSelectsHTML(await getDateOpts())}${modelSelectHTML(await getModel())}</div>
    <div class="foot"><button class="btn p" id="calc">Calculer le récapitulatif</button></div></div><div id="recap"></div>`;
  const $ = id => root.querySelector('#' + id), ids = sel => [...root.querySelectorAll(sel + ' input:checked')].map(i => i.value);
  const drawGroups = () => {
    const sel = new Set(ids('#es')), list = gs.filter(g => sel.has(g.entrepreneurId));
    const had = new Set(ids('#gs'));
    $('gs').innerHTML = list.length ? list.map(g => { const e = es.find(x => x.id === g.entrepreneurId); return `<label class="chk"><input type="checkbox" value="${g.id}" ${had.has(g.id) || !$('gs').children.length ? 'checked' : ''}> ${esc(g.description)} <small style="color:var(--muted)">— ${esc(full(e))}${g.clientId ? '' : ' · <b class="warn">sans client</b>'}</small></label>`; }).join('') : '<span class="empty">Aucun groupe actif pour la sélection.</span>';
  };
  drawGroups(); $('es').onchange = drawGroups;

  $('calc').onclick = async () => {
    const gsel = new Set(ids('#gs')), { y, m } = parseMonth($('m').value), n = Math.max(1, Math.min(24, +$('n').value || 1));
    if (!gsel.size || !y) return toast('Sélectionnez au moins un groupe et un mois.', true);
    const existing = new Set((await db.getAll('invoices')).map(dupKey)), rows = [];
    for (const { y: yy, m: mm } of monthsRange(y, m, n)) for (const g of gs.filter(g => gsel.has(g.id))) {
      const e = es.find(x => x.id === g.entrepreneurId), c = cs.find(x => x.id === g.clientId);
      if (!c) { rows.push({ g, e, status: 'sans client', mm, yy }); continue; }
      for (const d of makeDrafts(e, c, g, yy, mm, { dateMi: $('dm').value, dateFin: $('df').value })) rows.push({ d, g, e, c, status: existing.has(dupKey(d)) ? 'doublon' : 'nouvelle' });
    }
    const news = rows.filter(r => r.status === 'nouvelle'), total = news.reduce((s, r) => s + r.d.montant, 0);
    const byE = new Map(); for (const r of rows) { const x = byE.get(r.e.id) || { name: full(r.e), nouv: 0, dup: 0, sans: 0, total: 0 }; if (r.status === 'nouvelle') { x.nouv++; x.total += r.d.montant; } else if (r.status === 'doublon') x.dup++; else x.sans++; byE.set(r.e.id, x); }
    const nDup = rows.filter(r => r.status === 'doublon').length, nSans = rows.filter(r => r.status === 'sans client').length;
    const summary = `<div class="tw" style="margin-bottom:12px"><table style="min-width:0"><thead><tr><th>Entreprise</th><th style="text-align:right">À créer</th><th style="text-align:right">Doublons ignorés</th><th style="text-align:right">Sans client</th><th style="text-align:right">Total (MAD)</th></tr></thead><tbody>${[...byE.values()].sort((a, b) => a.name.localeCompare(b.name)).map(x => `<tr><td>${esc(x.name)}</td><td style="text-align:right">${x.nouv}</td><td style="text-align:right" class="${x.dup ? 'warn' : ''}">${x.dup}</td><td style="text-align:right" class="${x.sans ? 'warn' : ''}">${x.sans}</td><td style="text-align:right">${fmtMAD(x.total)}</td></tr>`).join('')}<tr><th>Total</th><th style="text-align:right">${news.length}</th><th style="text-align:right">${nDup}</th><th style="text-align:right">${nSans}</th><th style="text-align:right">${fmtMAD(total)}</th></tr></tbody></table></div>`;
    $('recap').innerHTML = `<div class="card"><h3>2. Récapitulatif</h3><p style="margin-top:0;color:var(--muted)">Vérifiez avant de générer : rien n'est créé tant que vous ne validez pas.</p>${summary}<details><summary>Détail facture par facture (${rows.length})</summary><div class="tw" style="margin-top:8px"><table><thead><tr><th>Entreprise</th><th>Groupe</th><th>Client</th><th>Période</th><th>Montant</th><th>Statut</th></tr></thead><tbody>` +
      rows.map(r => r.d ? `<tr><td>${esc(full(r.e))}</td><td>${esc(r.g.description)}</td><td>${esc(r.c.nom)}</td><td>${fmtDate(r.d.periodStart)} → ${fmtDate(r.d.periodEnd)}</td><td>${fmtMAD(r.d.montant)}</td><td class="${r.status === 'nouvelle' ? 'ok' : 'warn'}">${r.status === 'nouvelle' ? 'Nouvelle' : 'Doublon — ignorée'}</td></tr>`
        : `<tr><td>${esc(full(r.e))}</td><td>${esc(r.g.description)}</td><td>—</td><td>${MONTHS[r.mm - 1]} ${r.yy}</td><td></td><td class="warn">Ignoré : aucun client défini sur le groupe</td></tr>`).join('') +
      `</tbody></table></div></details><p><b>${news.length}</b> facture(s) à créer — total <b>${fmtMAD(total)} MAD</b></p>
      <div class="foot"><button class="btn p" id="go" ${news.length ? '' : 'disabled'}>Valider et générer ${news.length} facture(s)</button></div></div>`;
    const go = $('go'); if (!go) return;
    go.onclick = async () => {
      go.disabled = true;
      const { created, skipped } = await createInvoices(news.map(r => r.d), { model: $('md').value });
      if (!created.length) { $('recap').innerHTML = `<div class="card"><p class="warn">Aucune facture créée : elles existent déjà pour cette période.</p></div>`; return; }
      const grp = groupByEntreprise(created);
      $('recap').innerHTML = `<div class="card"><p class="ok" style="margin-top:0"><b>${created.length}</b> facture(s) créée(s) pour <b>${grp.length}</b> entreprise(s) — total <b>${fmtMAD(totalOf(created))} MAD</b>${skipped.length ? `, ${skipped.length} doublon(s) ignoré(s)` : ''}.</p>
        <div class="tw"><table style="min-width:0"><thead><tr><th>Entreprise</th><th style="text-align:right">Factures</th><th style="text-align:right">Total (MAD)</th></tr></thead><tbody>${grp.map(([, g]) => `<tr><td>${esc(g.name)}</td><td style="text-align:right">${g.invs.length}</td><td style="text-align:right">${fmtMAD(totalOf(g.invs))}</td></tr>`).join('')}</tbody></table></div>
        <div class="bar" style="margin-top:12px"><button class="btn p" id="dlall">Télécharger tout (un PDF assemblé par entreprise)</button><button class="btn" id="dlzip">ZIP : un PDF par entreprise</button><button class="btn" id="prev">Aperçu</button><button class="btn" id="sent">Marquer toutes comme envoyées</button></div>
        <p style="color:var(--muted);font-size:13px;margin-bottom:0">Fichier : <b>${esc(assembledName(created))}</b> — les factures sont classées par entreprise, puis par date et numéro. Retrouvez-les aussi dans l'<a href="#historique">historique</a>.</p></div>`;
      const busy = async (btn, fn) => { const t = btn.textContent; btn.disabled = true; btn.textContent = 'Préparation…'; await new Promise(r => setTimeout(r, 30)); try { fn(); } catch (e) { toast('Erreur : ' + e.message, true); } btn.textContent = t; btn.disabled = false; };
      $('dlall').onclick = e => busy(e.target, () => downloadPdf(sortDocs(created), assembledName(created)));
      $('dlzip').onclick = e => busy(e.target, () => saveZip(assembledName(created, 'zip'), zipFilesPerEntreprise(created)));
      $('prev').onclick = () => showPdf(sortDocs(created), assembledName(created));
      $('sent').onclick = async e => { e.target.disabled = true; await markSent(created, 'manuel'); toast(`${created.length} facture(s) marquée(s) envoyée(s).`); e.target.textContent = 'Marquées envoyées ✓'; };
    };
  };
}
