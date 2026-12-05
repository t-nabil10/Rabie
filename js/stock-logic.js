// Logique pure du stock : quantités, coût moyen pondéré (CMP), valorisation, statut.
export const MOVE_LABELS = { entree: 'Entrée', sortie: 'Sortie', inventaire: 'Inventaire', retour: 'Retour (facture supprimée)' };
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100, r3 = n => Math.round((n + Number.EPSILON) * 1000) / 1000;

// Rejoue les mouvements d'un article dans l'ordre chronologique.
// Entrée : le CMP est recalculé. Sortie / inventaire / retour : au CMP courant (le CMP ne change pas).
export function timeline(article, moves) {
  const ms = moves.filter(m => m.articleId === article.id).sort((a, b) => `${a.date}${a.createdAt || ''}`.localeCompare(`${b.date}${b.createdAt || ''}`));
  let qty = 0, cmp = Number(article.prixAchat) || 0; const rows = [];
  for (const m of ms) {
    const d = Number(m.qty);
    if (m.type === 'entree' && d > 0) {
      const cost = m.coutUnitaire === undefined || m.coutUnitaire === '' || m.coutUnitaire === null ? cmp : Number(m.coutUnitaire);
      cmp = qty > 0 ? (qty * cmp + d * cost) / (qty + d) : cost;
    }
    qty = r3(qty + d);
    rows.push({ ...m, qtyAfter: qty, cmpAfter: r2(cmp) });
  }
  return { rows, qty, cmp: r2(cmp), valeur: r2(Math.max(qty, 0) * cmp) };
}
export const stockStatus = (qty, seuil) => qty <= 0 ? 'rupture' : (Number(seuil) > 0 && qty <= Number(seuil) ? 'bas' : 'ok');
