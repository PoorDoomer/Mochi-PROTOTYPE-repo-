import type { PanelBox } from "./panel-detection.ts";

export interface ReaderKernel {
  simd: boolean;
  contentBounds(
    luma: Uint8Array,
    width: number,
    height: number,
  ): PanelBox | null;
  packColorPreview(rgb: Uint8Array): Uint8Array | null;
  gutterRows(
    luma: Uint8Array,
    width: number,
    height: number,
    threshold?: number,
  ): number[];
}

const WORKSPACE = 2 * 1024 * 1024;
let loading: Promise<ReaderKernel | null> | null = null;

/**
 * Optional Rust/WASM SIMD128 pixel kernel. Falls back silently to the
 * TypeScript implementation when WASM or fetch is unavailable.
 */
export function loadReaderKernel(): Promise<ReaderKernel | null> {
  if (loading) return loading;
  loading = (async () => {
    if (typeof WebAssembly === "undefined") return null;
    try {
      const url = new URL("./reader-kernel.wasm", import.meta.url);
      const response = await fetch(url);
      if (!response.ok) return null;
      const module = await WebAssembly.compile(await response.arrayBuffer());
      const instance = await WebAssembly.instantiate(module, {});
      const exports = instance.exports as unknown as {
        memory: WebAssembly.Memory;
        content_bounds: (
          ptr: number,
          width: number,
          height: number,
          out: number,
        ) => void;
        pack_color_preview: (rgb: number, out: number) => void;
        gutter_rows: (
          ptr: number,
          width: number,
          height: number,
          threshold: number,
          out: number,
          maxOut: number,
        ) => number;
      };
      if (
        !exports.memory ||
        typeof exports.content_bounds !== "function" ||
        typeof exports.pack_color_preview !== "function" ||
        typeof exports.gutter_rows !== "function"
      )
        return null;
      const needed = WORKSPACE + 44 * 64 + 1024 * 1024;
      if (exports.memory.buffer.byteLength < needed) {
        const pages = Math.ceil(
          (needed - exports.memory.buffer.byteLength) / 65536,
        );
        exports.memory.grow(pages);
      }
      const base = WORKSPACE;
      return {
        simd: WebAssembly.validate(
          new Uint8Array([
            0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0,
            10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
          ]),
        ),
        contentBounds(luma: Uint8Array, width: number, height: number) {
          if (
            !width ||
            !height ||
            !luma.length ||
            luma.length < width * height ||
            luma.length > 1024 * 1024
          )
            return null;
          const mem = new Uint8Array(exports.memory.buffer);
          mem.set(luma.subarray(0, width * height), base);
          const outPtr = base + 1024 * 1024;
          exports.content_bounds(base, width, height, outPtr);
          const out = new Uint32Array(exports.memory.buffer, outPtr, 4);
          const [left, top, right, bottom] = out;
          if (right < left || bottom < top) return null;
          const x = left / width;
          const y = top / height;
          const w = (right - left + 1) / width;
          const h = (bottom - top + 1) / height;
          if (w > 0.985 && h > 0.985)
            return { x: 0, y: 0, width: 1, height: 1 };
          return {
            x: Math.max(0, Math.min(1, x)),
            y: Math.max(0, Math.min(1, y)),
            width: Math.max(0, Math.min(1, w)),
            height: Math.max(0, Math.min(1, h)),
          };
        },
        packColorPreview(rgb: Uint8Array) {
          if (rgb.length < 168) return null;
          const mem = new Uint8Array(exports.memory.buffer);
          mem.set(rgb.subarray(0, 168), base);
          const outPtr = base + 256;
          exports.pack_color_preview(base, outPtr);
          return new Uint8Array(
            exports.memory.buffer,
            outPtr,
            42,
          ).slice();
        },
        gutterRows(
          luma: Uint8Array,
          width: number,
          height: number,
          threshold = 235,
        ) {
          const count = Math.min(256, height);
          if (!width || !height || !count || luma.length < width * height)
            return [];
          const mem = new Uint8Array(exports.memory.buffer);
          mem.set(luma.subarray(0, width * height), base);
          const outPtr = base + 1024 * 1024;
          const total = exports.gutter_rows(
            base,
            width,
            height,
            threshold,
            outPtr,
            count,
          );
          return Array.from(
            new Uint32Array(exports.memory.buffer, outPtr, total),
          );
        },
      };
    } catch {
      return null;
    }
  })();
  return loading;
}
