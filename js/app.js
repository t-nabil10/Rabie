import { openDB, get as dbGet } from './database.js';
import { toast } from './ui.js';
import { renderEntrepreneurs } from './entrepreneurs.js';
import { renderClients } from './clients.js';
import { renderGroups } from './groups.js';
import { renderDashboard } from './dashboard.js';
import { renderGenerate, renderMass } from './generate.js';
import { renderCommercial } from './commercial.js';
import { renderDevis } from './devis.js';
import { renderStock } from './stock.js';
import { renderBL } from './delivery.js';
import { renderReports } from './reports.js';
import { renderComptabilite } from './comptabilite.js';
import { renderHistory } from './history.js';
import { renderSettings } from './settings.js';
import { setLogo, registerLogos } from './pdf-generator.js';
import { renderBackup } from './backup-page.js';
import { initBackupEngine, getStatus } from './github-backup.js';
import { startupCheck } from './restore-manager.js';
import { initSync, getSbStatus, sbConnected, hhmm, handleAuthRedirect } from './supabase-sync.js';
import { renderHelp } from './aide.js';
import { renderSubscriptions, accessState } from './subscriptions.js';
import { initLock, lockEnabled, lockNow } from './lock.js';
initLock(); // verrouille AVANT tout affichage de données si un code PIN est défini
// Lien d'e-mail Supabase ouvert dans une fenêtre déjà ouverte (le changement d'adresse ne recharge pas la page)
addEventListener('hashchange', () => { if (handleAuthRedirect()) setTimeout(route, 0); });

const ROUTES = {
  dashboard: ['Tableau de bord', renderDashboard],
  entrepreneurs: ['Entreprises', renderEntrepreneurs],
  clients: ['Clients', renderClients],
  groupes: ['Groupes', renderGroups],
  generer: ['Génération individuelle', renderGenerate],
  masse: ['Génération en masse', renderMass],
  commerciale: ['Facture commerciale', renderCommercial],
  devis: ['Devis & acomptes', renderDevis],
  stock: ['Stock', renderStock],
  bl: ['Bons de livraison', renderBL],
  comptabilite: ['Comptabilité', renderComptabilite],
  rapports: ['Rapports', renderReports],
  historique: ['Historique des factures', renderHistory],
  sauvegarde: ['Sauvegarde et restauration', renderBackup],
  abonnements: ['Abonnement', renderSubscriptions],
  aide: ['Aide', renderHelp],
  parametres: ['Paramètres', renderSettings],
};

const nav = document.getElementById('nav'), view = document.getElementById('view'), side = document.getElementById('side');
const NAV_GROUPS = [
  { label: 'Accueil', items: ['dashboard'] },
  { label: 'Ventes', items: ['commerciale', 'devis', 'generer', 'masse', 'historique', 'bl'] },
  { label: 'Répertoire', items: ['entrepreneurs', 'clients', 'groupes'] },
  { label: 'Stock', items: ['stock'] },
  { label: 'Comptabilité', items: ['comptabilite', 'rapports'] },
  { label: 'Configuration', items: ['sauvegarde', 'abonnements', 'aide', 'parametres'] },
];
nav.innerHTML = NAV_GROUPS.map((g, i) => {
  const links = g.items.map(k => `<a href="#${k}" data-k="${k}">${ROUTES[k][0]}</a>`).join('');
  if (g.items.length === 1) { const k = g.items[0]; return `<a class="nav-single" href="#${k}" data-k="${k}">${g.label}</a>`; }
  return `<details class="nav-group"><summary>${g.label}<span class="nav-caret">⌄</span></summary><div class="nav-menu">${links}</div></details>`;
}).join('');

// Un seul menu déroulant ouvert à la fois sur la navigation supérieure.
nav.addEventListener('click', e => {
  const summary = e.target.closest('.nav-group > summary');
  if (summary) {
    const current = summary.parentElement;
    nav.querySelectorAll('.nav-group[open]').forEach(group => { if (group !== current) group.open = false; });
  } else if (e.target.closest('.nav-menu a, .nav-single')) {
    nav.querySelectorAll('.nav-group').forEach(group => { group.open = false; });
  }
});
document.addEventListener('click', e => {
  if (!nav.contains(e.target)) nav.querySelectorAll('.nav-group').forEach(group => { group.open = false; });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') nav.querySelectorAll('.nav-group').forEach(group => { group.open = false; });
});

// ---- Navigation mobile : barre du bas + feuille « Plus » ----
const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  filePlus: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
  files: '<path d="M8 3h8l4 4v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M4 7v12a2 2 0 0 0 2 2h10"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.2-2.5 3.6M12 17.2h.01"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.6c2.1.7 3.5 2.5 3.5 5.4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  truck: '<path d="M2 6h12v10H2zM14 10h4l4 3v3h-8"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v18H6.5A2.5 2.5 0 0 1 4 17.5z"/><path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H20M8 6h8M8 10h8"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.5-8 6 6 0 0 1 11.5 1.5A3.5 3.5 0 0 1 17.5 18z"/>',
  sliders: '<path d="M4 6h8M18 6h2M4 12h2M12 12h8M4 18h10M20 18h0"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
};
const ic = k => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
const ROUTE_ICON = { abonnements: 'user', dashboard: 'grid', entrepreneurs: 'users', clients: 'user', groupes: 'layers', generer: 'filePlus', masse: 'files', commerciale: 'file', devis: 'filePlus', stock: 'box', bl: 'truck', rapports: 'chart', comptabilite: 'book', historique: 'clock', sauvegarde: 'cloud', aide: 'help', parametres: 'sliders' };
const PRIMARY = [['dashboard', 'Accueil'], ['commerciale', 'Facture'], ['historique', 'Historique'], ['stock', 'Stock']];
const bottom = document.getElementById('bottom'), sheet = document.getElementById('sheet');
bottom.innerHTML = PRIMARY.map(([k, l]) => `<a href="#${k}" data-k="${k}">${ic(ROUTE_ICON[k])}<span>${l}</span></a>`).join('') + `<button type="button" id="more" aria-haspopup="dialog" aria-expanded="false">${ic('more')}<span>Plus</span></button>`;
sheet.innerHTML = `<div class="sh-bg"></div><div class="sh-box" role="dialog" aria-label="Autres pages"><div class="sh-grip"></div><div class="sh-grid">${Object.entries(ROUTES).filter(([k]) => !PRIMARY.some(p => p[0] === k)).map(([k, [t]]) => `<a href="#${k}" data-k="${k}">${ic(ROUTE_ICON[k])}<span>${t}</span></a>`).join('')}</div></div>`;
const more = document.getElementById('more');
const setSheet = open => { sheet.classList.toggle('open', open); sheet.setAttribute('aria-hidden', String(!open)); more.setAttribute('aria-expanded', String(open)); };
more.onclick = () => setSheet(!sheet.classList.contains('open'));
sheet.querySelector('.sh-bg').onclick = () => setSheet(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape') setSheet(false); });
// clavier ouvert (champ actif) : on masque la barre du bas pour ne pas gêner la saisie
document.addEventListener('focusin', e => { if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !/^(checkbox|radio|button|file)$/.test(e.target.type || '')) document.body.classList.add('kb'); });
document.addEventListener('focusout', () => setTimeout(() => { if (!/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) document.body.classList.remove('kb'); }, 150));

async function route() {
  let k = ROUTES[location.hash.slice(1)] ? location.hash.slice(1) : 'dashboard';
  // Après l’essai, les modules restent consultables : les mutations sont bloquées dans database.js.
  if (!['abonnements','sauvegarde','aide'].includes(k)) {
    const access = await accessState();
    if (!access.logged) { location.hash = '#abonnements'; k = 'abonnements'; }
  }
  const [title, fn] = ROUTES[k];
  document.getElementById('page-title').textContent = title;
  document.title = `${title} — Facturation`;
  nav.querySelectorAll('a').forEach(a => a.classList.toggle('on', a.dataset.k === k));
  nav.querySelectorAll('.nav-group').forEach(group => {
    const active = !!group.querySelector('a.on');
    group.classList.toggle('active', active);
    group.open = false;
  });
  side.classList.remove('open'); setSheet(false);
  document.querySelectorAll('#bottom [data-k], #sheet [data-k]').forEach(a => a.classList.toggle('on', a.dataset.k === k));
  more.classList.toggle('on', !PRIMARY.some(p => p[0] === k));
  try { await fn(view);
    if (k !== 'abonnements') { const a = await accessState(); if (a.logged && a.readOnly && view.isConnected) { const note = document.createElement('div'); note.className = 'card'; note.setAttribute('role','status'); note.innerHTML = `<p class=\"warn\" style=\"margin:0\"><b>Mode lecture seule.</b> ${a.stale ? 'Vérification de l’abonnement indisponible depuis trop longtemps : connectez-vous à Internet pour pouvoir modifier vos données.' : 'Votre essai est terminé. Vous pouvez consulter et exporter vos données, mais pas les créer, modifier ou supprimer.'} <a href=\"#abonnements\">Voir les abonnements</a></p>`; view.prepend(note); } }
  } catch (e) { console.error(e); toast('Erreur : ' + e.message, true); }
}

function netState() {
  const el = document.getElementById('net'), on = navigator.onLine;
  el.textContent = on ? 'En ligne' : 'Hors ligne — données locales'; el.classList.toggle('off', !on);
  hdrState();
}
// Pastille d'état (en-tête mobile + menu latéral) : synchro temps réel si connecté, sinon sauvegarde GitHub.
const SBL = { ok: () => { const a = getSbStatus().at; return a ? 'À jour · ' + hhmm(a) : 'À jour'; }, sync: () => 'Synchro…', pending: () => 'En attente', offline: () => 'Hors ligne', error: () => 'Erreur synchro', off: () => 'Connexion…' };
function hdrState() {
  const hs = document.getElementById('hs'), sbl = document.getElementById('sbl'), sx = getSbStatus(), g = getStatus(), conn = sbConnected();
  let st, txt, tip = '';
  if (conn) { st = navigator.onLine ? ({ ok: 'ok', sync: 'sync', pending: 'pending', offline: 'off', error: 'error', off: 'pending' }[sx.state] || 'pending') : 'off'; txt = navigator.onLine ? (SBL[sx.state] || SBL.off)() : 'Hors ligne'; tip = sx.msg; }
  else if (!navigator.onLine) { st = 'off'; txt = 'Hors ligne'; }
  else if (g.state === 'saved') { st = 'ok'; txt = 'Sauvegardé'; }
  else if (g.state === 'pending' || g.state === 'error') { st = g.state === 'error' ? 'error' : 'pending'; txt = g.state === 'error' ? 'Erreur sauvegarde' : 'En attente'; tip = g.msg; }
  else { st = 'off2'; txt = 'En ligne'; }
  hs.dataset.s = st; hs.textContent = txt; hs.title = tip || txt;
  sbl.dataset.s = conn ? st : 'off2'; sbl.textContent = conn ? 'Synchro : ' + txt : 'Synchro non connectée'; sbl.title = tip;
}

document.getElementById('burger').onclick = () => side.classList.toggle('open');
addEventListener('hashchange', route);
setInterval(async () => { const k = location.hash.slice(1); if (!['abonnements','sauvegarde','aide'].includes(k)) { const a = await accessState(); if (!a.logged || (!a.active && !a.admin)) location.hash = '#abonnements'; } }, 60000);
const LBL = { saved: 'Sauvegardé', saving: 'Sauvegarde en cours…', pending: 'En attente', error: 'Erreur de sauvegarde', disabled: 'Sauvegarde non configurée' };
function bkState() {
  const s = getStatus(), el = document.getElementById('bk');
  el.textContent = s.state === 'saved' ? `Sauvegardé${s.msg ? ' · ' + new Date(s.msg).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''}` : s.state === 'pending' || s.state === 'error' ? `${LBL[s.state]} — ${s.msg}` : LBL[s.state];
  el.dataset.s = s.state; el.title = s.msg; hdrState();
}
addEventListener('data-restored', async () => registerLogos((await dbGet('settings', 'logos'))?.value)); addEventListener('sync-needed', () => startupCheck()); addEventListener('backup-status', bkState); addEventListener('data-restored', route); bkState();
addEventListener('online', () => { netState(); startupCheck(); }); addEventListener('offline', () => { netState(); bkState(); });
addEventListener('sb-status', hdrState);
const lockBtn = document.getElementById('lockbtn');
const syncLockBtn = () => { lockBtn.hidden = !lockEnabled(); };
lockBtn.onclick = lockNow; addEventListener('lock-config', syncLockBtn); syncLockBtn();
// Une fusion venue d'un autre appareil a modifié les données : on rafraîchit la page, mais jamais pendant une saisie ou une fenêtre ouverte.
let pendingRender = false;
const typing = () => !!document.querySelector('.ov') || (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '') && view.contains(document.activeElement));
async function afterMerge() { if (typing()) { pendingRender = true; return; } pendingRender = false; registerLogos((await dbGet('settings', 'logos'))?.value); route(); }
addEventListener('sb-merged', afterMerge); setInterval(() => { if (pendingRender) afterMerge(); }, 2500);
netState();
openDB().then(async () => { try { setLogo(new Uint8Array(await (await fetch('icons/logo-ae.jpg')).arrayBuffer())); } catch {} registerLogos((await dbGet('settings', 'logos'))?.value); handleAuthRedirect(); await route(); initBackupEngine(); startupCheck(); initSync(); }).catch(e => { view.innerHTML = '<div class="empty">IndexedDB est indisponible dans ce navigateur (navigation privée ?).</div>'; console.error(e); });


// ---- PWA : service worker + notification de mise à jour ----
function updateBanner(reg) {
  if (document.getElementById('upd')) return;
  const b = document.createElement('div'); b.id = 'upd'; b.setAttribute('role', 'status');
  b.innerHTML = 'Une nouvelle version est disponible. <button class="btn s p">Mettre à jour</button>';
  b.querySelector('button').onclick = () => reg.waiting && reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  document.body.append(b);
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('service-worker.js').then(reg => {
    if (reg.waiting && navigator.serviceWorker.controller) updateBanner(reg);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) updateBanner(reg); }); });
    setInterval(() => reg.update().catch(() => {}), 3600000);
  }).catch(e => console.warn('Service worker non enregistré :', e));
  let reloaded = false; const hadController = !!navigator.serviceWorker.controller; // pas de rechargement à la 1re installation, seulement pour une mise à jour
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
}
