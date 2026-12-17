// bittorrent-tracker's UDP server requires only toString(). Replace the unmaintained
// ip dependency entirely; no isPublic/isPrivate implementation is included.
export function toString(value, offset = 0, length) {
  if (Number.isInteger(value) && value >= 0 && value <= 0xffffffff)
    return [
      value >>> 24,
      (value >>> 16) & 255,
      (value >>> 8) & 255,
      value & 255,
    ].join(".");
  if (!ArrayBuffer.isView(value))
    throw TypeError("Expected an unsigned IPv4 integer or address bytes.");
  const bytes = new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    ),
    size = length ?? bytes.length - offset;
  if (!Number.isInteger(offset) || offset < 0 || offset + size > bytes.length)
    throw RangeError("Invalid address range.");
  if (size === 4)
    return Array.from(bytes.subarray(offset, offset + 4)).join(".");
  if (size === 16) {
    const groups = [];
    for (let i = offset; i < offset + 16; i += 2)
      groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
    return groups.join(":");
  }
  throw RangeError("Address must have 4 or 16 bytes.");
}
export default Object.freeze({ toString });
