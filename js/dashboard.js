import * as db from './database.js';
import { esc } from './ui.js';
import { stockData } from './stock.js';
import { stockStatus } from './stock-logic.js';
import { fmtMAD, fmtDate, MONTHS, pad, solde, payStatus, aggregate, todayISO } from './invoice-logic.js';
import { openRelances } from './relances.js';
export async function renderDashboard(root) {
  const [es, cs, gs, inv] = await Promise.all(['entrepreneurs', 'clients', 'groups', 'invoices'].map(db.getAll));
  const total = inv.reduce((s, i) => s + Number(i.montant), 0), by = {};
  inv.forEach(i => { const k = `${i.year}-${pad(i.month)}`; by[k] = (by[k] || 0) + 1; });
  const months = Object.entries(by).sort().slice(-12), max = Math.max(1, ...months.map(m => m[1]));
  const last = inv.slice().sort((a, b) => String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || ''))).slice(0, 8);
  const sd = await stockData(), stockCards = sd.length ? `<div class="stat"><b>${fmtMAD(sd.reduce((t, x) => t + x.valeur, 0))} MAD</b><span>Valeur du stock</span></div><div class="stat"><b>${sd.filter(x => stockStatus(x.qty, x.a.seuil) !== 'ok').length}</b><span>Articles en alerte stock</span></div>` : '';
  const dues = inv.filter(i => i.kind !== 'avoir').map(i => ({ i, reste: solde(i, inv).reste, s: payStatus(i, inv) })), aEnc = dues.reduce((t, x) => t + Math.max(x.reste, 0), 0), lates = dues.filter(x => x.s === 'retard');
  const payCards = `<div class="stat"><b>${fmtMAD(aEnc)} MAD</b><span>À encaisser</span></div><div class="stat"><b class="${lates.length ? 'warn' : ''}">${lates.length}</b><span>Factures en retard (${fmtMAD(lates.reduce((t, x) => t + x.reste, 0))} MAD)</span></div>`;
  const st = (n, l) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`;
  root.innerHTML = `<div class="stats">${st(es.length, 'Entreprises')}${st(cs.length, 'Clients')}${st(inv.length, 'Factures')}${st(fmtMAD(total) + ' MAD', 'Montant total facturé')}${st(gs.filter(g => g.actif !== 'non').length, 'Groupes actifs')}${payCards}${st(inv.filter(i => i.kind !== 'avoir' && !i.envoyee).length, 'Documents à envoyer')}${stockCards}</div>
  <div class="card"><h3>Factures par mois</h3>${months.length ? months.map(([k, n]) => `<div class="barrow"><span style="width:110px">${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}</span><i style="width:${n / max * 60}%"></i><b>${n}</b></div>`).join('') : '<div class="empty">Aucune facture pour le moment.</div>'}</div>
  <div class="card"><h3>Dernières factures générées</h3>${last.length ? `<div class="tw"><table style="min-width:0"><tbody>${last.map(i => `<tr><td>${esc(i.number)}</td><td>${esc(i.entrepreneur.nom)} ${esc(i.entrepreneur.prenom)}</td><td>${esc(i.client.nom)}</td><td>${fmtMAD(i.montant)} MAD</td><td>${fmtDate(String(i.createdAt || i.date || '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">—</div>'}</div>`;
  // ---- Relance des impayés ----
  if (lates.length) root.querySelector('.stats').insertAdjacentHTML('afterend', `<div class="card" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span style="flex:1;min-width:200px"><b class="warn">${lates.length}</b> facture(s) en retard de paiement (${fmtMAD(lates.reduce((t, x) => t + x.reste, 0))} MAD).</span><button class="btn p" id="drel">Relancer les clients</button></div>`);
  root.querySelector('#drel')?.addEventListener('click', () => openRelances({ onChange: () => renderDashboard(root) }));

  // ---- Tableau de bord par entreprise ----
  const t = todayISO(), Y = t.slice(0, 4), PER = { month: ['Mois en cours', t.slice(0, 7), t.slice(0, 7)], year: ['Année en cours', Y + '-01', Y + '-12'], all: ['Toute la période', '0000-00', '9999-99'] };
  root.insertAdjacentHTML('beforeend', `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h3 style="margin:0">Par entreprise</h3><select id="dper" aria-label="Période" style="max-width:220px">${Object.entries(PER).map(([k, [l]]) => `<option value="${k}"${k === 'year' ? ' selected' : ''}>${l}</option>`).join('')}</select></div><div class="tw" id="dent" style="margin-top:10px"></div></div>`);
  const drawEnt = () => {
    const [, from, to] = PER[root.querySelector('#dper').value], A = aggregate(inv, from, to), by = new Map();
    for (const r of A.rows) {
      const k = r.inv.entrepreneurId, x = by.get(k) || { name: `${r.inv.entrepreneur.nom} ${r.inv.entrepreneur.prenom || ''}`.trim(), n: 0, ttc: 0, paye: 0, reste: 0, retard: 0 };
      x.n++; x.ttc += r.ttc; x.paye += r.paye; x.reste += r.reste; if (r.statut === 'retard') x.retard += r.reste; by.set(k, x);
    }
    const L = [...by.values()].sort((a, b) => b.ttc - a.ttc), T = L.reduce((a, x) => ({ n: a.n + x.n, ttc: a.ttc + x.ttc, paye: a.paye + x.paye, reste: a.reste + x.reste, retard: a.retard + x.retard }), { n: 0, ttc: 0, paye: 0, reste: 0, retard: 0 });
    const R = 'style="text-align:right;white-space:nowrap"', row = (n, x, tag = 'td') => `<tr><${tag}>${esc(n)}</${tag}><${tag} ${R}>${x.n}</${tag}><${tag} ${R}>${fmtMAD(x.ttc)}</${tag}><${tag} ${R}>${fmtMAD(x.paye)}</${tag}><${tag} ${R}>${fmtMAD(x.reste)}</${tag}><${tag} ${R} class="${x.retard > 0.005 ? 'warn' : ''}">${fmtMAD(x.retard)}</${tag}></tr>`;
    root.querySelector('#dent').innerHTML = L.length ? `<table style="min-width:640px"><thead><tr><th>Entreprise</th><th ${R}>Documents</th><th ${R}>CA TTC</th><th ${R}>Encaissé</th><th ${R}>Reste à encaisser</th><th ${R}>Dont en retard</th></tr></thead><tbody>${L.map(x => row(x.name, x)).join('')}${L.length > 1 ? row('Total', T, 'th') : ''}</tbody></table><p style="color:var(--muted);font-size:13px">CA net d'avoirs, hors bons de livraison. Montants en MAD.</p>` : '<div class="empty">Aucun document sur cette période.</div>';
  };
  drawEnt(); root.querySelector('#dper').onchange = drawEnt;

  // ---- Nouvel utilisateur : renvoi vers l'aide ----
  if (!es.length) root.insertAdjacentHTML('afterbegin', `<div class="card" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span style="flex:1;min-width:220px">👋 <b>Bienvenue !</b> Commencez par ajouter une entreprise, un client et un groupe, puis générez votre première facture.</span><a class="btn p" href="#aide">Guide de démarrage</a></div>`);

  // ---- Rappel : export comptable du mois précédent ----
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  const prev = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, ex = (await db.get('settings', 'exportCompta'))?.value, nPrev = inv.filter(i => i.kind !== 'bl' && i.date.slice(0, 7) === prev).length;
  if (nPrev && !(ex && ex.month >= prev)) {
    root.insertAdjacentHTML('afterbegin', `<div class="card" id="exb" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span style="flex:1;min-width:220px">📦 <b>Export comptable de ${MONTHS[d.getMonth()]} ${d.getFullYear()}</b> : ${nPrev} document(s), pas encore exporté.</span><a class="btn p" href="#rapports">Préparer l'export</a><button class="btn" id="exskip">Ignorer</button></div>`);
    root.querySelector('#exskip').onclick = async () => { await db.put('settings', { key: 'exportCompta', value: { month: prev, skipped: true, at: new Date().toISOString() } }); root.querySelector('#exb').remove(); };
  }
}
