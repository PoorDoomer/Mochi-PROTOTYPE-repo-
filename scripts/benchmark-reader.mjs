import { chromium } from "playwright";
const browser = await chromium.launch();
const page = await browser.newPage();
await page.addInitScript(() => {
  const Original = IntersectionObserver;
  window.readerObservers = 0;
  window.IntersectionObserver = class extends Original {
    constructor(cb, opts) {
      super(cb, opts);
      if (opts?.rootMargin === "-15% 0px -60% 0px") window.readerObservers++;
    }
  };
  localStorage.setItem(
    "mochi.manga.reader",
    JSON.stringify({ mode: "vertical" }),
  );
});
await page.route("**/api/manga?**", (r) => {
  const p = new URL(r.request().url()).searchParams;
  return r.fulfill({
    json:
      p.get("action") === "details"
        ? {
            media: {
              id: "asura:qa",
              sourceId: "qa",
              mangaSource: "asura",
              title: "QA",
              kind: "manga",
              creator: "QA",
              source: "Asura",
              cover: "",
              year: 2026,
              description: "",
              tags: [],
              total: 100,
              unit: "%",
            },
          }
        : p.get("action") === "chapters"
          ? {
              chapters: [
                {
                  id: "one",
                  number: "1",
                  title: "",
                  language: "en",
                  group: "QA",
                },
              ],
              next: null,
            }
          : {
              pages: Array.from({ length: 100 }, (_, index) => ({
                url:
                  "https://cdn.asurascans.com/asura-images/chapters/" +
                  index +
                  ".png",
                index,
                width: 400,
                height: 1200,
              })),
            },
  });
});
await page.route("**/api/manga/image?**", (r) =>
  r.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" }),
);
await page.goto(
  (process.env.MOCHI_BENCH_URL || "http://127.0.0.1:8791") +
    "/read/manga/asura/qa/one",
);
await page.locator(".manga-page").last().waitFor();
const result = await page.evaluate(() => ({
  observerInstances: window.readerObservers,
  pages: document.querySelectorAll(".manga-page").length,
}));
console.log(result);
await browser.close();
