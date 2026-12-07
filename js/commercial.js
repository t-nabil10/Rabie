import * as db from './database.js';
import { esc, toast, confirmDlg } from './ui.js';
import { stockMap, applyInvoiceStock, adjustStockForEdit } from './stock.js';
import { computeTotals, fmtPlain, montantEnLettres, addDays } from './invoice-logic.js';
import { createCommercial, updateCommercial, showPdf, getDelai, getModel, modelSelectHTML } from './invoices.js';

let PREFILL = null;
export const setPrefill = p => { PREFILL = p; };
export const takePrefill = () => { const p = PREFILL; PREFILL = null; return p; };
const DEFAULT_RATES = [20, 14, 10, 7, 0];
const full = e => `${e.nom} ${e.prenom}`.trim();
const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

export async function renderCommercial(root) {
  const es = (await db.getAll('entrepreneurs')).sort((a, b) => full(a).localeCompare(full(b))), cs = (await db.getAll('clients')).sort((a, b) => a.nom.localeCompare(b.nom));
  if (!es.length || !cs.length) {
    const li = (n, l, h) => `<li class="${n ? 'ok' : 'warn'}">${n ? '✓' : '✗'} <b>${n}</b> ${l} ${n ? '' : `— <a href="#${h}">ajouter</a>`}</li>`;
    root.innerHTML = `<div class="card"><p><b>Il manque encore des éléments pour créer une facture commerciale :</b></p><ul style="list-style:none;padding:0;line-height:2">${li(es.length, 'entreprise(s)', 'entrepreneurs')}${li(cs.length, 'client(s)', 'clients')}</ul></div>`; return;
  }
  const logos = (await db.get('settings', 'logos'))?.value || [];
  const savedRates=(await db.get('settings','accounting_vat_rates'))?.value;
  const arts = (await db.getAll('articles')).sort((a, b) => a.designation.localeCompare(b.designation)), sm = await stockMap();
  const pf = takePrefill(), delai = await getDelai(); let editInv = null, bl = null;
  if (pf?.mode === 'edit') editInv = await db.get('invoices', pf.id); if (pf?.mode === 'bl') bl = await db.get('bl', pf.id);
  const RATES=[...new Set([...(Array.isArray(savedRates)&&savedRates.length?savedRates:DEFAULT_RATES),...arts.map(a=>Number(a.tva)).filter(Number.isFinite),...(editInv?.lines||[]).map(l=>Number(l.tva)).filter(Number.isFinite)])].sort((a,b)=>b-a);
  root.innerHTML = `<form class="card" id="f">${editInv ? `<div class="card" style="background:#fff8e6"><b>Modification de la facture ${esc(editInv.number)}</b> — le numéro et les paiements enregistrés sont conservés ; l'ancien montant est gardé dans l'historique des modifications.</div>` : ''}${bl ? `<div class="card" style="background:#eef6ff"><b>Facturation du bon de livraison ${esc(bl.number)}</b> — la sortie de stock a déjà été faite à la livraison (case décochée). Complétez les prix si besoin.</div>` : ''}<div class="fg">
    <div><label for="e">Entreprise</label><select id="e">${es.map(e => `<option value="${e.id}">${esc(full(e))}</option>`).join('')}</select></div>
    <div><label for="c">Client</label><select id="c">${cs.map(c => `<option value="${c.id}">${esc(c.nom)}</option>`).join('')}</select></div>
    <div><label for="d">Date de facture</label><input id="d" type="date" value="${today()}" required></div>
    <div><label for="x">TVA</label><select id="x"><option value="tva">Soumis à TVA (taux par article)</option><option value="exo">Exonéré de TVA (auto-entrepreneur)</option></select></div>
    <div><label for="ec">Échéance (facultatif)</label><input id="ec" type="date"></div>${!editInv ? '<div><label for="documentMode">Type de document</label><select id="documentMode"><option value="real">Réel — document officiel</option><option value="test">Test — supprimable</option></select></div>' : ''}
    <div><label for="lg">Logo</label><select id="lg">${logos.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}<option value="ae">Logo auto-entrepreneur</option><option value="none">Aucun logo</option></select></div>
    ${modelSelectHTML(await getModel(), 'md')}
    ${arts.length ? '<div class="full"><label class="chk"><input type="checkbox" id="sk" checked> Sortir automatiquement du stock les articles du catalogue (décochez pour cette facture si besoin)</label></div>' : ''}
    <div class="full"><label for="p">Conditions de paiement (facultatif)</label><input id="p" placeholder="Ex. Paiement à 30 jours par virement"></div></div>
    <h3 style="margin:16px 0 8px">Articles</h3>
    <div class="tw"><table id="lines" style="min-width:680px"><thead><tr><th>Désignation</th><th>Quantité</th><th>Prix unitaire HT</th><th class="c-tva">TVA</th><th style="text-align:right">Montant HT</th><th></th></tr></thead><tbody></tbody></table></div>
    <div class="bar" style="margin-top:10px"><button type="button" class="btn" id="addl">+ Ajouter un article</button></div>
    <div id="tot" class="card" style="background:#f8fafc;margin:12px 0"></div>
    <div class="err" id="err" role="alert"></div><div class="foot"><button class="btn p">${editInv ? 'Enregistrer les modifications' : 'Générer et prévisualiser'}</button></div></form>`;
  const $ = id => root.querySelector('#' + id), body = root.querySelector('#lines tbody');
  const row = () => `<tr><td>${arts.length ? `<select class="l-a" aria-label="Article du stock"><option value="">Article libre (hors catalogue)</option>${arts.map(a => `<option value="${a.id}">${esc(a.ref ? a.ref + ' — ' : '')}${esc(a.designation)}</option>`).join('')}</select>` : ''}<input class="l-d" placeholder="Désignation de l'article" aria-label="Désignation"><small class="l-s" style="color:var(--muted)"></small></td><td><input class="l-q" type="number" min="0" step="0.01" value="1" aria-label="Quantité"></td>
    <td><input class="l-p" type="number" min="0" step="0.01" aria-label="Prix unitaire HT"></td><td class="c-tva"><select class="l-t" aria-label="TVA">${RATES.map(r => `<option value="${r}">${r} %</option>`).join('')}</select></td>
    <td class="l-ht" style="text-align:right;white-space:nowrap">0.00</td><td><button type="button" class="btn s d rm" aria-label="Supprimer l'article">✕</button></td></tr>`;
  const read = () => [...body.rows].map(r => ({ designation: r.querySelector('.l-d').value.trim(), quantite: Number(r.querySelector('.l-q').value), prixHT: Number(r.querySelector('.l-p').value), pVide: r.querySelector('.l-p').value === '', tva: Number(r.querySelector('.l-t').value), articleId: r.querySelector('.l-a')?.value || '', tr: r }));
  function recalc() {
    const exo = $('x').value === 'exo'; $('lines').classList.toggle('exo', exo);
    const rows = read(), t = computeTotals(rows.map(l => ({ quantite: l.quantite || 0, prixHT: l.prixHT || 0, tva: l.tva })), { exonere: exo });
    t.lines.forEach((l, i) => { rows[i].tr.querySelector('.l-ht').textContent = fmtPlain(l.totalHT); });
    $('tot').innerHTML = `Total HT : <b>${fmtPlain(t.totalHT)} MAD</b>` + (exo ? ' · TVA exonérée' : t.tva.map(x => ` · TVA ${x.rate} % : <b>${fmtPlain(x.amount)}</b>`).join('')) +
      `<br><span style="font-size:18px">Total ${exo ? 'à payer' : 'TTC'} : <b>${fmtPlain(t.totalTTC)} MAD</b></span><br><small style="color:var(--muted)">${esc(montantEnLettres(t.totalTTC))}</small>`;
  }
  const add = () => { body.insertAdjacentHTML('beforeend', row()); recalc(); };
  $('addl').onclick = () => { add(); body.lastElementChild.querySelector('.l-d').focus(); };
  body.addEventListener('change', e => {
    if (!e.target.classList.contains('l-a')) return; const tr = e.target.closest('tr'), a = arts.find(x => x.id === e.target.value), hint = tr.querySelector('.l-s');
    if (a) { tr.querySelector('.l-d').value = a.designation; tr.querySelector('.l-p').value = a.prixVente ?? ''; if (RATES.includes(Number(a.tva))) tr.querySelector('.l-t').value = a.tva; const st = sm[a.id]; hint.textContent = st ? `Stock disponible : ${String(st.qty).replace('.', ',')} ${a.unite || ''}` : ''; } else hint.textContent = '';
    recalc();
  });
  body.addEventListener('input', recalc); $('x').onchange = recalc;
  const syncCompanyTax = () => { const ent = es.find(x => x.id === $('e').value); const ae = ent?.typeEntreprise === 'auto-entrepreneur'; $('x').value = ae ? 'exo' : 'tva'; $('x').disabled = ae || !!editInv; $('x').title = ae ? 'Auto-entrepreneur : TVA non applicable dans le cadre du régime.' : ''; recalc(); };
  $('e').addEventListener('change', syncCompanyTax);
  body.addEventListener('click', e => { if (e.target.closest('.rm') && body.rows.length > 1) { e.target.closest('tr').remove(); recalc(); } });
  const setRow = (tr, l) => { tr.querySelector('.l-d').value = l.designation || ''; tr.querySelector('.l-q').value = l.quantite ?? 1; tr.querySelector('.l-p').value = l.prixHT ?? ''; if (RATES.includes(Number(l.tva))) tr.querySelector('.l-t').value = l.tva; const sel = tr.querySelector('.l-a'); if (sel && l.articleId) sel.value = l.articleId; };
  $('d').addEventListener('change', () => { if (delai > 0 && !editInv) $('ec').value = addDays($('d').value, delai); });
  if (editInv) {
    $('e').value = editInv.entrepreneurId; $('e').disabled = true; $('c').value = editInv.clientId; $('d').value = editInv.date; $('x').value = editInv.exonere ? 'exo' : 'tva'; $('lg').value = editInv.logoId || 'ae'; $('md').value = editInv.model || 'pro'; $('p').value = editInv.conditions || ''; $('ec').value = editInv.echeance || '';
    if ($('sk')) $('sk').checked = !!editInv.stockOut; editInv.lines.forEach(l => { add(); setRow(body.lastElementChild, l); });
  } else if (bl) {
    $('e').value = bl.entrepreneurId; $('c').value = bl.clientId; if ($('sk')) $('sk').checked = false; $('ec').value = delai > 0 ? addDays($('d').value, delai) : '';
    bl.lines.forEach(l => { const a = arts.find(x => x.id === l.articleId); add(); setRow(body.lastElementChild, { designation: l.designation, quantite: l.quantite, prixHT: a?.prixVente, tva: a?.tva, articleId: l.articleId }); });
  } else { add(); $('ec').value = delai > 0 ? addDays($('d').value, delai) : ''; }
  if (editInv) $('x').disabled = true; else syncCompanyTax();
  recalc();
  $('f').onsubmit = async ev => {
    ev.preventDefault(); const err = $('err'); err.textContent = '';
    const rows = read().filter(l => l.designation || !l.pVide);
    if (!rows.length) { err.textContent = 'Ajoutez au moins un article.'; return; }
    for (const [i, l] of rows.entries()) {
      if (!l.designation) { err.textContent = `Article ${i + 1} : la désignation est obligatoire.`; return; }
      if (!(l.quantite > 0)) { err.textContent = `Article ${i + 1} : la quantité doit être supérieure à 0.`; return; }
      if (l.pVide || !(l.prixHT >= 0)) { err.textContent = `Article ${i + 1} : indiquez le prix unitaire HT.`; return; }
    }
    const exo = $('x').value === 'exo', sk = !!$('sk')?.checked, lines = rows.map(({ designation, quantite, prixHT, tva, articleId }) => ({ designation, quantite, prixHT, tva: exo ? 0 : tva, ...(articleId ? { articleId } : {}) }));
    if (sk) {
      const need = {}; for (const l of lines) if (l.articleId) need[l.articleId] = (need[l.articleId] || 0) + l.quantite;
      const oldQ = {}; if (editInv?.stockOut) for (const l of editInv.lines) if (l.articleId) oldQ[l.articleId] = (oldQ[l.articleId] || 0) + Number(l.quantite);
      const av = id => (sm[id]?.qty ?? 0) + (oldQ[id] || 0), short = Object.entries(need).filter(([id, n]) => n > av(id)).map(([id, n]) => `${arts.find(a => a.id === id)?.designation} (disponible ${av(id)}, demandé ${n})`);
      if (short.length && !(await confirmDlg('Stock insuffisant : ' + short.join(' ; ') + '. Créer la facture quand même ? Le stock deviendra négatif.', 'Créer quand même'))) return;
    }
    const payload = { e: es.find(x => x.id === $('e').value), c: cs.find(x => x.id === $('c').value), date: $('d').value, lines, exonere: exo, conditions: $('p').value.trim(), logoId: $('lg').value, model: $('md').value, stockOut: sk && lines.some(l => l.articleId), documentMode: $('documentMode')?.value || editInv?.documentMode || 'real', echeance: $('ec').value };
    if (editInv) {
      const inv = await updateCommercial(editInv, payload); await adjustStockForEdit(editInv, inv);
      toast(`Facture ${inv.number} modifiée.`); showPdf([inv], `${inv.number}.pdf`); location.hash = '#historique'; return;
    }
    const inv = await createCommercial(payload); if (inv.stockOut && inv.documentMode !== 'test') await applyInvoiceStock(inv);
    if (bl) await db.put('bl', { ...bl, factureId: inv.id, factureNumero: inv.number });
    toast(`Facture ${inv.number} créée.`); showPdf([inv], `${inv.number}.pdf`); renderCommercial(root);
  };
}
