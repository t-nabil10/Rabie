import * as db from './database.js';
import { toast, confirmDlg, esc } from './ui.js';
import { registerLogos } from './pdf-generator.js';
import { renderLockCard } from './lock.js';
import { APP_VERSION } from './version.js';
import { DEFAULT_LEGAL, getLegal, getCity, getDelai, getDateOpts, dateSelectsHTML, getModel, modelSelectHTML, getShowPeriod } from './invoices.js';
// Mentions légales et ville (« Fait à … »). Les factures déjà créées gardent leur texte d'origine.
// Toute image (PNG/JPG/WebP) est convertie en JPEG (fond blanc, 400 px max) : format géré par le générateur PDF.
async function toJpeg(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Image illisible.')); i.src = url; });
    const k = Math.min(1, 400 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
    return { data: c.toDataURL('image/jpeg', 0.9).split(',')[1], w, h };
  } finally { URL.revokeObjectURL(url); }
}

export async function renderSettings(root) {
  root.innerHTML = `<form class="card" id="f"><div class="fg"><div class="full"><label for="c">Ville (« Fait à … »)</label><input id="c" required></div>
    <div class="full"><label for="dl">Délai de paiement par défaut (jours ; 0 = aucune échéance)</label><input id="dl" type="number" min="0" step="1"></div><div class="full"><b>Date inscrite sur les factures (valeurs par défaut)</b></div>${modelSelectHTML(await getModel())}<div><label for="sp">Modèle Pro : afficher la période de facturation</label><select id="sp"><option value="non">Non</option><option value="oui">Oui</option></select></div>${dateSelectsHTML(await getDateOpts())}<div class="full"><label for="l">Mention légale (imprimée sous le total)</label><textarea id="l" rows="3"></textarea></div></div>
    <div class="foot"><button type="button" class="btn" id="d">Texte par défaut</button><button class="btn p">Enregistrer</button></div></form>`;
  const l = root.querySelector('#l'), c = root.querySelector('#c'); l.value = await getLegal(); c.value = await getCity(); root.querySelector('#dl').value = await getDelai(); root.querySelector('#sp').value = await getShowPeriod();
  root.querySelector('#d').onclick = () => { l.value = DEFAULT_LEGAL; };
  root.querySelector('#f').onsubmit = async e => { e.preventDefault(); await db.put('settings', { key: 'legal', value: l.value.trim() }); await db.put('settings', { key: 'city', value: c.value.trim() }); await db.put('settings', { key: 'delaiPaiement', value: Math.max(0, Math.round(Number(root.querySelector('#dl').value) || 0)) }); await db.put('settings', { key: 'showPeriod', value: root.querySelector('#sp').value }); await db.put('settings', { key: 'model', value: root.querySelector('#md').value }); await db.put('settings', { key: 'dateMi', value: root.querySelector('#dm').value }); await db.put('settings', { key: 'dateFin', value: root.querySelector('#df').value }); toast('Paramètres enregistrés.'); };

  const getLogos = async () => (await db.get('settings', 'logos'))?.value || [];
  root.insertAdjacentHTML('beforeend', `<div class="card"><h3>Logos des sociétés (factures commerciales)</h3><div id="lglist"></div>
    <div class="fg" style="margin-top:10px"><div><label for="ln">Nom du logo</label><input id="ln" placeholder="Ex. Ma Société SARL"></div><div><label for="lf">Image (PNG, JPG ou WebP)</label><input id="lf" type="file" accept="image/png,image/jpeg,image/webp"></div></div>
    <div class="foot"><button class="btn p" id="ladd">Ajouter le logo</button></div>
    <p style="color:var(--muted);font-size:13px">Le logo se choisit à chaque facture commerciale. Le logo auto-entrepreneur reste utilisé par défaut pour vos autres factures. Les logos sont inclus dans les sauvegardes.</p></div>`);
  const drawLogos = async () => {
    const l = await getLogos();
    root.querySelector('#lglist').innerHTML = l.length ? l.map(x => `<div class="barrow" style="gap:12px;margin:6px 0"><img src="data:image/jpeg;base64,${x.data}" alt="" style="height:44px;border:1px solid var(--line);border-radius:4px;background:#fff"><span style="flex:1">${esc(x.name)}</span><button class="btn s d" data-del="${esc(x.id)}">Supprimer</button></div>`).join('') : '<p style="color:var(--muted)">Aucun logo ajouté.</p>';
  };
  await drawLogos();
  root.insertAdjacentHTML('beforeend', '<div id="lkcard"></div>'); renderLockCard(root.querySelector('#lkcard'));
  root.querySelector('#lglist').onclick = async e => {
    const id = e.target.closest('[data-del]')?.dataset.del; if (!id) return;
    if (!(await confirmDlg("Supprimer ce logo ? Les factures qui l'utilisent seront imprimées sans logo.", 'Supprimer'))) return;
    const list = (await getLogos()).filter(x => x.id !== id); await db.put('settings', { key: 'logos', value: list }); registerLogos(list); await drawLogos();
  };
  root.querySelector('#ladd').onclick = async () => {
    const f = root.querySelector('#lf').files[0], name = root.querySelector('#ln').value.trim();
    if (!name || !f) return toast('Indiquez un nom et choisissez une image.', true);
    try {
      const j = await toJpeg(f), list = await getLogos(); list.push({ id: crypto.randomUUID().slice(0, 8), name, data: j.data, w: j.w, h: j.h });
      await db.put('settings', { key: 'logos', value: list }); registerLogos(list);
      root.querySelector('#ln').value = ''; root.querySelector('#lf').value = ''; await drawLogos(); toast('Logo ajouté.');
    } catch (err) { toast(err.message, true); }
  };
  root.insertAdjacentHTML('beforeend', `<div class="card"><h3>Application</h3><p>Version installée : <b>${APP_VERSION}</b></p>
    <div class="bar"><button class="btn" id="chk">Rechercher une mise à jour</button><button class="btn" id="rst">Réinitialiser le cache de l'application</button></div>
    <p style="color:var(--muted);font-size:13px">Si vous ne voyez pas les nouveautés après avoir remplacé les fichiers, utilisez ces boutons. Vos données (entreprises, clients, factures…) ne sont jamais supprimées par ces actions.</p></div>`);
  root.querySelector("#chk").onclick = async () => {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (!reg) return toast("Le mode hors ligne n'est pas actif sur cette adresse (HTTPS ou localhost requis).", true);
    try { await reg.update(); } catch { return toast('Impossible de vérifier : pas de connexion.', true); }
    const w = reg.waiting || reg.installing; if (!w) return toast("L'application est à jour.");
    toast('Mise à jour trouvée, installation…');
    const go = () => w.postMessage({ type: 'SKIP_WAITING' });
    if (w.state === 'installed') go(); else w.addEventListener('statechange', () => { if (w.state === 'installed') go(); });
  };
  root.querySelector('#rst').onclick = async () => {
    if (!(await confirmDlg("Vider le cache de l'application et la recharger ? Vos données sont conservées. Connexion Internet nécessaire pour recharger.", 'Réinitialiser'))) return;
    for (const k of await caches.keys()) await caches.delete(k);
    if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    location.reload();
  };
}
