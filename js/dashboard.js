import * as db from './database.js';
import { esc } from './ui.js';
import { stockData } from './stock.js';
import { stockStatus } from './stock-logic.js';
import { fmtMAD, fmtDate, MONTHS, pad, solde, payStatus } from './invoice-logic.js';
export async function renderDashboard(root) {
  const [es, cs, gs, inv] = await Promise.all(['entrepreneurs', 'clients', 'groups', 'invoices'].map(db.getAll));
  const total = inv.reduce((s, i) => s + Number(i.montant), 0), by = {};
  inv.forEach(i => { const k = `${i.year}-${pad(i.month)}`; by[k] = (by[k] || 0) + 1; });
  const months = Object.entries(by).sort().slice(-12), max = Math.max(1, ...months.map(m => m[1]));
  const last = inv.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8);
  const sd = await stockData(), stockCards = sd.length ? `<div class="stat"><b>${fmtMAD(sd.reduce((t, x) => t + x.valeur, 0))} MAD</b><span>Valeur du stock</span></div><div class="stat"><b>${sd.filter(x => stockStatus(x.qty, x.a.seuil) !== 'ok').length}</b><span>Articles en alerte stock</span></div>` : '';
  const dues = inv.filter(i => i.kind !== 'avoir').map(i => ({ i, reste: solde(i, inv).reste, s: payStatus(i, inv) })), aEnc = dues.reduce((t, x) => t + Math.max(x.reste, 0), 0), lates = dues.filter(x => x.s === 'retard');
  const payCards = `<div class="stat"><b>${fmtMAD(aEnc)} MAD</b><span>À encaisser</span></div><div class="stat"><b class="${lates.length ? 'warn' : ''}">${lates.length}</b><span>Factures en retard (${fmtMAD(lates.reduce((t, x) => t + x.reste, 0))} MAD)</span></div>`;
  const st = (n, l) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`;
  root.innerHTML = `<div class="stats">${st(es.length, 'Entreprises')}${st(cs.length, 'Clients')}${st(inv.length, 'Factures')}${st(fmtMAD(total) + ' MAD', 'Montant total facturé')}${st(gs.filter(g => g.actif !== 'non').length, 'Groupes actifs')}${payCards}${stockCards}</div>
  <div class="card"><h3>Factures par mois</h3>${months.length ? months.map(([k, n]) => `<div class="barrow"><span style="width:110px">${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}</span><i style="width:${n / max * 60}%"></i><b>${n}</b></div>`).join('') : '<div class="empty">Aucune facture pour le moment.</div>'}</div>
  <div class="card"><h3>Dernières factures générées</h3>${last.length ? `<div class="tw"><table style="min-width:0"><tbody>${last.map(i => `<tr><td>${esc(i.number)}</td><td>${esc(i.entrepreneur.nom)} ${esc(i.entrepreneur.prenom)}</td><td>${esc(i.client.nom)}</td><td>${fmtMAD(i.montant)} MAD</td><td>${fmtDate(i.createdAt.slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">—</div>'}</div>`;
}
