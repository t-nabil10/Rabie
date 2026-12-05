import { esc, modal } from './ui.js';

export const num = v => Number(String(v).replace(',', '.'));
export const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

// Petit formulaire modal : fields = [{k,label,type,options,req,step,min,full,check}] -> Promise<valeurs | null>
export function formModal(title, fields, init = {}, okLabel = 'Enregistrer') {
  return new Promise(res => {
    const m = modal(title, `<form id="mf"><div class="fg">${fields.map(f => `<div class="${f.full ? 'full' : ''}"><label for="mf_${f.k}">${esc(f.label)}${f.req ? ' *' : ''}</label>${f.options ? `<select id="mf_${f.k}">${f.options.map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('')}</select>` : `<input id="mf_${f.k}" type="${f.type || 'text'}" ${f.step ? `step="${f.step}"` : ''} ${f.min !== undefined ? `min="${f.min}"` : ''}>`}</div>`).join('')}</div>
      <div class="err" id="mferr" role="alert"></div><div class="foot"><button type="button" class="btn" id="mfc">Annuler</button><button class="btn p">${esc(okLabel)}</button></div></form>`);
    fields.forEach(f => { const el = m.el.querySelector('#mf_' + f.k); if (init[f.k] !== undefined) el.value = init[f.k]; });
    const done = v => { m.close(); res(v); }, err = t => { m.el.querySelector('#mferr').textContent = t; };
    m.el.querySelector('#mfc').onclick = () => done(null);
    m.el.querySelector('#mf').onsubmit = e => {
      e.preventDefault(); const v = {};
      for (const f of fields) { const raw = m.el.querySelector('#mf_' + f.k).value.trim(); v[f.k] = f.type === 'number' ? (raw === '' ? '' : num(raw)) : raw; }
      for (const f of fields) {
        if (f.req && (v[f.k] === '' || Number.isNaN(v[f.k]))) return err(`« ${f.label} » est obligatoire.`);
        if (f.type === 'number' && v[f.k] !== '' && (Number.isNaN(v[f.k]) || (f.min !== undefined && v[f.k] < f.min))) return err(`« ${f.label} » : valeur invalide.`);
        const bad = f.check && f.check(v[f.k], v); if (bad) return err(bad);
      }
      done(v);
    };
  });
}
