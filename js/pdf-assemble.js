// Assemblage des PDF par entreprise : tri, regroupement, noms de fichiers lisibles, ZIP. Partagé par l'historique, la génération en masse et l'export comptable.
import { renderInvoices } from './pdf-generator.js';
import { makeZip } from './zip.js';
import { download } from './csv.js';

export const nmOf = i => `${i.entrepreneur.nom} ${i.entrepreneur.prenom || ''}`.trim();
export const safe = s => String(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_');
export const sortDocs = a => a.slice().sort((x, y) => nmOf(x).localeCompare(nmOf(y)) || x.date.localeCompare(y.date) || x.number.localeCompare(y.number));
export const pdfBytes = invs => renderInvoices(invs);

// Période couverte par les documents : « 2026-12 » ou « 2026-11_a_2026-12 » (d'après la date de facture).
export function period(docs) { const ms = docs.map(i => i.date.slice(0, 7)).sort(); return ms[0] === ms[ms.length - 1] ? ms[0] : `${ms[0]}_a_${ms[ms.length - 1]}`; }
export const assembledName = (docs, ext = 'pdf') => `Facturation_${period(docs)}_par-entreprise.${ext}`;
export const folderZipName = docs => `Facturation_${period(docs)}_dossiers-par-entreprise.zip`;
export const entrepriseFile = g => `${safe(g.name)}_${period(g.invs)}.pdf`;

// [[id, { name, ice, invs }]] trié par nom d'entreprise
export function groupByEntreprise(docs) {
  const m = new Map();
  for (const i of docs) { const g = m.get(i.entrepreneurId) ?? { name: nmOf(i), ice: i.entrepreneur.ice, invs: [] }; g.invs.push(i); m.set(i.entrepreneurId, g); }
  return [...m.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name));
}
export const totalOf = invs => Math.round(invs.reduce((s, i) => s + Number(i.montant), 0) * 100) / 100;

// Fichiers du ZIP « un PDF assemblé par entreprise »
export const zipFilesPerEntreprise = docs => groupByEntreprise(docs).map(([, g]) => ({ name: entrepriseFile(g), data: pdfBytes(sortDocs(g.invs)) }));

export function saveZip(name, files) {
  const used = new Set();
  files = files.map(f => { let n = f.name, k = 1; while (used.has(n)) n = f.name.replace(/(\.[^.]+)?$/, `-${++k}$1`); used.add(n); return { ...f, name: n }; });
  download(name, makeZip(files), 'application/zip');
}
