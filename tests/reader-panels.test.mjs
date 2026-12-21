import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzePageLuma,
  detectContentBounds,
  orderPanels,
  rgbaToLuma,
} from "../src/core/reader/panel-detection.ts";
import {
  blocksAtPage,
  parseMokuroOverlay,
} from "../src/core/reader/overlay-protocol.ts";
import {
  PAGE_SPRING,
  rubberBand,
  stepSpring,
  swipeRelease,
} from "../src/reader-core/index.ts";

function drawRect(luma, width, x, y, w, h, value) {
  for (let py = y; py < y + h; py++)
    for (let px = x; px < x + w; px++) luma[py * width + px] = value;
}

test("panel analysis finds gutters, reading order and auto-crop bounds", () => {
  const width = 120;
  const height = 120;
  const luma = new Uint8Array(width * height).fill(250);
  // Three panels with white gutters and a 10px white scan border.
  drawRect(luma, width, 10, 10, 41, 41, 30);
  drawRect(luma, width, 70, 10, 41, 41, 30);
  drawRect(luma, width, 10, 70, 101, 41, 30);
  const analysis = analyzePageLuma(luma, width, height, "rtl");
  assert.equal(analysis.cropped, true);
  assert.ok(Math.abs(analysis.contentBounds.x - 10 / 120) < 0.02);
  assert.ok(Math.abs(analysis.contentBounds.width - 101 / 120) < 0.02);
  assert.equal(analysis.panels.length, 3);
  // RTL top row: right panel before left panel, then the wide bottom panel.
  assert.ok(analysis.panels[0].x > analysis.panels[1].x);
  assert.ok(analysis.panels[2].width > analysis.panels[0].width);
  assert.ok(analysis.panels.every((p) => p.width > 0 && p.width <= 1));
  assert.ok(analysis.panels.every((p) => p.height > 0 && p.height <= 1));
  const ltr = analyzePageLuma(luma, width, height, "ltr");
  assert.ok(ltr.panels[0].x < ltr.panels[1].x);

  // Uniform blank page trims nothing and still yields a safe panel.
  const blank = new Uint8Array(64 * 64).fill(250);
  const blankAnalysis = analyzePageLuma(blank, 64, 64);
  assert.equal(blankAnalysis.cropped, false);
  assert.deepEqual(blankAnalysis.contentBounds, {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  assert.equal(blankAnalysis.panels.length, 1);
  assert.deepEqual(blankAnalysis.panels[0], {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  assert.deepEqual(detectContentBounds(new Uint8Array(0), 0, 0), {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  assert.deepEqual(
    orderPanels(
      [
        { x: 0.1, y: 0.6, width: 0.8, height: 0.3 },
        { x: 0.6, y: 0.1, width: 0.3, height: 0.4 },
      ],
      "rtl",
    ).map((p) => p.y),
    [0.1, 0.6],
  );
});

test("RGBA conversion produces expected luminance", () => {
  const pixels = new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]);
  const luma = rgbaToLuma(pixels, 3, 1);
  assert.equal(luma.length, 3);
  assert.equal(luma[0], 255);
  assert.equal(luma[1], 0);
  assert.ok(luma[2] > 70 && luma[2] < 85);
});

test("Mokuro-compatible overlays parse, clamp boxes and hit-test by page point", () => {
  const overlay = parseMokuroOverlay({
    pages: [
      {
        img_path: "p1.jpg",
        blocks: [
          { lines: ["こんにちは", "世界"], box: [0.1, 0.2, 0.3, 0.2], vertical: true },
          { text: "Second block", box: [-0.1, 1.1, 0.4, 0.3], confidence: 0.92 },
          { text: "Bad box", box: [0.1, 0.2] },
          { text: "   ", box: [0.2, 0.2, 0.2, 0.2] },
        ],
      },
      { blocks: [{ text: "Page two", box: [0.5, 0.5, 0.2, 0.1] }] },
    ],
  });
  assert.equal(overlay.pages, 2);
  assert.equal(overlay.blocks.length, 3);
  assert.equal(overlay.blocks[0].text, "こんにちは\n世界");
  assert.equal(overlay.blocks[0].vertical, true);
  assert.equal(overlay.blocks[0].page, 0);
  assert.deepEqual(overlay.blocks[1].box, {
    x: 0,
    y: 1,
    width: 0.4,
    height: 0.3,
  });
  assert.equal(overlay.blocks[1].confidence, 0.92);
  assert.equal(blocksAtPage(overlay, 0).length, 2);
  assert.equal(
    blocksAtPage(overlay, 0, { x: 0.2, y: 0.3 })[0].text,
    "こんにちは\n世界",
  );
  assert.equal(blocksAtPage(overlay, 1, { x: 0.6, y: 0.55 }).length, 1);
  assert.equal(blocksAtPage(overlay, 0, { x: 0.9, y: 0.9 }).length, 0);
  assert.deepEqual(parseMokuroOverlay(null).blocks, []);
  assert.equal(
    parseMokuroOverlay([{ blocks: [{ text: "x", box: [0, 0, 1, 1] }] }])
      .blocks.length,
    1,
  );
});

test("spring physics and swipe release behave deterministically", () => {
  let state = { value: 0, velocity: 0 };
  let maxAbs = 0;
  const history = [];
  for (let i = 0; i < 400; i++) {
    state = stepSpring(state, 100, 1 / 60, PAGE_SPRING);
    maxAbs = Math.max(maxAbs, Math.abs(state.velocity));
    history.push(state.value);
  }
  assert.ok(state.value > 99 && state.value < 100.5);
  assert.ok(Math.abs(state.velocity) < 0.5);
  assert.ok(maxAbs > 10);
  assert.deepEqual(stepSpring({ value: 3, velocity: 2 }, 10, 0), {
    value: 3,
    velocity: 2,
  });
  assert.equal(rubberBand(50, 100), 50);
  const over = rubberBand(200, 100, 0.5);
  assert.equal(over, 150);
  assert.equal(rubberBand(-200, 100, 0.5), -150);

  assert.equal(
    swipeRelease({ dx: -150, velocity: -0.1, viewportWidth: 390, direction: "ltr" }).direction,
    1,
  );
  assert.equal(
    swipeRelease({ dx: 150, velocity: 0.1, viewportWidth: 390, direction: "rtl" }).direction,
    1,
  );
  assert.equal(
    swipeRelease({ dx: -150, velocity: -0.1, viewportWidth: 390, direction: "rtl" }).direction,
    -1,
  );
  // Fast flick wins even under the distance threshold.
  assert.equal(
    swipeRelease({ dx: -20, velocity: -1.2, viewportWidth: 900, direction: "ltr" }).direction,
    1,
  );
  assert.equal(
    swipeRelease({ dx: -5, velocity: 0, viewportWidth: 900, direction: "ltr" }).direction,
    0,
  );
});
