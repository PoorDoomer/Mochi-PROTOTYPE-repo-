/**
 * Decoder for the server's 28-byte inline preview token.
 *
 * Layout: 7x8 grayscale nibbles packed high-nibble-first, base64url encoded
 * (38 chars). It renders a blurred placeholder instantly while the real page
 * streams in, with no extra image request.
 */
export interface DecodedPreview {
  width: 7;
  height: 8;
  values: number[];
}

export function decodePreviewToken(token: unknown): DecodedPreview | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{38}$/.test(token))
    return null;
  try {
    const base64 = token.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    let binary: string;
    if (typeof atob === "function") binary = atob(padded);
    else if (typeof Buffer !== "undefined")
      binary = Buffer.from(padded, "base64").toString("binary");
    else return null;
    if (binary.length < 28) return null;
    const values: number[] = [];
    for (let i = 0; i < 28; i++) {
      const byte = binary.charCodeAt(i);
      values.push((byte >> 4) & 0x0f, byte & 0x0f);
    }
    return { width: 7, height: 8, values };
  } catch {
    return null;
  }
}

export interface DecodedColorPreview {
  width: 7;
  height: 8;
  /** RGB order, 56 pixels × 3 channels in 0..255. */
  values: number[];
}

/** Decode the 42-byte full-color 7×8 preview (2 bits per RGB channel). */
export function decodeColorPreviewToken(
  token: unknown,
): DecodedColorPreview | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{56}$/.test(token))
    return null;
  try {
    const base64 = token.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    let binary: string;
    if (typeof atob === "function") binary = atob(padded);
    else if (typeof Buffer !== "undefined")
      binary = Buffer.from(padded, "base64").toString("binary");
    else return null;
    if (binary.length < 42) return null;
    const values: number[] = [];
    let bit = 0;
    for (let i = 0; i < 56; i++) {
      let packed = 0;
      for (let b = 0; b < 6; b++, bit++) {
        const byte = binary.charCodeAt(bit >> 3);
        const shift = 7 - (bit & 7);
        packed = (packed << 1) | ((byte >> shift) & 1);
      }
      values.push(
        ((packed >> 4) & 3) * 85,
        ((packed >> 2) & 3) * 85,
        (packed & 3) * 85,
      );
    }
    return { width: 7, height: 8, values };
  } catch {
    return null;
  }
}

/** Render the full-color 7×8 token as a tiny blurred-friendly data URL. */
export function colorPreviewTokenToDataUrl(token: unknown): string {
  const decoded = decodeColorPreviewToken(token);
  if (!decoded || typeof document === "undefined") return "";
  try {
    const canvas = document.createElement("canvas");
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    const context = canvas.getContext("2d");
    if (!context) return "";
    const pixels = context.createImageData(decoded.width, decoded.height);
    for (let i = 0; i < 56; i++) {
      pixels.data[i * 4] = decoded.values[i * 3];
      pixels.data[i * 4 + 1] = decoded.values[i * 3 + 1];
      pixels.data[i * 4 + 2] = decoded.values[i * 3 + 2];
      pixels.data[i * 4 + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    return "";
  }
}

/** Render the decoded token to a tiny blurred-friendly PNG data URL. */
export function previewTokenToDataUrl(token: unknown): string {
  const decoded = decodePreviewToken(token);
  if (!decoded || typeof document === "undefined") return "";
  try {
    const canvas = document.createElement("canvas");
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    const context = canvas.getContext("2d");
    if (!context) return "";
    const pixels = context.createImageData(decoded.width, decoded.height);
    for (let i = 0; i < decoded.values.length; i++) {
      const value = Math.round((decoded.values[i] / 15) * 255);
      pixels.data[i * 4] = value;
      pixels.data[i * 4 + 1] = value;
      pixels.data[i * 4 + 2] = value;
      pixels.data[i * 4 + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    return "";
  }
}
