// Penyusun perintah ESC/POS dan tata letak teks struk (fungsi murni, diuji di tests/).
const ESC = 0x1b, GS = 0x1d;

export const COLS = { 58: 32, 80: 48 };
export const DOTS = { 58: 384, 80: 576 };

export const ascii = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u00a0\u202f]/g, ' ').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
  .replace(/\u00d7/g, 'x').replace(/[^\x20-\x7e\n]/g, '?');

export function wrap(text, width) {
  const out = [];
  for (const para of ascii(text).split('\n')) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (word.length > width) {
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ` ${word}`;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

// Label kiri dan nilai kanan dalam satu baris; turun baris kalau tidak muat.
export function pair(left, right, width) {
  const l = ascii(left), r = ascii(right);
  if (l.length + r.length + 1 <= width) return [l + ' '.repeat(width - l.length - r.length) + r];
  return [...wrap(l, width), r.padStart(width)];
}

export function layout(blocks, width) {
  const lines = [];
  for (const b of blocks) {
    const w = b.big ? Math.floor(width / 2) : width;
    if (b.type === 'hr') lines.push({ text: (b.char || '-').repeat(width) });
    else if (b.type === 'gap') lines.push({ text: '' });
    else if (b.type === 'pair') for (const text of pair(b.left, b.right, w)) lines.push({ text, bold: b.bold, big: b.big });
    else if (b.type === 'text') for (const text of wrap(b.value, w)) lines.push({ text, align: b.align || 'left', bold: b.bold, big: b.big });
  }
  return lines;
}

export const toText = (blocks, width) => layout(blocks, width).map(l => {
  const w = l.big ? Math.floor(width / 2) : width;
  const pad = l.align === 'center' ? Math.floor((w - l.text.length) / 2) : l.align === 'right' ? w - l.text.length : 0;
  return ' '.repeat(Math.max(0, pad)) + l.text;
}).join('\n');

// Gambar 1-bit: GS v 0. pixels = data RGBA.
export function rasterCommand(pixels, width, height) {
  const rowBytes = Math.ceil(width / 8);
  const out = [GS, 0x76, 0x30, 0, rowBytes & 255, rowBytes >> 8, height & 255, height >> 8];
  for (let y = 0; y < height; y++) {
    for (let b = 0; b < rowBytes; b++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = b * 8 + bit;
        if (x >= width) continue;
        const i = (y * width + x) * 4;
        const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
        if (pixels[i + 3] > 127 && lum < 150) byte |= 0x80 >> bit;
      }
      out.push(byte);
    }
  }
  return out;
}

export function encode(blocks, { width = 32, cut = true, raster = null, copies = 1 } = {}) {
  const one = [ESC, 0x40];
  const align = { left: 0, center: 1, right: 2 };
  if (raster) one.push(ESC, 0x61, 1, ...raster, ESC, 0x61, 0);
  for (const l of layout(blocks, width)) {
    one.push(ESC, 0x61, align[l.align || 'left'], ESC, 0x45, l.bold ? 1 : 0, GS, 0x21, l.big ? 0x11 : 0);
    for (let i = 0; i < l.text.length; i++) one.push(l.text.charCodeAt(i));
    one.push(0x0a);
  }
  one.push(GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x61, 0, ESC, 0x64, 3);
  if (cut) one.push(GS, 0x56, 66, 0);
  const all = [];
  for (let i = 0; i < Math.max(1, copies); i++) all.push(...one);
  return new Uint8Array(all);
}
