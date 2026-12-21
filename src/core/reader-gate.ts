import {
  pagedPrefetchTargets,
  readerAdaptiveProfile,
  snapReaderWidth,
  spreadAwareImageWidth,
  stripWindow,
  verticalPrefetchTargets,
  type ReaderSignals,
} from "./reader-performance.ts";
import { pageAnchor } from "./journeys.ts";
import { paginate, pageForOffset } from "./textPages.ts";
import {
  comicUrlWindow,
  epubColumnPageCount,
  epubSearchMatches,
  pdfFitScale,
  pdfStepZoom,
  pdfTextLayerPosition,
} from "./reader-formats.ts";

/**
 * Deterministic reader release-gate soak. Exercises the same pure window,
 * prefetch, pagination, object-URL and format helpers the UI runs, millions of
 * operations reduced to a short deterministic pass suitable for CI.
 */
export function runReaderGateSimulation(options: {
  pages?: number;
  steps?: number;
} = {}) {
  const totalPages = Math.max(100, Math.floor(options.pages || 5000));
  const steps = Math.max(500, Math.floor(options.steps || 5000));
  const violations: string[] = [];
  const check = (condition: boolean, message: string) => {
    if (!condition) violations.push(message);
  };
  let seed = 0x9e3779b9;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 1_000_000) / 1_000_000;
  };
  const profiles: { name: string; signals: ReaderSignals }[] = [
    {
      name: "default",
      signals: {
        saveData: false,
        effectiveType: "4g",
        deviceMemory: 8,
        reducedData: false,
        viewportWidth: 390,
        devicePixelRatio: 2,
      },
    },
    {
      name: "constrained",
      signals: {
        saveData: false,
        effectiveType: "3g",
        deviceMemory: 2,
        reducedData: false,
        viewportWidth: 390,
        devicePixelRatio: 3,
      },
    },
    {
      name: "save-data",
      signals: {
        saveData: true,
        effectiveType: "4g",
        deviceMemory: 4,
        reducedData: false,
        viewportWidth: 1280,
        devicePixelRatio: 1,
      },
    },
  ];
  const stats = {
    pages: totalPages,
    stepsPerScenario: steps,
    pagedTurns: 0,
    pagedMaxTargets: 0,
    verticalSteps: 0,
    verticalMaxWindow: 0,
    textTurns: 0,
    textDrift: 0,
    comicCreated: 0,
    comicRevoked: 0,
    comicMaxLive: 0,
    pdfChecks: 0,
    epubChecks: 0,
  };

  for (const profile of profiles) {
    // Paged turns with optional smart spreads.
    const pagedAdaptive = readerAdaptiveProfile(profile.signals, {
      mode: "paged",
      width: 900,
      quality: "saver",
    });
    let page = 0;
    for (let stepIndex = 0; stepIndex < steps; stepIndex++) {
      const spread = random() < 0.25;
      const step = spread ? 2 : 1;
      const roll = random();
      let next = page;
      if (roll < 0.55) next = page + step;
      else if (roll < 0.7) next = page - step;
      else if (roll < 0.75)
        next = Math.floor(random() * totalPages);
      page = pageAnchor(next, totalPages, step);
      check(
        page >= 0 && page < totalPages,
        `${profile.name}: paged page out of range`,
      );
      const targets = pagedPrefetchTargets(
        page,
        step,
        totalPages,
        pagedAdaptive.prefetchDistance,
      );
      const limit = pagedAdaptive.prefetchDistance >= 2 ? 2 * step : 1;
      check(
        targets.length <= limit,
        `${profile.name}: paged prefetch exceeded budget`,
      );
      for (const target of targets) {
        check(
          target >= 0 &&
            target < totalPages &&
            !Array.from({ length: step }, (_, offset) => page + offset).includes(
              target,
            ),
          `${profile.name}: invalid paged prefetch target`,
        );
      }
      const imageWidth = spreadAwareImageWidth(pagedAdaptive.imageWidth, spread);
      check(
        imageWidth >= 0 && imageWidth <= 1600,
        `${profile.name}: spread width outside bounds`,
      );
      if (pagedAdaptive.imageWidth > 0)
        check(
          imageWidth >= snapReaderWidth(160),
          `${profile.name}: spread width below minimum`,
        );
      stats.pagedTurns++;
      stats.pagedMaxTargets = Math.max(
        stats.pagedMaxTargets,
        targets.length,
      );
    }

    // Vertical and webtoon strips with adaptive mounted windows.
    for (const mode of ["vertical", "webtoon"] as const) {
      const adaptive = readerAdaptiveProfile(profile.signals, {
        mode,
        width: 900,
        quality: "saver",
      });
      let index = 0;
      let direction: 1 | -1 = 1;
      for (let stepIndex = 0; stepIndex < steps; stepIndex++) {
        const roll = random();
        if (roll < 0.35) {
          direction = 1;
          index += 1 + Math.floor(random() * 3);
        } else if (roll < 0.5) {
          direction = -1;
          index -= 1 + Math.floor(random() * 3);
        } else if (roll < 0.54) {
          index = Math.floor(random() * totalPages);
        }
        index = Math.max(0, Math.min(totalPages - 1, index));
        const window = stripWindow(index, totalPages, adaptive.windowRadius);
        const size = window.end - window.start + 1;
        check(
          window.start <= index &&
            index <= window.end &&
            size <= 2 * adaptive.windowRadius + 1,
          `${profile.name}/${mode}: virtual strip exceeded window`,
        );
        const targets = verticalPrefetchTargets(
          window.start,
          window.end,
          totalPages,
          direction,
          adaptive.prefetchDistance,
        );
        check(
          targets.length <= adaptive.prefetchDistance,
          `${profile.name}/${mode}: vertical prefetch exceeded budget`,
        );
        for (const target of targets) {
          check(
            target >= 0 &&
              target < totalPages &&
              (target < window.start || target > window.end),
            `${profile.name}/${mode}: invalid vertical prefetch target`,
          );
        }
        stats.verticalSteps++;
        stats.verticalMaxWindow = Math.max(stats.verticalMaxWindow, size);
      }
    }
  }

  // Text pagination/resume drift soak on a synthetic long book.
  let synthetic = "";
  for (let chapter = 1; chapter <= 40; chapter++) {
    synthetic += `\nChapter ${chapter}\n`;
    synthetic += (
      `Chapter ${chapter} follows a lantern through a quiet garden where every page turns slowly. `
    ).repeat(120);
    synthetic += "\n";
  }
  const book = paginate(synthetic);
  let textPage = 0;
  for (let turn = 1; turn <= steps; turn++) {
    if (turn % 97 === 0)
      textPage = book.chapters[(turn / 97) % book.chapters.length].page;
    else if (turn % 41 === 0)
      textPage = pageAnchor(textPage - 3, book.starts.length, 1);
    else textPage = pageAnchor(textPage + 1, book.starts.length, 1);
    const offset = book.starts[textPage];
    const restored = pageForOffset(book.starts, offset);
    if (restored !== textPage) stats.textDrift++;
    stats.textTurns++;
  }
  check(stats.textDrift === 0, "text resume drift detected");
  check(book.starts.length > 10, "text pages were not generated");

  // Local comic URL window stays bounded across long reading sessions.
  const live = new Set<number>();
  let comicPage = 0;
  for (let stepIndex = 0; stepIndex < steps; stepIndex++) {
    const roll = random();
    if (roll < 0.5) comicPage += 1;
    else if (roll < 0.65) comicPage -= 1;
    else if (roll < 0.7) comicPage = Math.floor(random() * totalPages);
    comicPage = Math.max(0, Math.min(totalPages - 1, comicPage));
    const spread = random() < 0.3;
    const window = comicUrlWindow({
      page: comicPage,
      count: totalPages,
      radius: 2,
      spread,
    });
    check(
      window.length <= (spread ? 6 : 5) && window.includes(comicPage),
      "comic URL window exceeded bounds or lost current page",
    );
    const keep = new Set(window);
    for (const index of [...live]) {
      if (!keep.has(index)) {
        live.delete(index);
        stats.comicRevoked++;
      }
    }
    for (const index of window) {
      if (!live.has(index)) {
        live.add(index);
        stats.comicCreated++;
      }
    }
    stats.comicMaxLive = Math.max(stats.comicMaxLive, live.size);
    check(live.size <= 6, "comic live URL cache exceeded bound");
  }
  check(stats.comicRevoked > 0, "comic URLs were never evicted");
  check(stats.comicMaxLive <= 6, "comic URL cache was not bounded");

  // Format helper invariants.
  const scalePage = pdfFitScale({
    fit: "page",
    pageWidth: 400,
    pageHeight: 500,
    viewportWidth: 800,
    viewportHeight: 600,
    zoom: 1,
  });
  check(scalePage > 0 && scalePage <= 5, "PDF page fit scale out of bounds");
  check(pdfStepZoom(1, 1) === 1.25, "PDF zoom step mismatch");
  const position = pdfTextLayerPosition(
    [1, 0, 0, 1, 0, 0],
    [1, 0, 0, 1, 0, 10],
    0.8,
  );
  check(
    Number.isFinite(position.left) &&
      Number.isFinite(position.top) &&
      position.fontSize > 0,
    "PDF text layer position invalid",
  );
  stats.pdfChecks += 3;
  const matches = epubSearchMatches(
    ["A lantern by the window", "Another lantern far away"],
    "lantern",
  );
  check(matches.length === 2, "EPUB search missed matches");
  check(
    epubColumnPageCount(1600, 800) === 2 &&
      epubColumnPageCount(100, 800) === 1,
    "EPUB column page count mismatch",
  );
  stats.epubChecks += 2;

  return {
    status: violations.length ? "FAIL" : "PASS",
    violations: violations.slice(0, 20),
    stats,
  };
}
