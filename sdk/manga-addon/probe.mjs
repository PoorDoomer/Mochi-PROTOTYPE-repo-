// Mochi manga addon contract probe (schema v1).
//
// One bounded, opt-in diagnostic story:
//   manifest -> search -> details -> chapters -> pages -> decode -> download -> offline-resume
//
// The probe performs HTTP GETs only, against URLs the production server would
// accept (server/manga-addons.mjs, server/security.mjs). It never evaluates
// addon JavaScript, never follows redirects and stores sanitized diagnostics:
// reported URLs drop query strings and credentials.
//
//   node sdk/manga-addon/probe.mjs --fixture all          # offline, no network
//   node sdk/manga-addon/probe.mjs --fixture working      # one offline fixture
//   node sdk/manga-addon/probe.mjs --live https://addon.example.org/manifest.json
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateMangaManifest,
  validateAddonPayload,
} from "../../server/manga-addons.mjs";
import { safeUrl } from "../../server/security.mjs";

export const PROBE_LIMITS = Object.freeze({
  titles: 3,
  details: 1,
  chapters: 2,
  pagesPerChapter: 3,
  manifestBytes: 64 * 1024,
  jsonBytes: 512 * 1024,
  imageBytes: 2 * 1024 * 1024,
  totalImageBytes: 6 * 1024 * 1024,
  requestMs: 8000,
  totalMs: 30000,
  concurrency: 1,
  expiredRecoveriesPerChapter: 1,
});

export const PROBE_STEPS = Object.freeze([
  "manifest",
  "search",
  "details",
  "chapters",
  "pages",
  "decode",
  "download",
  "offline-resume",
]);

export class ProbeViolation extends Error {
  constructor(type, message) {
    super(message);
    this.type = type;
  }
}

class NetworkFailure extends Error {}

const round = (ms) => Math.round(ms * 100) / 100;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Diagnostics never carry query strings, fragments or credentials. */
export function sanitizeUrl(value) {
  try {
    const url = new URL(value);
    return url.origin + url.pathname;
  } catch {
    return null;
  }
}

/** Detect the supported raster image signatures without decoding pixels. */
export function sniffImage(bytes) {
  if (
    bytes.length >= 8 &&
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71 &&
    bytes[4] === 13 &&
    bytes[5] === 10 &&
    bytes[6] === 26 &&
    bytes[7] === 10
  )
    return "image/png";
  if (
    bytes.length >= 3 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255
  )
    return "image/jpeg";
  if (
    bytes.length >= 12 &&
    bytes[0] === 82 &&
    bytes[1] === 73 &&
    bytes[2] === 70 &&
    bytes[3] === 70 &&
    bytes[8] === 87 &&
    bytes[9] === 69 &&
    bytes[10] === 66 &&
    bytes[11] === 80
  )
    return "image/webp";
  if (
    bytes.length >= 12 &&
    bytes[4] === 102 &&
    bytes[5] === 116 &&
    bytes[6] === 121 &&
    bytes[7] === 112
  ) {
    const brand = String.fromCharCode(
      bytes[8],
      bytes[9],
      bytes[10],
      bytes[11],
    );
    if (brand === "avif" || brand === "avis") return "image/avif";
  }
  return null;
}

async function readBounded(response, limit, label) {
  const declared = Number(response.headers?.get?.("content-length") || 0);
  if (declared > limit)
    throw new ProbeViolation(
      "size",
      `${label} declares ${declared} bytes, above the ${limit} byte probe limit.`,
    );
  const reader = response.body?.getReader?.();
  if (!reader) return new Uint8Array(0);
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      throw new ProbeViolation(
        "size",
        `${label} exceeds the ${limit} byte probe limit.`,
      );
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

const POLICY_PATTERN =
  /declared hosts|public HTTPS|Private network|valid HTTPS URL|without a query/i;

const contractViolation = (error) => {
  const message = error?.message || "Addon contract violation.";
  return new ProbeViolation(POLICY_PATTERN.test(message) ? "policy" : "shape", message);
};

const preflight = (endpoint) => {
  let url;
  try {
    url = safeUrl(endpoint);
  } catch (error) {
    return error.message;
  }
  if (!url.pathname.endsWith("/manifest.json") || url.search)
    return "Use an HTTPS /manifest.json endpoint without a query.";
  return null;
};

/**
 * Run the addon diagnostic story.
 * `transport(url, { accept, timeoutMs })` returns a Response. Tests and the
 * `--fixture` CLI mode pass an in-memory transport, so no network is used.
 */
export async function probeAddon({
  endpoint,
  transport,
  limits = {},
  fixture = null,
}) {
  if (typeof transport !== "function")
    throw new TypeError("probeAddon requires a transport function.");
  const bounds = { ...PROBE_LIMITS, ...limits };
  const report = {
    probe: "mochi-addon-probe/1",
    fixture,
    endpoint: sanitizeUrl(endpoint),
    ok: false,
    failingStep: null,
    networkError: false,
    steps: [],
    violations: [],
    warnings: [],
    recovery: [],
    summary: {
      titles: 0,
      chapters: 0,
      pages: 0,
      decodedPages: 0,
      bytes: 0,
      packageSha256: "",
      transportCalls: 0,
    },
  };
  const deadline = Date.now() + bounds.totalMs;
  let activeTransport = transport;
  let calls = 0;
  let manifest = null;
  let titles = [];
  let chapterList = [];
  let plan = [];
  let decoded = [];
  const store = new Map();

  const request = async (url, accept) => {
    let checked;
    try {
      checked = safeUrl(url);
    } catch (error) {
      throw new ProbeViolation("policy", error.message);
    }
    if (Date.now() > deadline)
      throw new ProbeViolation(
        "deadline",
        "The probe exceeded its total time limit.",
      );
    calls++;
    let response;
    try {
      response = await activeTransport(checked.href, {
        accept,
        timeoutMs: bounds.requestMs,
      });
    } catch (error) {
      throw new NetworkFailure(error?.message || "Transport failed.");
    }
    if (!response || typeof response.status !== "number")
      throw new NetworkFailure("The transport did not return a response.");
    const type = String(response.headers?.get?.("content-type") || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    return { response, type, status: response.status, url: checked.href };
  };

  const jsonResource = async (url, label, limit = bounds.jsonBytes) => {
    const result = await request(url, "application/json");
    if (result.status >= 300 && result.status < 400)
      throw new ProbeViolation("redirect", `${label} must not redirect.`);
    if (result.status !== 200)
      throw new ProbeViolation(
        "http",
        `${label} returned HTTP ${result.status}.`,
      );
    if (!/application\/json|\+json$/.test(result.type))
      throw new ProbeViolation(
        "mime",
        `${label} must be served as JSON, received "${result.type || "no content type"}".`,
      );
    const bytes = await readBounded(result.response, limit, `${label} response`);
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new ProbeViolation("shape", `${label} response is not valid JSON.`);
    }
  };

  const resource = (action, params = {}) => {
    const url = new URL(action, manifest.endpoint);
    for (const [key, value] of Object.entries(params))
      if (value !== undefined && value !== null)
        url.searchParams.set(key, String(value).slice(0, 500));
    return url.href;
  };

  const validatePages = (payload, label) => {
    let data;
    try {
      data = validateAddonPayload(manifest, "pages", payload);
    } catch (error) {
      throw contractViolation(error);
    }
    if (!data.pages.length)
      throw new ProbeViolation("shape", `${label} returned no pages.`);
    return data.pages
      .slice(0, bounds.pagesPerChapter)
      .map((page) => page.url);
  };

  const refreshPages = async (chapter) => {
    const payload = await jsonResource(
      resource("pages", { id: chapter.chapterId, quality: "original" }),
      `Pages for ${chapter.chapterId}`,
    );
    const pages = validatePages(payload, `Pages for ${chapter.chapterId}`);
    if (pages.length < chapter.pages.length)
      throw new ProbeViolation(
        "shape",
        "Refreshed page list is shorter than the original.",
      );
    return pages;
  };

  const steps = {
    async manifest() {
      const refused = preflight(endpoint);
      if (refused) throw new ProbeViolation("policy", refused);
      const payload = await jsonResource(
        endpoint,
        "Manifest",
        bounds.manifestBytes,
      );
      try {
        manifest = validateMangaManifest(payload, endpoint);
      } catch (error) {
        throw contractViolation(error);
      }
      return {
        id: manifest.id,
        version: manifest.version,
        resources: manifest.resources.length,
        imageHosts: manifest.imageHosts.length,
      };
    },
    async search() {
      const payload = await jsonResource(
        resource("search", { q: "mochi probe", offset: 0 }),
        "Search",
      );
      let data;
      try {
        data = validateAddonPayload(manifest, "search", payload);
      } catch (error) {
        throw contractViolation(error);
      }
      if (!data.items.length)
        throw new ProbeViolation(
          "shape",
          "Search returned no titles for the probe query.",
        );
      titles = data.items.slice(0, bounds.titles);
      report.summary.titles = titles.length;
      if (data.items.length > bounds.titles)
        report.warnings.push({
          step: "search",
          type: "bounded",
          message: `Only the first ${bounds.titles} of ${data.items.length} titles were inspected.`,
        });
      return { titles: titles.length, ids: titles.map((item) => item.sourceId) };
    },
    async details() {
      const inspected = titles.slice(0, bounds.details);
      for (const title of inspected) {
        const payload = await jsonResource(
          resource("details", { id: title.sourceId }),
          `Details for ${title.sourceId}`,
        );
        let data;
        try {
          data = validateAddonPayload(manifest, "details", payload);
        } catch (error) {
          throw contractViolation(error);
        }
        if (data.media.sourceId !== title.sourceId)
          report.warnings.push({
            step: "details",
            type: "identity",
            message: "Details returned a different source ID than requested.",
          });
      }
      return {
        inspected: inspected.length,
        ids: inspected.map((title) => title.sourceId),
      };
    },
    async chapters() {
      const payload = await jsonResource(
        resource("chapters", {
          id: titles[0].sourceId,
          language: manifest.language,
          offset: 0,
        }),
        "Chapters",
      );
      let data;
      try {
        data = validateAddonPayload(manifest, "chapters", payload);
      } catch (error) {
        throw contractViolation(error);
      }
      if (!data.chapters.length)
        throw new ProbeViolation("shape", "Chapter list is empty.");
      const numbers = data.chapters
        .map((chapter) => Number(chapter.number))
        .filter((number) => Number.isFinite(number));
      if (numbers.some((number, index) => index > 0 && number < numbers[index - 1]))
        report.warnings.push({
          step: "chapters",
          type: "order",
          message: "Chapter numbers are not ascending.",
        });
      chapterList = data.chapters.slice(0, bounds.chapters);
      report.summary.chapters = chapterList.length;
      return {
        chapters: chapterList.length,
        numbers: chapterList.map((chapter) => chapter.number),
      };
    },
    async pages() {
      plan = [];
      for (const chapter of chapterList) {
        const payload = await jsonResource(
          resource("pages", { id: chapter.id, quality: "original" }),
          `Pages for ${chapter.id}`,
        );
        plan.push({
          chapterId: chapter.id,
          pages: validatePages(payload, `Pages for ${chapter.id}`),
          refreshes: 0,
        });
      }
      report.summary.pages = plan.reduce((total, entry) => total + entry.pages.length, 0);
      return { pages: report.summary.pages, chapters: plan.length };
    },
    async decode() {
      decoded = [];
      let bytes = 0;
      for (const chapter of plan) {
        for (let index = 0; index < chapter.pages.length; index++) {
          const attempt = async () => {
            if (!chapter.pages[index])
              throw new ProbeViolation(
                "shape",
                "Refreshed page list is shorter than the original.",
              );
            const result = await request(chapter.pages[index], "image/*");
            if (result.status !== 200)
              throw new ProbeViolation(
                "http",
                `Page ${index + 1} of ${chapter.chapterId} returned HTTP ${result.status}.`,
              );
            if (!/^image\/(jpeg|png|webp|avif)$/.test(result.type))
              throw new ProbeViolation(
                "mime",
                `Page ${index + 1} of ${chapter.chapterId} declared "${result.type || "no content type"}".`,
              );
            const image = await readBounded(
              result.response,
              bounds.imageBytes,
              "Page image",
            );
            const sniffed = sniffImage(image);
            if (!sniffed)
              throw new ProbeViolation(
                "mime",
                `Page ${index + 1} of ${chapter.chapterId} is not a supported image signature.`,
              );
            if (sniffed !== result.type)
              throw new ProbeViolation(
                "mime",
                `Page ${index + 1} of ${chapter.chapterId} declared ${result.type} but decoded as ${sniffed}.`,
              );
            return image;
          };
          let image;
          try {
            image = await attempt();
          } catch (error) {
            const recoverable =
              error instanceof ProbeViolation &&
              ["http", "mime"].includes(error.type) &&
              chapter.refreshes < bounds.expiredRecoveriesPerChapter;
            if (!recoverable) throw error;
            chapter.refreshes++;
            chapter.pages = await refreshPages(chapter);
            const entry = {
              step: "decode",
              action: "refreshed-pages",
              chapter: chapter.chapterId,
              page: index,
              reason: error.message,
              recovered: false,
            };
            report.recovery.push(entry);
            image = await attempt();
            entry.recovered = true;
          }
          bytes += image.byteLength;
          if (bytes > bounds.totalImageBytes)
            throw new ProbeViolation(
              "size",
              `Decoded pages exceed the ${bounds.totalImageBytes} byte probe budget.`,
            );
          decoded.push({
            chapter: chapter.chapterId,
            index,
            bytes: image,
            type: sniffImage(image),
          });
        }
      }
      report.summary.decodedPages = decoded.length;
      return { pages: decoded.length, bytes };
    },
    async download() {
      let bytes = 0;
      const digests = [];
      for (const page of decoded) {
        const key = page.chapter + ":" + page.index;
        const hex = digest(page.bytes);
        store.set(key, {
          bytes: page.bytes.byteLength,
          sha256: hex,
          type: page.type,
        });
        digests.push(key + ":" + hex);
        bytes += page.bytes.byteLength;
      }
      if (store.size !== decoded.length)
        throw new ProbeViolation("shape", "The offline package is incomplete.");
      report.summary.bytes = bytes;
      report.summary.packageSha256 = digest(
        new TextEncoder().encode(digests.join("\n")),
      );
      return { pages: store.size, bytes };
    },
    "offline-resume": async () => {
      const before = calls;
      activeTransport = () => {
        throw new NetworkFailure("Offline resume must not reach the network.");
      };
      let resumeKey = "";
      try {
        if (!store.size)
          throw new ProbeViolation("shape", "The offline package is empty.");
        const keys = [...store.keys()];
        for (const key of keys) {
          const page = store.get(key);
          if (!page.bytes || page.sha256.length !== 64)
            throw new ProbeViolation(
              "shape",
              `Offline page ${key} is incomplete.`,
            );
        }
        resumeKey = keys[Math.min(1, keys.length - 1)];
        if (!store.get(resumeKey))
          throw new ProbeViolation(
            "shape",
            "The resume page is missing from the offline package.",
          );
      } finally {
        activeTransport = transport;
      }
      const networkCalls = calls - before;
      if (networkCalls !== 0)
        throw new ProbeViolation("policy", "Offline resume used the network.");
      return { pages: store.size, resumeKey, networkCalls };
    },
  };

  for (const name of PROBE_STEPS) {
    const started = performance.now();
    const entry = { step: name, ok: false, ms: 0, detail: {} };
    report.steps.push(entry);
    try {
      entry.detail = (await steps[name]()) || {};
      entry.ok = true;
      entry.ms = round(performance.now() - started);
    } catch (error) {
      entry.ms = round(performance.now() - started);
      if (error instanceof ProbeViolation) {
        entry.error = error.message;
        report.violations.push({
          step: name,
          type: error.type,
          message: error.message,
        });
      } else if (error instanceof NetworkFailure) {
        entry.error = error.message;
        report.violations.push({
          step: name,
          type: "network",
          message: error.message,
        });
        report.networkError = name === "manifest";
      } else {
        entry.error = error?.message || "Unexpected probe error.";
        report.violations.push({
          step: name,
          type: "internal",
          message: entry.error,
        });
      }
      report.failingStep = name;
      break;
    }
  }
  report.summary.transportCalls = calls;
  report.ok = report.failingStep === null;
  return report;
}

/** Live transport: public HTTPS only, no redirects and a bounded timeout. */
export function httpTransport() {
  return (url, { accept, timeoutMs } = {}) =>
    fetch(url, {
      headers: {
        Accept: accept || "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; Mochi-Addon-Probe/1.0)",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs || PROBE_LIMITS.requestMs),
    });
}

const USAGE = `Mochi manga addon probe (schema v1)

  node sdk/manga-addon/probe.mjs --fixture all
  node sdk/manga-addon/probe.mjs --fixture <name>      offline fixtures, no network
  node sdk/manga-addon/probe.mjs --live <manifest>     opt-in HTTPS manifest probe

Bounds: ${PROBE_LIMITS.titles} titles, ${PROBE_LIMITS.chapters} chapters, ${PROBE_LIMITS.pagesPerChapter} pages per chapter,
${PROBE_LIMITS.imageBytes} bytes per page, ${PROBE_LIMITS.totalMs} ms total. No addon JavaScript is executed and
diagnostics carry no query strings or credentials.`;

async function main(argv) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    console.log(USAGE);
    return 0;
  }
  if (command === "--fixture") {
    const { FIXTURES, runFixture } = await import("./fixtures.mjs");
    const requested = rest[0] || "all";
    if (requested !== "all") {
      const fixture = FIXTURES.find((item) => item.name === requested);
      if (!fixture) {
        console.error(
          "Unknown fixture: " +
            requested +
            ". Available: " +
            FIXTURES.map((item) => item.name).join(", "),
        );
        return 2;
      }
      const { report, pass } = await runFixture(fixture);
      console.log(
        JSON.stringify(
          {
            fixture: fixture.name,
            description: fixture.description,
            expected: fixture.expect,
            pass,
            report,
          },
          null,
          2,
        ),
      );
      return pass ? 0 : 1;
    }
    const results = [];
    let failed = 0;
    for (const fixture of FIXTURES) {
      const { report, pass } = await runFixture(fixture);
      if (!pass) failed++;
      results.push({
        fixture: fixture.name,
        description: fixture.description,
        expected: fixture.expect,
        pass,
        report,
      });
    }
    console.log(
      JSON.stringify(
        {
          probe: "mochi-addon-probe/1",
          mode: "fixture",
          status: failed ? "FAILED" : "OK",
          total: results.length,
          failed,
          results,
        },
        null,
        2,
      ),
    );
    return failed ? 1 : 0;
  }
  if (command === "--live") {
    const endpoint = rest[0];
    if (!endpoint) {
      console.error(
        "Add a manifest endpoint: --live https://addon.example.org/manifest.json",
      );
      return 2;
    }
    const report = await probeAddon({ endpoint, transport: httpTransport() });
    if (report.networkError && report.failingStep === "manifest") {
      console.log(
        JSON.stringify(
          {
            probe: "mochi-addon-probe/1",
            mode: "live",
            status: "SKIPPED",
            reason: report.violations[0]?.message || "Network unavailable.",
            endpoint: report.endpoint,
          },
          null,
          2,
        ),
      );
      return 0;
    }
    console.log(JSON.stringify({ mode: "live", ...report }, null, 2));
    return report.ok ? 0 : 1;
  }
  console.error("Unknown option: " + command + " (use --fixture or --live)");
  return 2;
}

const invokedDirectly =
  !!process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly)
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
