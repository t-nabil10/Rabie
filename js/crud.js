// Module CRUD générique : liste, recherche, ajout/modification, suppression confirmée,
// détection de doublons, import/export CSV. Utilisé par entrepreneurs, clients et groupes.
import * as db from './database.js';
import { esc, toast, modal, confirmDlg } from './ui.js';
import { parseCSV, toCSV, download } from './csv.js';

export const iceError = v => (v && !/^\d{15}$/.test(v)) ? "L'ICE doit contenir exactement 15 chiffres." : '';
const norm = s => String(s ?? '').replace(/^\uFEFF/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function createModule(cfg) {
  const { store, singular, sample, fields, searchKeys, csv = false, dupCheck = () => '', beforeDelete = async () => '' } = cfg;
  const bulkDelete = ['clients', 'entrepreneurs'].includes(store);

  return async function render(root) {
    const opts = {};
    for (const f of fields) if (f.options) opts[f.key] = await f.options();
    const show = (f, v) => f.options ? ((opts[f.key].find(o => o.v === v) || {}).l ?? '—') : (f.fmt ? f.fmt(v) : (v ?? ''));
    let rows = [], q = '';

    const load = async () => { rows = (await db.getAll(store)).sort((a, b) => (a._sort ?? cfg.sortOf(a)).localeCompare(cfg.sortOf(b))); };
    await load();

    root.innerHTML = `
      <div class="bar">
        <input class="grow" id="q" type="search" placeholder="Rechercher…" aria-label="Rechercher">
        <button class="btn p" id="add">Ajouter ${esc(singular)}</button>
        ${bulkDelete ? `<button class="btn d" id="bulk-del" disabled>Supprimer la sélection (0)</button>` : ''}
        ${csv ? `<button class="btn" id="tpl">Modèle CSV</button><button class="btn" id="imp">Importer CSV</button><button class="btn" id="exp">Exporter CSV</button>
        <input type="file" id="file" accept=".csv,text/csv" hidden>` : ''}
      </div>
      <div class="tw" id="list"></div>`;
    const list = root.querySelector('#list');

    function draw() {
      const bulkBtn = root.querySelector('#bulk-del'); if (bulkBtn) { bulkBtn.disabled = true; bulkBtn.textContent = 'Supprimer la sélection (0)'; }
      const n = norm(q);
      const shown = rows.filter(r => !n || searchKeys.some(k => norm(r[k]).includes(n)));
      if (!shown.length) { list.innerHTML = `<div class="empty">${rows.length ? 'Aucun résultat.' : `${singular.startsWith('une ') ? 'Aucune' : 'Aucun'} ${esc(singular.replace(/^(un|une) /,''))} pour le moment. Cliquez sur « Ajouter ${esc(singular)} ».`}</div>`; return; }
      const cols = fields.filter(f => f.list);
      list.innerHTML = `<table><thead><tr>${bulkDelete ? '<th><input type="checkbox" id="select-all" aria-label="Tout sélectionner"></th>' : ''}${cols.map(f => `<th>${esc(f.label)}</th>`).join('')}<th></th></tr></thead><tbody>` +
        shown.map(r => `<tr>${bulkDelete ? `<td><input type="checkbox" data-select="${r.id}" aria-label="Sélectionner"></td>` : ''}${cols.map(f => `<td>${esc(show(f, r[f.key]))}</td>`).join('')}<td class="act">
          <button class="btn s" data-e="${r.id}">Modifier</button> <button class="btn s d" data-d="${r.id}">Supprimer</button></td></tr>`).join('') + '</tbody></table>';
    }
    draw();

    root.querySelector('#q').addEventListener('input', e => { q = e.target.value; draw(); });
    root.querySelector('#add').addEventListener('click', () => form());
    list.addEventListener('click', async e => {
      const eb = e.target.closest('[data-e]'), dbn = e.target.closest('[data-d]');
      if (eb) form(rows.find(r => r.id === eb.dataset.e));
      if (dbn) {
        const rec = rows.find(r => r.id === dbn.dataset.d);
        const block = await beforeDelete(rec);
        if (block) return toast(block, true);
        if (await confirmDlg(`Supprimer « ${cfg.sortOf(rec)} » ? Cette action est définitive.`)) {
          await db.del(store, rec.id); await load(); draw(); toast('Supprimé.');
        }
      }
    });

    function validate(data, existing, all) {
      for (const f of fields) {
        const v = data[f.key];
        if (f.required && !String(v ?? '').trim()) return `Le champ « ${f.label} » est obligatoire.`;
        const m = f.validate && f.validate(v, data); if (m) return m;
      }
      return dupCheck(data, existing, all);
    }

    function form(rec) {
      const body = `<form id="f"><div class="fg">${fields.map(f => `<div class="${f.full ? 'full' : ''}"><label for="f_${f.key}">${esc(f.label)}${f.required ? ' *' : ''}</label>` +
        (f.options ? `<select id="f_${f.key}">${opts[f.key].map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('')}</select>`
          : `<input id="f_${f.key}" type="${f.type || 'text'}" ${f.step ? `step="${f.step}" min="0"` : ''}>`) + '</div>').join('')}</div>
        <div class="err" id="err" role="alert"></div>
        <div class="foot"><button type="button" class="btn" id="cancel">Annuler</button><button class="btn p">Enregistrer</button></div></form>`;
      const m = modal(rec ? `Modifier ${singular}` : `Ajouter ${singular}`, body);
      for (const f of fields) { const el = m.el.querySelector('#f_' + f.key); if (rec) el.value = rec[f.key] ?? ''; else if (f.def !== undefined) el.value = f.def; }
      m.el.querySelector('#cancel').onclick = m.close;
      m.el.querySelector('#f').addEventListener('submit', async e => {
        e.preventDefault();
        const data = {};
        for (const f of fields) { let v = m.el.querySelector('#f_' + f.key).value.trim(); data[f.key] = f.type === 'number' ? (v === '' ? '' : Number(v)) : v; }
        const err = validate(data, rec, rows);
        if (err) { m.el.querySelector('#err').textContent = err; return; }
        await db.put(store, { ...(rec || {}), ...data });
        m.close(); await load(); draw(); toast(rec ? 'Modifications enregistrées.' : 'Ajouté.');
      });
    }

    if (csv) {
      const cols = fields.map(f => ({ key: f.key, label: f.label }));
      root.querySelector('#exp').onclick = () => rows.length ? download(`${store}-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows, cols)) : toast('Rien à exporter.', true);
      root.querySelector('#tpl').onclick = () => download(`modele-import-${store}.csv`, toCSV([sample], cols));
      const file = root.querySelector('#file');
      root.querySelector('#imp').onclick = () => file.click();
      file.onchange = async () => {
        const f = file.files[0]; file.value = ''; if (!f) return;
        let parsed; try { parsed = parseCSV(await f.text()); } catch { return toast('Fichier CSV illisible.', true); }
        if (!parsed.length) return toast('Le fichier CSV est vide.', true);
        const byLabel = Object.fromEntries(fields.flatMap(x => [[norm(x.label), x.key], ...(x.aliases || []).map(a => [norm(a), x.key])])), byKey = Object.fromEntries(fields.map(x => [norm(x.key), x.key]));
        let ok = 0, updated = 0, dup = 0, bad = 0; const pool = [...rows];
        for (const line of parsed) {
          const data = {};
          for (const [h, v] of Object.entries(line)) { const k = byKey[norm(h)] || byLabel[norm(h)]; if (k) data[k] = String(v ?? '').trim(); }
          for (const x of fields) { data[x.key] ??= ''; if (x.pad && /^\d+$/.test(data[x.key]) && data[x.key].length < x.pad && data[x.key].length >= x.pad - 2) data[x.key] = data[x.key].padStart(x.pad, '0'); } // Excel supprime les 0 initiaux
          for (const x of fields.filter(f => f.options)) { const option = opts[x.key].find(o => norm(o.v) === norm(data[x.key]) || norm(o.l) === norm(data[x.key])); if (option) data[x.key] = option.v; }
          if (store === 'entrepreneurs' && data.typeEntreprise) { const st = norm(data.typeEntreprise); if (['autoentrepreneur','autoentreprise','ae'].includes(st)) data.typeEntreprise = 'auto-entrepreneur'; else if (['entreprise','societe','sarl','sa','sasu','snc','personnephysique'].includes(st)) data.typeEntreprise = 'entreprise'; }
          const match = pool.find(r => data.ice ? (r.ice && r.ice === data.ice) : (data.nom && norm(r.nom) === norm(data.nom)));
          if (match) { for (const x of fields) if (!data[x.key]) data[x.key] = match[x.key] ?? ''; if (validate(data, match, pool)) { bad++; continue; } const saved = await db.put(store, { ...match, ...data, id: match.id }); pool[pool.indexOf(match)] = saved; updated++; }
          else { if (validate(data, null, pool)) { (dupCheck(data, null, pool) ? dup++ : bad++); continue; } const saved = await db.put(store, data); pool.push(saved); ok++; }
        }
        await load(); draw();
        toast(`Import : ${ok} ajouté(s), ${updated} mis à jour, ${dup} doublon(s) ignoré(s), ${bad} ligne(s) invalide(s).`, !ok && !updated);
      };
    }
  };
}
