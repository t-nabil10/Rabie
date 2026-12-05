// Lecture d'un fichier .xlsx sans bibliothèque : archive ZIP + XML (DecompressionStream, DOMParser).
const u16 = (b, o) => b[o] | (b[o + 1] << 8), u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
async function inflate(bytes) { const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(bytes); w.close(); return new Uint8Array(await new Response(ds.readable).arrayBuffer()); }
function unzip(buf) {
  const b = new Uint8Array(buf); let e = b.length - 22; while (e >= 0 && u32(b, e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("Fichier Excel illisible (ce n'est pas un .xlsx valide).");
  const n = u16(b, e + 10); let p = u32(b, e + 16); const files = {};
  for (let i = 0; i < n && u32(b, p) === 0x02014b50; i++) {
    const method = u16(b, p + 10), csize = u32(b, p + 20), nl = u16(b, p + 28), el = u16(b, p + 30), cl = u16(b, p + 32), lo = u32(b, p + 42), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    const start = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28); files[name] = { method, raw: b.subarray(start, start + csize) }; p += 46 + nl + el + cl;
  }
  return files;
}
const text = async f => new TextDecoder().decode(f.method === 0 ? f.raw : await inflate(f.raw));
const dom = s => new DOMParser().parseFromString(s, 'application/xml');

// Retourne les lignes de la 1re feuille : tableau de tableaux de chaînes.
export async function readXlsx(buf) {
  const files = unzip(buf), sheet = Object.keys(files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0];
  if (!sheet) throw new Error('Aucune feuille trouvée dans ce fichier Excel.');
  const shared = []; if (files['xl/sharedStrings.xml']) for (const si of dom(await text(files['xl/sharedStrings.xml'])).getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map(t => t.textContent).join(''));
  const rows = [];
  for (const r of dom(await text(files[sheet])).getElementsByTagName('row')) {
    const row = [];
    for (const c of r.getElementsByTagName('c')) {
      const col = [...(c.getAttribute('r') || '').replace(/\d+/g, '')].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1, t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      row[col] = String(t === 's' ? (shared[+v] ?? '') : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map(x => x.textContent).join('') : t === 'b' ? (v === '1' ? 'oui' : 'non') : v).trim();
    }
    rows.push(Array.from(row, x => x ?? ''));
  }
  return rows;
}
