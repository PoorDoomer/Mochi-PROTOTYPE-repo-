// Uses the real engine primitives, served through Vite from the repo root.
import {
  HeightIndex,
  estimatedPageSlotHeight,
  stepSpring,
} from "../src/index.ts";

const COUNT = 25_000;
let WIDTH = Math.min(window.innerWidth, 720);
const GAP = 10;
// Deterministic pseudo ratios so the timeline mixes tall strips and normal pages.
const ratios = Array.from({ length: COUNT }, (_, i) => {
  const wave = Math.sin(i * 0.61) * 0.5 + 0.5;
  return i % 7 === 0 ? 0.24 : 0.55 + wave * 0.45;
});
const index = new HeightIndex(
  ratios.map((ratio) => estimatedPageSlotHeight(WIDTH, ratio, GAP)),
);
const track = document.getElementById("track");
const stats = document.getElementById("stats");
track.style.height = index.totalHeight() + "px";

const WINDOW_RADIUS = 4;
let currentPage = 0;
const slots = new Map();
const trackStart = () => track.getBoundingClientRect().top + window.scrollY;

function renderWindow() {
  const start = Math.max(0, currentPage - WINDOW_RADIUS);
  const end = Math.min(COUNT - 1, currentPage + WINDOW_RADIUS);
  for (const [page, element] of slots) {
    if (page < start || page > end) {
      element.remove();
      slots.delete(page);
    }
  }
  for (let page = start; page <= end; page++) {
    let element = slots.get(page);
    if (!element) {
      element = document.createElement("div");
      element.className = "page";
      element.innerHTML = `<span><strong>Page ${page + 1}</strong><br/>${ratios[page].toFixed(2)} ratio · virtualized slot</span>`;
      track.appendChild(element);
      slots.set(page, element);
    }
    const slotHeight = index.heightOf(page);
    element.style.top = index.offsetOf(page) + "px";
    element.style.height = Math.max(1, slotHeight - GAP) + "px";
  }
}

const lookupSamples = [];
const started = performance.now();
function onScroll() {
  const y = window.scrollY + innerHeight * 0.2 - trackStart();
  const t0 = performance.now();
  const page = index.indexAt(Math.max(0, y));
  lookupSamples.push(performance.now() - t0);
  if (lookupSamples.length > 200) lookupSamples.shift();
  if (page !== currentPage) {
    currentPage = page;
    renderWindow();
  }
  paintStats();
}
function paintStats() {
  const avg =
    lookupSamples.reduce((sum, value) => sum + value, 0) /
    Math.max(1, lookupSamples.length);
  stats.textContent = [
    `total pages   : ${COUNT.toLocaleString()}`,
    `DOM nodes     : ${track.children.length} (pool) + toolbar`,
    `current page  : ${currentPage + 1}`,
    `total height  : ${Math.round(index.totalHeight()).toLocaleString()} px`,
    `lookup        : ${(avg * 1000).toFixed(1)} µs avg (O(log N))`,
    `boot          : ${(performance.now() - started).toFixed(1)} ms`,
  ].join("\n");
}

window.addEventListener(
  "scroll",
  () => requestAnimationFrame(onScroll),
  { passive: true },
);
document.querySelectorAll("[data-jump]").forEach((button) => {
  button.addEventListener("click", () => {
    const page = Number(button.getAttribute("data-jump"));
    const anchor = index.offsetOf(Math.max(0, page));
    const delta = trackStart() + anchor - 96 - window.scrollY;
    // Spring the visual scroll (analytical target keeps virtual lookup exact).
    const spring = { value: 0, velocity: 0 };
    const startY = window.scrollY;
    let raf = 0;
    const tick = () => {
      const next = stepSpring(spring, delta, 1 / 60, { stiffness: 240, damping: 28 });
      spring.value = next.value;
      spring.velocity = next.velocity;
      window.scrollTo(0, Math.max(0, startY + spring.value));
      if (Math.abs(spring.value - delta) > 0.5 || Math.abs(spring.velocity) > 0.5)
        raf = requestAnimationFrame(tick);
      else cancelAnimationFrame(raf);
    };
    raf = requestAnimationFrame(tick);
  });
});
document.getElementById("shuffle").addEventListener("click", () => {
  // Simulate server metadata measuring the page above the current viewport:
  // the index updates in O(log N) and the browser can stay anchored on the
  // current page using the exact delta return value.
  const target = Math.max(0, currentPage - 2);
  const delta = index.setHeight(
    target,
    index.heightOf(target) * (0.6 + Math.random() * 0.8),
  );
  track.style.height = index.totalHeight() + "px";
  if (target < currentPage) window.scrollBy(0, delta);
  renderWindow();
  paintStats();
});

renderWindow();
onScroll();
