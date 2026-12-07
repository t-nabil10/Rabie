// Service worker : mode hors ligne. Pour publier une mise à jour, changez VERSION (les données IndexedDB ne sont pas touchées).
const VERSION = 'v17.16.0-travaux-fin-exercice';
const CACHE = 'facturation-' + VERSION;
const ASSETS = [
 "./",
 "index.html",
 "manifest.json",
 "css/style.css",
 "js/app.js",
 "js/backup-core.js",
 "js/backup-page.js",
 "js/clients.js",
 "js/commercial.js",
 "js/comptabilite.js",
 "js/purchases.js",
 "js/ledger.js",
 "js/bank-reconciliation.js",
 "js/crud.js",
 "js/csv.js",
 "js/dashboard.js",
 "js/database.js",
 "js/delivery.js",
 "js/devis.js",
 "js/entrepreneurs.js",
 "js/forms.js",
 "js/lock.js",
 "js/sb-auth.js",
 "js/aide.js",
 "js/relances.js",
 "js/pdf-assemble.js",
 "js/generate.js",
 "js/github-backup.js",
 "js/groups.js",
 "js/history.js",
 "js/invoice-actions.js",
 "js/invoice-logic.js",
 "js/invoices.js",
 "js/pdf-generator.js",
 "js/reports.js",
 "js/restore-manager.js",
 "js/settings.js",
 "js/stock-import.js",
 "js/stock-logic.js",
 "js/stock.js",
 "js/subscriptions.js",
 "js/plan-limits.js",
 "js/supabase-sync.js",
 "js/ui.js",
 "js/version.js",
 "js/numbering.js",
 "js/xlsx-reader.js",
 "js/zip.js",
 "icons/apple-touch-icon.png",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/icon-maskable-512.png",
 "icons/logo-ae.jpg"
];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))); }); // pas de skipWaiting : l'utilisateur choisit quand mettre à jour
self.addEventListener('message', e => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('facturation-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return; // l'API GitHub n'est jamais interceptée
  e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => hit || fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put(r, c)); } return res; })
    .catch(() => r.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});
