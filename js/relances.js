// Relances d'impayés : une relance par client et par entreprise (toutes ses factures en retard dans un seul message WhatsApp / e-mail).
import * as db from './database.js';
import { esc, toast, modal } from './ui.js';
import { fmtMAD, fmtDate, todayISO, solde, payStatus, waNumber } from './invoice-logic.js';

export const DEFAULT_TPL = "Bonjour {client},\nSauf erreur de notre part, les factures suivantes restent impayées :\n{liste}\nTotal à régler : {total} MAD.\nMerci de procéder au règlement dès que possible. Cordialement, {entreprise}.";
const getTpl = async () => (await db.get('settings', 'relanceTpl'))?.value || DEFAULT_TPL;
const daysLate = e => e && e < todayISO() ? Math.floor((new Date(todayISO()) - new Date(e)) / 864e5) : 0;
const r2 = n => Math.round(n * 100) / 100;
const who = e => `${e.nom} ${e.prenom || ''}`.trim();

// Groupes à relancer : par défaut les factures EN RETARD ; includeDue ajoute les factures impayées non encore échues.
export function buildGroups(all, { includeDue = false } = {}) {
  const g = new Map();
  for (const i of all) {
    if (i.kind === 'avoir' || i.kind === 'bl') continue;
    const s = payStatus(i, all); if (s !== 'retard' && !(includeDue && (s === 'impayee' || s === 'partielle'))) continue;
    const reste = solde(i, all).reste, late = daysLate(i.echeance), k = `${i.entrepreneurId}|${i.clientId || i.client.nom}`;
    const x = g.get(k) || { key: k, ent: i.entrepreneur, client: i.client, clientId: i.clientId, invs: [], total: 0, maxLate: 0, last: '' };
    x.invs.push({ inv: i, reste, late }); x.total = r2(x.total + reste); x.maxLate = Math.max(x.maxLate, late);
    const lr = (i.relances || []).slice(-1)[0] || ''; if (lr > x.last) x.last = lr; g.set(k, x);
  }
  return [...g.values()].sort((a, b) => b.maxLate - a.maxLate || b.total - a.total);
}
export function relanceMessage(tpl, g) {
  const liste = g.invs.map(({ inv, reste, late }) => `- ${inv.number} du ${fmtDate(inv.date)} : ${fmtMAD(reste)} MAD${late ? ` (échue depuis ${late} j)` : ''}`).join('\n');
  return tpl.split('{client}').join(g.client.nom).split('{liste}').join(liste).split('{total}').join(fmtMAD(g.total)).split('{entreprise}').join(who(g.ent));
}
// Enregistre la relance sur chaque facture concernée (date du jour) : on sait ce qui a déjà été relancé.
async function record(g) { for (const { inv } of g.invs) await db.put('invoices', { ...inv, relances: [...(inv.relances || []), todayISO()] }); }

// only : clé de groupe (relance d'une seule facture / d'un seul client depuis l'historique). onChange : rafraîchit l'écran appelant.
export async function openRelances({ only = '', includeDue = false, onChange } = {}) {
  let all = await db.getAll('invoices'); const clients = new Map((await db.getAll('clients')).map(c => [c.id, c]));
  const tpl0 = await getTpl();
  const m = modal('Relances d\'impayés', `<p style="color:var(--muted);margin-top:0">Un message par client avec toutes ses factures concernées. WhatsApp et e-mail s'ouvrent avec le message prêt à envoyer.</p>
    <label class="chk"><input type="checkbox" id="rd" ${includeDue ? 'checked' : ''}> Inclure aussi les factures impayées non encore échues</label>
    <div id="rl"></div>
    <details style="margin-top:10px"><summary>Modèle du message</summary><textarea id="rt" rows="7" style="margin-top:6px"></textarea>
    <p style="color:var(--muted);font-size:13px;margin:4px 0">Mots remplacés automatiquement : {client} {liste} {total} {entreprise}</p>
    <div class="bar"><button class="btn s" id="rsave">Enregistrer le modèle</button><button class="btn s" id="rdef">Modèle par défaut</button></div></details>
    <div class="foot"><button class="btn" id="rx">Fermer</button></div>`);
  m.el.style.maxWidth = '860px';
  const $ = id => m.el.querySelector('#' + id); $('rt').value = tpl0; $('rx').onclick = m.close;
  let groups = [];
  const draw = () => {
    groups = buildGroups(all, { includeDue: $('rd').checked }).filter(g => !only || g.key === only);
    $('rl').innerHTML = groups.length ? `<div class="tw"><table style="min-width:0"><thead><tr><th>Client</th><th style="text-align:right">Factures</th><th style="text-align:right">Total dû</th><th>Retard</th></tr></thead><tbody>${groups.map((g, k) => {
      const tel = waNumber(clients.get(g.clientId)?.telephone || g.client.telephone);
      return `<tr><td>${esc(g.client.nom)}<br><small style="color:var(--muted)">${esc(who(g.ent))}</small></td><td style="text-align:right">${g.invs.length}</td><td style="text-align:right;white-space:nowrap">${fmtMAD(g.total)} MAD</td><td class="${g.maxLate ? 'warn' : ''}">${g.maxLate ? g.maxLate + ' j' : '—'}</td></tr>
        <tr><td colspan="4" class="act" style="border-top:0"><small style="color:var(--muted)">Dernière relance : ${g.last ? fmtDate(g.last) : 'jamais'}</small><br><button class="btn s p" data-wa="${k}" ${tel ? '' : 'disabled title="Aucun téléphone enregistré pour ce client"'}>WhatsApp</button> <button class="btn s" data-ml="${k}">E-mail</button> <button class="btn s" data-cp="${k}">Copier</button></td></tr>`; }).join('')}</tbody></table></div>`
      : '<div class="empty">Aucune facture à relancer. 🎉</div>';
  };
  draw(); $('rd').onchange = draw;
  $('rsave').onclick = async () => { await db.put('settings', { key: 'relanceTpl', value: $('rt').value.trim() || DEFAULT_TPL }); toast('Modèle enregistré.'); };
  $('rdef').onclick = () => { $('rt').value = DEFAULT_TPL; };
  m.el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const k = b.dataset.wa ?? b.dataset.ml ?? b.dataset.cp; if (k === undefined) return; const g = groups[+k]; if (!g) return;
    const msg = relanceMessage($('rt').value, g);
    if (b.dataset.wa !== undefined) window.open(`https://wa.me/${waNumber(clients.get(g.clientId)?.telephone || g.client.telephone)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener'); // ouvert tout de suite (geste de l'utilisateur)
    else if (b.dataset.ml !== undefined) location.href = `mailto:${clients.get(g.clientId)?.email || g.client.email || ''}?subject=${encodeURIComponent('Relance : factures impayées')}&body=${encodeURIComponent(msg)}`;
    else { try { await navigator.clipboard.writeText(msg); toast('Message copié.'); } catch { toast('Copie impossible : sélectionnez le texte manuellement.', true); return; } }
    await record(g); all = await db.getAll('invoices'); draw(); onChange?.();
  });
}
