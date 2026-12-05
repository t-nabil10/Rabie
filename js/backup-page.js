import * as db from './database.js';
import * as gh from './github-backup.js';
import * as rm from './restore-manager.js';
import { esc, toast, confirmDlg } from './ui.js';
import { renderSyncCard } from './supabase-sync.js';

export async function renderBackup(root) {
  const cfg = await gh.getConfig();
  root.innerHTML = `
  <div id="sbcard"></div>
  <div class="card"><h3>État</h3><p id="st" style="font-weight:600"></p><p id="meta" style="color:var(--muted)"></p>
    <div class="bar"><button class="btn p" id="now">Sauvegarder maintenant</button><button class="btn" id="rest">Restaurer maintenant</button><button class="btn" id="pick">Choisir une sauvegarde</button><button class="btn" id="undo">Annuler la dernière restauration</button></div></div>
  <form class="card" id="cf"><h3>Dépôt GitHub privé</h3><div class="fg">
    <div><label for="o">Propriétaire (compte GitHub)</label><input id="o" required value="${esc(cfg?.owner)}"></div>
    <div><label for="r">Dépôt privé</label><input id="r" required value="${esc(cfg?.repo)}" placeholder="facturation-backups"></div>
    <div><label for="b">Branche</label><input id="b" required value="${esc(cfg?.branch || 'main')}"></div>
    <div><label for="t">Token fine-grained</label><input id="t" type="password" autocomplete="off" placeholder="${cfg ? '(enregistré — laisser vide pour le conserver)' : 'github_pat_…'}"></div></div>
    <p style="color:var(--muted);font-size:13px">Le token reste dans la base locale de ce navigateur (jamais dans le code ni dans les sauvegardes). Il n'est pas chiffré : limitez-le au seul dépôt de sauvegarde, permission « Contents : Read and write », avec une expiration.</p>
    <div class="err" id="cerr" role="alert"></div>
    <div class="foot">${cfg ? '<button type="button" class="btn d" id="off">Déconnecter</button>' : ''}<button class="btn p">Enregistrer et tester</button></div></form>
  <div class="card"><h3>Sauvegarde manuelle</h3><div class="bar"><button class="btn" id="exp">Exporter tout en JSON</button><button class="btn" id="imp">Importer un fichier JSON</button><input type="file" id="file" accept=".json,application/json" hidden></div></div>
  <div class="card"><h3>Historique</h3><div id="logs"></div></div>`;
  const $ = id => root.querySelector('#' + id);
  const LOG_KEEP_MS = 2 * 24 * 60 * 60 * 1000, LOG_PAGE_SIZE = 10;
  let backupPage = 1, restorePage = 1;
  renderSyncCard($('sbcard'));
  const LBL = { saved: 'Sauvegardé', saving: 'Sauvegarde en cours…', pending: 'En attente', error: 'Erreur de sauvegarde', disabled: 'Sauvegarde GitHub non configurée' };

  async function paint() {
    if (!root.isConnected) return;
    // Nettoyage automatique des journaux de sauvegarde/restauration de plus de 48 h.
    const cutoff = Date.now() - LOG_KEEP_MS;
    for (const store of ['backupLog', 'restoreLog']) {
      const old = (await db.getAll(store)).filter(x => { const t = Date.parse(x.at || ''); return !Number.isFinite(t) || t < cutoff; });
      for (const row of old) if (row.id) await db.del(store, row.id, { silent: true });
    }
    const s = gh.getStatus();
    $('st').textContent = `${LBL[s.state]}${s.state === 'pending' || s.state === 'error' ? ' — ' + s.msg : ''}`;
    const lb = await db.getMeta('lastBackup'), lr = await db.getMeta('lastRestore');
    $('meta').textContent = `Dernière sauvegarde réussie : ${lb ? rm.fmt(lb.at) : 'aucune'} · Dernière restauration : ${lr ? rm.fmt(lr.at) + ' (' + lr.source + ')' : 'aucune'}`;
    $('undo').hidden = !(await db.getMeta('safety'));
    const bl = (await db.getAll('backupLog')).sort((a, b) => b.at.localeCompare(a.at));
    const rl = (await db.getAll('restoreLog')).sort((a, b) => b.at.localeCompare(a.at));
    const bp = Math.max(1, Math.ceil(bl.length / LOG_PAGE_SIZE)), rp = Math.max(1, Math.ceil(rl.length / LOG_PAGE_SIZE));
    backupPage = Math.min(backupPage, bp); restorePage = Math.min(restorePage, rp);
    const bvis = bl.slice((backupPage - 1) * LOG_PAGE_SIZE, backupPage * LOG_PAGE_SIZE);
    const rvis = rl.slice((restorePage - 1) * LOG_PAGE_SIZE, restorePage * LOG_PAGE_SIZE);
    const pager = (kind, current, pages, total) => `<div class="bar" style="justify-content:center;align-items:center"><button class="btn s" data-log-prev="${kind}" ${current <= 1 ? 'disabled' : ''}>Précédent</button><span style="color:var(--muted)">Page ${current} / ${pages} · ${total} entrées</span><button class="btn s" data-log-next="${kind}" ${current >= pages ? 'disabled' : ''}>Suivant</button></div>`;
    $('logs').innerHTML = `<b>Sauvegardes</b><div class="tw"><table style="min-width:0"><tbody>${bvis.map(l => `<tr><td>${rm.fmt(l.at)}</td><td class="${l.ok ? 'ok' : 'warn'}">${l.ok ? 'OK — ' + esc(l.name) : 'Échec — ' + esc(l.error)}</td></tr>`).join('') || '<tr><td>Aucune</td></tr>'}</tbody></table></div>${pager('backup', backupPage, bp, bl.length)}
      <p><b>Restaurations</b></p><div class="tw"><table style="min-width:0"><tbody>${rvis.map(l => `<tr><td>${rm.fmt(l.at)}</td><td>${esc(l.source)} — sauvegarde du ${rm.fmt(l.backupDate)}</td></tr>`).join('') || '<tr><td>Aucune</td></tr>'}</tbody></table></div>${pager('restore', restorePage, rp, rl.length)}
      <p style="font-size:12px;color:var(--muted)">Les journaux de sauvegarde et de restauration sont conservés pendant 48 heures, puis supprimés automatiquement. Les fichiers de sauvegarde et vos données ne sont pas supprimés.</p>`;
  }
  $('logs').addEventListener('click', e => { const prev = e.target.closest('[data-log-prev]')?.dataset.logPrev, next = e.target.closest('[data-log-next]')?.dataset.logNext; if (prev === 'backup') backupPage = Math.max(1, backupPage - 1); if (next === 'backup') backupPage += 1; if (prev === 'restore') restorePage = Math.max(1, restorePage - 1); if (next === 'restore') restorePage += 1; if (prev || next) paint(); });
  const on = () => root.isConnected ? paint() : (removeEventListener('backup-status', on), removeEventListener('data-restored', on));
  addEventListener('backup-status', on); addEventListener('data-restored', on); paint();

  $('now').onclick = async () => { const ok = await gh.backupNow({ force: true }); if (ok) toast('Sauvegarde GitHub vérifiée.'); };
  $('rest').onclick = rm.restoreNow; $('pick').onclick = rm.chooseBackup; $('undo').onclick = rm.undoRestore; $('exp').onclick = rm.exportJson;
  $('imp').onclick = () => $('file').click(); $('file').onchange = () => { const f = $('file').files[0]; $('file').value = ''; if (f) rm.restoreFromFile(f); };
  if ($('off')) $('off').onclick = async () => { if (await confirmDlg('Supprimer le token et la configuration GitHub de cet appareil ? Vos données locales sont conservées.', 'Déconnecter')) { await gh.clearConfig(); gh.setStatus('disabled'); renderBackup(root); } };
  $('cf').onsubmit = async e => {
    e.preventDefault(); const err = $('cerr'); err.textContent = '';
    const c = { owner: $('o').value.trim(), repo: $('r').value.trim(), branch: $('b').value.trim(), token: $('t').value.trim() || cfg?.token };
    if (!c.token) { err.textContent = 'Le token est obligatoire.'; return; }
    try {
      const info = await gh.testRepo(c);
      if (!info.private) { err.textContent = 'Ce dépôt est PUBLIC : vos données clients y seraient visibles. Utilisez un dépôt privé.'; return; }
      await gh.saveConfig(c); toast('GitHub connecté.'); await renderBackup(root); rm.startupCheck();
    } catch (x) { err.textContent = x.network ? 'Connexion impossible : vérifiez votre accès Internet.' : x.message; }
  };
}
