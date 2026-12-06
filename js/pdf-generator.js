// Générateur PDF sans dépendance (Helvetica standard, A4, logo JPEG optionnel). Fonctionne hors ligne.
// Mise en page calquée sur le modèle de facture fourni par l'utilisateur.
import { fmtPlain, fmtDate, montantEnLettres } from './invoice-logic.js';
const W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const CP = { '’':0x92,'‘':0x91,'“':0x93,'”':0x94,'–':0x96,'—':0x97,'…':0x85,'€':0x80,'œ':0x9c,'Œ':0x8c };
const WB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584]; // largeurs réelles Helvetica-Bold
const tw = (s, size, bold) => { let w = 0; const T = bold ? WB : W; for (const ch of s) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? T[c - 32] : ('îïìíÎÏ'.includes(ch) ? 278 : ch === 'ç' ? (bold ? 556 : 500) : bold ? (c >= 0xC0 && c <= 0xDF ? 700 : 580) : 556); } return w * size / 1000; };
const enc = s => { let o = ''; for (const ch of s.replace(/[\u202f\u00a0]/g, ' ')) { const c = ch.charCodeAt(0); o += c < 256 ? ch : (CP[ch] !== undefined ? String.fromCharCode(CP[ch]) : '?'); } return o.replace(/[\\()]/g, m => '\\' + m); };

// ---- logo JPEG (chargé une fois au démarrage par app.js) ----
const LOGOS = {};   // id -> { s, w, h } ; « ae » = logo auto-entrepreneur par défaut
function parseJpeg(bytes) {
  let i = 2, w = 0, h = 0;
  while (i < bytes.length) { if (bytes[i] !== 0xFF) { i++; continue; } const m = bytes[i + 1], len = (bytes[i + 2] << 8) + bytes[i + 3];
    if (m >= 0xC0 && m <= 0xC3) { h = (bytes[i + 5] << 8) + bytes[i + 6]; w = (bytes[i + 7] << 8) + bytes[i + 8]; break; } i += 2 + len; }
  if (!(bytes[0] === 0xFF && bytes[1] === 0xD8 && w && h)) return null;
  let s = ''; for (let k = 0; k < bytes.length; k++) s += String.fromCharCode(bytes[k]); return { s, w, h };
}
export function setLogo(bytes) { const l = parseJpeg(bytes); if (l) LOGOS.ae = l; }
export function registerLogos(list) {
  for (const k of Object.keys(LOGOS)) if (k !== 'ae') delete LOGOS[k];
  for (const l of list || []) { try { const p = parseJpeg(Uint8Array.from(atob(l.data), c => c.charCodeAt(0))); if (p) LOGOS[l.id] = p; } catch { /* logo ignoré */ } }
}
const logoFor = id => id === 'none' ? null : (LOGOS[id || 'ae'] || null);

class Doc {
  constructor() { this.pages = []; this.imgs = []; this.pageImgs = []; }
  add() { this.c = []; this.pages.push(this.c); this.pageImgs.push(new Set()); }
  col(c) { return c.map(v => v.toFixed(3)).join(' '); }
  text(x, y, s, { size = 10, bold = false, italic = false, align = 'l', color = [0.1, 0.1, 0.1] } = {}) {
    s = String(s ?? ''); const w = tw(s, size, bold); if (align === 'r') x -= w; else if (align === 'c') x -= w / 2;
    this.c.push(`BT /${bold ? (italic ? 'F4' : 'F2') : (italic ? 'F3' : 'F1')} ${size} Tf ${this.col(color)} rg ${x.toFixed(2)} ${(842 - y).toFixed(2)} Td (${enc(s)}) Tj ET`);
  }
  rect(x, y, w, h, fill) { this.c.push(`${this.col(fill)} rg ${x} ${842 - y - h} ${w} ${h} re f`); }
  box(x, y, w, h, color, lw = 1) { this.c.push(`${this.col(color)} RG ${lw} w ${x} ${842 - y - h} ${w} ${h} re S`); }
  rrect(x, y, w, h, r, fill) {
    const Y = 842 - y - h, k = r * 0.5523;
    this.c.push(`${this.col(fill)} rg ${x + r} ${Y} m ${x + w - r} ${Y} l ${x + w - r + k} ${Y} ${x + w} ${Y + r - k} ${x + w} ${Y + r} c ${x + w} ${Y + h - r} l ${x + w} ${Y + h - r + k} ${x + w - r + k} ${Y + h} ${x + w - r} ${Y + h} c ${x + r} ${Y + h} l ${x + r - k} ${Y + h} ${x} ${Y + h - r + k} ${x} ${Y + h - r} c ${x} ${Y + r} l ${x} ${Y + r - k} ${x + r - k} ${Y} ${x + r} ${Y} c f`);
  }
  line(x1, y1, x2, y2, color = [0.88, 0.88, 0.88], lw = 1) { this.c.push(`${this.col(color)} RG ${lw} w ${x1} ${842 - y1} m ${x2} ${842 - y2} l S`); }
  image(x, y, w, h, id) { let k = this.imgs.indexOf(id); if (k < 0) k = this.imgs.push(id) - 1; this.pageImgs[this.pageImgs.length - 1].add(k); this.c.push(`q ${w} 0 0 ${h} ${x} ${842 - y - h} cm /Im${k + 1} Do Q`); }
  wrap(s, width, size, bold) {
    const out = [];
    for (const para of String(s ?? '').split('\n')) { let cur = ''; for (const w of para.split(/\s+/)) { const t = cur ? cur + ' ' + w : w; if (tw(t, size, bold) > width && cur) { out.push(cur); cur = w; } else cur = t; } out.push(cur); }
    return out;
  }
  build() {
    const o = [], n = this.pages.length, base = 7 + this.imgs.length;
    o[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    o[2] = `<< /Type /Pages /Kids [${this.pages.map((_, i) => `${base + i * 2} 0 R`).join(' ')}] /Count ${n} >>`;
    ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'].forEach((f, i) => { o[3 + i] = `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`; });
    this.imgs.forEach((id, k) => { const L = LOGOS[id]; o[7 + k] = `<< /Type /XObject /Subtype /Image /Width ${L.w} /Height ${L.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${L.s.length} >>
stream
${L.s}
endstream`; });
    const res = i => `<< /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>${this.pageImgs[i].size ? ` /XObject << ${[...this.pageImgs[i]].map(k => `/Im${k + 1} ${7 + k} 0 R`).join(' ')} >>` : ''} >>`;
    this.pages.forEach((p, i) => {
      const s = p.join('\n');
      o[base + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources ${res(i)} /Contents ${base + 1 + i * 2} 0 R >>`;
      o[base + 1 + i * 2] = `<< /Length ${s.length} >>\nstream\n${s}\nendstream`;
    });
    let out = '%PDF-1.4\n'; const off = [];
    for (let i = 1; i < o.length; i++) { off[i] = out.length; out += `${i} 0 obj\n${o[i]}\nendobj\n`; }
    const x = out.length;
    out += `xref\n0 ${o.length}\n0000000000 65535 f \n` + off.slice(1).map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${o.length} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
    const u = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) u[i] = out.charCodeAt(i) & 255; return u;
  }
}

const BLUE = [0.012, 0.239, 0.541], GREY = [0.33, 0.33, 0.33], BOX = [0.961, 0.961, 0.961], TXT = [0.12, 0.12, 0.12];

function pageClassic(d, v) {
  const e = v.entrepreneur, c = v.client, name = `${e.nom} ${e.prenom}`.trim();
  d.rect(0, 0, 595, 9, BLUE);
  { const lg = logoFor(v.logoId); if (lg) { let h = 61, w = h * lg.w / lg.h; if (w > 110) { w = 110; h = w * lg.h / lg.w; } d.image(56, 30 + (61 - h) / 2, w, h, v.logoId || 'ae'); } }
  d.text(297, 72, 'FACTURE', { size: 26, bold: true, align: 'c', color: BLUE });
  d.line(212, 84, 382, 84);
  d.text(258, 112, `N° ${v.number}`, { size: 9.5, color: [0.35, 0.35, 0.35] });
  d.text(525, 112, `Date: ${fmtDate(v.date)}`, { size: 9.5, align: 'r', color: [0.35, 0.35, 0.35] });

  d.rrect(57, 142, 212, 185, 9, BOX); d.rrect(326, 142, 212, 185, 9, BOX);
  d.text(70, 160, 'CLIENT', { size: 9.5, bold: true, color: BLUE }); d.text(339, 160, 'FACTURÉ PAR', { size: 9.5, bold: true, color: BLUE });
  d.text(70, 183, c.nom, { size: 9.5, color: TXT }); d.text(339, 183, name, { size: 9.5, color: TXT });
  d.wrap(c.adresse, 180, 9.5).slice(0, 3).forEach((l, i) => l && d.text(70, 211 + i * 14, l, { size: 9.5, color: TXT }));
  d.wrap(e.adresse, 180, 9.5).slice(0, 2).forEach((l, i) => l && d.text(339, 211 + i * 14, l, { size: 9.5, color: TXT }));
  if (c.ice) d.text(70, 291, `ICE: ${c.ice}`, { size: 9.5, color: TXT });
  if (e.cin) d.text(339, 249, `CNIE: ${e.cin}`, { size: 9.5, color: TXT });
  d.text(339, 268, `ICE: ${e.ice}`, { size: 9.5, color: TXT });

  d.text(57, 373, 'PRESTATIONS', { size: 12, bold: true, color: BLUE });
  d.rect(56, 383, 482, 29, BLUE);
  const hd = { size: 9, bold: true, color: [1, 1, 1], align: 'c' };
  d.text(70, 401, 'Description', { ...hd, align: 'l' }); d.text(358, 401, 'Quantité', hd); d.text(447, 401, 'Montant', hd);
  const lines = d.wrap(v.description, 250, 9.5);
  lines.forEach((l, i) => d.text(70, 432 + i * 13, l, { size: 9.5, color: TXT }));
  d.text(358, 432, `${String(v.jours).replace('.', ',')} jour(s)`, { size: 9.5, align: 'c', color: TXT });
  d.text(447, 432, `${fmtPlain(v.montant)} MAD`, { size: 9.5, bold: true, align: 'c', color: TXT });
  d.line(56, 474, 538, 474, [0.89, 0.89, 0.89], 1.5);
  d.text(395, 503, `TOTAL : ${fmtPlain(v.montant)} MAD`, { size: 14.5, bold: true, align: 'c', color: BLUE });
  d.text(57, 560, `Arrêtée à la somme de : ${montantEnLettres(v.montant)}`, { size: 9, bold: true, italic: true, color: GREY });
  d.text(297, 614, v.legal, { size: 8, italic: true, align: 'c', color: GREY });

  d.text(57, 671, `Fait à ${v.city || 'Casablanca'}, le ${fmtDate(v.date)}`, { size: 9.5, color: TXT });
  d.box(312, 657, 226, 100, [0.85, 0.85, 0.85]);
  d.text(425, 700, 'Signature', { size: 9.5, align: 'c', color: TXT });
  d.text(425, 744, name, { size: 9.5, bold: true, align: 'c', color: TXT });

  d.line(57, 785, 538, 785, [0.45, 0.58, 0.75], 1);
  const info = [`Auto-Entrepreneur : ${name}`, e.cin && `CNIE : ${e.cin}`, e.telephone && `Tél: ${e.telephone}`, `ICE: ${e.ice}`, e.identifiantFiscal && `IF: ${e.identifiantFiscal}`].filter(Boolean).join(' | ');
  d.text(297, 803, info, { size: 6.8, align: 'c', color: GREY });
  if (e.adresse) d.text(297, 812, `Adresse : ${e.adresse.replace(/\s*\n\s*/g, ' ')}`, { size: 6.8, align: 'c', color: GREY });
}

// ---- Modèle « Pro » : en-tête marine + accent doré, colonnes sans cadres, panneau de total ----
const NAVY = [0.043, 0.145, 0.271], TEAL = [0.02, 0.39, 0.43], GOLD = [0.78, 0.635, 0.29], SOFT = [0.91, 0.94, 0.97], WHITE = [1, 1, 1], PALE = [0.78, 0.84, 0.93], MUTED = [0.45, 0.5, 0.58];

const docTitle = v => v.kind === 'bl' ? 'BON DE LIVRAISON' : v.kind === 'avoir' ? 'AVOIR' : 'FACTURE';
function proTop(d, v) {
  const e = v.entrepreneur, c = v.client, name = `${e.nom} ${e.prenom}`.trim(), lab = v.kind === 'bl' ? '' : ((v.kind === 'commerciale' || v.kind === 'avoir') && !v.exonere ? 'Entreprise' : 'Auto-entrepreneur');
  const headColor = v.model === 'modern' ? TEAL : NAVY;\n  d.rect(0, 0, 595, 128, headColor); d.rect(0, 128, 595, 5, v.model === 'modern' ? [0.96, 0.72, 0.30] : GOLD);
  let nx = 40;
  const lg = logoFor(v.logoId);
  if (lg) { let h = 60, w = h * lg.w / lg.h; if (w > 120) { w = 120; h = w * lg.h / lg.w; } d.rrect(40, 30, w + 8, 68, 8, WHITE); d.image(44, 34 + (60 - h) / 2, w, h, v.logoId || 'ae'); nx = 40 + w + 8 + 16; }
  d.text(nx, 54, name.toUpperCase(), { size: 15, bold: true, color: WHITE });
  d.text(nx, 70, lab, { size: 9, color: PALE });
  d.text(nx, 84, `ICE : ${e.ice}`, { size: 9, color: PALE });
  if (e.identifiantFiscal) d.text(nx, 97, `IF : ${e.identifiantFiscal}`, { size: 9, color: PALE });
  d.text(555, 66, docTitle(v), { size: docTitle(v).length > 8 ? 17 : 28, bold: true, align: 'r', color: WHITE });
  d.text(555, 86, `N° ${v.number}`, { size: 11, bold: true, align: 'r', color: GOLD });
  d.text(555, 102, `Date : ${fmtDate(v.date)}`, { size: 9.5, align: 'r', color: PALE });
  if (v.echeance && v.kind !== 'avoir' && v.kind !== 'bl') d.text(555, 116, `Échéance : ${fmtDate(v.echeance)}`, { size: 9, align: 'r', color: PALE });

  const col = (x, label, title, lines) => {
    d.text(x, 166, label, { size: 8, bold: true, color: GOLD }); d.line(x, 172, x + 240, 172, GOLD, 1);
    let y = 176; for (const t of d.wrap(title, 240, 11, true)) { y += 15; d.text(x, y, t, { size: 11, bold: true, color: NAVY }); }
    for (const l of lines) for (const w of d.wrap(l, 240, 9.5)) { y += 14; d.text(x, y, w, { size: 9.5, color: TXT }); }
  };
  col(40, 'ÉMETTEUR', name, [e.adresse, e.cin && `CNIE : ${e.cin}`, e.telephone && `Tél : ${e.telephone}`, e.email].filter(Boolean));
  col(315, 'FACTURÉ À', c.nom, [c.adresse, c.ice && `ICE : ${c.ice}`].filter(Boolean));

  return { e, c, name, lab };
}
function proFooter(d, e, name, lab = 'Auto-entrepreneur') {
  d.rect(0, 796, 595, 2, GOLD); d.rect(0, 798, 595, 44, NAVY);
  const info = [(lab ? `${lab} : ${name}` : name), e.cin && `CNIE : ${e.cin}`, e.telephone && `Tél: ${e.telephone}`, `ICE: ${e.ice}`, e.identifiantFiscal && `IF: ${e.identifiantFiscal}`].filter(Boolean).join(' | ');
  d.text(297, 817, info, { size: 7, align: 'c', color: PALE });
  if (e.adresse) d.text(297, 828, `Adresse : ${e.adresse.replace(/\s*\n\s*/g, ' ')}`, { size: 7, align: 'c', color: PALE });
}

function pagePro(d, v) {
  const { e, c, name } = proTop(d, v), showP = v.showPeriod === 'oui', dy = showP ? 0 : -48;
  if (showP) {
    d.rrect(40, 298, 515, 28, 5, SOFT);
    d.text(54, 316, 'PÉRIODE DE FACTURATION', { size: 8, bold: true, color: MUTED });
    d.text(185, 316, `du ${fmtDate(v.periodStart)} au ${fmtDate(v.periodEnd)}`, { size: 10, bold: true, color: NAVY });
  }

  d.rect(40, 348 + dy, 515, 26, NAVY);
  const hd = { size: 8.5, bold: true, color: WHITE };
  d.text(54, 365 + dy, 'DESCRIPTION', hd); d.text(385, 365 + dy, 'QUANTITÉ', { ...hd, align: 'c' }); d.text(541, 365 + dy, 'MONTANT', { ...hd, align: 'r' });
  const lines = d.wrap(v.description, 270, 10);
  lines.forEach((l, i) => d.text(54, 397 + dy + i * 14, l, { size: 10, color: TXT }));
  d.text(385, 397 + dy, `${String(v.jours).replace('.', ',')} jour(s)`, { size: 10, align: 'c', color: TXT });
  d.text(541, 397 + dy, `${fmtPlain(v.montant)} MAD`, { size: 10, bold: true, align: 'r', color: NAVY });
  const ly = 397 + dy + lines.length * 14 + 10; d.line(40, ly, 555, ly, [0.85, 0.87, 0.91], 1);

  const ty = Math.max(ly + 24, 448 + dy);
  d.rrect(345, ty, 210, 66, 8, NAVY);
  d.text(360, ty + 22, 'TOTAL À PAYER', { size: 8.5, bold: true, color: GOLD });
  d.text(541, ty + 52, `${fmtPlain(v.montant)} MAD`, { size: 19, bold: true, align: 'r', color: WHITE });
  d.text(40, ty + 22, 'Arrêtée la présente facture à la somme de', { size: 8.5, color: MUTED });
  d.wrap(montantEnLettres(v.montant), 285, 10, true).forEach((l, i) => d.text(40, ty + 40 + i * 14, l, { size: 10, bold: true, italic: true, color: NAVY }));
  d.text(40, ty + 96, v.legal, { size: 8, italic: true, color: MUTED });

  d.text(40, 674, `Fait à ${v.city || 'Casablanca'}, le ${fmtDate(v.date)}`, { size: 9.5, color: TXT });
  d.rrect(350, 686, 205, 91, 6, SOFT);
  d.text(452, 702, 'SIGNATURE ET CACHET', { size: 8, bold: true, align: 'c', color: MUTED });
  d.line(370, 750, 535, 750, [0.6, 0.65, 0.72], 1);
  d.text(452, 766, name, { size: 9, bold: true, align: 'c', color: NAVY });

  proFooter(d, e, name);
}

// ---- Facture commerciale (articles, TVA, HT/TTC), pagination automatique ----
function slimHeader(d, v, n) {
  d.rect(0, 0, 595, 52, NAVY); d.rect(0, 52, 595, 4, GOLD);
  d.text(40, 33, `${docTitle(v)} N° ${v.number}`, { size: 12, bold: true, color: WHITE }); d.text(555, 33, `Suite — page ${n}`, { size: 9, align: 'r', color: PALE });
}
function pageCommerciale(d, v) {
  const { e, c, name, lab } = proTop(d, v), exo = !!v.exonere;\n  const ACCENT = v.model === 'modern' ? TEAL : v.model === 'simple' ? [0.25, 0.29, 0.33] : NAVY; proFooter(d, e, name, lab);
  const X = exo ? { q: 345, p: 450, t: 541 } : { q: 305, p: 392, v: 428, t: 541 }; let n = 1, y;
  const more = () => { d.add(); n++; slimHeader(d, v, n); proFooter(d, e, name, lab); };
  const head = yy => { const h = { size: 8.5, bold: true, color: WHITE }; d.rect(40, yy, 515, 24, ACCENT);
    d.text(54, yy + 16, 'DÉSIGNATION', h); d.text(X.q, yy + 16, 'QTÉ', { ...h, align: 'c' }); d.text(X.p, yy + 16, exo ? 'PRIX UNIT.' : 'PRIX UNIT. HT', { ...h, align: 'r' });
    if (!exo) d.text(X.v, yy + 16, 'TVA', { ...h, align: 'c' }); d.text(X.t, yy + 16, exo ? 'MONTANT' : 'MONTANT HT', { ...h, align: 'r' }); return yy + 24; };
  if (v.kind === 'avoir') d.text(40, 280, `Avoir relatif à la facture N° ${v.avoirDeNumero} du ${fmtDate(v.avoirDeDate)}`, { size: 9.5, bold: true, color: ACCENT });
  y = head(290);
  v.lines.forEach((l, i) => {
    const ls = d.wrap(l.designation, exo ? 240 : 215, 9.5), h = ls.length * 13 + 10;
    if (y + h > 740) { more(); y = head(76); }
    if (i % 2) d.rect(40, y, 515, h, [0.965, 0.975, 0.99]);
    ls.forEach((t, k) => d.text(54, y + 15 + k * 13, t, { size: 9.5, color: TXT }));
    d.text(X.q, y + 15, String(l.quantite).replace('.', ','), { size: 9.5, align: 'c', color: TXT });
    d.text(X.p, y + 15, fmtPlain(l.prixHT), { size: 9.5, align: 'r', color: TXT });
    if (!exo) d.text(X.v, y + 15, `${l.tva}%`, { size: 9.5, align: 'c', color: TXT });
    d.text(X.t, y + 15, fmtPlain(l.totalHT), { size: 9.5, bold: true, align: 'r', color: ACCENT });
    y += h; d.line(40, y, 555, y, [0.88, 0.9, 0.94], 0.6);
  });
  const H = 22 + (exo ? 1 : Math.max(1, v.tva.length)) * 14 + 8 + 62;
  if (y + H + 150 > 786) { more(); y = 76; }
  let ty = y + 24;
  d.text(335, ty, exo ? 'Total (HT = TTC)' : 'Total HT', { size: 9.5, color: TXT }); d.text(555, ty, `${fmtPlain(v.totalHT)} MAD`, { size: 9.5, bold: true, align: 'r', color: TXT });
  if (exo) { ty += 14; d.text(335, ty, 'TVA : exonération (Art. 91 CGI)', { size: 8.5, italic: true, color: MUTED }); }
  else v.tva.forEach(t => { ty += 14; d.text(335, ty, `TVA ${t.rate}% (base ${fmtPlain(t.base)})`, { size: 9.5, color: TXT }); d.text(555, ty, `${fmtPlain(t.amount)} MAD`, { size: 9.5, align: 'r', color: TXT }); });
  ty += 10; d.rrect(335, ty, 220, 62, 8, ACCENT);
  d.text(350, ty + 22, v.kind === 'avoir' ? "TOTAL DE L'AVOIR" : (exo ? 'TOTAL À PAYER' : 'TOTAL TTC'), { size: 8.5, bold: true, color: GOLD });
  d.text(541, ty + 50, `${fmtPlain(v.totalTTC)} MAD`, { size: 18, bold: true, align: 'r', color: WHITE });
  let ly = y + 24; d.text(40, ly, v.kind === 'avoir' ? 'Arrêté le présent avoir à la somme de' : 'Arrêtée la présente facture à la somme de', { size: 8.5, color: MUTED });
  const wl = d.wrap(montantEnLettres(v.totalTTC), 270, 10, true); wl.forEach((t, k) => d.text(40, ly + 16 + k * 14, t, { size: 10, bold: true, italic: true, color: ACCENT })); ly += 16 + wl.length * 14;
  if (v.conditions) { ly += 14; d.text(40, ly, v.kind === 'avoir' ? 'Motif' : 'Conditions de paiement', { size: 8.5, bold: true, color: MUTED }); const cl = d.wrap(v.conditions, 270, 9.5); cl.forEach((t, k) => d.text(40, ly + 14 + k * 13, t, { size: 9.5, color: TXT })); ly += 14 + cl.length * 13; }
  if (v.legal) { ly += 16; d.wrap(v.legal, 270, 8).forEach((t, k) => d.text(40, ly + k * 11, t, { size: 8, italic: true, color: MUTED })); ly += 11; }
  const sy = 684;
  d.text(40, sy + 4, `Fait à ${v.city || 'Casablanca'}, le ${fmtDate(v.date)}`, { size: 9.5, color: TXT });
  d.rrect(350, sy + 12, 205, 78, 6, SOFT);
  d.text(452, sy + 28, 'SIGNATURE ET CACHET', { size: 8, bold: true, align: 'c', color: MUTED });
  d.line(370, sy + 69, 535, sy + 69, [0.6, 0.65, 0.72], 1);
  d.text(452, sy + 84, name, { size: 9, bold: true, align: 'c', color: ACCENT });
}


// ---- Bon de livraison : articles et quantités (sans prix), cadres « Livré par » / « Reçu par » ----
function pageBL(d, v) {
  const { e, c, name, lab } = proTop(d, v); proFooter(d, e, name, lab);
  let n = 1, y; const more = () => { d.add(); n++; slimHeader(d, v, n); proFooter(d, e, name, lab); };
  const head = yy => { const h = { size: 8.5, bold: true, color: WHITE }; d.rect(40, yy, 515, 24, NAVY); d.text(54, yy + 16, 'DÉSIGNATION', h); d.text(541, yy + 16, 'QUANTITÉ', { ...h, align: 'r' }); return yy + 24; };
  y = head(290);
  v.lines.forEach((l, i) => {
    const ls = d.wrap(l.designation, 380, 9.5), h = ls.length * 13 + 10;
    if (y + h > 700) { more(); y = head(76); }
    if (i % 2) d.rect(40, y, 515, h, [0.965, 0.975, 0.99]);
    ls.forEach((t, k) => d.text(54, y + 15 + k * 13, t, { size: 9.5, color: TXT }));
    d.text(541, y + 15, `${String(l.quantite).replace('.', ',')}${l.unite ? ' ' + l.unite : ''}`, { size: 9.5, bold: true, align: 'r', color: NAVY });
    y += h; d.line(40, y, 555, y, [0.88, 0.9, 0.94], 0.6);
  });
  if (v.observations) { const ol = d.wrap(v.observations, 515, 9.5); y += 22; d.text(40, y, 'Observations', { size: 8.5, bold: true, color: MUTED }); ol.forEach((t, k) => d.text(40, y + 14 + k * 13, t, { size: 9.5, color: TXT })); y += 14 + ol.length * 13; }
  if (y + 150 > 786) { more(); y = 76; }
  const sy = y + 40;
  d.text(40, sy, `Fait à ${v.city || 'Casablanca'}, le ${fmtDate(v.date)}`, { size: 9.5, color: TXT });
  d.box(40, sy + 16, 240, 90, [0.85, 0.85, 0.85]); d.text(160, sy + 34, 'Livré par', { size: 8.5, align: 'c', color: MUTED }); d.text(160, sy + 96, name, { size: 9.5, bold: true, align: 'c', color: NAVY });
  d.box(315, sy + 16, 240, 90, [0.85, 0.85, 0.85]); d.text(435, sy + 34, 'Reçu par (nom, date, cachet et signature)', { size: 8.5, align: 'c', color: MUTED });
}

export const MODELS = { classique: pageClassic, simple: pageClassic, pro: pagePro, modern: pagePro };
export function renderInvoices(invs) { const d = new Doc(); for (const v of invs) { d.add(); (v.kind === 'bl' ? pageBL : (v.kind === 'commerciale' || v.kind === 'avoir') ? pageCommerciale : (MODELS[v.model] || pageClassic))(d, v); } return d.build(); }
