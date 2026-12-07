// Logique pure (sans DOM ni base) : périodes, clés anti-doublon, numéros, montants.
export const MONTHS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
export const pad = (n, l = 2) => String(n).padStart(l, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// montant du groupe = montant PAR facture ; jours = nombre de jours PAR facture.
export function periodsFor(type, y, m) {
  const L = new Date(y, m, 0).getDate();
  const mi = { slice: 'mi', start: iso(y, m, 1), end: iso(y, m, 15) };
  const fin = { slice: 'fin', start: iso(y, m, 16), end: iso(y, m, L) };
  const un = { slice: 'unique', start: iso(y, m, 1), end: iso(y, m, L) };
  return ({ 'mi-fin': [mi, fin], mi: [mi], fin: [fin], unique: [un] })[type] || [];
}
export const dupKey = d => [d.entrepreneurId, d.clientId, d.groupId, d.year, d.month, d.slice].join('|');
export const formatNumber = (y, m, n, prefix = 'F') => `${prefix}-${y}-${pad(m)}-${pad(n, 3)}`;
export const fmtMAD = n => { const [i, d] = Number(n).toFixed(2).split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + d; };
export const fmtDate = s => s.split('-').reverse().join('/');
export const monthsRange = (y, m, count) => Array.from({ length: count }, (_, i) => { const t = (m - 1) + i; return { y: y + Math.floor(t / 12), m: (t % 12) + 1 }; });
export const parseMonth = v => { const [y, m] = String(v).split('-').map(Number); return { y, m }; };
const pick = (o, ks) => Object.fromEntries(ks.map(k => [k, o[k] ?? '']));

// Date de facture : mi-mois = le 14 ou le 15 ; fin de mois = dernier jour, ou le 14/15 du mois suivant.
export function invoiceDate(slice, y, m, { dateMi = '15', dateFin = 'last' } = {}) {
  if (slice === 'mi') return iso(y, m, Number(dateMi));
  if (dateFin === 'last') return iso(y, m, new Date(y, m, 0).getDate());
  return iso(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, Number(dateFin));
}

export function makeDrafts(e, c, g, y, m, opt = {}) {
  return periodsFor(g.type, y, m).map(p => ({
    entrepreneurId: e.id, clientId: c.id, groupId: g.id, year: y, month: m, slice: p.slice,
    periodStart: p.start, periodEnd: p.end, date: invoiceDate(p.slice, y, m, opt), description: g.description,
    jours: Number(g.jours), montant: Number(g.montant), prixUnitaire: Math.round(g.montant / g.jours * 100) / 100,
    entrepreneur: pick(e, ['nom','prenom','ice','adresse','telephone','email','identifiantFiscal','registreCommerce','taxeProfessionnelle','cnss','numeroAE','cin','rib','typeEntreprise']),
    client: pick(c, ['nom','ice','identifiantFiscal','registreCommerce','adresse','telephone','email']),
  }));
}

export const fmtPlain = n => Number(n).toFixed(2);

// Montant en lettres (français), ex. 3000 -> "TROIS MILLE dirhams"
const U = ['zéro','un','deux','trois','quatre','cinq','six','sept','huit','neuf','dix','onze','douze','treize','quatorze','quinze','seize','dix-sept','dix-huit','dix-neuf'];
const T = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
function b100(n, fin) {
  if (n < 20) return U[n];
  const t = Math.floor(n / 10), u = n % 10;
  if (t === 7) return 'soixante' + (u === 1 ? ' et ' : '-') + U[10 + u];
  if (t === 9) return 'quatre-vingt-' + U[10 + u];
  if (t === 8) return u ? 'quatre-vingt-' + U[u] : (fin ? 'quatre-vingts' : 'quatre-vingt');
  return u === 0 ? T[t] : T[t] + (u === 1 ? ' et ' : '-') + U[u];
}
function b1000(n, fin) {
  const h = Math.floor(n / 100), r = n % 100;
  if (!h) return b100(r, fin);
  if (h === 1) return 'cent' + (r ? ' ' + b100(r, fin) : '');
  return U[h] + ' cent' + (r ? ' ' + b100(r, fin) : (fin ? 's' : ''));
}
export function enLettres(n) {
  if (n === 0) return 'zéro';
  const m = Math.floor(n / 1e6), k = Math.floor((n % 1e6) / 1000), r = n % 1000, out = [];
  if (m) out.push(b1000(m, false) + ' million' + (m > 1 ? 's' : ''));
  if (k) out.push(k === 1 ? 'mille' : b1000(k, false) + ' mille');
  if (r) out.push(b1000(r, true));
  return out.join(' ');
}
export function montantEnLettres(amount) {
  const t = Math.round(Number(amount) * 100), dh = Math.floor(t / 100), c = t % 100;
  let s = enLettres(dh).toUpperCase() + (dh > 1 ? ' dirhams' : ' dirham');
  if (c) s += ' et ' + enLettres(c).toUpperCase() + (c > 1 ? ' centimes' : ' centime');
  return s;
}

// ---- Facture commerciale : articles, TVA par ligne, HT / TVA par taux / TTC ----
export const parties = (e, c) => ({ entrepreneur: pick(e, ['nom','prenom','ice','adresse','telephone','email','identifiantFiscal','registreCommerce','taxeProfessionnelle','cnss','numeroAE','cin','rib','typeEntreprise']), client: pick(c, ['nom','ice','identifiantFiscal','registreCommerce','adresse','telephone','email']) });
const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
// Chaque ligne : HT = quantité x prix HT (arrondi 2 déc.). TVA calculée par taux sur la base HT de ce taux. TTC = HT + TVA.
export function computeTotals(lines, { exonere = false } = {}) {
  const ls = lines.map(l => ({ ...l, totalHT: r2(l.quantite * l.prixHT) }));
  const totalHT = r2(ls.reduce((s, l) => s + l.totalHT, 0)), by = {};
  if (!exonere) for (const l of ls) { const k = Number(l.tva) || 0; by[k] = r2((by[k] || 0) + l.totalHT); }
  const tva = Object.keys(by).map(Number).sort((a, b) => b - a).map(rate => ({ rate, base: by[rate], amount: r2(by[rate] * rate / 100) }));
  const totalTVA = r2(tva.reduce((s, t) => s + t.amount, 0));
  return { lines: ls, totalHT, tva, totalTVA, totalTTC: r2(totalHT + totalTVA) };
}

// ---- Paiements, avoirs, partage, rapports ----
export const todayISO = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export function addDays(iso, n) { const d = new Date(iso + 'T12:00:00'), p = k => String(k).padStart(2, '0'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }

// Solde = montant - avoirs - paiements (les avoirs ont un montant négatif et un totalTTC positif)
export function solde(inv, all) {
  const av = all.filter(a => a.kind === 'avoir' && a.avoirDe === inv.id).reduce((s, a) => s + Math.abs(Number(a.montant)), 0);
  const paye = (inv.paiements || []).reduce((s, p) => s + Number(p.montant), 0), net = r2(Number(inv.montant) - av);
  return { net, avoirs: r2(av), paye: r2(paye), reste: r2(net - paye) };
}
export function payStatus(inv, all, today = todayISO()) {
  if (inv.kind === 'avoir') return 'avoir';
  const s = solde(inv, all);
  if (s.net <= 0.005 && s.avoirs > 0) return 'annulee';
  if (s.reste <= 0.005) return 'payee';
  if (inv.echeance && inv.echeance < today) return 'retard';
  return s.paye > 0.005 ? 'partielle' : 'impayee';
}
export const STATUS_LABELS = { payee: ['Payée', 'ok'], partielle: ['Partielle', 'warn'], impayee: ['À payer', ''], retard: ['En retard', 'warn'], avoir: ['Avoir', ''], annulee: ['Annulée (avoir)', ''] };

export function waNumber(tel) {
  let d = String(tel || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('0')) d = '212' + d.slice(1);
  return d;
}
export function shareMessage(inv) {
  const label = inv.kind === 'avoir' ? "l'avoir" : inv.kind === 'bl' ? 'le bon de livraison' : inv.kind === 'devis' ? 'le devis' : inv.kind === 'acompte' ? 'la facture d’acompte' : 'la facture';
  const who = `${inv.entrepreneur.nom} ${inv.entrepreneur.prenom || ''}`.trim();
  return `Bonjour, veuillez trouver ci-joint ${label} N° ${inv.number} du ${fmtDate(inv.date)}${inv.montant !== undefined ? ` d'un montant de ${fmtPlain(Math.abs(inv.montant))} MAD` : ''}. Cordialement, ${who}.`;
}
export const waLink = inv => `https://wa.me/${waNumber(inv.client.telephone)}?text=${encodeURIComponent(shareMessage(inv))}`;
export const mailLink = inv => `mailto:${inv.client.email || ''}?subject=${encodeURIComponent(`${inv.kind === 'avoir' ? 'Avoir' : inv.kind === 'bl' ? 'Bon de livraison' : inv.kind === 'devis' ? 'Devis' : inv.kind === 'acompte' ? 'Facture d’acompte' : 'Facture'} ${inv.number}`)}&body=${encodeURIComponent(shareMessage(inv))}`;

// Rapports : agrège les factures (hors BL) entre deux mois « AAAA-MM » inclus. Les avoirs comptent en négatif.
export function aggregate(all, from, to) {
  const inv = all.filter(i => !['bl','devis','acompte'].includes(i.kind) && i.date.slice(0, 7) >= from && i.date.slice(0, 7) <= to), rows = [], months = {}, tvaRates = {}, clients = {};
  const tot = { n: 0, ht: 0, tva: 0, ttc: 0, paye: 0, reste: 0 };
  for (const i of inv) {
    const sg = i.kind === 'avoir' ? -1 : 1, structured = i.kind === 'commerciale' || i.kind === 'avoir';
    const ht = sg * (structured ? i.totalHT : Number(i.montant)), tva = sg * (structured ? i.totalTVA : 0), ttc = sg * (structured ? i.totalTTC : Number(i.montant));
    const s = i.kind === 'avoir' ? { paye: 0, reste: 0 } : solde(i, all), key = i.date.slice(0, 7), cn = i.client.nom;
    rows.push({ inv: i, ht: r2(ht), tva: r2(tva), ttc: r2(ttc), paye: s.paye, reste: i.kind === 'avoir' ? 0 : s.reste, statut: payStatus(i, all) });
    const m = months[key] ||= { n: 0, ht: 0, tva: 0, ttc: 0 }; m.n++; m.ht = r2(m.ht + ht); m.tva = r2(m.tva + tva); m.ttc = r2(m.ttc + ttc);
    if (structured && !i.exonere) for (const t of i.tva) { const r = tvaRates[t.rate] ||= { base: 0, amount: 0 }; r.base = r2(r.base + sg * t.base); r.amount = r2(r.amount + sg * t.amount); }
    else { const r = tvaRates.exo ||= { base: 0, amount: 0 }; r.base = r2(r.base + ht); }
    const c = clients[cn] ||= { n: 0, ttc: 0, paye: 0, reste: 0 }; c.n++; c.ttc = r2(c.ttc + ttc); c.paye = r2(c.paye + s.paye); c.reste = r2(c.reste + (i.kind === 'avoir' ? 0 : s.reste));
    tot.n++; tot.ht = r2(tot.ht + ht); tot.tva = r2(tot.tva + tva); tot.ttc = r2(tot.ttc + ttc); tot.paye = r2(tot.paye + s.paye); tot.reste = r2(tot.reste + (i.kind === 'avoir' ? 0 : s.reste));
  }
  return { rows, months, tvaRates, clients, tot };
}
