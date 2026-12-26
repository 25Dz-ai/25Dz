// Format Rupiah dan tanggal. Zona waktu Indonesia tidak memakai DST.
const OFFSETS = { 'Asia/Jakarta': '+07:00', 'Asia/Pontianak': '+07:00', 'Asia/Makassar': '+08:00', 'Asia/Jayapura': '+09:00' };
const DAY = 86400000;
let offset, keyFmt, dateFmt, timeFmt;

export function setTimezone(tz) {
  const timeZone = OFFSETS[tz] ? tz : 'Asia/Jakarta';
  offset = OFFSETS[timeZone];
  keyFmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  dateFmt = new Intl.DateTimeFormat('id-ID', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' });
  timeFmt = new Intl.DateTimeFormat('id-ID', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}
setTimezone('Asia/Jakarta');
const nf = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const nfInt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export const num = n => nf.format(Number(n) || 0);
// Dua huruf awal nama, untuk produk atau kategori yang belum punya foto.
export const initials = name => String(name || '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
export const rupiah = n => `${n < 0 ? '-' : ''}Rp${nfInt.format(Math.abs(Math.round(Number(n) || 0)))}`;

export const dateKey = (ms = Date.now()) => keyFmt.format(ms);
export const fmtDate = ms => (ms ? dateFmt.format(ms) : '-');
export const fmtTime = ms => (ms ? timeFmt.format(ms).replace('.', ':') : '-');
export const fmtDateTime = ms => (ms ? `${fmtDate(ms)} ${fmtTime(ms)}` : '-');

export const dayStart = key => Date.parse(`${key}T00:00:00${offset}`);
export const dayEnd = key => dayStart(key) + DAY - 1;

export const RANGE_LABELS = {
  today: 'Hari ini', yesterday: 'Kemarin', '7d': '7 hari terakhir', '30d': '30 hari terakhir',
  month: 'Bulan ini', year: 'Tahun ini', custom: 'Pilih tanggal',
};

export function range(preset, customFrom, customTo, now = Date.now()) {
  const today = dateKey(now);
  let from = dayStart(today);
  let to = dayEnd(today);
  if (preset === 'yesterday') { from -= DAY; to -= DAY; }
  if (preset === '7d') from -= 6 * DAY;
  if (preset === '30d') from -= 29 * DAY;
  if (preset === 'month') from = dayStart(`${today.slice(0, 7)}-01`);
  if (preset === 'year') from = dayStart(`${today.slice(0, 4)}-01-01`);
  if (preset === 'custom') {
    from = dayStart(customFrom || today);
    to = dayEnd(customTo || customFrom || today);
    if (to < from) [from, to] = [dayStart(customTo), dayEnd(customFrom)];
  }
  const span = to - from + 1;
  return { from, to, prevFrom: from - span, prevTo: from - 1 };
}

export function deviceLabel(ua = '') {
  const browser = [['Edg', 'Edge'], ['OPR', 'Opera'], ['SamsungBrowser', 'Samsung Internet'], ['Firefox', 'Firefox'], ['Chrome', 'Chrome'], ['Safari', 'Safari']].find(([k]) => ua.includes(k))?.[1] || 'Browser lain';
  const os = [['Android', 'Android'], ['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Windows', 'Windows'], ['Mac OS', 'macOS'], ['Linux', 'Linux']].find(([k]) => ua.includes(k))?.[1] || 'perangkat lain';
  return `${browser} di ${os}`;
}
