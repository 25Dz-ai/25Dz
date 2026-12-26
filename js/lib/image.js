// Perkecil gambar di perangkat sebelum disimpan ke Firestore (batas dokumen 1 MB).
export async function imageToDataUrl(file, { max = 320, maxChars = 60000, type = 'image/webp' } = {}) {
  if (!file.type.startsWith('image/')) throw new Error('File harus berupa gambar');
  if (file.size > 12 * 1024 * 1024) throw new Error('Gambar terlalu besar (maks. 12 MB)');
  const bmp = await createImageBitmap(file);
  let side = max, quality = 0.82, out = '';
  for (let tries = 0; tries < 8; tries++) {
    const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    out = c.toDataURL(type, quality);
    if (out.length <= maxChars) return out;
    if (quality > 0.6) quality -= 0.12; else side = Math.round(side * 0.8);
  }
  throw new Error('Gambar tidak bisa diperkecil cukup. Pilih gambar lain.');
}
