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
