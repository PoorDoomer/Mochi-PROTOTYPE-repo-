// A string iterator passed to Uint8Array.from materializes millions of
// intermediate values on large downloads. Decode directly into a byte array.
function decode(base64) {
  if (typeof Uint8Array.fromBase64 === "function")
    return Uint8Array.fromBase64(base64);
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
const cache = new Map();
let allocated = 0;
const LIMIT = 4 * 1024 * 1024;
export function assetBytes(key, base64) {
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  const bytes = decode(base64);
  if (bytes.byteLength <= 1024 * 1024) {
    while (allocated + bytes.byteLength > LIMIT && cache.size) {
      const oldest = cache.keys().next().value;
      allocated -= cache.get(oldest).byteLength;
      cache.delete(oldest);
    }
    cache.set(key, bytes);
    allocated += bytes.byteLength;
  }
  return bytes;
}
