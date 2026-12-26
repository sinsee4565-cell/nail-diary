'use strict';
/* 압축 없이 묶기만 하는 작은 ZIP (사진은 이미 JPEG라 충분하다). 매장 점검 앱의 zip.js에 읽기를 더했다. */
const crc32 = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return bytes => {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };
})();
const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());

/** files: [{ name, blob }] → ZIP Blob. 사진을 한 장씩만 메모리에 올린다. */
async function makeZip(files) {
  if (files.length > 65000) throw new Error('파일이 너무 많습니다');
  const enc = new TextEncoder(), parts = [], central = [], d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let offset = 0, cenSize = 0;
  for (const f of files) {
    const name = enc.encode(f.name), size = f.blob.size, crc = crc32(await bytesOf(f.blob));
    const local = new DataView(new ArrayBuffer(30)), cen = new DataView(new ArrayBuffer(46));
    local.setUint32(0, 0x04034b50, true);
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    for (const [v, at] of [[local, 4], [cen, 6]]) { // 두 머리글에 똑같이 들어가는 부분
      v.setUint16(at, 20, true);
      v.setUint16(at + 2, 0x0800, true); // 파일명 UTF-8
      v.setUint16(at + 6, time, true);
      v.setUint16(at + 8, date, true);
      v.setUint32(at + 10, crc, true);
      v.setUint32(at + 14, size, true);
      v.setUint32(at + 18, size, true);
      v.setUint16(at + 22, name.length, true);
    }
    cen.setUint32(42, offset, true);
    parts.push(local.buffer, name, f.blob);
    central.push(cen.buffer, name);
    offset += 30 + name.length + size;
    cenSize += 46 + name.length;
  }
  if (offset + cenSize > 0xFFFFFFF0) throw new Error('백업이 4GB를 넘습니다');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

/** makeZip이 만든 ZIP을 읽는다 → Map(이름 → Blob). 손상됐으면 오류를 낸다. */
async function readZip(file) {
  const bad = () => new Error('백업 파일이 아니거나 손상됐습니다');
  const tail = await bytesOf(file.slice(-22)), out = new Map();
  if (tail.length < 22) throw bad();
  const end = new DataView(tail.buffer);
  if (end.getUint32(0, true) !== 0x06054b50) throw bad();
  const cenAt = end.getUint32(16, true), cenLen = end.getUint32(12, true);
  if (cenAt + cenLen + 22 !== file.size) throw bad();
  const cen = await bytesOf(file.slice(cenAt, cenAt + cenLen)), v = new DataView(cen.buffer), dec = new TextDecoder();
  for (let p = 0, n = end.getUint16(10, true); n > 0; n--) {
    if (p + 46 > cen.length || v.getUint32(p, true) !== 0x02014b50) throw bad();
    if (v.getUint16(p + 10, true) !== 0) throw new Error('다시 압축한 파일은 읽을 수 없습니다. 앱에서 받은 백업 파일을 그대로 골라 주세요');
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 24, true), at = v.getUint32(p + 42, true);
    const nameLen = v.getUint16(p + 28, true), name = dec.decode(cen.subarray(p + 46, p + 46 + nameLen));
    const head = await bytesOf(file.slice(at, at + 30));
    if (head.length < 30) throw bad();
    const h = new DataView(head.buffer), start = at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    const bytes = await bytesOf(file.slice(start, start + size));
    if (bytes.length !== size || crc32(bytes) !== crc) throw bad();
    out.set(name, new Blob([bytes], { type: name.endsWith('.jpg') ? 'image/jpeg' : '' }));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
