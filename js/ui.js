export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

export function toast(msg, bad = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 3000);
}

export function modal(title, bodyHTML) {
  const ov = document.createElement('div'); ov.className = 'ov';
  ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h2>${esc(title)}</h2>${bodyHTML}</div>`;
  const onKey = e => { if (e.key === 'Escape') close(); };
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
  document.addEventListener('keydown', onKey);
  document.body.append(ov);
  const first = ov.querySelector('input,select,button'); if (first) first.focus();
  return { el: ov.firstElementChild, close };
}

export function confirmDlg(message, okLabel = 'Supprimer') {
  return new Promise(res => {
    const m = modal('Confirmation', `<p>${esc(message)}</p><div class="foot"><button class="btn" data-x="0">Annuler</button><button class="btn p" data-x="1">${esc(okLabel)}</button></div>`);
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-x]'); if (b) { m.close(); res(b.dataset.x === '1'); } });
  });
}
