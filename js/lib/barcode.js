// Barcode SVG: EAN-13 untuk 13 digit valid, selain itu Code 128 (set B).
const C128 = ('212222,222122,222221,121223,121322,131222,122213,122312,132212,221213,221312,231212,112232,122132,122231,113222,123122,123221,223211,221132,' +
  '221231,213212,223112,312131,311222,321122,321221,312212,322112,322211,212123,212321,232121,111323,131123,131321,112313,132113,132311,211313,' +
  '231113,231311,112133,112331,132131,113123,113321,133121,313121,211331,231131,213113,213311,213131,311123,311321,331121,312113,312311,332111,' +
  '314111,221411,431111,111224,111422,121124,121421,141122,141221,112214,112412,122114,122411,142112,142211,241211,221114,413111,241112,134111,' +
  '111242,121142,121241,114212,124112,124211,411212,421112,421211,212141,214121,412121,111143,111341,131141,114113,114311,411113,411311,113141,' +
  '114131,311141,411131,211412,211214,211232,2331112').split(',');

export function code128Modules(text) {
  const values = [104];
  for (const ch of text) {
    const v = ch.charCodeAt(0) - 32;
    if (v < 0 || v > 94) throw new Error('Barcode hanya mendukung huruf dan angka standar');
    values.push(v);
  }
  const check = values.reduce((a, v, i) => a + v * (i || 1), 0) % 103;
  values.push(check, 106);
  return values.map(v => [...C128[v]].map((w, i) => (i % 2 ? '0' : '1').repeat(Number(w))).join('')).join('');
}

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map(s => [...s].map(b => (b === '1' ? '0' : '1')).join(''));
const G = R.map(s => [...s].reverse().join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export const ean13Check = d12 => (10 - [...d12].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0) % 10) % 10;
export const isEan13 = s => /^\d{13}$/.test(s) && ean13Check(s.slice(0, 12)) === Number(s[12]);

// Barcode internal toko (awalan 20-29 dicadangkan untuk pemakaian dalam toko).
export function generateEan13() {
  const rnd = crypto.getRandomValues(new Uint8Array(10));
  const d12 = '20' + [...rnd].map(b => b % 10).join('');
  return d12 + ean13Check(d12);
}

export function ean13Modules(code) {
  const p = PARITY[Number(code[0])];
  let m = '101';
  for (let i = 1; i <= 6; i++) m += (p[i - 1] === 'L' ? L : G)[Number(code[i])];
  m += '01010';
  for (let i = 7; i <= 12; i++) m += R[Number(code[i])];
  return m + '101';
}

export function barcodeSvg(code, height = 48) {
  if (!code) return '';
  const mods = isEan13(code) ? ean13Modules(code) : code128Modules(code);
  let rects = '', i = 0;
  while (i < mods.length) {
    if (mods[i] === '1') {
      let w = 1;
      while (mods[i + w] === '1') w++;
      rects += `<rect x="${i + 10}" y="0" width="${w}" height="${height}"/>`;
      i += w;
    } else i++;
  }
  return `<svg class="barcode" style="--modules:${mods.length + 20}" viewBox="0 0 ${mods.length + 20} ${height}" preserveAspectRatio="none" role="img" aria-label="Barcode ${code.replace(/[<>&"]/g, '')}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}
