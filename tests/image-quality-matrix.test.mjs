import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import {
  cachedMangaImage,
  resetMangaCachesForTests,
} from "../server/manga.mjs";

function psnr(a, b) {
  assert.equal(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  const mse = sum / Math.max(1, a.length);
  return mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse);
}

function ssim(a, b, width, height, channels = 3) {
  const luma = (data, index) => {
    const offset = index * channels;
    return (
      0.2126 * data[offset] +
      0.7152 * data[offset + 1] +
      0.0722 * data[offset + 2]
    );
  };
  const count = width * height;
  let meanA = 0,
    meanB = 0;
  for (let i = 0; i < count; i++) {
    meanA += luma(a, i);
    meanB += luma(b, i);
  }
  meanA /= count;
  meanB /= count;
  let varianceA = 0,
    varianceB = 0,
    covariance = 0;
  for (let i = 0; i < count; i++) {
    const da = luma(a, i) - meanA;
    const db = luma(b, i) - meanB;
    varianceA += da * da;
    varianceB += db * db;
    covariance += da * db;
  }
  varianceA /= count;
  varianceB /= count;
  covariance /= count;
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  return (
    ((2 * meanA * meanB + c1) * (2 * covariance + c2)) /
    ((meanA * meanA + meanB * meanB + c1) *
      (varianceA + varianceB + c2))
  );
}

async function rawAt(bytes, width) {
  const image = sharp(bytes).rotate().removeAlpha().resize({ width });
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

test("high tier keeps higher SSIM/PSNR than data saver at the same width", async () => {
  resetMangaCachesForTests();
  const originalFetch = globalThis.fetch;
  const png = await readFile("public/social-card.png");
  globalThis.fetch = async () =>
    new Response(png, {
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(png.length),
      },
    });
  try {
    const url = "https://cdn.asurascans.com/asura-images/chapters/ssim.png";
    const highResponse = await cachedMangaImage(url, {
      width: 240,
      format: "webp",
      tier: "high",
    });
    const saverResponse = await cachedMangaImage(url, {
      width: 160,
      format: "webp",
      tier: "saver",
    });
    assert.equal(highResponse.headers.get("content-type"), "image/webp");
    assert.equal(saverResponse.headers.get("content-type"), "image/webp");
    const highBytes = new Uint8Array(await highResponse.arrayBuffer());
    const saverBytes = new Uint8Array(await saverResponse.arrayBuffer());
    const highRef = await rawAt(png, 240);
    const highOut = await rawAt(highBytes, 240);
    const saverRef = await rawAt(png, 160);
    const saverOut = await rawAt(saverBytes, 160);
    const highPsnr = psnr(highRef.data, highOut.data);
    const highSsim = ssim(highRef.data, highOut.data, highRef.width, highRef.height);
    const saverPsnr = psnr(saverRef.data, saverOut.data);
    const saverSsim = ssim(saverRef.data, saverOut.data, saverRef.width, saverRef.height);
    assert.ok(highPsnr >= 30, `high PSNR ${highPsnr.toFixed(2)} dB`);
    assert.ok(highSsim >= 0.9, `high SSIM ${highSsim.toFixed(4)}`);
    assert.ok(saverPsnr >= 22, `saver PSNR ${saverPsnr.toFixed(2)} dB`);
    assert.ok(saverSsim >= 0.75, `saver SSIM ${saverSsim.toFixed(4)}`);
    assert.ok(highPsnr >= saverPsnr);
    assert.ok(highSsim >= saverSsim);
  } finally {
    globalThis.fetch = originalFetch;
    resetMangaCachesForTests();
  }
});

test("color pages keep visible chroma instead of a false grayscale transform", async () => {
  resetMangaCachesForTests();
  const originalFetch = globalThis.fetch;
  const png = await readFile("public/social-card.png");
  globalThis.fetch = async () =>
    new Response(png, {
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(png.length),
      },
    });
  try {
    const url = "https://cdn.asurascans.com/asura-images/chapters/color-chroma.png";
    const response = await cachedMangaImage(url, {
      width: 240,
      format: "webp",
      tier: "auto",
    });
    const output = await rawAt(
      new Uint8Array(await response.arrayBuffer()),
      240,
    );
    let chroma = 0;
    for (let i = 0; i < output.data.length; i += 3) {
      chroma += Math.max(output.data[i], output.data[i + 1], output.data[i + 2]) -
        Math.min(output.data[i], output.data[i + 1], output.data[i + 2]);
    }
    assert.ok(chroma / (output.data.length / 3) > 8, "color page retained chroma");
    assert.equal(response.headers.get("x-image-tier"), "auto");
  } finally {
    globalThis.fetch = originalFetch;
    resetMangaCachesForTests();
  }
});
