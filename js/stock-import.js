// Import du stock depuis un fichier Excel (.xlsx) ou CSV : création / mise à jour des articles + quantités.
import * as db from './database.js';
import { esc, toast, modal } from './ui.js';
import { today } from './forms.js';
import { parseCSV, toCSV, download } from './csv.js';
import { readXlsx } from './xlsx-reader.js';
import { timeline } from './stock-logic.js';

const RATES = [20, 14, 10, 7, 0];
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIASES = { ref: ['reference', 'ref', 'code', 'codearticle', 'sku'], designation: ['designation', 'article', 'libelle', 'nom', 'produit', 'description'], unite: ['unite', 'unit', 'uom'],
  prixVente: ['prixventeht', 'prixdeventeht', 'prixvente', 'prixdevente', 'pvht', 'pv', 'prixht'], tva: ['tva', 'tauxtva'], prixAchat: ['prixachat', 'prixdachat', 'coutachat', 'coutunitaire', 'cout', 'pa'],
  seuil: ['seuil', 'seuilalerte', 'seuildalerte', 'stockminimum', 'stockmin', 'minimum'], quantite: ['quantite', 'qte', 'stock', 'stockactuel', 'quantiteenstock'] };
const toNum = v => { const t = String(v ?? '').replace(/\s/g, '').replace(',', '.'); return t === '' ? undefined : Number(t); };

export function downloadStockTemplate() {
  const cols = ['Référence', 'Désignation', 'Unité', 'Prix de vente HT', 'TVA', "Prix d'achat", "Seuil d'alerte", 'Quantité'].map((label, i) => ({ key: 'c' + i, label }));
  download('modele-import-stock.csv', toCSV([{ c0: 'A1', c1: 'Ordinateur portable 15 pouces', c2: 'pièce', c3: 4500, c4: 20, c5: 3200, c6: 5, c7: 12 }], cols));
}

// Transforme les lignes brutes (tableaux) en lignes validées. Pure : testable.
export function parseStockRows(raw) {
  const head = (raw[0] || []).map(norm), idx = {};
  const FALLBACK = { designation: /designation|libelle|produit|^article/, prixVente: /vente/, prixAchat: /achat|cout/, seuil: /seuil|minimum/, quantite: /quantit|^qte|^stock/, tva: /tva/, unite: /^unit/, ref: /^ref|^code/ };
  const taken = new Set();
  for (const [k, al] of Object.entries(ALIASES)) { const i = head.findIndex(h => al.includes(h)); if (i >= 0) { idx[k] = i; taken.add(i); } }
  for (const [k, re] of Object.entries(FALLBACK)) if (idx[k] === undefined) { const i = head.findIndex((h, j) => !taken.has(j) && re.test(h)); if (i >= 0) { idx[k] = i; taken.add(i); } }  // « Prix de vente HT », « Seuil d'alerte »…
  if (idx.designation === undefined) throw new Error('Colonne « Désignation » introuvable (en-têtes attendus : Référence, Désignation, Unité, Prix de vente HT, TVA, Prix d\'achat, Seuil, Quantité).');
  const rows = [];
  raw.slice(1).forEach((r, n) => {
    if (!r.some(x => String(x).trim() !== '')) return;
    const o = { ligne: n + 2, errors: [] }, g = k => idx[k] === undefined ? undefined : String(r[idx[k]] ?? '').trim();
    o.ref = g('ref') || ''; o.designation = g('designation') || ''; o.unite = g('unite') || '';
    for (const k of ['prixVente', 'prixAchat', 'seuil', 'quantite', 'tva']) { const t = g(k); if (t === undefined || t === '') continue; const v = toNum(t); if (Number.isNaN(v) || (k !== 'quantite' && v < 0)) o.errors.push(`« ${k} » invalide (${t})`); else o[k] = v; }
    if (!o.designation) o.errors.push('désignation vide');
    if (o.tva !== undefined && !RATES.includes(o.tva)) o.errors.push(`TVA ${o.tva} % non gérée (20, 14, 10, 7, 0)`);
    rows.push(o);
  });
  return { rows, hasQty: idx.quantite !== undefined };
}
const key = a => (a.ref || '').toLowerCase() || '#' + a.designation.toLowerCase();

export async function openStockImport(file, onDone) {
  let raw;
  try {
    if (/\.xlsx$/i.test(file.name)) raw = await readXlsx(await file.arrayBuffer());
    else { const objs = parseCSV(await file.text()); if (!objs.length) throw new Error('Le fichier est vide.'); const h = Object.keys(objs[0]); raw = [h, ...objs.map(o => h.map(k => o[k]))]; }
  } catch (e) { return toast(e.message, true); }
  let parsed; try { parsed = parseStockRows(raw); } catch (e) { return toast(e.message, true); }
  const { rows, hasQty } = parsed, [arts, moves] = await Promise.all([db.getAll('articles'), db.getAll('stockMoves')]);
  const pool = new Map(arts.map(a => [key(a), a])), cur = Object.fromEntries(arts.map(a => [a.id, timeline(a, moves).qty]));
  const valid = rows.filter(r => !r.errors.length), bad = rows.filter(r => r.errors.length), seen = new Set(pool.keys()); let nNew = 0, nUpd = 0;
  for (const r of valid) { const k = key(r); if (seen.has(k)) nUpd++; else { nNew++; seen.add(k); } }
  const m = modal(`Importer ${file.name}`, `<p><b>${rows.length}</b> ligne(s) lue(s) : <b class="ok">${nNew}</b> nouvel(le)(s) article(s), <b>${nUpd}</b> à mettre à jour, <b class="${bad.length ? 'warn' : ''}">${bad.length}</b> ignorée(s).</p>
    ${bad.length ? `<div class="err" style="margin:0 0 10px">${bad.slice(0, 5).map(r => `Ligne ${r.ligne} : ${esc(r.errors.join(', '))}`).join('<br>')}${bad.length > 5 ? `<br>… et ${bad.length - 5} autre(s)` : ''}</div>` : ''}
    ${hasQty ? `<p style="margin-bottom:4px"><b>Que faire de la colonne Quantité ?</b></p><label class="chk"><input type="radio" name="qm" value="add" checked> Ajouter au stock (entrée de stock, au prix d'achat indiqué)</label>
      <label class="chk"><input type="radio" name="qm" value="set"> Définir comme stock compté (inventaire : corrige l'écart des articles existants)</label><label class="chk"><input type="radio" name="qm" value="none"> Ne pas toucher aux quantités</label>` : '<p style="color:var(--muted)">Aucune colonne Quantité : seuls les articles sont créés ou mis à jour.</p>'}
    <div class="foot"><button class="btn" id="ix">Annuler</button><button class="btn p" id="iok" ${valid.length ? '' : 'disabled'}>Importer ${valid.length} ligne(s)</button></div>`);
  m.el.querySelector('#ix').onclick = m.close;
  m.el.querySelector('#iok').onclick = async () => {
    const mode = hasQty ? m.el.querySelector('input[name=qm]:checked').value : 'none'; let created = 0, updated = 0, mv = 0; const pool2 = new Map(pool);
    for (const r of valid) {
      const k = key(r), old = pool2.get(k), isNew = !old, patch = { designation: r.designation };
      if (r.ref) patch.ref = r.ref; if (r.unite) patch.unite = r.unite; for (const f of ['prixVente', 'prixAchat', 'seuil', 'tva']) if (r[f] !== undefined) patch[f] = r[f];
      const a = await db.put('articles', isNew ? { ref: '', unite: 'pièce', prixVente: 0, tva: 20, prixAchat: 0, seuil: 0, ...patch } : { ...old, ...patch });
      pool2.set(k, a); if (isNew) { created++; cur[a.id] = 0; } else updated++;
      if (mode !== 'none' && r.quantite !== undefined) {
        const cost = r.prixAchat ?? a.prixAchat ?? 0;
        if (mode === 'add' || isNew) { if (r.quantite > 0) { await db.put('stockMoves', { articleId: a.id, type: 'entree', qty: r.quantite, coutUnitaire: cost, date: today(), source: 'import', note: `Import ${file.name}` }); cur[a.id] += r.quantite; mv++; } }
        else { const diff = Math.round((r.quantite - cur[a.id]) * 1000) / 1000; if (diff) { await db.put('stockMoves', { articleId: a.id, type: 'inventaire', qty: diff, date: today(), source: 'import', note: `Import ${file.name} : stock compté ${r.quantite}` }); cur[a.id] += diff; mv++; } }
      }
    }
    m.close(); toast(`Import terminé : ${created} article(s) créé(s), ${updated} mis à jour, ${mv} mouvement(s) de stock.`); await onDone?.();
  };
}
