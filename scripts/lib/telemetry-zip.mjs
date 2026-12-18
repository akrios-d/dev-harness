export const MAX_BASELINE_BYTES = 4096;
export const SUMMARY_KEYS = ['wallMs', 'tokens', 'retries', 'chars', 'waitMs', 'retryMs', 'errors', 'peak', 'retryTokens', 'fixed'];
const filename = Buffer.from('metrics.json');

function project(values) {
  const metrics = {};
  for (const key of SUMMARY_KEYS) {
    const value = values?.[key];
    if (Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER) metrics[key] = value;
  }
  if (!Object.keys(metrics).length) throw new Error('Empty summary');
  return metrics;
}

function checksum(bytes) {
  let remainder = 0xffffffff;
  for (const byte of bytes) {
    remainder ^= byte;
    for (let bit = 0; bit < 8; bit++) remainder = (remainder >>> 1) ^ ((remainder & 1) ? 0xedb88320 : 0);
  }
  return (~remainder) >>> 0;
}

export function metricsZip(values) {
  const body = Buffer.from(JSON.stringify({ version: 1, metrics: project(values) }));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(33, 12); // DOS date: 1980-01-01
  local.writeUInt32LE(checksum(body), 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(body.length, 22);
  local.writeUInt16LE(filename.length, 26);

  const directory = Buffer.alloc(46);
  directory.writeUInt32LE(0x02014b50);
  directory.writeUInt16LE(20, 4);
  local.copy(directory, 6, 4, 30);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length + filename.length, 12);
  end.writeUInt32LE(local.length + filename.length + body.length, 16);
  return Buffer.concat([local, filename, body, directory, filename, end]);
}

export function parseMetricsZip(input) {
  const bytes = Buffer.from(input);
  if (bytes.length < 120 || bytes.length > MAX_BASELINE_BYTES) throw new Error('Invalid size');
  const payload = JSON.parse(bytes.toString('utf8', 30 + filename.length, bytes.length - 68 - filename.length));
  const metrics = project(payload.metrics);
  if (!bytes.equals(metricsZip(metrics))) throw new Error('Invalid summary');
  return { version: 1, metrics };
}
