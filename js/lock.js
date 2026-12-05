// Verrouillage de l'application par code PIN (4 à 6 chiffres), propre à CET appareil (localStorage : jamais synchronisé ni sauvegardé).
// Protège l'accès à l'écran (téléphone prêté, laissé sur la table…). Ce n'est pas un chiffrement des données.
import { sbConnected, sbEmail, verifyPassword } from './supabase-sync.js';
import { esc, toast } from './ui.js';

const K = 'facturationPIN', ITER = 150000;
const read = () => { try { return JSON.parse(localStorage.getItem(K)) || null; } catch { return null; } };
const write = c => { if (c) localStorage.setItem(K, JSON.stringify(c)); else localStorage.removeItem(K); dispatchEvent(new CustomEvent('lock-config')); };
export const lockEnabled = () => !!read()?.hash;
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function derive(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: ITER }, key, 256));
}
async function checkPin(pin) { const c = read(); return !!c && await derive(pin, c.salt) === c.hash; }

export async function setPin(pin, delay) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  write({ salt, hash: await derive(pin, salt), len: pin.length, delay: Number(delay) || 0, fails: 0, until: 0 });
}
export const disablePin = () => write(null);
export function setDelay(delay) { const c = read(); if (c) write({ ...c, delay: Number(delay) || 0 }); }

// ---------- écran de verrouillage ----------
let locked = false, entered = '';
const el = () => document.getElementById('lock');
function build() {
  if (el()) return;
  const d = document.createElement('div'); d.id = 'lock'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'Application verrouillée');
  d.innerHTML = `<div class="lk-box"><div class="lk-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></div>
    <h2>Facturation</h2><p id="lkmsg" role="status">Saisissez votre code PIN</p><div class="lk-dots" id="lkdots" aria-hidden="true"></div>
    <div class="lk-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-k="${n}">${n}</button>`).join('')}<span></span><button type="button" data-k="0">0</button><button type="button" data-k="del" aria-label="Effacer">⌫</button></div>
    <button type="button" class="lk-link" id="lkfg">Code oublié ?</button><div id="lkrs"></div></div>`;
  document.body.append(d);
  d.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); });
  d.querySelector('#lkfg').onclick = forgot;
}
function dots() { const c = read(), n = c?.len || 4; el().querySelector('#lkdots').innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < entered.length ? 'on' : ''}"></i>`).join(''); }
const msg = (t, bad) => { const m = el()?.querySelector('#lkmsg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } };

export function lockNow() {
  if (!lockEnabled()) return;
  locked = true; entered = ''; build(); el().hidden = false; document.body.classList.add('locked'); dots(); msg('Saisissez votre code PIN');
  const c = read(); if (c.until > Date.now()) wait(c.until);
  document.activeElement?.blur?.();
}
function unlock() { locked = false; entered = ''; if (el()) el().hidden = true; document.body.classList.remove('locked'); }
let waitT;
function wait(until) {
  clearInterval(waitT);
  const tick = () => { const s = Math.ceil((until - Date.now()) / 1000); if (s <= 0) { clearInterval(waitT); msg('Saisissez votre code PIN'); return; } msg(`Trop d'essais : patientez ${s} s`, true); };
  tick(); waitT = setInterval(tick, 500);
}
async function press(k) {
  if (!locked) return; const c = read(); if (!c) return unlock();
  if (c.until > Date.now()) return;
  if (k === 'del') entered = entered.slice(0, -1); else if (entered.length < c.len) entered += k;
  dots();
  if (entered.length < c.len) return;
  if (await checkPin(entered)) { write({ ...c, fails: 0, until: 0 }); unlock(); return; }
  const fails = (c.fails || 0) + 1, until = fails >= 5 ? Date.now() + Math.min(300, 30 * 2 ** (fails - 5)) * 1000 : 0;
  write({ ...c, fails, until }); entered = ''; dots();
  const box = el().querySelector('.lk-box'); box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
  if (until) wait(until); else msg(`Code incorrect (${fails}/5)`, true);
}
function forgot() {
  const rs = el().querySelector('#lkrs');
  if (!sbConnected()) { rs.innerHTML = `<p class="lk-note">Ce code ne peut être réinitialisé qu'avec le mot de passe du compte Supabase de cet appareil, et aucun compte n'y est connecté. Dernier recours : effacer les données du site dans les réglages du navigateur (vos données restent sur GitHub / Supabase si vous les y aviez sauvegardées).</p>`; return; }
  rs.innerHTML = `<form class="lk-reset"><p class="lk-note">Saisissez le mot de passe du compte <b>${esc(sbEmail())}</b> pour supprimer le code PIN.</p><input type="password" id="lkpw" autocomplete="current-password" required aria-label="Mot de passe du compte"><button class="btn p">Réinitialiser</button><p class="lk-note bad" id="lkerr" role="alert"></p></form>`;
  rs.querySelector('form').onsubmit = async ev => { ev.preventDefault(); try { await verifyPassword(rs.querySelector('#lkpw').value); disablePin(); unlock(); toast('Code PIN supprimé. Vous pouvez en définir un nouveau dans Paramètres.'); } catch (e) { rs.querySelector('#lkerr').textContent = e.status ? 'Mot de passe incorrect.' : 'Connexion impossible : vérifiez Internet.'; } };
  rs.querySelector('#lkpw').focus();
}

// Au démarrage : verrouille tout de suite (avant l'affichage des données). Ensuite : verrouille au retour au premier plan après le délai choisi.
export function initLock() {
  if (lockEnabled()) lockNow();
  document.addEventListener('keydown', e => { if (!locked) return; if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); });
  document.addEventListener('visibilitychange', () => {
    const c = read(); if (!c) return;
    if (document.hidden) localStorage.setItem(K + 'Hid', String(Date.now()));
    else if (!locked && Date.now() - (+localStorage.getItem(K + 'Hid') || Date.now()) >= (c.delay || 0) * 60000) lockNow();
  });
}

// ---------- carte de réglage (page Paramètres) ----------
export function renderLockCard(root) {
  const on = lockEnabled(), c = read() || {};
  const DELAYS = [[0, 'Dès que je quitte l\'application'], [1, 'Après 1 minute'], [5, 'Après 5 minutes'], [15, 'Après 15 minutes'], [60, 'Après 1 heure']];
  const sel = d => `<select id="lkd" aria-label="Verrouiller">${DELAYS.map(([v, l]) => `<option value="${v}"${Number(d) === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  root.innerHTML = `<div class="card"><h3>Verrouillage par code PIN (cet appareil)</h3>
    <p style="color:var(--muted);font-size:13px;margin-top:0">Protège l'accès à l'application sur ce téléphone / ordinateur. Le code reste sur l'appareil (il n'est ni synchronisé ni sauvegardé) et ne chiffre pas les données. Il se réinitialise avec le mot de passe du compte Supabase connecté : sans compte connecté, un code oublié oblige à effacer les données du site.</p>
    ${on ? `<div class="fg"><div class="full"><label for="lkd">Verrouiller</label>${sel(c.delay)}</div></div>
      <div class="bar" style="margin-top:12px"><button class="btn p" id="lknow">Verrouiller maintenant</button><button class="btn" id="lkch">Changer le code</button><button class="btn d" id="lkoff">Désactiver</button></div>
      <form id="lkf" hidden class="fg" style="margin-top:10px"></form>`
    : `<form id="lkf" class="fg"><div><label for="lk1">Nouveau code (4 à 6 chiffres)</label><input id="lk1" inputmode="numeric" pattern="\\d{4,6}" maxlength="6" autocomplete="new-password" required></div>
      <div><label for="lk2">Confirmer le code</label><input id="lk2" inputmode="numeric" pattern="\\d{4,6}" maxlength="6" autocomplete="new-password" required></div>
      <div class="full"><label for="lkd">Verrouiller</label>${sel(1)}</div><div class="full err" id="lkerr" role="alert"></div>
      <div class="full foot" style="margin-top:0"><button class="btn p">Activer le verrouillage</button></div></form>`}</div>`;
  const $ = id => root.querySelector('#' + id);
  const redraw = () => renderLockCard(root);
  const askCurrent = (title, then) => { const f = $('lkf'); f.hidden = false; f.innerHTML = `<div class="full"><label for="lkc">${title}</label><input id="lkc" inputmode="numeric" maxlength="6" autocomplete="off" required></div><div class="full err" id="lkerr" role="alert"></div><div class="full foot" style="margin-top:0"><button class="btn p">Valider</button></div>`; $('lkc').focus();
    f.onsubmit = async e => { e.preventDefault(); if (await checkPin($('lkc').value.trim())) then(); else $('lkerr').textContent = 'Code actuel incorrect.'; }; };
  if (on) {
    $('lkd').onchange = () => { setDelay($('lkd').value); toast('Délai enregistré.'); };
    $('lknow').onclick = lockNow;
    $('lkoff').onclick = () => askCurrent('Code actuel (pour désactiver)', () => { disablePin(); toast('Verrouillage désactivé.'); redraw(); });
    $('lkch').onclick = () => askCurrent('Code actuel', () => { // le code actuel reste valable tant que le nouveau n'est pas confirmé
      const f = $('lkf'); f.innerHTML = `<div><label for="lk1">Nouveau code (4 à 6 chiffres)</label><input id="lk1" inputmode="numeric" maxlength="6" autocomplete="new-password" required></div><div><label for="lk2">Confirmer</label><input id="lk2" inputmode="numeric" maxlength="6" autocomplete="new-password" required></div><div class="full err" id="lkerr" role="alert"></div><div class="full foot" style="margin-top:0"><button class="btn p">Enregistrer le nouveau code</button></div>`; $('lk1').focus();
      f.onsubmit = async e => { e.preventDefault(); const a = $('lk1').value.trim(), b = $('lk2').value.trim(); if (!/^\d{4,6}$/.test(a)) return $('lkerr').textContent = 'Le code doit contenir 4 à 6 chiffres.'; if (a !== b) return $('lkerr').textContent = 'Les deux codes sont différents.'; await setPin(a, $('lkd').value); toast('Code modifié.'); redraw(); };
    });
  } else $('lkf').onsubmit = async e => {
    e.preventDefault(); const a = $('lk1').value.trim(), b = $('lk2').value.trim();
    if (!/^\d{4,6}$/.test(a)) return $('lkerr').textContent = 'Le code doit contenir 4 à 6 chiffres.';
    if (a !== b) return $('lkerr').textContent = 'Les deux codes sont différents.';
    await setPin(a, $('lkd').value); toast('Verrouillage activé.'); redraw();
  };
}
