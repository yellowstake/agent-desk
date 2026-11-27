// Read the first file in a ZIP archive as a stream of text lines, using the platform's DecompressionStream.
export function zipEntry(buf) {
  const v = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
  let eocd = -1;
  for (let i = v.byteLength - 22; i >= Math.max(0, v.byteLength - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  const cd = v.getUint32(eocd + 16, true);
  if (v.getUint32(cd, true) !== 0x02014b50) throw new Error('zip central directory not found');
  const method = v.getUint16(cd + 10, true), size = v.getUint32(cd + 20, true), local = v.getUint32(cd + 42, true);
  const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
  const bytes = new Uint8Array(v.buffer, v.byteOffset + start, size);
  const raw = new Blob([bytes]).stream();
  if (method === 0) return raw;
  if (method === 8) return raw.pipeThrough(new DecompressionStream('deflate-raw'));
  throw new Error(`unsupported zip compression method ${method}`);
}

export async function* lines(stream) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let start = 0, i;
    while ((i = buf.indexOf('\n', start)) >= 0) {
      yield buf.charCodeAt(i - 1) === 13 ? buf.slice(start, i - 1) : buf.slice(start, i);
      start = i + 1;
    }
    buf = buf.slice(start);
  }
  if (buf) yield buf;
}
