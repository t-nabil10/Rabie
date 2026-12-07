// Bons de livraison : articles et quantités (sans prix), sortie de stock automatique, facturation du BL.
import { reserveDocumentNumber } from './numbering.js';
import * as db from './database.js';
import { esc, toast, confirmDlg, modal } from './ui.js';
import { today } from './forms.js';
import { pad, formatNumber, fmtDate, parties } from './invoice-logic.js';
import { showPdf, getCity } from './invoices.js';
import { stockMap, sortieLines, restockLines, askRestock } from './stock.js';
import { setPrefill } from './commercial.js';

const full = e => `${e.nom} ${e.prenom || ''}`.trim();

export async function createBL({ e, c, date, lines, observations, logoId, stockOut }) {
  const [y, m] = date.split('-').map(Number);
  const used = new Set((await db.getAll('bl')).filter(b => b.entrepreneurId === e.id).map(b => b.number));
  const number = await reserveDocumentNumber({ entrepreneurId: e.id, date, series: 'BL', usedNumbers: [...used] });
  const bl = await db.put('bl', { kind: 'bl', number, date, year: y, month: m, entrepreneurId: e.id, clientId: c.id, ...parties(e, c), lines, observations: observations || '', logoId: logoId || 'ae', stockOut: !!stockOut, city: await getCity() });
  if (bl.stockOut) await sortieLines(bl.lines, { date, source: 'bl', refId: bl.id, note: `BL ${number}` });
  return bl;
}

export async function renderBL(root) {
  const list = async () => {
    const bls = (await db.getAll('bl')).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    root.innerHTML = `<div class="bar"><button class="btn p" id="nb">Nouveau bon de livraison</button></div><div class="tw">${bls.length ? `<table style="min-width:820px"><thead><tr><th>N°</th><th>Date</th><th>Entreprise</th><th>Client</th><th>Lignes</th><th>Statut</th><th></th></tr></thead><tbody>${bls.map(b => `<tr><td>${esc(b.number)}</td><td>${fmtDate(b.date)}</td><td>${esc(full(b.entrepreneur))}</td><td>${esc(b.client.nom)}</td><td>${b.lines.length}</td><td class="${b.factureNumero ? 'ok' : ''}">${b.factureNumero ? 'Facturé : ' + esc(b.factureNumero) : 'À facturer'}</td>
      <td class="act"><button class="btn s" data-v="${b.id}">Consulter</button> ${b.factureNumero ? '' : `<button class="btn s" data-f="${b.id}">Facturer</button> `}<button class="btn s d" data-d="${b.id}">Supprimer</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Aucun bon de livraison. Cliquez sur « Nouveau bon de livraison ».</div>'}</div>`;
    root.querySelector('#nb').onclick = form;
    root.querySelector('.tw').onclick = async e => {
      const b = e.target.closest('button'); if (!b) return; const bl = bls.find(x => x.id === (b.dataset.v || b.dataset.f || b.dataset.d));
      if (b.dataset.v) showPdf([bl], `${bl.number}.pdf`);
      if (b.dataset.f) { setPrefill({ mode: 'bl', id: bl.id }); location.hash = '#commerciale'; }
      if (b.dataset.d) {
        if (bl.factureNumero || bl.factureId) return toast('Ce bon de livraison a déjà été facturé. Supprimez/corrigez d’abord la facture liée ; aucune suppression effectuée.', true);
        const reason = await new Promise(resolve => { const m=modal('Motif de suppression', `<p>Suppression du bon de livraison <b>${esc(bl.number)}</b>.</p><label for="bl-delete-reason">Motif obligatoire *</label><textarea id="bl-delete-reason" rows="3" maxlength="300" placeholder="Ex. Mauvaise quantité / mauvais client…"></textarea><div class="foot"><button class="btn" data-x="0">Annuler</button><button class="btn d" id="bl-delete-ok" disabled data-x="1">Supprimer</button></div>`); const inp=m.el.querySelector('#bl-delete-reason'),ok=m.el.querySelector('#bl-delete-ok');inp.oninput=()=>ok.disabled=inp.value.trim().length<5;m.el.addEventListener('click',ev=>{const x=ev.target.closest('[data-x]');if(x&&!x.disabled){const v=inp.value.trim();m.close();resolve(x.dataset.x==='1'?v:null);}}); });
        if (!reason) return;
        if (bl.stockOut) { const restore = await askRestock(bl); if (!restore) return toast('Suppression annulée : remise en stock nécessaire pour garder les quantités exactes.', true); await restockLines(bl.lines, `Annulation BL ${bl.number} — ${reason}`, 'annulation-bl'); }
        const rec=await db.get('settings','document_deletion_log'),log=rec?.value||[];log.push({id:crypto.randomUUID(),at:new Date().toISOString(),store:'bl',documentId:bl.id,number:bl.number,kind:'bl',reason,documentSnapshot:{date:bl.date,client:bl.client?.nom||'',lines:bl.lines||[]}});await db.put('settings',{key:'document_deletion_log',value:log.slice(-2000)});
        await db.del('bl', bl.id); toast('Bon de livraison supprimé. Motif conservé et stock remis à jour.'); list();
      }
    };
  };

  async function form() {
    const es = (await db.getAll('entrepreneurs')).sort((a, b) => full(a).localeCompare(full(b))), cs = (await db.getAll('clients')).sort((a, b) => a.nom.localeCompare(b.nom));
    if (!es.length || !cs.length) return toast("Créez d'abord au moins une entreprise et un client.", true);
    const logos = (await db.get('settings', 'logos'))?.value || [], arts = (await db.getAll('articles')).sort((a, b) => a.designation.localeCompare(b.designation)), sm = await stockMap();
    root.innerHTML = `<form class="card" id="f"><div class="fg"><div><label for="e">Entreprise</label><select id="e">${es.map(e => `<option value="${e.id}">${esc(full(e))}</option>`).join('')}</select></div>
      <div><label for="c">Client</label><select id="c">${cs.map(c => `<option value="${c.id}">${esc(c.nom)}</option>`).join('')}</select></div><div><label for="d">Date de livraison</label><input id="d" type="date" value="${today()}" required></div>
      <div><label for="lg">Logo</label><select id="lg">${logos.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}<option value="ae">Logo auto-entrepreneur</option><option value="none">Aucun logo</option></select></div>
      ${arts.length ? '<div class="full"><label class="chk"><input type="checkbox" id="sk" checked> Sortir automatiquement du stock les articles du catalogue</label></div>' : ''}
      <div class="full"><label for="ob">Observations (facultatif)</label><input id="ob"></div></div>
      <h3 style="margin:16px 0 8px">Articles livrés</h3><div class="tw"><table id="lines" style="min-width:560px"><thead><tr><th>Désignation</th><th>Quantité</th><th>Unité</th><th></th></tr></thead><tbody></tbody></table></div>
      <div class="bar" style="margin-top:10px"><button type="button" class="btn" id="addl">+ Ajouter un article</button></div><div class="err" id="err" role="alert"></div>
      <div class="foot"><button type="button" class="btn" id="back">Retour</button><button class="btn p">Créer le bon de livraison</button></div></form>`;
    const $ = id => root.querySelector('#' + id), body = root.querySelector('#lines tbody');
    const row = () => `<tr><td>${arts.length ? `<select class="l-a" aria-label="Article du stock"><option value="">Article libre (hors catalogue)</option>${arts.map(a => `<option value="${a.id}">${esc(a.ref ? a.ref + ' — ' : '')}${esc(a.designation)}</option>`).join('')}</select>` : ''}<input class="l-d" placeholder="Désignation" aria-label="Désignation"><small class="l-s" style="color:var(--muted);display:block"></small></td>
      <td><input class="l-q" type="number" min="0" step="0.001" value="1" aria-label="Quantité"></td><td><input class="l-u" placeholder="pièce" aria-label="Unité"></td><td><button type="button" class="btn s d rm" aria-label="Supprimer">✕</button></td></tr>`;
    $('addl').onclick = () => body.insertAdjacentHTML('beforeend', row()); $('addl').click();
    $('back').onclick = list;
    body.addEventListener('change', e => { if (!e.target.classList.contains('l-a')) return; const tr = e.target.closest('tr'), a = arts.find(x => x.id === e.target.value); if (a) { tr.querySelector('.l-d').value = a.designation; tr.querySelector('.l-u').value = a.unite || ''; tr.querySelector('.l-s').textContent = `Stock disponible : ${sm[a.id]?.qty ?? 0}`; } else tr.querySelector('.l-s').textContent = ''; });
    body.addEventListener('click', e => { if (e.target.closest('.rm') && body.rows.length > 1) e.target.closest('tr').remove(); });
    $('f').onsubmit = async ev => {
      ev.preventDefault(); const err = $('err'); err.textContent = '';
      const lines = [...body.rows].map(r => ({ designation: r.querySelector('.l-d').value.trim(), quantite: Number(r.querySelector('.l-q').value), unite: r.querySelector('.l-u').value.trim(), articleId: r.querySelector('.l-a')?.value || '' })).filter(l => l.designation || l.articleId);
      if (!lines.length) { err.textContent = 'Ajoutez au moins un article.'; return; }
      for (const [i, l] of lines.entries()) { if (!l.designation) { err.textContent = `Article ${i + 1} : désignation obligatoire.`; return; } if (!(l.quantite > 0)) { err.textContent = `Article ${i + 1} : quantité supérieure à 0 requise.`; return; } }
      const clean = lines.map(({ articleId, ...l }) => ({ ...l, ...(articleId ? { articleId } : {}) })), sk = !!$('sk')?.checked;
      if (sk) {
        const need = {}; for (const l of clean) if (l.articleId) need[l.articleId] = (need[l.articleId] || 0) + l.quantite;
        const short = Object.entries(need).filter(([id, n]) => n > (sm[id]?.qty ?? 0)).map(([id, n]) => `${arts.find(a => a.id === id)?.designation} (disponible ${sm[id]?.qty ?? 0}, demandé ${n})`);
        if (short.length && !(await confirmDlg('Stock insuffisant : ' + short.join(' ; ') + '. Créer quand même ? Le stock deviendra négatif.', 'Créer quand même'))) return;
      }
      const bl = await createBL({ e: es.find(x => x.id === $('e').value), c: cs.find(x => x.id === $('c').value), date: $('d').value, lines: clean, observations: $('ob').value.trim(), logoId: $('lg').value, stockOut: sk && clean.some(l => l.articleId) });
      toast(`Bon de livraison ${bl.number} créé.`); await list(); showPdf([bl], `${bl.number}.pdf`);
    };
  }
  await list();
}
