// Cara mengirim byte ESC/POS. Tidak semua didukung setiap browser atau printer.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chunks = (bytes, n) => Array.from({ length: Math.ceil(bytes.length / n) }, (_, i) => bytes.slice(i * n, (i + 1) * n));

let usbDevice = null, serialPort = null, bleChar = null;

export const support = {
  usb: () => !!navigator.usb,
  serial: () => !!navigator.serial,
  bluetooth: () => !!navigator.bluetooth,
  rawbt: () => /Android/i.test(navigator.userAgent),
  network: () => true,
  browser: () => true,
};

export async function pickUsb() {
  usbDevice = await navigator.usb.requestDevice({ filters: [] });
  return { vendorId: usbDevice.vendorId, productId: usbDevice.productId, name: usbDevice.productName || 'Printer USB' };
}

async function sendUsb(bytes, cfg) {
  if (!usbDevice) {
    const known = await navigator.usb.getDevices();
    usbDevice = known.find(d => d.vendorId === cfg.usb?.vendorId && d.productId === cfg.usb?.productId) || null;
  }
  if (!usbDevice) throw new Error('Printer USB belum dipilih. Buka halaman Printer lalu pilih perangkat.');
  if (!usbDevice.opened) await usbDevice.open();
  if (!usbDevice.configuration) await usbDevice.selectConfiguration(1);
  let target = null;
  for (const itf of usbDevice.configuration.interfaces) {
    for (const alt of itf.alternates) {
      const out = alt.endpoints.find(e => e.direction === 'out' && e.type === 'bulk');
      if (out && (!target || alt.interfaceClass === 7)) target = { number: itf.interfaceNumber, endpoint: out.endpointNumber };
    }
  }
  if (!target) throw new Error('Perangkat ini tidak punya jalur cetak USB.');
  await usbDevice.claimInterface(target.number);
  for (const part of chunks(bytes, 4096)) await usbDevice.transferOut(target.endpoint, part);
}

export async function pickSerial() {
  serialPort = await navigator.serial.requestPort();
  return { name: 'Port serial terpilih' };
}

async function sendSerial(bytes, cfg) {
  serialPort ||= (await navigator.serial.getPorts())[0];
  if (!serialPort) throw new Error('Port serial belum dipilih di halaman Printer.');
  await serialPort.open({ baudRate: Number(cfg.baud) || 9600 });
  const writer = serialPort.writable.getWriter();
  try { await writer.write(bytes); }
  finally { writer.releaseLock(); await serialPort.close(); }
}

const BLE_SERVICES = [
  0x18f0, 0xff00, 0xffe0, 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];

export async function pickBluetooth() {
  const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
  const server = await device.gatt.connect();
  for (const service of await server.getPrimaryServices()) {
    for (const ch of await service.getCharacteristics()) {
      if (ch.properties.write || ch.properties.writeWithoutResponse) {
        bleChar = ch;
        return { name: device.name || 'Printer Bluetooth' };
      }
    }
  }
  throw new Error('Perangkat ini tidak bisa menerima data cetak lewat Bluetooth LE. Coba cara RawBT.');
}

async function sendBluetooth(bytes) {
  if (!bleChar) await pickBluetooth();
  if (!bleChar.service.device.gatt.connected) {
    await bleChar.service.device.gatt.connect();
    const service = await bleChar.service.device.gatt.getPrimaryService(bleChar.service.uuid);
    bleChar = await service.getCharacteristic(bleChar.uuid);
  }
  for (const part of chunks(bytes, 100)) {
    if (bleChar.properties.writeWithoutResponse) await bleChar.writeValueWithoutResponse(part);
    else await bleChar.writeValueWithResponse(part);
    await sleep(25);
  }
}

export const toBase64 = bytes => {
  let s = '';
  for (const part of chunks(bytes, 8192)) s += String.fromCharCode(...part);
  return btoa(s);
};

// Aplikasi RawBT di Android menerima data lewat tautan rawbt:base64,...
function sendRawbt(bytes) {
  location.href = `rawbt:base64,${toBase64(bytes)}`;
}

async function sendNetwork(bytes, cfg) {
  if (!cfg.netHost) throw new Error('Alamat IP printer belum diisi.');
  const base = (cfg.bridgeUrl || 'http://127.0.0.1:9101').replace(/\/$/, '');
  let res;
  try {
    res = await fetch(`${base}/print?host=${encodeURIComponent(cfg.netHost)}&port=${Number(cfg.netPort) || 9100}`, {
      method: 'POST', body: bytes, headers: { 'Content-Type': 'application/octet-stream' },
    });
  } catch {
    throw new Error('Print bridge tidak bisa dihubungi. Jalankan tools/print-bridge.py di perangkat ini.');
  }
  if (!res.ok) throw new Error((await res.text()) || 'Print bridge menolak data.');
}

export async function send(method, bytes, cfg) {
  if (!support[method]?.()) throw new Error('Cara cetak ini tidak didukung browser ini.');
  if (method === 'usb') return sendUsb(bytes, cfg);
  if (method === 'serial') return sendSerial(bytes, cfg);
  if (method === 'bluetooth') return sendBluetooth(bytes);
  if (method === 'rawbt') return sendRawbt(bytes);
  if (method === 'network') return sendNetwork(bytes, cfg);
  throw new Error('Cara cetak tidak dikenal.');
}
