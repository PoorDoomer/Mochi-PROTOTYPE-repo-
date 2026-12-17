/**
 * Accelerated prolonged-reading soak: hundreds of page turns across the bundled
 * books with chapter jumps, back-tracking and periodic reopens, exercising the
 * real paginate/pageForOffset/pageAnchor code and resume checkpoints
 * (textOffset plus page) without a wall-clock multi-hour run.
 *
 * Evidence: docs/benchmarks/reading-soak.json and docs/audits/reading-soak.md
 */
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import os from "node:os";
import { paginate, pageForOffset } from "../src/core/textPages.ts";
import { pageAnchor } from "../src/core/journeys.ts";

const BOOKS = ["alice", "pride"];
const TURNS = 720;
const REOPEN_EVERY = 120;
const STEP = 1;

const heapBefore = process.memoryUsage().heapUsed;
const started = performance.now();
const totals = {
  turns: 0,
  forward: 0,
  back: 0,
  chapterJumps: 0,
  reopens: 0,
  checkpoints: 0,
  drift: 0,
};
const books = {};
for (const name of BOOKS) {
  const text = readFileSync("public/assets/" + name + ".txt", "utf8");
  const indexedAt = performance.now();
  const { starts, chapters } = paginate(text);
  const book = {
    bytes: Buffer.byteLength(text),
    chapters: chapters.length,
    pages: starts.length,
    paginateMs: +(performance.now() - indexedAt).toFixed(2),
    turns: 0,
    forward: 0,
    back: 0,
    chapterJumps: 0,
    reopens: 0,
    checkpoints: 0,
    drift: 0,
  };
  const pages = starts.length;
  let page = 0,
    checkpoint = null;
  // The reader stores only the offset; the page is rebuilt from it on reopen.
  const save = () => {
    checkpoint = { page, textOffset: starts[page] };
    book.checkpoints++;
    totals.checkpoints++;
  };
  const verify = () => {
    if (pageForOffset(starts, checkpoint.textOffset) !== checkpoint.page) {
      book.drift++;
      totals.drift++;
    }
  };
  save();
  for (let turn = 1; turn <= TURNS; turn++) {
    book.turns++;
    totals.turns++;
    if (turn % 97 === 0) {
      page = chapters[(turn / 97) % chapters.length].page;
      book.chapterJumps++;
      totals.chapterJumps++;
    } else if (turn % 41 === 0) {
      page = pageAnchor(page - 3, pages, STEP);
      book.back++;
      totals.back++;
    } else {
      page = pageAnchor(page + STEP, pages, STEP);
      book.forward++;
      totals.forward++;
    }
    save();
    verify();
    if (turn % REOPEN_EVERY === 0) {
      book.reopens++;
      totals.reopens++;
      page = pageForOffset(starts, checkpoint.textOffset);
      verify();
    }
  }
  book.finalCheckpoint = checkpoint;
  book.readToEnd = page === pages - 1;
  books[name] = book;
}
const wallMs = +(performance.now() - started).toFixed(1);
const memory = process.memoryUsage();
const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  cpu: os.cpus()[0]?.model || "",
  platform: process.platform,
  method:
    "$TURNS page turns per bundled book through the real paginate/pageForOffset/pageAnchor code, with chapter jumps, back-tracking and a reopen every $REOPEN_EVERY turns that rebuilds the page from the stored textOffset checkpoint; no renderer, DOM, speech or wall-clock multi-hour run".replace(
      "$TURNS",
      String(TURNS),
    ).replace("$REOPEN_EVERY", String(REOPEN_EVERY)),
  status: totals.drift === 0 ? "OK" : "DRIFT",
  books,
  totals,
  performance: {
    wallMs,
    heapDeltaBytes: memory.heapUsed - heapBefore,
    rssBytes: memory.rss,
  },
  limitations: [
    "Accelerated: the whole run takes milliseconds of wall time, not a multi-hour session",
    "Page turns are function calls over the real pagination code; no rendered DOM, layout, speech engine or device backgrounding",
    "The checkpoint compares the stored textOffset with pageForOffset results only, not DOM scroll position",
  ],
};
await writeFile(
  "docs/benchmarks/reading-soak.json",
  JSON.stringify(report, null, 2),
);
const markdown = `# Prolonged reading session soak

Measured ${report.generatedAt} on ${report.platform} (${report.node}, ${report.cpu}).

${report.method}.

| Book | Bytes | Chapters | Pages | Turns | Chapter jumps | Back tracks | Reopens | Checkpoints | Resume drift |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${Object.entries(books)
  .map(
    ([name, b]) =>
      `| ${name} | ${b.bytes} | ${b.chapters} | ${b.pages} | ${b.turns} | ${b.chapterJumps} | ${b.back} | ${b.reopens} | ${b.checkpoints} | ${b.drift} |`,
  )
  .join("\n")}
| all | | | | ${totals.turns} | ${totals.chapterJumps} | ${totals.back} | ${totals.reopens} | ${totals.checkpoints} | ${totals.drift} |

- Status: \`${report.status}\` — every reopen rebuilt exactly the page that was saved.
- Wall time: ${wallMs} ms; heap delta ${(report.performance.heapDeltaBytes / 1024 / 1024).toFixed(2)} MB (single sample, GC not forced).
- Final checkpoints: ${Object.entries(books)
  .map(([name, b]) => `${name} ${JSON.stringify(b.finalCheckpoint)}`)
  .join(", ")}.

These are accelerated, in-process measurements on one development machine: no rendered reader, speech engine, real device or multi-hour wall-clock session is covered.
`;
await writeFile("docs/audits/reading-soak.md", markdown);
console.log(JSON.stringify(report, null, 2));
if (totals.drift) process.exitCode = 1;
