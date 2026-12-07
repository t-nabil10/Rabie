import * as db from './database.js';
import { dupKey, formatNumber, pad, computeTotals, parties, addDays, waLink, mailLink, shareMessage } from './invoice-logic.js';
import { renderInvoices, previewCanvases } from './pdf-generator.js';
import { modal, esc, toast } from './ui.js';
import { download } from './csv.js';
import { reserveDocumentNumber } from './numbering.js';

export const DEFAULT_LEGAL = "Facture établie par auto-entrepreneur - Exonérée de TVA (Art. 91 CGI)";
export const getDateOpts = async () => ({ dateMi: (await db.get('settings', 'dateMi'))?.value || '15', dateFin: (await db.get('settings', 'dateFin'))?.value || 'last' });
export const dateSelectsHTML = o => `<div><label for="dm">Date des factures mi-mois</label><select id="dm"><option value="14"${o.dateMi === '14' ? ' selected' : ''}>le 14</option><option value="15"${o.dateMi === '15' ? ' selected' : ''}>le 15</option></select></div>
  <div><label for="df">Date des factures fin de mois</label><select id="df"><option value="last"${o.dateFin === 'last' ? ' selected' : ''}>dernier jour du mois</option><option value="14"${o.dateFin === '14' ? ' selected' : ''}>le 14 du mois suivant</option><option value="15"${o.dateFin === '15' ? ' selected' : ''}>le 15 du mois suivant</option></select></div>`;
export const getModel = async () => (await db.get('settings', 'model'))?.value || 'classique';
export const MODEL_LIST = [['classique', 'Classique'], ['pro', 'Pro (bandeau marine)'], ['simple', 'Simple (épuré, noir et blanc)'], ['modern', 'Moderne (cartes et turquoise)']];
export const modelSelectHTML = (m, id = 'md') => `<div><label for="${id}">Modèle de facture</label><select id="${id}">${MODEL_LIST.map(([k, l]) => `<option value="${k}"${m === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
export const getShowPeriod = async () => (await db.get('settings', 'showPeriod'))?.value || 'non';
export const getDelai = async () => { const v = (await db.get('settings', 'delaiPaiement'))?.value; return v === undefined || v === '' ? 30 : Number(v); };
export const getCity = async () => (await db.get('settings', 'city'))?.value || 'Casablanca';
export const getLegal = async () => (await db.get('settings', 'legal'))?.value ?? DEFAULT_LEGAL;

// Crée les factures : ignore les doublons, attribue des numéros chronologiques par entreprise et par mois.
// Le compteur est écrit AVANT la facture : un numéro attribué n'est jamais réutilisé, même après suppression.
export async function createInvoices(drafts, { model } = {}) {
  model = model || await getModel(); const showPeriod = await getShowPeriod(), delai = await getDelai();
  const legal = await getLegal(), city = await getCity(), all = await db.getAll('invoices');
  const keys = new Set(all.map(dupKey)), used = new Set(all.map(i => `${i.entrepreneurId}|${i.number}`));
  const created = [], skipped = [];
  for (const d of [...drafts].sort((a, b) => a.date.localeCompare(b.date))) {
    if (keys.has(dupKey(d))) { skipped.push(d); continue; }
    const [dy, dm] = d.date.split('-').map(Number); // le numéro suit le mois de la DATE de facture
    const number = await reserveDocumentNumber({ entrepreneurId: d.entrepreneurId, date: d.date, series: 'F', usedNumbers: [...used].filter(x => x.startsWith(`${d.entrepreneurId}|`)).map(x => x.slice(String(d.entrepreneurId).length + 1)) });
    const issuedAt = new Date().toISOString();
    created.push(await db.put('invoices', { ...d, number, legal, city, model, showPeriod, issuedAt, auditTrail: [{ at: issuedAt, action: 'Création et émission', detail: `Facture ${number} créée` }], echeance: delai > 0 ? addDays(d.date, delai) : '' }));
    keys.add(dupKey(d)); used.add(`${d.entrepreneurId}|${number}`);
  }
  return { created, skipped };
}

// Suppression avec motif. Les brouillons comptables automatiques sont retirés ;
// les écritures déjà validées restent traçables et reçoivent une contre-écriture brouillon.
async function reconcileDeletedDocumentAccounting(inv, reason) {
  const rec = await db.get('settings', 'accounting_entries');
  const entries = rec?.value || [];
  const related = entries.filter(e => e.sourceId === inv.id || e.sourceInvoiceId === inv.id || e.id === `auto-${inv.id}` || e.id.startsWith(`auto-pay-${inv.id}-`));
  const keep = entries.filter(e => !related.includes(e));
  for (const old of related) {
    if (old.status !== 'validée') continue;
    const now = new Date().toISOString();
    const lines = (old.lines || []).map(l => ({ ...l, debit: Number(l.credit || 0), credit: Number(l.debit || 0) }));
    keep.push({ ...old, status: 'validée', deletedSource: true, deletionReason: reason, updatedAt: now });
    keep.push({ id: `reversal-delete-${old.id}-${crypto.randomUUID()}`, sourceId: `deletion:${inv.id}`, sourceNumber: inv.number || '', date: now.slice(0,10), journal: old.journal || 'OD', description: `Contrepassation suppression ${inv.number || ''} — Motif : ${reason}`, companyId: inv.entrepreneurId || '', company: `${inv.entrepreneur?.nom || ''} ${inv.entrepreneur?.prenom || ''}`.trim(), status: 'brouillon', auto: false, reversalOf: old.id, deletionReason: reason, lines, debit: Number(old.credit || 0), credit: Number(old.debit || 0), createdAt: now, updatedAt: now });
  }
  if (related.length) await db.put('settings', { key: 'accounting_entries', value: keep });
}

export async function deleteInvoices(invs, reason = '') {
  if (!invs.length) return false;
  reason = String(reason || '').trim();
  if (reason.length < 5) { toast('Le motif de suppression est obligatoire (5 caractères minimum).', true); return false; }
  if (invs.some(i => ['devis','acompte'].includes(i.kind))) { toast('Les devis et factures d’acompte liés nécessitent une procédure dédiée ; aucune suppression effectuée.', true); return false; }
  const ids = new Set(invs.map(i => i.id));
  const all = await db.getAll('invoices');
  if (invs.some(i => i.kind !== 'avoir' && all.some(a => a.kind === 'avoir' && a.avoirDe === i.id && !ids.has(a.id)))) { toast('Supprimez aussi l’avoir lié, ou conservez la facture. Aucune suppression effectuée.', true); return false; }
  if (invs.some(i => i.sourceDevisId || i.devisId)) { toast('Cette facture provient d’un devis : suppression bloquée pour préserver la chaîne commerciale.', true); return false; }
  for (const inv of invs) await reconcileDeletedDocumentAccounting(inv, reason);
  const logRec = await db.get('settings', 'document_deletion_log');
  const log = logRec?.value || [];
  const now = new Date().toISOString();
  log.push(...invs.map(inv => ({ id: crypto.randomUUID(), at: now, store: 'invoices', documentId: inv.id, number: inv.number || '', kind: inv.kind || 'facture', reason, documentSnapshot: { date: inv.date, amount: inv.totalTTC ?? inv.montant ?? 0, client: inv.client?.nom || '', company: inv.entrepreneur?.nom || '' } })));
  await db.put('settings', { key: 'document_deletion_log', value: log.slice(-2000) });
  await db.delMany('invoices', [...ids]);
  return true;
}
export const deleteInvoice = (inv, reason) => deleteInvoices([inv], reason);

// Statut « envoyée » : { at, via } posé sur la facture (ou le BL). Synchronisé comme le reste des données.
const storeOf = inv => inv.kind === 'bl' ? 'bl' : 'invoices';
export async function markSent(invs, via = 'manuel') { if (invs.some(i=>i.documentMode==='test')) { toast('Un document de test ne peut pas être marqué comme envoyé.', true); return false; } const at = new Date().toISOString(); for (const i of invs) await db.put(storeOf(i), { ...i, envoyee: { at, via }, auditTrail: [...(i.auditTrail || []), { at, action: 'Envoi', detail: `Document marqué envoyé (${via})` }] }); }
export async function unmarkSent(invs) { for (const i of invs) { const { envoyee, ...rest } = i; const at = new Date().toISOString(); await db.put(storeOf(i), { ...rest, auditTrail: [...(i.auditTrail || []), { at, action: 'Statut d’envoi modifié', detail: 'Document marqué non envoyé' }] }); } }

export const pdfBlob = invs => new Blob([renderInvoices(invs)], { type: 'application/pdf' });
export const downloadPdf = (invs, name) => download(name, pdfBlob(invs), 'application/pdf');

// Téléphones et tablettes (Android Chrome, iPhone, iPad) : pas de visionneuse PDF intégrée à la page → aperçu dessiné par l'application.
const noInlinePdf = () => navigator.pdfViewerEnabled === false || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform || ''));
export function showPdf(invs, name, { onSent } = {}) {
  const blob = pdfBlob(invs), url = URL.createObjectURL(blob), one = invs.length === 1 ? invs[0] : null, canvasMode = noInlinePdf();
  const m = modal(invs.length > 1 ? `Aperçu — ${invs.length} documents` : `Aperçu — ${invs[0].number}`,
    `${canvasMode ? `<div class="bar" style="margin-bottom:6px"><button class="btn s" id="zm" aria-label="Réduire">−</button><button class="btn s" id="zp" aria-label="Agrandir">+</button><small style="color:var(--muted)">Aperçu à l'écran : le PDF téléchargé est identique.</small></div><div id="pv" style="height:62vh;overflow:auto;background:#e9edf1;padding:8px;border:1px solid var(--line);-webkit-overflow-scrolling:touch"><p style="text-align:center;color:var(--muted)">Préparation de l'aperçu…</p></div>`
      : `<iframe src="${url}" title="Aperçu PDF" style="width:100%;height:62vh;border:1px solid var(--line)"></iframe>`}
     ${one ? `<div class="bar" style="margin-top:8px"><button class="btn" id="shr">Partager…</button><a class="btn" id="wa" target="_blank" rel="noopener" href="${esc(waLink(one))}">WhatsApp</a><a class="btn" id="ml" href="${esc(mailLink(one))}">E-mail</a>
       <small style="color:var(--muted)">WhatsApp et e-mail ouvrent un message : joignez le PDF téléchargé. Sur téléphone, « Partager… » envoie le fichier directement.</small></div>` : ''}
     <div class="foot"><button class="btn" id="x">Fermer</button><a class="btn p" href="${url}" download="${esc(name)}">Télécharger le PDF</a></div>`);
  m.el.style.maxWidth = '860px';
  if (canvasMode) {
    const pv = m.el.querySelector('#pv'); let zoom = 100;
    const apply = () => pv.querySelectorAll('canvas').forEach(c => { c.style.width = zoom + '%'; });
    m.el.querySelector('#zp').onclick = () => { zoom = Math.min(300, zoom + 40); apply(); };
    m.el.querySelector('#zm').onclick = () => { zoom = Math.max(60, zoom - 40); apply(); };
    previewCanvases(invs, 900).then(cs => { pv.innerHTML = ''; cs.forEach(c => pv.append(c)); apply(); })
      .catch(() => { pv.innerHTML = '<p style="text-align:center;padding:20px">Aperçu indisponible sur cet appareil. Utilisez « Télécharger le PDF ».</p>'; });
  }
  if (one) m.el.querySelector('#shr').onclick = async () => {
    const file = new File([blob], name, { type: 'application/pdf' });
    try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: one.number, text: shareMessage(one) }); await markSent([one], 'partage'); toast('Partagé : document marqué « envoyé ».'); onSent?.(); } else toast("Le partage direct n'est pas disponible ici : téléchargez le PDF puis envoyez-le (WhatsApp / e-mail).", true); }
    catch (e) { if (e.name !== 'AbortError') toast('Partage impossible : ' + e.message, true); }
  };
  if (one) for (const [id, via] of [['wa', 'whatsapp'], ['ml', 'email']]) m.el.querySelector('#' + id).addEventListener('click', async () => { await markSent([one], via); onSent?.(); }); // l'ouverture du message vaut envoi
  m.el.querySelector('#x').onclick = () => { m.close(); setTimeout(() => URL.revokeObjectURL(url), 500); };
}

// Partage direct (téléphone) : feuille de partage du système (WhatsApp, e-mail…) avec le PDF en pièce jointe, sans passer par l'aperçu.
export async function shareDirect(inv, { onSent } = {}) {
  if (inv.documentMode === 'test') { toast('Document de test : partage externe désactivé. Téléchargez-le uniquement pour vos essais.', true); return; }
  const name = `${inv.number}.pdf`, file = new File([pdfBlob([inv])], name, { type: 'application/pdf' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: inv.number, text: shareMessage(inv) }); await markSent([inv], 'partage'); toast('Partagé : document marqué « envoyé ».'); onSent?.(); }
    else { downloadPdf([inv], name); window.open(waLink(inv), '_blank', 'noopener'); toast('Partage direct indisponible ici : le PDF est téléchargé, joignez-le dans WhatsApp / e-mail, puis marquez-le « envoyé ».', true); }
  } catch (e) { if (e.name !== 'AbortError') toast('Partage impossible : ' + e.message, true); }
}

// Facture commerciale : série « FC-AAAA-MM-001 » (compteur par entreprise et par mois de la date de facture, jamais réutilisé).
export async function createCommercial({ e, c, date, lines, exonere, conditions, logoId, model, stockOut, echeance, sourceDevisId, documentMode }) {
  const t = computeTotals(lines, { exonere }), [y, m] = date.split('-').map(Number), ck = `${e.id}|FC-${y}-${pad(m)}`;
  const used = new Set((await db.getAll('invoices')).filter(i => i.entrepreneurId === e.id).map(i => i.number));
  const number = await reserveDocumentNumber({ entrepreneurId: e.id, date, series: 'FC', usedNumbers: [...used] });
  const issuedAt = new Date().toISOString();
  return db.put('invoices', { kind: 'commerciale', number, date, year: y, month: m, entrepreneurId: e.id, clientId: c.id, ...parties(e, c), issuedAt, auditTrail: [{ at: issuedAt, action: 'Création et émission', detail: `Facture ${number} créée` }],
    lines: t.lines, exonere: !!exonere, totalHT: t.totalHT, tva: t.tva, totalTVA: t.totalTVA, totalTTC: t.totalTTC, montant: t.totalTTC,
    conditions: conditions || '', logoId: logoId || 'ae', model: model || await getModel(), documentMode: documentMode || 'real', stockOut: !!stockOut && documentMode !== 'test', echeance: echeance || '', sourceDevisId: sourceDevisId || '', legal: exonere ? await getLegal() : '', city: await getCity() });
}

// Modification d'une facture commerciale : le numéro reste inchangé, l'ancienne valeur est conservée dans « modifie ».
export async function updateCommercial(inv, { c, date, lines, exonere, conditions, logoId, model, stockOut, echeance }) {
  throw new Error('Modification directe désactivée pour une facture émise. Créez un avoir puis une nouvelle facture.');
  const t = computeTotals(lines, { exonere }), [y, m] = date.split('-').map(Number);
  return db.put('invoices', { ...inv, ...parties({ ...inv.entrepreneur }, c), clientId: c.id, date, year: y, month: m, lines: t.lines, exonere: !!exonere, totalHT: t.totalHT, tva: t.tva, totalTVA: t.totalTVA, totalTTC: t.totalTTC,
    montant: t.totalTTC, conditions: conditions || '', logoId: logoId || 'ae', model: model || inv.model || await getModel(), stockOut: !!stockOut, echeance: echeance || '', legal: exonere ? (inv.legal || await getLegal()) : '',
    modifie: [...(inv.modifie || []), { at: new Date().toISOString(), ancienTTC: inv.montant, ancienneDate: inv.date }] });
}
