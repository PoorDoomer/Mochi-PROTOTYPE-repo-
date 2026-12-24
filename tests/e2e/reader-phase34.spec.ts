import { test, expect, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";

test.use({ serviceWorkers: "block" });

async function readFixture(page: Page, file: string) {
  const title = file.replace(/\.[^.]+$/, "");
  await page.goto("/library");
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/" + file);
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Read now " + title, exact: true })
    .click();
}

function tocEpub() {
  const chapter = (title: string) =>
    '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>' +
    title +
    "</title></head><body><h1>" +
    title +
    "</h1><p>This is the " +
    title +
    " page with enough words to be readable.</p></body></html>";
  const nav =
    '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>' +
    '<li><a href="one.xhtml">Opening chapter</a></li>' +
    '<li><a href="two.xhtml">Middle chapter</a></li>' +
    '<li><a href="three.xhtml">Final chapter</a></li>' +
    "</ol></nav></body></html>";
  return zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    ),
    "OEBPS/content.opf": strToU8(
      '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">toc-book</dc:identifier><dc:title>TOC book</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/><item id="c3" href="three.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/></spine></package>',
    ),
    "OEBPS/nav.xhtml": strToU8(nav),
    "OEBPS/one.xhtml": strToU8(chapter("Opening chapter")),
    "OEBPS/two.xhtml": strToU8(chapter("Middle chapter")),
    "OEBPS/three.xhtml": strToU8(chapter("Final chapter")),
  });
}

test("EPUB exposes NAV TOC and loads only the current/next spine chapter lazily", async ({
  page,
}) => {
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "toc-book.epub",
    mimeType: "application/epub+zip",
    buffer: Buffer.from(tocEpub()),
  });
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Read now toc-book", exact: true })
    .click();
  const frame = page.frameLocator(".epub-reader iframe");
  await expect(
    frame.getByRole("heading", { name: "Opening chapter" }),
  ).toBeVisible();
  const toc = page.locator(".epub-toc");
  await expect(toc.locator("button")).toHaveCount(3);
  await expect(toc).toContainText("Final chapter");
  // Only the next chapter is prefetched; the final chapter is not parsed until asked.
  await expect(page.locator(".epub-prep iframe")).toHaveCount(1);
  await toc.locator("summary").click();
  await toc.getByRole("button", { name: "Final chapter" }).click();
  await expect(
    page.frameLocator(".epub-reader iframe").getByRole("heading", {
      name: "Final chapter",
    }),
  ).toBeVisible();
});

test("PDF settings persist across reopen and the end-of-book loop stays open", async ({
  page,
}) => {
  await readFixture(page, "little.pdf");
  const pageField = page.getByLabel("PDF page", { exact: true });
  await expect(pageField).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Read PDF page aloud", exact: true }),
  ).toBeVisible();
  await page.getByLabel("PDF fit", { exact: true }).selectOption("actual");
  await page.getByLabel("PDF layout", { exact: true }).selectOption("continuous");
  await page.getByRole("button", { name: "PDF night mode" }).click();
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("mochi.pdf.settings") || "{}"),
  );
  expect(saved.fit).toBe("actual");
  expect(saved.layout).toBe("continuous");
  expect(saved.night).toBe(true);

  await page.reload();
  await expect(page.getByLabel("PDF fit", { exact: true })).toHaveValue(
    "actual",
  );
  await expect(page.getByLabel("PDF layout", { exact: true })).toHaveValue(
    "continuous",
  );
  await expect(
    page.getByRole("button", { name: "PDF night mode" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .locator(".reader-footer")
    .getByRole("button", { name: "Next", exact: true })
    .click();
  const end = page.locator(".reader-end-book");
  await expect(end).toBeVisible();
  await expect(end).toContainText("The last page");
  await end.getByRole("button", { name: /Add favorite/i }).click();
  await end.getByRole("button", { name: /Rate little 5 of 5/i }).click();
  await end.getByRole("button", { name: /Finish book/i }).click();
  await expect(page.locator(".pdf-book")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const entry = JSON.parse(localStorage.getItem("mochi.library") || "[]")[0];
        return {
          favorite: entry?.favorite,
          rating: entry?.rating,
          shelf: entry?.shelf,
        };
      }),
    )
    .toEqual({ favorite: true, rating: 5, shelf: "Completed" });
});

test("read aloud exposes voice, rate and auto-advance and degrades gracefully without speechSynthesis", async ({
  page,
}) => {
  await page.addInitScript(() => {
    try {
      Object.defineProperty(window, "speechSynthesis", {
        value: undefined,
        configurable: true,
      });
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        value: undefined,
        configurable: true,
      });
    } catch {}
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "qa:tts-text",
            title: "TTS book",
            kind: "book",
            creator: "QA",
            cover: "",
            description: "fixture",
            tags: [],
            source: "QA",
            textUrl: "https://books.mochi.test/tts.txt",
            fileType: "txt",
            total: 2,
            unit: "pages",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: "2026-10-12T00:00:00Z",
        },
      ]),
    );
  });
  await page.route("https://books.mochi.test/tts.txt", (route) =>
    route.fulfill({
      body: "A quiet lantern waits beside the window. ".repeat(30),
      contentType: "text/plain",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.goto("/read/qa%3Atts-text");
  await expect(page.locator(".text-reader")).toContainText("quiet lantern");
  await expect(page.locator(".tts-unsupported")).toContainText(
    /supported in this browser/i,
  );
  await expect(
    page.getByRole("button", { name: "Read page aloud", exact: true }),
  ).toHaveCount(0);
});

test("read aloud settings persist voice speed and auto-advance", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const calls: string[] = [];
    (window as any).__ttsCalls = calls;
    class FakeUtterance {
      text: string;
      lang = "";
      rate = 1;
      pitch = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onboundary: ((event: { charIndex: number }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    (window as any).SpeechSynthesisUtterance = FakeUtterance;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        getVoices: () => [
          { voiceURI: "qa-voice", name: "QA Voice", lang: "en-US", localService: true },
        ],
        addEventListener() {},
        removeEventListener() {},
        cancel() {
          calls.push("cancel");
        },
        pause() {
          calls.push("pause");
        },
        resume() {
          calls.push("resume");
        },
        speak(utterance: any) {
          calls.push("speak:" + utterance.rate + ":" + (utterance.voice?.voiceURI || "default"));
          setTimeout(() => utterance.onend?.(), 0);
        },
      },
    });
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "qa:tts-live",
            title: "Live TTS book",
            kind: "book",
            creator: "QA",
            cover: "",
            description: "fixture",
            tags: [],
            source: "QA",
            textUrl: "https://books.mochi.test/tts-live.txt",
            fileType: "txt",
            total: 3,
            unit: "pages",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: "2026-10-12T00:00:00Z",
        },
      ]),
    );
  });
  await page.route("https://books.mochi.test/tts-live.txt", (route) =>
    route.fulfill({
      body: "A quiet lantern waits beside the window. ".repeat(200),
      contentType: "text/plain",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.goto("/read/qa%3Atts-live");
  await expect(page.locator(".text-reader")).toContainText("quiet lantern");
  await page.getByLabel("Reading voice", { exact: true }).selectOption("qa-voice");
  await page.getByLabel("Reading speed", { exact: true }).selectOption("1.5");
  await page.getByLabel("Auto-advance pages", { exact: true }).check();
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem("mochi.tts.settings") || "{}")),
    )
    .toMatchObject({ voiceURI: "qa-voice", rate: 1.5, autoAdvance: true });
  await page
    .getByRole("button", { name: "Read page aloud", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__ttsCalls))
    .toEqual(expect.arrayContaining([expect.stringContaining("speak:1.5:qa-voice")]));
  // Auto-advance keeps reading onto the next page.
  await expect(page.locator(".reader-page-count")).not.toContainText("1 of");
});
