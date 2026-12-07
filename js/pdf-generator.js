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
  constructor() { this.pages = []; this.imgs = []; this.pageImgs = []; this.ops = []; }
  add() { this.c = []; this.pages.push(this.c); this.pageImgs.push(new Set()); this.o = []; this.ops.push(this.o); }
  col(c) { return c.map(v => v.toFixed(3)).join(' '); }
  text(x, y, s, { size = 10, bold = false, italic = false, align = 'l', color = [0.1, 0.1, 0.1] } = {}) {
    s = String(s ?? ''); this.o.push({ k: 't', x, y, s, size, bold, italic, align, color }); const w = tw(s, size, bold); if (align === 'r') x -= w; else if (align === 'c') x -= w / 2;
    this.c.push(`BT /${bold ? (italic ? 'F4' : 'F2') : (italic ? 'F3' : 'F1')} ${size} Tf ${this.col(color)} rg ${x.toFixed(2)} ${(842 - y).toFixed(2)} Td (${enc(s)}) Tj ET`);
  }
  rect(x, y, w, h, fill) { this.o.push({ k: 'r', x, y, w, h, fill }); this.c.push(`${this.col(fill)} rg ${x} ${842 - y - h} ${w} ${h} re f`); }
  box(x, y, w, h, color, lw = 1) { this.o.push({ k: 'b', x, y, w, h, color, lw }); this.c.push(`${this.col(color)} RG ${lw} w ${x} ${842 - y - h} ${w} ${h} re S`); }
  rrect(x, y, w, h, r, fill) {
    this.o.push({ k: 'rr', x, y, w, h, r, fill });
    const Y = 842 - y - h, k = r * 0.5523;
    this.c.push(`${this.col(fill)} rg ${x + r} ${Y} m ${x + w - r} ${Y} l ${x + w - r + k} ${Y} ${x + w} ${Y + r - k} ${x + w} ${Y + r} c ${x + w} ${Y + h - r} l ${x + w} ${Y + h - r + k} ${x + w - r + k} ${Y + h} ${x + w - r} ${Y + h} c ${x + r} ${Y + h} l ${x + r - k} ${Y + h} ${x} ${Y + h - r + k} ${x} ${Y + h - r} c ${x} ${Y + r} l ${x} ${Y + r - k} ${x + r - k} ${Y} ${x + r} ${Y} c f`);
  }
  line(x1, y1, x2, y2, color = [0.88, 0.88, 0.88], lw = 1) { this.o.push({ k: 'l', x1, y1, x2, y2, color, lw }); this.c.push(`${this.col(color)} RG ${lw} w ${x1} ${842 - y1} m ${x2} ${842 - y2} l S`); }
  image(x, y, w, h, id) { this.o.push({ k: 'i', x, y, w, h, id }); let k = this.imgs.indexOf(id); if (k < 0) k = this.imgs.push(id) - 1; this.pageImgs[this.pageImgs.length - 1].add(k); this.c.push(`q ${w} 0 0 ${h} ${x} ${842 - y - h} cm /Im${k + 1} Do Q`); }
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
  if (c.identifiantFiscal) d.text(70, 305, `IF: ${c.identifiantFiscal}`, { size: 8.5, color: TXT });
  if (c.registreCommerce) d.text(70, 318, `RC: ${c.registreCommerce}`, { size: 8.5, color: TXT });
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
  d.text(425, 676, 'Signature et cachet', { size: 9, bold: true, align: 'c', color: GREY });
  d.text(425, 744, name, { size: 9.5, bold: true, align: 'c', color: TXT });

  d.line(57, 785, 538, 785, [0.45, 0.58, 0.75], 1);
  const info = footInfo(e, name, 'Auto-entrepreneur');
  d.text(297, 803, info, { size: 6.8, align: 'c', color: GREY });
  if (e.adresse) d.text(297, 812, `Adresse : ${e.adresse.replace(/\s*\n\s*/g, ' ')}`, { size: 6.8, align: 'c', color: GREY });
}

// ---- Palettes ----
const NAVY = [0.043, 0.145, 0.271], GOLD = [0.78, 0.635, 0.29], SOFT = [0.91, 0.94, 0.97], WHITE = [1, 1, 1], PALE = [0.78, 0.84, 0.93], MUTED = [0.45, 0.5, 0.58];
const TEAL = [0.02, 0.39, 0.43], TEAL_SOFT = [0.925, 0.962, 0.962], TEAL_LINE = [0.8, 0.88, 0.88], AMBER = [0.96, 0.72, 0.30];
const INK = [0.12, 0.13, 0.15], GREYT = [0.42, 0.44, 0.48], GREYL = [0.8, 0.81, 0.83];

const docTitle = v => (v.kind === 'bl' ? 'BON DE LIVRAISON' : v.kind === 'avoir' ? 'AVOIR' : v.kind === 'devis' ? 'DEVIS' : v.kind === 'acompte' ? 'FACTURE D’ACOMPTE' : 'FACTURE') + (v.documentMode === 'test' ? ' — TEST' : '');
const fullName = e => `${e.nom} ${e.prenom || ''}`.trim();
const roleLabel = v => v.entrepreneur?.typeEntreprise === 'auto-entrepreneur' ? 'Auto-entrepreneur' : 'Entreprise';
const sellerLines = e => [e.adresse, [e.cin && `CNIE : ${e.cin}`, e.telephone && `Tél : ${e.telephone}`].filter(Boolean).join(' · '), e.email, e.registreCommerce && `RC : ${e.registreCommerce}`, e.taxeProfessionnelle && `Taxe professionnelle : ${e.taxeProfessionnelle}`, e.cnss && `CNSS : ${e.cnss}`].filter(Boolean);
const buyerLines = c => [c.adresse, c.ice && `ICE : ${c.ice}`, c.identifiantFiscal && `IF : ${c.identifiantFiscal}`, c.registreCommerce && `RC : ${c.registreCommerce}`].filter(Boolean);
const footInfo = (e, name, lab) => [(lab ? `${lab} : ${name}` : name), e.cin && `CNIE: ${e.cin}`, e.telephone && `Tél: ${e.telephone}`, e.ice && `ICE: ${e.ice}`, e.identifiantFiscal && `IF: ${e.identifiantFiscal}`, e.registreCommerce && `RC: ${e.registreCommerce}`, e.taxeProfessionnelle && `TP: ${e.taxeProfessionnelle}`, e.cnss && `CNSS: ${e.cnss}`].filter(Boolean).join(' | ');
const oneLine = a => String(a || '').replace(/\s*\n\s*/g, ' ');
// Logo de l'entreprise (si défini) : renvoie la largeur occupée
function drawLogo(d, v, x, y, maxW, maxH) {
  const lg = logoFor(v.logoId); if (!lg) return 0;
  let h = maxH, w = h * lg.w / lg.h; if (w > maxW) { w = maxW; h = w * lg.h / lg.w; }
  d.image(x, y + (maxH - h) / 2, w, h, v.logoId || 'ae'); return w;
}

// =====================================================================================================
// Modèle « Pro » : en-tête marine + accent doré, colonnes sans cadres, panneau de total
// =====================================================================================================
function proTop(d, v) {
  const e = v.entrepreneur, c = v.client, name = fullName(e), lab = roleLabel(v);
  d.rect(0, 0, 595, 128, NAVY); d.rect(0, 128, 595, 5, GOLD);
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
  col(40, 'ÉMETTEUR', name, sellerLines(e));
  col(315, 'FACTURÉ À', c.nom, buyerLines(c));
  return { e, c, name, lab };
}
function proFooter(d, e, name, lab = 'Auto-entrepreneur') {
  d.rect(0, 796, 595, 2, GOLD); d.rect(0, 798, 595, 44, NAVY);
  d.text(297, 817, footInfo(e, name, lab), { size: 7, align: 'c', color: PALE });
  if (e.adresse) d.text(297, 828, `Adresse : ${oneLine(e.adresse)}`, { size: 7, align: 'c', color: PALE });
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
  proSign(d, 684, name, v);
  proFooter(d, e, name);
}
function proSign(d, sy, name, v) {
  d.text(40, sy + 4, `Fait à ${v.city || 'Casablanca'}, le ${fmtDate(v.date)}`, { size: 9.5, color: TXT });
  d.box(315, sy + 12, 240, 90, [0.75, 0.75, 0.75], 0.9);   // un seul cadre, sans couleur
  d.text(435, sy + 28, 'CACHET ET SIGNATURE', { size: 8, bold: true, align: 'c', color: GREYT });
  d.text(435, sy + 94, name, { size: 9, bold: true, align: 'c', color: INK });
}
function proSlim(d, v, n) {
  d.rect(0, 0, 595, 52, NAVY); d.rect(0, 52, 595, 4, GOLD);
  d.text(40, 33, `${docTitle(v)} N° ${v.number}`, { size: 12, bold: true, color: WHITE }); d.text(555, 33, `Suite — page ${n}`, { size: 9, align: 'r', color: PALE });
}
function proHead(d, yy, X, exo) {
  const h = { size: 8.5, bold: true, color: WHITE }; d.rect(40, yy, 515, 24, NAVY);
  d.text(54, yy + 16, 'DÉSIGNATION', h); d.text(X.q, yy + 16, 'QTÉ', { ...h, align: 'c' }); d.text(X.p, yy + 16, exo ? 'PRIX UNIT.' : 'PRIX UNIT. HT', { ...h, align: 'r' });
  if (!exo) d.text(X.v, yy + 16, 'TVA', { ...h, align: 'c' }); d.text(X.t, yy + 16, exo ? 'MONTANT' : 'MONTANT HT', { ...h, align: 'r' }); return yy + 24;
}
function proTotal(d, ty, label, amount) {
  d.rrect(335, ty, 220, 62, 8, NAVY);
  d.text(350, ty + 22, label, { size: 8.5, bold: true, color: GOLD });
  d.text(541, ty + 50, amount, { size: 18, bold: true, align: 'r', color: WHITE });
}

// =====================================================================================================
// Modèle « Simple » (épuré) : noir et blanc, filets fins, aucune couleur de fond — idéal pour l'impression
// =====================================================================================================
function simpleTop(d, v) {
  const e = v.entrepreneur, c = v.client, name = fullName(e), lab = roleLabel(v);
  const lw = drawLogo(d, v, 40, 34, 110, 56), lx = lw ? 40 + lw + 14 : 40;
  d.text(lx, 52, name, { size: 13, bold: true, color: INK });
  if (lab) d.text(lx, 66, lab, { size: 8.5, color: GREYT });
  d.text(lx, lab ? 79 : 66, `ICE : ${e.ice}`, { size: 8.5, color: GREYT });
  if (e.identifiantFiscal) d.text(lx, lab ? 92 : 79, `IF : ${e.identifiantFiscal}`, { size: 8.5, color: GREYT });
  d.text(555, 54, docTitle(v), { size: docTitle(v).length > 8 ? 16 : 24, bold: true, align: 'r', color: INK });
  d.text(555, 74, `N° ${v.number}`, { size: 10.5, bold: true, align: 'r', color: INK });
  d.text(555, 88, `Date : ${fmtDate(v.date)}`, { size: 9, align: 'r', color: GREYT });
  if (v.echeance && v.kind !== 'avoir' && v.kind !== 'bl') d.text(555, 101, `Échéance : ${fmtDate(v.echeance)}`, { size: 9, align: 'r', color: GREYT });
  d.line(40, 118, 555, 118, INK, 1.2);
  const col = (x, label, title, lines) => {
    d.text(x, 144, label, { size: 8, bold: true, color: GREYT });
    let y = 148; for (const t of d.wrap(title, 235, 11, true)) { y += 15; d.text(x, y, t, { size: 11, bold: true, color: INK }); }
    for (const l of lines) for (const w of d.wrap(l, 235, 9.5)) { y += 14; d.text(x, y, w, { size: 9.5, color: INK }); }
  };
  col(40, 'ÉMETTEUR', name, sellerLines(e));
  col(315, 'FACTURÉ À', c.nom, buyerLines(c));
  return { e, c, name, lab };
}
function simpleFooter(d, e, name, lab = 'Auto-entrepreneur') {
  d.line(40, 790, 555, 790, GREYL, 0.8);
  d.text(297, 806, footInfo(e, name, lab), { size: 7, align: 'c', color: GREYT });
  if (e.adresse) d.text(297, 817, `Adresse : ${oneLine(e.adresse)}`, { size: 7, align: 'c', color: GREYT });
}
function simpleSlim(d, v, n) {
  d.text(40, 32, `${docTitle(v)} N° ${v.number}`, { size: 11, bold: true, color: INK }); d.text(555, 32, `Suite — page ${n}`, { size: 9, align: 'r', color: GREYT });
  d.line(40, 42, 555, 42, INK, 1);
}
function simpleHead(d, yy, X, exo) {
  const h = { size: 8.5, bold: true, color: GREYT }; d.line(40, yy, 555, yy, INK, 1); d.line(40, yy + 24, 555, yy + 24, INK, 1);
  d.text(54, yy + 16, 'DÉSIGNATION', h); d.text(X.q, yy + 16, 'QTÉ', { ...h, align: 'c' }); d.text(X.p, yy + 16, exo ? 'PRIX UNIT.' : 'PRIX UNIT. HT', { ...h, align: 'r' });
  if (!exo) d.text(X.v, yy + 16, 'TVA', { ...h, align: 'c' }); d.text(X.t, yy + 16, exo ? 'MONTANT' : 'MONTANT HT', { ...h, align: 'r' }); return yy + 24;
}
function simpleTotal(d, ty, label, amount) {
  d.line(335, ty, 555, ty, INK, 1.2);
  d.text(335, ty + 22, label, { size: 8.5, bold: true, color: GREYT });
  d.text(555, ty + 50, amount, { size: 18, bold: true, align: 'r', color: INK });
}
// Bas de page : lieu et date, puis deux cadres côte à côte « CACHET » et « SIGNATURE »
function simpleSign(d, sy, name, v) {
  d.text(40, sy + 4, `Fait à ${v.city || 'Casablanca'}, le ${fmtDate(v.date)}`, { size: 9.5, color: INK });
  d.box(315, sy + 12, 240, 90, [0.75, 0.75, 0.75], 0.9);   // un seul cadre
  d.text(435, sy + 28, 'CACHET ET SIGNATURE', { size: 8, bold: true, align: 'c', color: GREYT });
  d.text(435, sy + 94, name, { size: 8.5, bold: true, align: 'c', color: INK });
}
function pageSimple(d, v) {
  const { e, name } = simpleTop(d, v), showP = v.showPeriod === 'oui';
  let yh = 262;
  if (showP) { d.text(40, 262, `Période de facturation : du ${fmtDate(v.periodStart)} au ${fmtDate(v.periodEnd)}`, { size: 9.5, bold: true, color: INK }); yh = 278; }
  const X = { q: 385, p: 460, t: 541 };
  d.line(40, yh, 555, yh, INK, 1); d.line(40, yh + 24, 555, yh + 24, INK, 1);
  const hd = { size: 8.5, bold: true, color: GREYT };
  d.text(54, yh + 16, 'DESCRIPTION', hd); d.text(X.q, yh + 16, 'QUANTITÉ', { ...hd, align: 'c' }); d.text(X.t, yh + 16, 'MONTANT', { ...hd, align: 'r' });
  const lines = d.wrap(v.description, 280, 10), y0 = yh + 46;
  lines.forEach((l, i) => d.text(54, y0 + i * 14, l, { size: 10, color: INK }));
  d.text(X.q, y0, `${String(v.jours).replace('.', ',')} jour(s)`, { size: 10, align: 'c', color: INK });
  d.text(X.t, y0, `${fmtPlain(v.montant)} MAD`, { size: 10, bold: true, align: 'r', color: INK });
  const ly = y0 + lines.length * 14 + 6; d.line(40, ly, 555, ly, GREYL, 0.8);
  const ty = Math.max(ly + 26, yh + 120);
  simpleTotal(d, ty, 'TOTAL À PAYER', `${fmtPlain(v.montant)} MAD`);
  d.text(40, ty + 22, 'Arrêtée la présente facture à la somme de', { size: 8.5, color: GREYT });
  d.wrap(montantEnLettres(v.montant), 285, 10, true).forEach((l, i) => d.text(40, ty + 40 + i * 14, l, { size: 10, bold: true, italic: true, color: INK }));
  if (v.legal) d.wrap(v.legal, 515, 8).slice(0, 3).forEach((l, i) => d.text(40, ty + 96 + i * 11, l, { size: 8, italic: true, color: GREYT }));
  simpleSign(d, 684, name, v);
  simpleFooter(d, e, name);
}

// =====================================================================================================
// Modèle « Moderne » : bandeau fin, cartes arrondies teintées, accent turquoise
// =====================================================================================================
function modernTop(d, v) {
  const e = v.entrepreneur, c = v.client, name = fullName(e), lab = roleLabel(v);
  d.rect(0, 0, 595, 8, TEAL); d.rect(0, 8, 595, 2.5, AMBER);
  const lw = drawLogo(d, v, 40, 32, 110, 56), lx = lw ? 40 + lw + 14 : 40;
  d.text(lx, 52, name, { size: 14, bold: true, color: INK });
  if (lab) d.text(lx, 67, lab, { size: 9, color: MUTED });
  d.text(lx, lab ? 80 : 67, `ICE : ${e.ice}`, { size: 9, color: MUTED });
  if (e.identifiantFiscal) d.text(lx, lab ? 92 : 80, `IF : ${e.identifiantFiscal}`, { size: 9, color: MUTED });
  d.text(555, 58, docTitle(v), { size: docTitle(v).length > 8 ? 17 : 27, bold: true, align: 'r', color: TEAL });
  const t = `N° ${v.number}`, pw = tw(t, 10, true) + 24; d.rrect(555 - pw, 68, pw, 21, 10.5, TEAL); d.text(555 - pw / 2, 82.5, t, { size: 10, bold: true, align: 'c', color: WHITE });
  d.text(555, 106, `Date : ${fmtDate(v.date)}`, { size: 9.5, align: 'r', color: GREYT });
  if (v.echeance && v.kind !== 'avoir' && v.kind !== 'bl') d.text(555, 119, `Échéance : ${fmtDate(v.echeance)}`, { size: 9, align: 'r', color: GREYT });

  const card = (label, title, lines) => { const out = []; for (const t2 of d.wrap(title, 212, 11, true)) out.push([t2, 11, true]); for (const l of lines) for (const w of d.wrap(l, 212, 9.5)) out.push([w, 9.5, false]); return { label, out: out.slice(0, 7) }; };
  const A = card('ÉMETTEUR', name, sellerLines(e)), B = card('FACTURÉ À', c.nom, buyerLines(c));
  const h = Math.max(88, 40 + Math.max(A.out.length, B.out.length) * 14.5);
  [[40, A], [315, B]].forEach(([x, K]) => {
    d.rrect(x, 144, 240, h, 9, TEAL_SOFT);
    d.text(x + 14, 163, K.label, { size: 8, bold: true, color: TEAL });
    K.out.forEach(([s, sz, b], i) => d.text(x + 14, 182 + i * 14.5, s, { size: sz, bold: b, color: b ? INK : TXT }));
  });
  return { e, c, name, lab };
}
function modernFooter(d, e, name, lab = 'Auto-entrepreneur') {
  d.rect(40, 790, 515, 1.2, TEAL);
  d.text(297, 806, footInfo(e, name, lab), { size: 7, align: 'c', color: MUTED });
  if (e.adresse) d.text(297, 817, `Adresse : ${oneLine(e.adresse)}`, { size: 7, align: 'c', color: MUTED });
}
function modernSlim(d, v, n) {
  d.rect(0, 0, 595, 6, TEAL);
  d.text(40, 32, `${docTitle(v)} N° ${v.number}`, { size: 11, bold: true, color: TEAL }); d.text(555, 32, `Suite — page ${n}`, { size: 9, align: 'r', color: MUTED });
  d.line(40, 42, 555, 42, TEAL_LINE, 1);
}
function modernHead(d, yy, X, exo) {
  const h = { size: 8.5, bold: true, color: TEAL }; d.rrect(40, yy, 515, 24, 7, TEAL_SOFT);
  d.text(54, yy + 16, 'DÉSIGNATION', h); d.text(X.q, yy + 16, 'QTÉ', { ...h, align: 'c' }); d.text(X.p, yy + 16, exo ? 'PRIX UNIT.' : 'PRIX UNIT. HT', { ...h, align: 'r' });
  if (!exo) d.text(X.v, yy + 16, 'TVA', { ...h, align: 'c' }); d.text(X.t, yy + 16, exo ? 'MONTANT' : 'MONTANT HT', { ...h, align: 'r' }); return yy + 24;
}
function modernTotal(d, ty, label, amount) {
  d.rrect(335, ty, 220, 62, 12, TEAL);
  d.text(350, ty + 22, label, { size: 8.5, bold: true, color: AMBER });
  d.text(541, ty + 50, amount, { size: 18, bold: true, align: 'r', color: WHITE });
}
function modernSign(d, sy, name, v) {
  d.text(40, sy + 4, `Fait à ${v.city || 'Casablanca'}, le ${fmtDate(v.date)}`, { size: 9.5, color: TXT });
  d.box(315, sy + 12, 240, 90, [0.75, 0.75, 0.75], 0.9);   // un seul cadre, sans couleur
  d.text(435, sy + 28, 'CACHET ET SIGNATURE', { size: 8, bold: true, align: 'c', color: GREYT });
  d.text(435, sy + 94, name, { size: 8.5, bold: true, align: 'c', color: INK });
}
function pageModern(d, v) {
  const { e, name } = modernTop(d, v), showP = v.showPeriod === 'oui';
  let yh = 282;
  if (showP) { d.rrect(40, 280, 515, 24, 12, TEAL_SOFT); d.text(54, 296, 'PÉRIODE DE FACTURATION', { size: 8, bold: true, color: TEAL }); d.text(196, 296, `du ${fmtDate(v.periodStart)} au ${fmtDate(v.periodEnd)}`, { size: 9.5, bold: true, color: INK }); yh = 316; }
  const X = { q: 385, p: 460, t: 541 };
  d.rrect(40, yh, 515, 24, 7, TEAL_SOFT);
  const hd = { size: 8.5, bold: true, color: TEAL };
  d.text(54, yh + 16, 'DESCRIPTION', hd); d.text(X.q, yh + 16, 'QUANTITÉ', { ...hd, align: 'c' }); d.text(X.t, yh + 16, 'MONTANT', { ...hd, align: 'r' });
  const lines = d.wrap(v.description, 280, 10), y0 = yh + 46;
  lines.forEach((l, i) => d.text(54, y0 + i * 14, l, { size: 10, color: INK }));
  d.text(X.q, y0, `${String(v.jours).replace('.', ',')} jour(s)`, { size: 10, align: 'c', color: INK });
  d.text(X.t, y0, `${fmtPlain(v.montant)} MAD`, { size: 10, bold: true, align: 'r', color: TEAL });
  const ly = y0 + lines.length * 14 + 6; d.line(40, ly, 555, ly, TEAL_LINE, 1);
  const ty = Math.max(ly + 26, yh + 110);
  modernTotal(d, ty, 'TOTAL À PAYER', `${fmtPlain(v.montant)} MAD`);
  d.text(40, ty + 14, 'Arrêtée la présente facture à la somme de', { size: 8.5, color: MUTED });
  d.wrap(montantEnLettres(v.montant), 270, 10, true).forEach((l, i) => d.text(40, ty + 32 + i * 14, l, { size: 10, bold: true, italic: true, color: TEAL }));
  if (v.legal) d.wrap(v.legal, 515, 8).slice(0, 3).forEach((l, i) => d.text(40, ty + 92 + i * 11, l, { size: 8, italic: true, color: MUTED }));
  modernSign(d, 684, name, v);
  modernFooter(d, e, name);
}

// =====================================================================================================
// Facture commerciale / avoir (articles, TVA, HT/TTC) : même mise en page, 3 habillages selon le modèle choisi
// =====================================================================================================
const THEMES = {
  pro:    { accent: NAVY, alt: [0.965, 0.975, 0.99], rule: [0.88, 0.9, 0.94], top: proTop, footer: proFooter, slim: proSlim, head: proHead, total: proTotal, sign: proSign, label: MUTED },
  modern: { accent: TEAL, alt: [0.955, 0.98, 0.98], rule: TEAL_LINE, top: modernTop, footer: modernFooter, slim: modernSlim, head: modernHead, total: modernTotal, sign: modernSign, label: MUTED },
  simple: { accent: INK, alt: null, rule: GREYL, top: simpleTop, footer: simpleFooter, slim: simpleSlim, head: simpleHead, total: simpleTotal, sign: simpleSign, label: GREYT },
};
const themeOf = m => THEMES[m === 'modern' ? 'modern' : m === 'simple' ? 'simple' : 'pro'];

function pageCommerciale(d, v) {
  const T = themeOf(v.model), { e, c, name, lab } = T.top(d, v), exo = !!v.exonere; T.footer(d, e, name, lab);
  const X = exo ? { q: 345, p: 450, t: 541 } : { q: 305, p: 392, v: 428, t: 541 }; let n = 1, y;
  const more = () => { d.add(); n++; T.slim(d, v, n); T.footer(d, e, name, lab); };
  if (v.kind === 'avoir') d.text(40, 280, `Avoir relatif à la facture N° ${v.avoirDeNumero} du ${fmtDate(v.avoirDeDate)}`, { size: 9.5, bold: true, color: T.accent });
  if (v.kind === 'devis') d.text(40, 280, `Devis valable jusqu’au : ${v.validUntil ? fmtDate(v.validUntil) : 'non précisé'}`, { size: 9.5, bold: true, color: T.accent });
  if (v.kind === 'acompte') d.text(40, 280, `Acompte de ${Number(v.depositPercent || 0).toFixed(2)} % sur le devis N° ${v.devisNumero || ''}`, { size: 9.5, bold: true, color: T.accent });
  y = T.head(d, 290, X, exo);
  v.lines.forEach((l, i) => {
    const ls = d.wrap(l.designation, exo ? 240 : 215, 9.5), h = ls.length * 13 + 10;
    if (y + h > 740) { more(); y = T.head(d, 76, X, exo); }
    if (i % 2 && T.alt) d.rect(40, y, 515, h, T.alt);
    ls.forEach((t, k) => d.text(54, y + 15 + k * 13, t, { size: 9.5, color: TXT }));
    d.text(X.q, y + 15, String(l.quantite).replace('.', ','), { size: 9.5, align: 'c', color: TXT });
    d.text(X.p, y + 15, fmtPlain(l.prixHT), { size: 9.5, align: 'r', color: TXT });
    if (!exo) d.text(X.v, y + 15, `${l.tva}%`, { size: 9.5, align: 'c', color: TXT });
    d.text(X.t, y + 15, fmtPlain(l.totalHT), { size: 9.5, bold: true, align: 'r', color: T.accent });
    y += h; d.line(40, y, 555, y, T.rule, 0.6);
  });
  const H = 22 + (exo ? 1 : Math.max(1, v.tva.length)) * 14 + 8 + 62 + (v.acompteDocs?.length ? 60 : 0);
  if (y + H + 150 > 786) { more(); y = 76; }
  let ty = y + 24;
  d.text(335, ty, exo ? 'Total (HT = TTC)' : 'Total HT', { size: 9.5, color: TXT }); d.text(555, ty, `${fmtPlain(v.totalHT)} MAD`, { size: 9.5, bold: true, align: 'r', color: TXT });
  if (exo) { ty += 14; d.text(335, ty, v.entrepreneur?.typeEntreprise === 'auto-entrepreneur' ? 'TVA non applicable — régime auto-entrepreneur' : 'TVA : exonération (selon régime applicable)', { size: 8.5, italic: true, color: T.label }); }
  else v.tva.forEach(t => { ty += 14; d.text(335, ty, `TVA ${t.rate}% (base ${fmtPlain(t.base)})`, { size: 9.5, color: TXT }); d.text(555, ty, `${fmtPlain(t.amount)} MAD`, { size: 9.5, align: 'r', color: TXT }); });
  ty += 10; T.total(d, ty, v.kind === 'avoir' ? "TOTAL DE L'AVOIR" : v.kind === 'devis' ? 'TOTAL DU DEVIS' : v.kind === 'acompte' ? 'TOTAL DE L’ACOMPTE' : (exo ? 'TOTAL À PAYER' : 'TOTAL TTC'), `${fmtPlain(v.totalTTC)} MAD`);
  if (v.acompteDocs?.length) {
    const dep = v.acompteDocs.reduce((s, a) => s + Number(a.montant || 0), 0), net = Math.max(0, Number(v.totalTTC) - dep);
    ty += 62 + 20;   // sous le cadre du total (hauteur 62), jamais dessus
    d.text(335, ty, 'Acomptes déjà facturés', { size: 9.5, color: TXT }); d.text(555, ty, `- ${fmtPlain(dep)} MAD`, { size: 9.5, bold: true, align: 'r', color: TXT });
    ty += 10; d.line(335, ty, 555, ty, T.accent, 1);
    ty += 18; d.text(335, ty, 'NET À PAYER', { size: 10.5, bold: true, color: T.accent }); d.text(555, ty, `${fmtPlain(net)} MAD`, { size: 12, bold: true, align: 'r', color: T.accent });
  }
  let ly = y + 24; d.text(40, ly, v.kind === 'avoir' ? 'Arrêté le présent avoir à la somme de' : v.kind === 'devis' ? 'Arrêté le présent devis à la somme de' : v.kind === 'acompte' ? 'Arrêtée la présente facture d’acompte à la somme de' : 'Arrêtée la présente facture à la somme de', { size: 8.5, color: T.label });
  const wl = d.wrap(montantEnLettres(v.totalTTC), 270, 10, true); wl.forEach((t, k) => d.text(40, ly + 16 + k * 14, t, { size: 10, bold: true, italic: true, color: T.accent })); ly += 16 + wl.length * 14;
  if (v.conditions) { ly += 14; d.text(40, ly, v.kind === 'avoir' ? 'Motif' : v.kind === 'devis' ? 'Conditions du devis' : 'Conditions de paiement', { size: 8.5, bold: true, color: T.label }); const cl = d.wrap(v.conditions, 270, 9.5); cl.forEach((t, k) => d.text(40, ly + 14 + k * 13, t, { size: 9.5, color: TXT })); ly += 14 + cl.length * 13; }
  if (v.legal) { ly += 16; d.wrap(v.legal, 270, 8).forEach((t, k) => d.text(40, ly + k * 11, t, { size: 8, italic: true, color: T.label })); ly += 11; }
  T.sign(d, 684, name, v);
}

// ---- Bon de livraison : articles et quantités (sans prix), cadres « Livré par » / « Reçu par » ----
function pageBL(d, v) {
  const { e, c, name, lab } = proTop(d, v); proFooter(d, e, name, lab);
  let n = 1, y; const more = () => { d.add(); n++; proSlim(d, v, n); proFooter(d, e, name, lab); };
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

// Export PDF de la balance générale (format A4, plusieurs pages si nécessaire).
export function renderBalanceGeneralPdf(report) {
  const d = new Doc(), navy = [0.043, 0.145, 0.271], pale = [0.91, 0.94, 0.97], ink = [0.12, 0.13, 0.15], muted = [0.42, 0.44, 0.48];
  const money = n => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dateLabel = value => value ? fmtDate(value) : '—';
  const widths = [55, 150, 75, 75, 80, 80], xs = [40];
  for (const w of widths) xs.push(xs[xs.length - 1] + w);
  let y = 0, page = 0;
  const header = () => {
    d.add(); page++;
    d.rect(0, 0, 595, 9, navy);
    d.text(40, 43, 'BALANCE GÉNÉRALE', { size: 20, bold: true, color: navy });
    d.text(40, 62, `Entreprise : ${report.company || 'Toutes les entreprises'}`, { size: 8.5, color: ink });
    d.text(40, 77, `Période : ${dateLabel(report.from)} au ${dateLabel(report.to)}`, { size: 8.5, color: ink });
    d.text(555, 77, report.status || '', { size: 8, align: 'r', color: muted });
    y = 101;
    d.rect(40, y, 515, 28, navy);
    const heads = ['Compte', 'Intitulé', 'Débit période', 'Crédit période', 'Solde débiteur', 'Solde créditeur'];
    heads.forEach((h, i) => d.text(xs[i] + (i === 0 || i === 1 ? 5 : widths[i] - 5), y + 18, h, { size: 7.2, bold: true, color: [1,1,1], align: i < 2 ? 'l' : 'r' }));
    y += 28;
  };
  header();
  for (const row of (report.rows || [])) {
    if (y > 748) header();
    const vals = [String(row.account || ''), String(row.label || ''), money(row.debit), money(row.credit), money(row.closingDebit), money(row.closingCredit)];
    d.rect(40, y, 515, 25, pale);
    vals.forEach((v, i) => {
      const max = i === 1 ? 28 : 16;
      const shown = v.length > max ? v.slice(0, max - 1) + '…' : v;
      d.text(xs[i] + (i < 2 ? 5 : widths[i] - 5), y + 16, shown, { size: 7.6, bold: i === 0, color: ink, align: i < 2 ? 'l' : 'r' });
    });
    d.line(40, y + 25, 555, y + 25, [0.85, 0.87, 0.9], 0.5);
    y += 25;
  }
  if (y > 730) header();
  const t = report.totals || {};
  d.rect(40, y + 4, 515, 30, navy);
  d.text(45, y + 23, 'TOTAUX', { size: 8.5, bold: true, color: [1,1,1] });
  [t.debit, t.credit, t.closingDebit, t.closingCredit].forEach((v, i) => d.text(xs[i + 3] - 5, y + 23, money(v), { size: 8, bold: true, color: [1,1,1], align: 'r' }));
  d.text(40, 805, 'Document de contrôle comptable — à vérifier avant toute utilisation officielle.', { size: 7, color: muted });
  d.text(555, 805, `Page ${page}`, { size: 7, color: muted, align: 'r' });
  return d.build();
}


export function renderFinancialStatementPdf(report) {
  const d = new Doc(), navy = [0.043, 0.145, 0.271], pale = [0.93, 0.95, 0.97], ink = [0.12, 0.13, 0.15], muted = [0.42, 0.44, 0.48];
  const money = n => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' DH';
  let page = 0, y = 0;
  const header = () => {
    d.add(); page++;
    d.rect(0, 0, 595, 9, navy);
    d.text(40, 43, report.title || 'ÉTAT FINANCIER', { size: 17, bold: true, color: navy });
    d.text(40, 62, `Entreprise : ${report.company || 'Toutes les entreprises'}`, { size: 8.5, color: ink });
    const period = report.date ? `Situation au : ${fmtDate(report.date)}` : `Période : ${fmtDate(report.from)} au ${fmtDate(report.to)}`;
    d.text(40, 77, period, { size: 8.5, color: ink });
    d.text(555, 77, report.status || '', { size: 7.5, align: 'r', color: muted });
    y = 102;
  };
  const sectionTitle = title => { if (y > 745) header(); d.rect(40, y, 515, 22, navy); d.text(48, y + 15, title, { size: 8.5, bold: true, color: [1,1,1] }); y += 27; };
  const line = row => {
    if (y > 770) header();
    if (row.amount == null) { sectionTitle(row.label || ''); return; }
    d.rect(40, y, 515, 21, pale);
    d.text(48, y + 14, `${row.account ? row.account + ' — ' : ''}${String(row.label || '').slice(0, 74)}`, { size: 7.8, color: ink });
    d.text(547, y + 14, money(row.amount), { size: 7.8, align: 'r', color: ink });
    d.line(40, y + 21, 555, y + 21, [0.85, 0.87, 0.9], 0.4); y += 21;
  };
  header();
  for (const section of (report.sections || [])) { sectionTitle(section.title); for (const row of (section.rows || [])) line(row); y += 5; }
  if (y > 710) header();
  for (const total of (report.totals || [])) {
    d.rect(40, y, 515, 24, navy);
    d.text(48, y + 16, total.label, { size: 8, bold: true, color: [1,1,1] });
    d.text(547, y + 16, money(total.amount), { size: 8, bold: true, align: 'r', color: [1,1,1] }); y += 27;
  }
  if (report.gap != null) d.text(40, Math.min(y + 10, 790), `Écart Actif / Passif : ${money(report.gap)} (à analyser si non nul).`, { size: 8, color: muted });
  d.text(40, 815, 'État comptable simplifié — document de travail à vérifier par un professionnel.', { size: 7, color: muted });
  d.text(555, 815, `Page ${page}`, { size: 7, align: 'r', color: muted });
  return d.build();
}

export const MODELS = { classique: pageClassic, pro: pagePro, simple: pageSimple, modern: pageModern };
function buildDoc(invs) { const d = new Doc(); for (const v of invs) { d.add(); (v.kind === 'bl' ? pageBL : (['commerciale','avoir','devis','acompte'].includes(v.kind)) ? pageCommerciale : (MODELS[v.model] || pageClassic))(d, v); } return d; }
export function renderInvoices(invs) { return buildDoc(invs).build(); }

// ---- Aperçu à l'écran (canvas) : même mise en page que le PDF, sans visionneuse PDF ----
// Les navigateurs de téléphone (Android Chrome surtout) n'affichent pas un PDF dans une page : on dessine donc les pages nous-mêmes.
const rgb = c => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
function loadLogos(ids) {
  return Promise.all([...ids].map(id => new Promise(res => {
    const L = LOGOS[id]; if (!L) return res([id, null]);
    const im = new Image(); im.onload = () => res([id, im]); im.onerror = () => res([id, null]);
    let bin = ''; try { bin = btoa(L.s); } catch { return res([id, null]); } im.src = 'data:image/jpeg;base64,' + bin;
  }))).then(a => new Map(a));
}
function roundPath(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
export async function previewCanvases(invs, cssWidth = 800) {
  const d = buildDoc(invs), ids = new Set(); d.ops.forEach(p => p.forEach(o => { if (o.k === 'i') ids.add(o.id); }));
  const imgs = await loadLogos(ids), dpr = Math.min(window.devicePixelRatio || 1, 2.5), k = cssWidth * dpr / 595;
  return d.ops.map(ops => {
    const cv = document.createElement('canvas'); cv.width = Math.round(595 * k); cv.height = Math.round(842 * k);
    const ctx = cv.getContext('2d'); ctx.scale(k, k); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 595, 842); ctx.textBaseline = 'alphabetic';
    for (const o of ops) {
      if (o.k === 'r') { ctx.fillStyle = rgb(o.fill); ctx.fillRect(o.x, o.y, o.w, o.h); }
      else if (o.k === 'rr') { ctx.fillStyle = rgb(o.fill); roundPath(ctx, o.x, o.y, o.w, o.h, o.r); ctx.fill(); }
      else if (o.k === 'b') { ctx.strokeStyle = rgb(o.color); ctx.lineWidth = o.lw; ctx.strokeRect(o.x, o.y, o.w, o.h); }
      else if (o.k === 'l') { ctx.strokeStyle = rgb(o.color); ctx.lineWidth = o.lw; ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke(); }
      else if (o.k === 'i') { const im = imgs.get(o.id); if (im) ctx.drawImage(im, o.x, o.y, o.w, o.h); }
      else if (o.k === 't') { ctx.font = `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${o.size}px Helvetica, Arial, "Liberation Sans", Roboto, sans-serif`; ctx.fillStyle = rgb(o.color); ctx.textAlign = o.align === 'r' ? 'right' : o.align === 'c' ? 'center' : 'left'; ctx.fillText(o.s, o.x, o.y); }
    }
    cv.style.cssText = 'display:block;width:100%;height:auto;background:#fff;box-shadow:0 1px 6px #16283a33;margin:0 auto 10px';
    cv.setAttribute('role', 'img'); return cv;
  });
}
