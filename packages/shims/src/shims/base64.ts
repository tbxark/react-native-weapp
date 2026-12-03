const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: any) {
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    out +=
      chars[a >> 2] +
      chars[((a & 3) << 4) | ((b ?? 0) >> 4)] +
      (index + 1 < bytes.length ? chars[((b & 15) << 2) | ((c ?? 0) >> 6)] : '=') +
      (index + 2 < bytes.length ? chars[c & 63] : '=');
  }
  return out;
}

export function utf8ToBase64(text: any) {
  const bytes: any[] = [];
  for (let index = 0; index < text.length; index++) {
    let code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      code = ((code - 0xd800) << 10) + (text.charCodeAt(++index) - 0xdc00) + 0x10000;
    }
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return bytesToBase64(bytes);
}

export function base64ToBytes(base64: any) {
  const lookup = Object.fromEntries([...chars].map((char: any, index: any) => [char, index]));
  const bytes: any[] = [];
  for (let index = 0; index < base64.length; index += 4) {
    const a = lookup[base64[index]] ?? 0;
    const b = lookup[base64[index + 1]] ?? 0;
    const c = lookup[base64[index + 2]] ?? 0;
    const d = lookup[base64[index + 3]] ?? 0;
    bytes.push((a << 2) | (b >> 4));
    if (base64[index + 2] !== '=') bytes.push(((b & 15) << 4) | (c >> 2));
    if (base64[index + 3] !== '=') bytes.push(((c & 3) << 6) | d);
  }
  return Uint8Array.from(bytes);
}
