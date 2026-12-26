const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newId(len = 20) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map(b => ABC[b % ABC.length]).join('');
}

// Kode 3 huruf per perangkat, supaya nomor transaksi offline tidak bentrok.
export function deviceCode() {
  let c = localStorage.getItem('pos.device');
  if (!c) { c = newId(3); localStorage.setItem('pos.device', c); }
  return c;
}

export function txNumber(template, { date, seq, branchCode, device }) {
  const tgl = date.replaceAll('-', '');
  const urut = device ? `${device}${String(seq).padStart(3, '0')}` : String(seq).padStart(4, '0');
  let t = template || 'TRX-{TGL}-{URUT}';
  if (!t.includes('{URUT}')) t += '-{URUT}';
  return t.replaceAll('{TGL}', tgl).replaceAll('{URUT}', urut).replaceAll('{CABANG}', branchCode || '');
}
