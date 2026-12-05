// Restauration : automatique au démarrage (règles de decideSync), manuelle, depuis fichier, annulation.
import * as db from './database.js';
import { makeBackup, parseBackup, validateBackup, decideSync, stable, sha256, normalizeData } from './backup-core.js';
import * as gh from './github-backup.js';
import { esc, toast, modal, confirmDlg } from './ui.js';
import { download } from './csv.js';

export const fmt = iso => new Date(iso).toLocaleString('fr-FR');
const LABELS = { entrepreneurs: 'Entreprises', clients: 'Clients', groups: 'Groupes', invoices: 'Factures', counters: 'Compteurs', settings: 'Paramètres', articles: 'Articles (stock)', stockMoves: 'Mouvements de stock', bl: 'Bons de livraison' };
const countsHtml = c => `<table style="min-width:0"><tbody>${Object.keys(LABELS).map(k => `<tr><td>${LABELS[k]}</td><td>${c[k] ?? 0}</td></tr>`).join('')}</tbody></table>`;

async function localState() {
  const data = await db.exportAll();
  return { data, checksum: await sha256(stable(data)), empty: ['entrepreneurs', 'clients', 'groups', 'invoices', 'counters', 'articles', 'bl'].every(s => !data[s].length) };
}

// Dernière sauvegarde distante VALIDE : backup-latest.json, sinon repli sur le fichier daté valide le plus récent.
export async function fetchRemote(cfg) {
  const t = await gh.readText(cfg, 'backups/backup-latest.json'); let warn = '';
  if (t != null) { const r = await parseBackup(t); if (r.ok) return { backup: r.backup, name: 'backup-latest.json' }; warn = r.error; }
  const list = await gh.listBackups(cfg);
  for (const f of list) { const tt = await gh.readText(cfg, 'backups/' + f.name), r = tt ? await parseBackup(tt) : null; if (r?.ok) return { backup: r.backup, name: f.name, fallback: true, warn }; }
  if (t == null && !list.length) return null;
  return { error: 'Aucune sauvegarde GitHub valide (' + (warn || 'fichiers illisibles') + ').' };
}

// Applique une sauvegarde : validation -> sauvegarde de sécurité locale -> remplacement atomique -> vérification (retour arrière si écart).
export async function applyBackup(backup, { source, name = '', safety = true, markDirty = false }) {
  const v = await validateBackup(backup); if (!v.ok) throw new Error(v.error);
  const cur = await db.exportAll();
  if (safety) await db.setMeta('safety', { at: new Date().toISOString(), source, backup: await makeBackup(cur, { revision: (await db.getMeta('revision')) || 0, deviceId: await db.deviceId() }) });
  await db.replaceAll(backup.data);
  if (await sha256(stable(await db.exportAll())) !== await sha256(stable(normalizeData(backup.data)))) {
    await db.replaceAll(cur); throw new Error('Vérification après restauration échouée : données locales rétablies.');
  }
  await db.setMeta('revision', backup.revision || 0); await db.setMeta('dirty', markDirty);
  if (source.startsWith('github')) { await db.setMeta('syncedChecksum', backup.checksum); await db.setMeta('syncedAt', backup.createdAt); }
  const rec = { at: new Date().toISOString(), source, name, backupDate: backup.createdAt, counts: backup.counts, safety: !!safety };
  await db.setMeta('lastRestore', rec); await db.put('restoreLog', rec);
  dispatchEvent(new CustomEvent('data-restored'));
  if (markDirty) dispatchEvent(new CustomEvent('data-changed'));
  await gh.refreshStatus(); return rec;
}

function report(rec, title = 'Rapport de restauration') {
  const m = modal(title, `<p>Source : <b>${esc(rec.source)}</b>${rec.name ? ' — ' + esc(rec.name) : ''}<br>Sauvegarde du ${fmt(rec.backupDate)}<br>Restaurée le ${fmt(rec.at)}</p>${countsHtml(rec.counts)}
    <p style="color:var(--muted)">${rec.safety ? 'Une sauvegarde de sécurité de vos données précédentes a été conservée : vous pouvez annuler depuis la page Sauvegarde.' : ''}</p><div class="foot"><button class="btn p" id="ok">Fermer</button></div>`);
  m.el.querySelector('#ok').onclick = m.close;
}

function conflictDialog(remote, ls) {
  return new Promise(res => {
    const m = modal('Conflit de sauvegarde', `<p>Votre appareil contient des modifications non sauvegardées, <b>et</b> la sauvegarde GitHub (${fmt(remote.createdAt)}) est différente de la dernière que cet appareil a vue. Rien n'a été modifié : les deux versions sont conservées.</p>
      <p>Que voulez-vous faire ?</p><div style="display:grid;gap:8px">
      <button class="btn p" data-x="local">Garder mes données locales et les sauvegarder sur GitHub</button>
      <button class="btn" data-x="remote">Utiliser la sauvegarde GitHub (mes données actuelles sont mises de côté, annulable)</button>
      <button class="btn" data-x="dl">Télécharger ma version locale (JSON)</button>
      <button class="btn" data-x="later">Décider plus tard</button></div>`);
    m.el.addEventListener('click', async e => {
      const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
      if (x === 'dl') return exportJson();
      m.close(); res(x === 'later' ? null : x);
    });
  });
}

let checking = false;
export async function startupCheck() {
  if (checking) return; checking = true;
  try {
    const cfg = await gh.getConfig(); if (!cfg) return gh.setStatus('disabled');
    if (!navigator.onLine) return gh.setStatus('pending', 'En attente de connexion');
    if (db.syncActive()) { await gh.backupNow(); return; } // synchro temps réel active : GitHub = copie de sécurité seulement (la restauration auto et les conflits sont gérés par la synchro)
    gh.setStatus('saving', 'Vérification des sauvegardes…');
    const remote = await fetchRemote(cfg); if (remote?.error) return gh.setStatus('error', remote.error);
    const ls = await localState();
    const action = decideSync({ localEmpty: ls.empty, dirty: !!(await db.getMeta('dirty')), localChecksum: (remote?.backup && ls.checksum === await sha256(stable(normalizeData(remote.backup.data)))) ? remote.backup.checksum : ls.checksum, syncedChecksum: await db.getMeta('syncedChecksum'), syncedAt: await db.getMeta('syncedAt'), remote: remote?.backup });
    if (remote?.warn) toast('backup-latest.json invalide : repli sur ' + remote.name, true);
    if (action === 'restore-empty' || action === 'update') {
      const rec = await applyBackup(remote.backup, { source: 'github-auto-' + action, name: remote.name });
      return action === 'update' ? (toast('Données mises à jour depuis GitHub.'), report(rec)) : report(rec, 'Données restaurées depuis GitHub');
    }
    if (action === 'push') { await gh.backupNow(); return; }
    if (action === 'in-sync') { await db.setMeta('syncedChecksum', remote.backup.checksum); await db.setMeta('syncedAt', remote.backup.createdAt); await db.setMeta('dirty', false); }
    if (action === 'conflict') {
      gh.setStatus('error', 'Conflit : décision requise');
      const c = await conflictDialog(remote.backup, ls);
      if (c === 'remote') report(await applyBackup(remote.backup, { source: 'github-conflit', name: remote.name }));
      else if (c === 'local') { await db.setMeta('syncedChecksum', remote.backup.checksum); await db.setMeta('syncedAt', remote.backup.createdAt); await db.setMeta('dirty', true); await gh.backupNow(); }
      return;
    }
    await gh.refreshStatus();
  } catch (e) { await gh.handleError(e, 'vérification'); }
  finally { checking = false; }
}

const askReplace = (b, label) => confirmDlg(`Remplacer les données locales par ${label} du ${fmt(b.createdAt)} (${b.counts.invoices} facture(s), ${b.counts.entrepreneurs} entreprise(s)) ? Une sauvegarde de sécurité sera créée avant, et vous pourrez annuler.`, 'Restaurer');

export async function restoreNow() {
  const cfg = await gh.getConfig(); if (!cfg) return toast('Configurez d\'abord le dépôt GitHub.', true);
  try {
    const r = await fetchRemote(cfg); if (!r) return toast('Aucune sauvegarde sur GitHub.', true); if (r.error) return toast(r.error, true);
    if (await askReplace(r.backup, 'la dernière sauvegarde GitHub')) report(await applyBackup(r.backup, { source: 'github-manuel', name: r.name }));
  } catch (e) { toast(e.message, true); }
}

export async function chooseBackup() {
  const cfg = await gh.getConfig(); if (!cfg) return toast('Configurez d\'abord le dépôt GitHub.', true);
  try {
    const list = await gh.listBackups(cfg); if (!list.length) return toast('Aucune sauvegarde datée sur GitHub.', true);
    const m = modal('Choisir une sauvegarde', `<div class="tw"><table style="min-width:0"><tbody>${list.map(f => `<tr><td>${esc(f.name.replace('backup-', '').replace('.json', '').replace(/-(\d\d)-(\d\d)$/, ' $1:$2'))}</td><td class="act"><button class="btn s" data-f="${esc(f.name)}">Restaurer</button></td></tr>`).join('')}</tbody></table></div><div class="foot"><button class="btn" id="x">Fermer</button></div>`);
    m.el.querySelector('#x').onclick = m.close;
    m.el.addEventListener('click', async e => {
      const n = e.target.closest('[data-f]')?.dataset.f; if (!n) return;
      try {
        const r = await parseBackup(await gh.readText(cfg, 'backups/' + n) || ''); if (!r.ok) return toast(r.error, true);
        m.close(); if (await askReplace(r.backup, 'la sauvegarde')) report(await applyBackup(r.backup, { source: 'github-choix', name: n }));
      } catch (er) { toast(er.message, true); }
    });
  } catch (e) { toast(e.message, true); }
}

export async function exportJson() {
  const ls = await localState(), bk = await makeBackup(ls.data, { revision: (await db.getMeta('revision')) || 0, deviceId: await db.deviceId() });
  download(`sauvegarde-facturation-${bk.createdAt.slice(0, 16).replace(/[:T]/g, '-')}.json`, JSON.stringify(bk), 'application/json'); toast('Sauvegarde téléchargée.');
}

export async function restoreFromFile(file) {
  const r = await parseBackup(await file.text()); if (!r.ok) return toast('Import refusé : ' + r.error, true);
  if (!(await askReplace(r.backup, 'le fichier'))) return;
  try { report(await applyBackup(r.backup, { source: 'fichier', name: file.name, markDirty: true })); } catch (e) { toast(e.message, true); }
}

export async function undoRestore() {
  const s = await db.getMeta('safety'); if (!s) return toast('Aucune restauration à annuler.', true);
  if (!(await confirmDlg(`Revenir aux données locales du ${fmt(s.at)} (avant la dernière restauration) ?`, 'Annuler la restauration'))) return;
  try { const rec = await applyBackup(s.backup, { source: 'annulation', safety: false, markDirty: true }); await db.del('meta', 'safety', { silent: true }); report(rec, 'Restauration annulée'); } catch (e) { toast(e.message, true); }
}
