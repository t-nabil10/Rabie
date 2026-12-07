import * as db from './database.js';
import { esc, toast, confirmDlg, modal } from './ui.js';
import { MONTHS, fmtMAD, fmtDate, pad, payStatus, STATUS_LABELS, solde } from './invoice-logic.js';
import { deleteInvoices, showPdf, downloadPdf, markSent, unmarkSent, shareDirect } from './invoices.js';
import { openRelances } from './relances.js';
import { nmOf, safe, sortDocs, pdfBytes, saveZip, assembledName, folderZipName, entrepriseFile, period, groupByEntreprise, totalOf } from './pdf-assemble.js';
import { restockInvoice, askRestock } from './stock.js';
import { openPayments, openAvoir, editSimple } from './invoice-actions.js';
import { setPrefill } from './commercial.js';
import { toCSV, download } from './csv.js';

const nm = nmOf;
const low = s => String(s ?? '').toLowerCase();
const dateText = v => String(v || '').slice(0, 10);
const createdDate = i => dateText(i?.createdAt || i?.date) || '—';
const sentDate = i => dateText(i?.envoyee?.at) || 'date inconnue';

function askDeletionReason(label) {
  return new Promise(res => { const m = modal('Motif de suppression', `<p>Vous allez supprimer : <b>${esc(label)}</b>.</p><label for="delete-reason">Pourquoi cette pièce est-elle supprimée ? *</label><textarea id="delete-reason" rows="3" maxlength="300" placeholder="Ex. Erreur de saisie du montant / mauvais client…"></textarea><small>Le motif sera conservé avec la piste d’audit et les éventuelles contre-écritures.</small><div class="foot"><button class="btn" data-x="0">Annuler</button><button class="btn d" id="delete-confirm" disabled data-x="1">Confirmer la suppression</button></div>`); const input=m.el.querySelector('#delete-reason'), ok=m.el.querySelector('#delete-confirm'); input.oninput=()=>ok.disabled=input.value.trim().length<5; m.el.addEventListener('click',e=>{const b=e.target.closest('[data-x]');if(b&&!b.disabled){const value=input.value.trim();m.close();res(b.dataset.x==='1'?value:null);}}); });
}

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
  let all = [], f = {}, page = 1; const pageSize = 20, sel = new Set();
  const load = async () => { all = (await db.getAll('invoices')).filter(i => i.kind !== 'devis').sort((a, b) => createdDate(b).localeCompare(createdDate(a))); for (const id of [...sel]) if (!all.some(i => i.id === id)) sel.delete(id); };
  await load();
  root.innerHTML = `<div class="filters">
    <select id="fe" aria-label="Entreprise"></select><input id="fei" placeholder="ICE entreprise">
    <input id="fc" placeholder="Client"><input id="fci" placeholder="ICE client">
    <input id="fm" type="month" aria-label="Mois"><input id="fn" placeholder="N° de facture">
    <select id="fv" aria-label="Envoi"><option value="">Envoi : tous</option><option value="non">À envoyer</option><option value="oui">Envoyées</option></select>
    <select id="fs" aria-label="Statut"><option value="">Tous les statuts</option>${Object.entries(STATUS_LABELS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="bar"><button class="btn" id="csv">Exporter CSV</button><button class="btn" id="asm">Assembler en un PDF</button><button class="btn p" id="pem">PDF par entreprise…</button><button class="btn" id="rel">Relances impayés</button><button class="btn" id="cnt">Compteurs</button><span id="count" style="color:var(--muted)"></span></div>
    <div class="bar" id="selbar"><button class="btn" id="bsel">Tout sélectionner</button><button class="btn" id="bclr">Tout désélectionner</button><button class="btn" id="bsent" disabled>Marquer envoyées</button><button class="btn" id="bunsent" disabled>Marquer non envoyées</button><button class="btn d" id="bdel" disabled>Suppression désactivée</button><span id="selinfo" style="color:var(--muted)"></span></div>
    <div class="tw" id="list"></div>`;
  const $ = id => root.querySelector('#' + id);
  const st = i => payStatus(i, all);
  const filtered = () => all.filter(i => (!f.e || i.entrepreneurId === f.e) && (!f.ei || i.entrepreneur.ice.includes(f.ei)) && (!f.c || low(i.client.nom).includes(low(f.c)))
    && (!f.ci || (i.client.ice || '').includes(f.ci)) && (!f.m || `${i.year}-${pad(i.month)}` === f.m) && (!f.n || low(i.number).includes(low(f.n))) && (!f.s || st(i) === f.s) && (!f.v || (f.v === 'oui') === !!i.envoyee));
  const selected = () => [...sel].map(id => all.find(i => i.id === id)).filter(Boolean);
  const scope = () => selected().length ? selected() : filtered();     // la sélection a priorité sur les filtres
  const fillEnt = () => { const seen = new Map(all.map(i => [i.entrepreneurId, nm(i)])); $('fe').innerHTML = '<option value="">Toutes les entreprises</option>' + [...seen].map(([id, n]) => `<option value="${id}"${f.e === id ? ' selected' : ''}>${esc(n)}</option>`).join(''); };

  function updateSel() {
    const rows = filtered(), n = rows.filter(i => sel.has(i.id)).length, all_ = $('selall');
    if (all_) { all_.checked = rows.length > 0 && n === rows.length; all_.indeterminate = n > 0 && n < rows.length; }
    $('bdel').textContent = `Supprimer (${sel.size})`; $('bdel').disabled = !sel.size; $('bsent').disabled = $('bunsent').disabled = !sel.size; $('bsent').textContent = `Marquer envoyées (${sel.size})`; $('bunsent').textContent = `Marquer non envoyées (${sel.size})`; $('bsel').textContent = `Tout sélectionner (${rows.length})`;
    $('selinfo').textContent = sel.size ? `${sel.size} document(s) sélectionné(s) — les boutons PDF s'appliquent à la sélection` : '';
    $('asm').textContent = sel.size ? `Assembler la sélection en un PDF (${sel.size})` : 'Assembler en un PDF';
  }
  const draw = () => {
    const rows = filtered(), pages = Math.max(1, Math.ceil(rows.length / pageSize)); page = Math.min(page, pages);
    const visible = rows.slice((page - 1) * pageSize, page * pageSize);
    const reste = rows.filter(i => i.kind !== 'avoir').reduce((s, i) => s + solde(i, all).reste, 0);
    $('count').textContent = `${rows.length} document(s) · Reste à encaisser sur la sélection : ${fmtMAD(reste)} MAD`;
    $('list').innerHTML = rows.length ? `<table class="nw" style="min-width:1620px"><thead><tr><th><input type="checkbox" id="selall" aria-label="Tout sélectionner"></th><th>N°</th><th>Entreprise</th><th>ICE entreprise</th><th>Client</th><th>ICE client</th><th>Mois</th><th>Année</th><th style="text-align:right">Montant</th><th style="text-align:right">Reste</th><th>Statut</th><th>Envoi</th><th>Créée le</th><th></th></tr></thead><tbody>` +
      visible.map(i => { const s = st(i), [lb, cl] = STATUS_LABELS[s];
        return `<tr><td><input type="checkbox" data-sel="${i.id}" ${sel.has(i.id) ? 'checked' : ''} aria-label="Sélectionner ${esc(i.number)}"></td><td>${esc(i.number)}</td><td>${esc(nm(i))}</td><td>${esc(i.entrepreneur.ice)}</td><td>${esc(i.client.nom)}</td><td>${esc(i.client.ice)}</td><td>${MONTHS[i.month - 1]}</td><td>${i.year}</td><td style="text-align:right" class="${i.kind === 'avoir' ? 'warn' : ''}">${fmtMAD(i.montant)}</td><td style="text-align:right">${i.kind === 'avoir' ? '—' : fmtMAD(solde(i, all).reste)}</td><td class="${cl}">${lb}</td><td>${i.envoyee ? `<span class="ok" title="${esc(i.envoyee.via || '')}">Envoyée ${fmtDate(dateText(i.envoyee.at) || '—')}</span>` : '<span style="color:var(--muted)">À envoyer</span>'}</td><td>${fmtDate(createdDate(i))}</td>
        <td class="act"><button class="btn s" data-v="${i.id}">Consulter</button> <button class="btn s" data-share="${i.id}">Partager</button> ${i.kind === 'avoir' ? '' : `<button class="btn s" data-pay="${i.id}">Paiements</button> `}<button class="btn s" data-more="${i.id}">Plus ▾</button></td></tr>`; }).join('') + '</tbody></table>'
      : `<div class="empty">${all.length ? 'Aucun document ne correspond aux filtres.' : 'Aucune facture générée pour le moment.'}</div>`;
    if (rows.length) $('list').insertAdjacentHTML('beforeend', `<div class="bar" style="justify-content:center;align-items:center"><button class="btn s" id="hist-prev" ${page <= 1 ? 'disabled' : ''}>Précédent</button><span style="color:var(--muted)">Page ${page} / ${pages} · ${rows.length} documents · ${pageSize} par page</span><button class="btn s" id="hist-next" ${page >= pages ? 'disabled' : ''}>Suivant</button></div>`);
    updateSel();
  };
  const reload = async () => { await load(); fillEnt(); draw(); };
  fillEnt(); draw();
  const map = { fe: 'e', fei: 'ei', fc: 'c', fci: 'ci', fm: 'm', fn: 'n', fs: 's', fv: 'v' };
  root.querySelector('.filters').addEventListener('input', e => { f[map[e.target.id]] = e.target.value.trim(); page = 1; draw(); });
  $('list').addEventListener('click', e => { if (e.target.id === 'hist-prev') { page = Math.max(1, page - 1); draw(); } if (e.target.id === 'hist-next') { page += 1; draw(); } });

  // ---- sélection ----
  $('list').addEventListener('change', e => {
    if (e.target.id === 'selall') { for (const i of filtered()) e.target.checked ? sel.add(i.id) : sel.delete(i.id); $('list').querySelectorAll('[data-sel]').forEach(c => { c.checked = e.target.checked; }); }
    else if (e.target.dataset.sel) e.target.checked ? sel.add(e.target.dataset.sel) : sel.delete(e.target.dataset.sel);
    updateSel();
  });
  $('bsel').onclick = () => { filtered().forEach(i => sel.add(i.id)); draw(); }; $('bclr').onclick = () => { sel.clear(); draw(); };

  // ---- suppression (unitaire ou en masse) ----
  async function deleteDocs(list, label) {
    if (!list.length) return toast('Sélectionnez au moins un document.', true);
    const ids = new Set(list.map(i => i.id));
    const blocked = list.filter(i => i.kind !== 'avoir' && all.some(a => a.kind === 'avoir' && a.avoirDe === i.id && !ids.has(a.id)));
    const todo = list.filter(i => !blocked.includes(i));
    if (!todo.length) return toast("La facture a un avoir lié non sélectionné. Sélectionnez les deux documents pour les supprimer ensemble.", true);
    if (todo.some(i => ['devis','acompte'].includes(i.kind))) return toast('Les devis et acomptes nécessitent une procédure dédiée ; sélectionnez uniquement des factures, avoirs ou pièces admissibles.', true);
    const reason = await askDeletionReason(`${todo.length} document(s)`); if (!reason) return;
    const withStock = todo.filter(i => i.stockOut && i.lines?.length);
    if (withStock.length) {
      const restore = withStock.length === 1 ? await askRestock(withStock[0]) : await askRestockBulk(withStock.length);
      if (!restore) return toast('Suppression annulée : choisissez la remise en stock pour éviter un stock incohérent.', true);
      for (const i of withStock) await restockInvoice(i);
    }
    const ok = await deleteInvoices(todo, reason);
    if (!ok) return;
    todo.forEach(i => sel.delete(i.id)); await reload();
    toast(`${todo.length} document(s) supprimé(s). Motif et correction comptable enregistrés.${blocked.length ? ` ${blocked.length} ignoré(s) : avoir lié non sélectionné.` : ''}`);
  }
  $('bdel').onclick = () => deleteDocs(selected(), 'Supprimer');
  $('bsent').onclick = async () => { const l = selected(); await markSent(l, 'manuel'); await reload(); toast(`${l.length} document(s) marqué(s) envoyé(s).`); };
  $('bunsent').onclick = async () => { const l = selected().filter(i => i.envoyee); await unmarkSent(l); await reload(); toast(`${l.length} document(s) marqué(s) non envoyé(s).`); };
  $('rel').onclick = () => openRelances({ onChange: reload });

  // ---- assemblage / téléchargement par entreprise ----
  $('asm').onclick = () => { const r = sortDocs(scope()); r.length ? showPdf(r, assembledName(r), { onSent: reload }) : toast('Aucun document à assembler.', true); };
  $('pem').onclick = () => {
    const docs = scope(); if (!docs.length) return toast('Aucun document.', true);
    const G = groupByEntreprise(docs), groups = new Map(G);
    const m = modal('PDF par entreprise', `<p style="color:var(--muted)">${sel.size ? `Sur la <b>sélection</b> (${docs.length} document(s))` : `Sur les <b>résultats filtrés</b> (${docs.length} document(s))`} — ${G.length} entreprise(s). Les factures sont classées par date puis par numéro, une page par document.</p>
      <div class="bar"><button class="btn p" id="zall">ZIP : un PDF assemblé par entreprise</button><button class="btn" id="zdir">ZIP : un dossier par entreprise (un PDF par facture)</button></div>
      <div class="tw"><table style="min-width:620px"><thead><tr><th>Entreprise</th><th style="text-align:right">Documents</th><th style="text-align:right">Total</th><th></th></tr></thead><tbody>${G.map(([id, g]) => `<tr><td>${esc(g.name)}<br><small style="color:var(--muted)">ICE ${esc(g.ice)}</small></td><td style="text-align:right">${g.invs.length}</td><td style="text-align:right;white-space:nowrap">${fmtMAD(totalOf(g.invs))} MAD</td>
        <td class="act"><button class="btn s" data-pdf="${id}">PDF assemblé</button> <button class="btn s" data-zip="${id}">ZIP (1 PDF / facture)</button></td></tr>`).join('')}</tbody></table></div><div class="foot"><button class="btn" id="px">Fermer</button></div>`);
    m.el.style.maxWidth = '820px'; m.el.querySelector('#px').onclick = m.close;
    m.el.querySelector('#zall').onclick = () => saveZip(assembledName(docs, 'zip'), G.map(([, g]) => ({ name: entrepriseFile(g), data: pdfBytes(sortDocs(g.invs)) })));
    m.el.querySelector('#zdir').onclick = () => saveZip(folderZipName(docs), G.flatMap(([, g]) => sortDocs(g.invs).map(i => ({ name: `${safe(g.name)}/${safe(i.number)}.pdf`, data: pdfBytes([i]) }))));
    m.el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; const g = groups.get(b.dataset.pdf || b.dataset.zip); if (!g) return;
      if (b.dataset.pdf) downloadPdf(sortDocs(g.invs), entrepriseFile(g));
      if (b.dataset.zip) saveZip(`${safe(g.name)}_${period(g.invs)}_factures.zip`, sortDocs(g.invs).map(i => ({ name: `${safe(i.number)}.pdf`, data: pdfBytes([i]) })));
    });
  };

  function more(inv) {
    const m = modal(inv.number, `<div style="display:grid;gap:8px"><button class="btn" data-a="dl">Télécharger le PDF</button><button class="btn p" data-a="sd">Partager le PDF (WhatsApp, e-mail…)</button><button class="btn" data-a="sh">Aperçu et partage</button>
      <button class="btn" data-a="${inv.envoyee ? 'un' : 'se'}">${inv.envoyee ? 'Marquer comme non envoyée' : 'Marquer comme envoyée'}</button>${['impayee', 'partielle', 'retard'].includes(st(inv)) ? '<button class="btn" data-a="rl">Relancer le client (WhatsApp / e-mail)</button>' : ''}${!['devis','acompte'].includes(inv.kind)?'<button class="btn d" data-a="delete">Supprimer cette pièce</button>':''}
      ${['avoir','bl','acompte'].includes(inv.kind)||inv.documentMode==='test' ? '' : '<button class="btn p" data-a="av">Créer un avoir / corriger</button>'}<div class="card"><b>Historique des opérations</b><div style="margin-top:8px;max-height:180px;overflow:auto">${[...(inv.auditTrail || []).map(x => ({ at: x.at, action: x.action, detail: x.detail || '' })), ...(inv.modifie || []).map(x => ({ at: x.at, action: 'Modification enregistrée (ancienne version)', detail: `Ancien montant : ${x.ancienTTC ?? '—'} MAD · Ancienne date : ${x.ancienneDate || '—'}` }))].sort((a,b) => String(b.at).localeCompare(String(a.at))).map(x => `<p style="margin:5px 0;font-size:12px"><b>${esc(x.action)}</b> · ${esc(x.at ? new Date(x.at).toLocaleString('fr-FR') : 'Date inconnue')}<br>${esc(x.detail || '')}</p>`).join('') || '<small>Aucun historique détaillé disponible pour ce document antérieur à cette version.</small>'}</div></div><button class="btn" data-a="x">Fermer</button></div>`);
    m.el.addEventListener('click', async e => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; m.close();
      if (a === 'dl') downloadPdf([inv], `${inv.number}.pdf`); if (a === 'sh') showPdf([inv], `${inv.number}.pdf`, { onSent: reload });
      if (a === 'sd') shareDirect(inv, { onSent: reload });
      if (a === 'se') { await markSent([inv], 'manuel'); await reload(); toast('Marquée envoyée.'); }
      if (a === 'un') { await unmarkSent([inv]); await reload(); toast('Marquée non envoyée.'); }
      if (a === 'delete') { await deleteDocs([inv], 'Supprimer'); }
      if (a === 'rl') openRelances({ only: `${inv.entrepreneurId}|${inv.clientId || inv.client.nom}`, includeDue: true, onChange: reload });
      if (a === 'av') openAvoir(inv.id, reload);
      if (a === 'ed') {
        if (all.some(x => x.kind === 'avoir' && x.avoirDe === inv.id)) return toast('Cette facture a un avoir : modification impossible (supprimez l\'avoir d\'abord).', true);
        if (inv.kind === 'commerciale') { setPrefill({ mode: 'edit', id: inv.id }); location.hash = '#commerciale'; } else editSimple(inv.id, reload);
      }
    });
  }
  $('list').onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const id = b.dataset.v || b.dataset.share || b.dataset.pay || b.dataset.more, inv = all.find(i => i.id === id);
    if (b.dataset.v) showPdf([inv], `${inv.number}.pdf`, { onSent: reload }); if (b.dataset.share) shareDirect(inv, { onSent: reload }); if (b.dataset.pay) openPayments(inv.id, reload); if (b.dataset.more) more(inv);
  };
  $('csv').onclick = () => {
    const rows = scope().map(i => ({ number: i.number, ent: nm(i), ei: i.entrepreneur.ice, cl: i.client.nom, ci: i.client.ice, mois: MONTHS[i.month - 1], an: i.year, montant: Number(i.montant).toFixed(2), reste: i.kind === 'avoir' ? '' : solde(i, all).reste.toFixed(2), statut: STATUS_LABELS[st(i)][0], env: i.envoyee ? `Envoyée ${dateText(i.envoyee.at) || 'date inconnue'}` : 'À envoyer', ech: i.echeance || '', cree: createdDate(i) }));
    if (!rows.length) return toast('Rien à exporter.', true);
    download('historique-factures.csv', toCSV(rows, [['number', 'Numéro'], ['ent', 'Entreprise'], ['ei', 'ICE entreprise'], ['cl', 'Client'], ['ci', 'ICE client'], ['mois', 'Mois'], ['an', 'Année'], ['montant', 'Montant MAD'], ['reste', 'Reste à payer'], ['statut', 'Statut'], ['env', 'Envoi'], ['ech', 'Échéance'], ['cree', 'Date de création']].map(([key, label]) => ({ key, label }))));
  };
  $('cnt').onclick = async () => {
    const names = new Map(all.map(i => [i.entrepreneurId, nm(i)])); (await db.getAll('entrepreneurs')).forEach(e => names.set(e.id, `${e.nom} ${e.prenom || ''}`.trim()));
    const cs = (await db.getAll('counters')).sort((a, b) => a.key.localeCompare(b.key));
    const m = modal('Compteurs de numérotation', cs.length ? `<div class="tw"><table style="min-width:0"><thead><tr><th>Entreprise</th><th>Série / mois</th><th>Dernier n°</th></tr></thead><tbody>${cs.map(c => { const [id, ym] = c.key.split('|'); return `<tr><td>${esc(names.get(id) || id)}</td><td>${esc(ym)}</td><td>${String(c.value).padStart(3, '0')}</td></tr>`; }).join('')}</tbody></table></div><div class="foot"><button class="btn" id="cx">Fermer</button></div>` : '<p>Aucun compteur.</p><div class="foot"><button class="btn" id="cx">Fermer</button></div>');
    m.el.querySelector('#cx').onclick = m.close;
  };
}
