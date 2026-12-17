// Deterministic offline fixtures for the Mochi manga addon probe.
// Every fixture is an in-memory transport: no socket, DNS lookup or fetch is
// used, so the diagnostic story runs identically on an offline machine.
import { probeAddon } from "./probe.mjs";

export const ADDON_ORIGIN = "https://addon-fixture.mochi.test";
export const ADDON_ENDPOINT = ADDON_ORIGIN + "/manifest.json";

// PNG signature followed by the first IHDR bytes. The probe verifies the
// declared MIME type and the image signature, not pixel-level decoding.
const PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
]);

export const baseManifest = (overrides = {}) => ({
  schemaVersion: 1,
  id: "org.mochi.probe",
  name: "Probe fixture",
  version: "1.0.0",
  language: "en",
  description: "Deterministic Mochi addon probe fixture",
  resources: ["search", "details", "chapters", "pages"],
  imageHosts: [{ host: "addon-fixture.mochi.test", pathPrefix: "/images/" }],
  ...overrides,
});

const media = {
  id: "garden",
  title: "A Little Garden",
  creator: "Probe",
  description: "Original probe fixture",
  tags: ["Probe"],
};

const chapterList = [
  { id: "one", number: "1", title: "First", language: "en", group: "Probe" },
  { id: "two", number: "2", title: "Second", language: "en", group: "Probe" },
];

const json = (data) =>
  new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
const png = () =>
  new Response(PNG, { status: 200, headers: { "Content-Type": "image/png" } });
const status = (code, body = "") => new Response(body, { status: code });

const pageUrl = (chapter, page, signature) =>
  `${ADDON_ORIGIN}/images/${chapter}/${page}.png?sig=${signature}`;

/**
 * Create an in-memory addon transport. `expiry` simulates signed page URLs:
 * "none" never expires, "once" expires the first link and recovers after the
 * pages resource is requested again, "always" never recovers.
 */
function createTransport({ manifest = baseManifest(), routes = {}, expiry = "none" } = {}) {
  const state = { generation: 1, expiredOnce: false };
  const transport = async (url) => {
    const u = new URL(url);
    const route =
      routes[u.pathname] ||
      (u.pathname.startsWith("/images/") ? routes.image : undefined);
    if (route) return route(u, state);
    if (u.pathname === "/manifest.json") return json(manifest);
    if (u.pathname === "/search") return json({ items: [media], next: null });
    if (u.pathname === "/details") return json({ media });
    if (u.pathname === "/chapters")
      return json({ chapters: chapterList, next: null });
    if (u.pathname === "/pages") {
      const id = u.searchParams.get("id") || "one";
      return json({
        pages: [1, 2].map((page, index) => ({
          index,
          url: pageUrl(id, page, state.generation),
        })),
      });
    }
    if (u.pathname.startsWith("/images/")) {
      if (expiry === "always") return status(403, "Expired link");
      if (expiry === "once") {
        if (!state.expiredOnce) {
          state.expiredOnce = true;
          state.generation = 2;
          return status(403, "Expired link");
        }
        if (Number(u.searchParams.get("sig") || 0) !== state.generation)
          return status(403, "Expired link");
      }
      return png();
    }
    return status(404, "Not found");
  };
  return transport;
}

const html = () =>
  new Response("<html>challenge</html>", {
    status: 200,
    headers: { "Content-Type": "text/html" },
  });

export const FIXTURES = [
  {
    name: "working",
    description:
      "A complete addon runs search, details, chapters, decoded pages, download and offline resume.",
    create: () => createTransport(),
    expect: { ok: true, failingStep: null, recovery: 0, warnings: 0 },
  },
  {
    name: "expired-image",
    description:
      "Signed page URLs expire once; refreshing the pages resource recovers every page.",
    create: () => createTransport({ expiry: "once" }),
    expect: { ok: true, failingStep: null, recovery: 2 },
  },
  {
    name: "expired-image-unrecoverable",
    description: "Expired page URLs never recover after one refresh attempt.",
    create: () => createTransport({ expiry: "always" }),
    expect: {
      ok: false,
      failingStep: "decode",
      violation: "http",
      recovery: 1,
    },
  },
  {
    name: "manifest-schema",
    description: "A manifest with an unsupported schema version fails at manifest.",
    create: () => createTransport({ manifest: baseManifest({ schemaVersion: 2 }) }),
    expect: { ok: false, failingStep: "manifest", violation: "shape" },
  },
  {
    name: "manifest-private-host",
    description: "Declaring a private image host fails the production URL policy.",
    create: () =>
      createTransport({
        manifest: baseManifest({
          imageHosts: [{ host: "localhost", pathPrefix: "/images/" }],
        }),
      }),
    expect: { ok: false, failingStep: "manifest", violation: "policy" },
  },
  {
    name: "manifest-endpoint-query",
    description:
      "A manifest endpoint carrying a private query string is refused before any request.",
    endpoint: ADDON_ENDPOINT + "?token=private-config",
    create: () => createTransport(),
    expect: { ok: false, failingStep: "manifest", violation: "policy" },
  },
  {
    name: "search-shape",
    description: "Search returning a non-array items field fails at search.",
    create: () => createTransport({ routes: { "/search": () => json({ items: "nope" }) } }),
    expect: { ok: false, failingStep: "search", violation: "shape" },
  },
  {
    name: "search-html",
    description: "Search returning an HTML page fails with a MIME violation.",
    create: () => createTransport({ routes: { "/search": html } }),
    expect: { ok: false, failingStep: "search", violation: "mime" },
  },
  {
    name: "details-shape",
    description: "Details without a title or identity fails at details.",
    create: () =>
      createTransport({ routes: { "/details": () => json({ media: { id: "", title: "" } }) } }),
    expect: { ok: false, failingStep: "details", violation: "shape" },
  },
  {
    name: "chapters-shape",
    description: "Chapters with an empty identity fail at chapters.",
    create: () =>
      createTransport({ routes: { "/chapters": () => json({ chapters: [{ id: "" }] }) } }),
    expect: { ok: false, failingStep: "chapters", violation: "shape" },
  },
  {
    name: "chapters-descending",
    description: "Descending chapter numbers are reported as a warning, not a failure.",
    create: () =>
      createTransport({
        routes: {
          "/chapters": () =>
            json({ chapters: [chapterList[1], chapterList[0]], next: null }),
        },
      }),
    expect: { ok: true, failingStep: null, warnings: 1 },
  },
  {
    name: "pages-host",
    description: "A page image outside the declared hosts fails at pages.",
    create: () =>
      createTransport({
        routes: {
          "/pages": () =>
            json({ pages: [{ index: 0, url: "https://evil.example/images/1.png" }] }),
        },
      }),
    expect: { ok: false, failingStep: "pages", violation: "policy" },
  },
  {
    name: "image-mime",
    description: "A page image served as HTML fails at decode with a MIME violation.",
    create: () => createTransport({ routes: { image: html } }),
    expect: { ok: false, failingStep: "decode", violation: "mime" },
  },
  {
    name: "image-signature",
    description:
      "A page image that claims image/png but contains HTML fails at decode.",
    create: () =>
      createTransport({
        routes: {
          image: () =>
            new Response("<html>challenge</html>", {
              status: 200,
              headers: { "Content-Type": "image/png" },
            }),
        },
      }),
    expect: { ok: false, failingStep: "decode", violation: "mime" },
  },
  {
    name: "image-size",
    description: "A page larger than the probe byte budget fails at decode.",
    limits: { imageBytes: 4096 },
    create: () =>
      createTransport({
        routes: {
          image: () =>
            new Response(new Uint8Array(8192), {
              status: 200,
              headers: { "Content-Type": "image/png" },
            }),
        },
      }),
    expect: { ok: false, failingStep: "decode", violation: "size" },
  },
];

/** Run one fixture and compare its report with the recorded expectation. */
export async function runFixture(fixture) {
  const report = await probeAddon({
    endpoint: fixture.endpoint || ADDON_ENDPOINT,
    transport: fixture.create(),
    limits: fixture.limits,
    fixture: fixture.name,
  });
  const expect = fixture.expect || {};
  const violations = report.violations.map((violation) => violation.type);
  const pass =
    report.ok === expect.ok &&
    (expect.failingStep === undefined ||
      report.failingStep === expect.failingStep) &&
    (expect.violation === undefined || violations.includes(expect.violation)) &&
    (expect.recovery === undefined ||
      report.recovery.length === expect.recovery) &&
    (expect.warnings === undefined ||
      report.warnings.length === expect.warnings);
  return { report, pass };
}
