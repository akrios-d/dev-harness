// Fixed, stored ZIP entry. Import never extracts files, evaluates content or accepts arbitrary fields.
export function summaryZip() {
  const name = new TextEncoder().encode('metrics.json');
  function project(metrics) {
    const out = {};
    for (const key of ['wallMs','tokens','retries','chars','waitMs','retryMs','errors','peak','retryTokens','fixed']) {
      const n = metrics?.[key];
      if (Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER) out[key] = n;
    }
    if (!Object.keys(out).length) throw new Error('Empty summary');
    return out;
  }
  function encode(metrics) {
    const body = new TextEncoder().encode(JSON.stringify({ version: 1, metrics: project(metrics) }));
    let crc = -1;
    for (const byte of body) {
      crc ^= byte;
      for (let i=0;i<8;i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const offset = 30 + name.length + body.length;
    const directory = 46 + name.length;
    const bytes = new Uint8Array(offset + directory + 22);
    const view = new DataView(bytes.buffer);
    let pos = 0;
    const u16 = n => { view.setUint16(pos,n,true); pos += 2; };
    const u32 = n => { view.setUint32(pos,n,true); pos += 4; };
    const put = data => { bytes.set(data,pos); pos += data.length; };
    for (const central of [false,true]) {
      u32(central ? 0x02014b50 : 0x04034b50);
      if (central) u16(20);
      u16(20); u16(0); u16(0); u16(0); u16(33);
      u32(~crc); u32(body.length); u32(body.length); u16(name.length); u16(0);
      if (central) { u16(0); u16(0); u16(0); u32(0); u32(0); }
      put(name);
      if (!central) put(body);
    }
    u32(0x06054b50); u16(0); u16(0); u16(1); u16(1); u32(directory); u32(offset); u16(0);
    return bytes;
  }
  function decode(bytes) {
    if (bytes.length > 4096 || bytes.length < 120) throw new Error('Invalid size');
    const start = 30 + name.length;
    const payload = JSON.parse(new TextDecoder().decode(bytes.slice(start,bytes.length-68-name.length)));
    const expected = encode(payload.metrics);
    if (expected.length !== bytes.length || expected.some((x,i) => x !== bytes[i])) throw new Error('Invalid summary');
    return project(payload.metrics);
  }
  return { encode, decode };
}
