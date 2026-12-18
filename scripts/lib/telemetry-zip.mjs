const NAME = Buffer.from('metrics.json');
const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
export const MAX_BASELINE_BYTES = 16 * 1024;

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function metricsZip(summary) {
  const data = Buffer.from(`${JSON.stringify(summary, null, 2)}\n`);
  const local = Buffer.alloc(30);
  const central = Buffer.alloc(46);
  const end = Buffer.alloc(22);
  local.writeUInt32LE(LOCAL);
  central.writeUInt32LE(CENTRAL);
  end.writeUInt32LE(END);
  central.writeUInt16LE(20, 4);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(33, 12); // DOS date: 1980-01-01
  central.writeUInt16LE(0o100600, 40);
  local.writeUInt32LE(crc32(data), 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(NAME.length, 26);
  local.copy(central, 6, 4, 28);
  central.writeUInt16LE(0x0314, 4); // Unix creator, ZIP 2.0
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + NAME.length, 12);
  end.writeUInt32LE(local.length + NAME.length + data.length, 16);
  return Buffer.concat([local, NAME, data, central, NAME, end]);
}

export function parseMetricsZip(zip) {
  const invalid = () => { throw new Error('baseline must be an unmodified telemetry metrics ZIP'); };
  const prefix = 30 + NAME.length;
  const suffix = 46 + NAME.length + 22;
  if (zip.length < prefix + suffix || zip.length > MAX_BASELINE_BYTES || zip.readUInt32LE() !== LOCAL) invalid();
  const data = zip.subarray(prefix, zip.length - suffix);
  let summary;
  try { summary = JSON.parse(data.toString('utf8')); } catch { invalid(); }
  // Accept only the exact single-entry format we emit; no extraction or decompression.
  if (!zip.equals(metricsZip(summary))) invalid();
  return summary;
}
