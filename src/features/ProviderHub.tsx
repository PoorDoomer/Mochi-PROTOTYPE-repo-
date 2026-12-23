import { useEffect, useState } from "react";
import { Wrench } from "lucide-react";
import { useApp } from "../core/Store";
import { api } from "../providers";
import { apiOrigin } from "../core/platform";
import { classifySourceHealth } from "../core/streamSearch";
import { downloadBlob } from "../core/workspace";
import { mangaSources } from "../providers/manga";
import type { Media } from "../core/types";
import { translator } from "../core/i18n";
interface Catalog {
  items: Media[];
  links: { title: string; url: string }[];
  unsupported: number;
  search?: string;
}
export function parseOpds(content: string, endpoint: string): Catalog {
  const url = (href: string, base = endpoint) => {
    const u = new URL(href, base);
    if (u.protocol !== "https:" || u.username || u.password)
      throw Error("Catalog contains an unsafe URL.");
    return u.href;
  };
  const acquisition = (rel: unknown) =>
    [
      "http://opds-spec.org/acquisition",
      "http://opds-spec.org/acquisition/open-access",
    ].some((r) => [rel].flat().includes(r));
  const supported = (type: string) =>
    /^(application\/(epub\+zip|pdf|x-cbz|zip)|text\/plain)/i.test(type);
  const kind = (type: string) =>
    type.includes("epub")
      ? "epub"
      : type.includes("pdf")
        ? "pdf"
        : type.includes("zip") || type.includes("cbz")
          ? "cbz"
          : "txt";
  let unsupported = 0;
  if (content.trimStart().startsWith("{")) {
    const d = JSON.parse(content),
      items = (d.publications || []).slice(0, 1000).flatMap((p: any) => {
        const link = (p.links || []).find(
          (l: any) => acquisition(l.rel) && supported(l.type || ""),
        );
        if (!link) {
          unsupported++;
          return [];
        }
        const href = url(link.href);
        return [
          {
            id: "opds:" + href,
            title: p.metadata?.title || "Untitled",
            creator: [p.metadata?.author || []]
              .flat()
              .map((a: any) => (typeof a === "string" ? a : a.name || ""))
              .filter(Boolean)
              .join(", "),
            kind: "book" as const,
            cover: p.images?.[0] ? url(p.images[0].href) : "",
            description: p.metadata?.description || "",
            year: 0,
            tags: ["OPDS"],
            source: "OPDS",
            total: 100,
            unit: "%",
            textUrl:
              apiOrigin() + "/api/opds/file?url=" + encodeURIComponent(href),
            fileType: kind(link.type),
            url: href,
          },
        ];
      });
    return {
      items,
      unsupported,
      links: [
        ...(d.navigation || []),
        ...(d.links || []).filter(
          (l: any) => l.rel === "next" || l.rel === "start",
        ),
      ]
        .slice(0, 100)
        .map((l: any) => ({
          title: l.title || l.rel || "Browse",
          url: url(l.href),
        })),
      search: d.links?.find((l: any) => l.rel === "search")?.href,
    };
  }
  const doc = new DOMParser().parseFromString(content, "application/xml");
  if (
    doc.querySelector("parsererror") ||
    doc.documentElement.localName !== "feed"
  )
    throw Error("This is not a valid OPDS catalog.");
  const base = (node: Element) => {
    const chain: Element[] = [];
    let n: Element | null = node;
    while (n) {
      chain.unshift(n);
      n = n.parentElement;
    }
    let b = endpoint;
    chain.forEach((e) => {
      const v = e.getAttribute("xml:base");
      if (v) b = url(v, b);
    });
    return b;
  };
  const items: Media[] = [],
    links: { title: string; url: string }[] = [];
  for (const e of Array.from(doc.getElementsByTagNameNS("*", "entry")).slice(
    0,
    1000,
  )) {
    const title =
        e.getElementsByTagNameNS("*", "title")[0]?.textContent || "Untitled",
      all = Array.from(e.getElementsByTagNameNS("*", "link")),
      acq = all.find(
        (l) =>
          acquisition(l.getAttribute("rel")) &&
          supported(l.getAttribute("type") || ""),
      );
    if (!acq) {
      const nav = all.find((l) =>
        /atom|opds/.test(l.getAttribute("type") || ""),
      );
      if (nav)
        links.push({
          title,
          url: url(nav.getAttribute("href") || "", base(nav)),
        });
      else unsupported++;
      continue;
    }
    const href = url(acq.getAttribute("href") || "", base(acq)),
      type = acq.getAttribute("type") || "";
    const cover = all.find((l) => l.getAttribute("rel")?.includes("image"));
    items.push({
      id: "opds:" + href,
      title,
      kind: "book",
      creator:
        e.getElementsByTagNameNS("*", "name")[0]?.textContent || "OPDS library",
      cover: cover ? url(cover.getAttribute("href") || "", base(cover)) : "",
      year: 0,
      description:
        e.getElementsByTagNameNS("*", "summary")[0]?.textContent || "",
      tags: ["OPDS"],
      source: "OPDS",
      total: 100,
      unit: "%",
      textUrl: apiOrigin() + "/api/opds/file?url=" + encodeURIComponent(href),
      fileType: kind(type),
      url: href,
    });
  }
  for (const l of Array.from(doc.documentElement.children).filter(
    (n) =>
      n.localName === "link" &&
      ["next", "start", "up"].includes(n.getAttribute("rel") || ""),
  ))
    links.push({
      title: l.getAttribute("title") || l.getAttribute("rel") || "Browse",
      url: url(l.getAttribute("href") || "", base(l)),
    });
  return { items, links, unsupported };
}
export function ProviderHub() {
  const app = useApp(),
    t = translator(app.prefs.language),
    [endpoint, setEndpoint] = useState(
      new URLSearchParams(app.search).get("opds") || "",
    ),
    [catalog, setCatalog] = useState<Catalog | null>(null),
    [addon, setAddon] = useState(""),
    [doi, setDoi] = useState(""),
    [zotero, setZotero] = useState("475425"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [health, setHealth] = useState<Record<string, any>>({});
  async function run(f: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await f();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function browse(url = endpoint) {
    const d = await api<{ content: string; url: string }>("/opds/v2", {
      method: "POST",
      body: JSON.stringify({ endpoint: url }),
    });
    setCatalog(parseOpds(d.content, d.url));
    setEndpoint(url);
  }
  useEffect(() => {
    if (new URLSearchParams(app.search).has("opds")) void run(() => browse());
  }, []);
  async function install(url = addon) {
    const m = await api<any>("/manga/addon", {
      method: "POST",
      body: JSON.stringify({ endpoint: url }),
    });
    app.setWorkspace((w) => ({
      ...w,
      mangaAddons: [
        ...w.mangaAddons.filter((a) => a.id !== m.id),
        {
          ...m,
          enabled: w.mangaAddons.find((a) => a.id === m.id)?.enabled ?? true,
        },
      ],
    }));
    app.toast(m.name + " installed ♡");
    setAddon("");
  }
  async function citation(file: File) {
    if (file.size > 4 * 1024 * 1024) throw Error("Citation file exceeds 4 MB.");
    const { Cite } = await import("@citation-js/core");
    await Promise.all([
      import("@citation-js/plugin-bibtex"),
      import("@citation-js/plugin-ris"),
    ]);
    const c = new Cite(await file.text());
    for (const r of c.data as any[]) {
      app.add({
        id: r.DOI
          ? "doi:" + r.DOI.toLowerCase()
          : "citation:" + crypto.randomUUID(),
        canonicalId: r.DOI ? "doi:" + r.DOI.toLowerCase() : undefined,
        identifiers: { doi: r.DOI },
        title: r.title || "Untitled reference",
        creator: (r.author || [])
          .map((a: any) => [a.given, a.family].filter(Boolean).join(" "))
          .join(", "),
        kind: "paper",
        cover: "",
        year: r.issued?.["date-parts"]?.[0]?.[0] || 0,
        description: r.abstract || "",
        tags: ["Reference"],
        source: "Citation import",
        total: 100,
        unit: "%",
        url: r.URL,
      });
    }
    app.toast(c.data.length + " references imported ♡");
  }
  async function exportCitations(format: string) {
    const { Cite } = await import("@citation-js/core");
    await Promise.all([
      import("@citation-js/plugin-bibtex"),
      import("@citation-js/plugin-ris"),
    ]);
    const c = new Cite(
      app.entries
        .filter((e) => e.media.kind === "paper")
        .map(({ media: m }) => ({
          id: m.id,
          type: "article-journal",
          title: m.title,
          DOI: m.identifiers?.doi,
          URL: m.url,
          author: [{ literal: m.creator }],
          issued: { "date-parts": [[m.year]] },
        })),
    );
    downloadBlob(
      new Blob([String(c.format(format as "bibtex"))], { type: "text/plain" }),
      "mochi-references." + (format === "bibtex" ? "bib" : "ris"),
    );
  }
  const healthRows = [
    ...mangaSources.map((s) => ({
      id: s.id,
      name: s.name,
      endpoint:
        s.website ||
        (s.id === "mangadex"
          ? "https://api.mangadex.org/ping"
          : s.id === "mangafreak"
            ? "https://ww3.mangafreak.me/Manga/Yotsubato"
            : s.id === "mangapill"
              ? "https://mangapill.com"
              : "https://weebcentral.com"),
    })),
    ...app.addons
      .filter((a) => a.enabled)
      .map((a) => ({ id: a.id, name: a.name, endpoint: a.endpoint })),
    ...app.workspace.mangaAddons
      .filter((a) => a.enabled)
      .map((a) => ({ id: a.id, name: a.name, endpoint: a.endpoint })),
  ];
  return (
    <>
      <div className="source-note library-tools-intro">
        <Wrench size={22} aria-hidden="true" />
        <div>
          <strong>{t("Library tools & source health")}</strong>
          <p>
            {t(
              "Tools for your collection: manga addons, OPDS catalogs, papers and source health. Looking for built-in manga, book and research sources?",
            )}{" "}
            <button
              className="text-link"
              onClick={() => app.navigate("/sources")}
            >
              {t("Open Sources & addons")}
            </button>
          </p>
        </div>
      </div>
      <section className="settings-section">
        <h2>Installable manga addons</h2>
        <p>
          Install versioned HTTPS addons without executing provider code. Each
          addon declares reader capabilities and exact image hosts.
        </p>
        <form
          className="filter-bar"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => install());
          }}
        >
          <input
            aria-label="Manga addon manifest"
            type="url"
            required
            placeholder="https://source.example/manifest.json"
            value={addon}
            onChange={(e) => setAddon(e.target.value)}
          />
          <button className="button primary" disabled={busy}>
            Install manga addon
          </button>
          <a className="button" href="/manga-addon-sdk.zip" download>
            Download developer SDK
          </a>
        </form>
        {app.workspace.mangaAddons.map((a) => (
          <div className="setting-row" key={a.id}>
            <div>
              <strong>
                {a.name} · v{a.version}
              </strong>
              <p>Schema v1 · {a.resources.join(" / ")}</p>
            </div>
            <button
              className="button"
              onClick={() =>
                app.setWorkspace((w) => ({
                  ...w,
                  mangaAddons: w.mangaAddons.map((x) =>
                    x.id === a.id ? { ...x, enabled: !x.enabled } : x,
                  ),
                }))
              }
            >
              {a.enabled ? "Disable" : "Enable"}
            </button>
            <button
              className="button"
              disabled={busy}
              onClick={() => void run(() => install(a.endpoint))}
            >
              Check for update
            </button>
            <button
              className="button"
              onClick={() => app.navigate("/manga/source/" + a.id)}
            >
              Browse
            </button>
            <button
              className="button danger"
              onClick={() =>
                app.setWorkspace((w) => ({
                  ...w,
                  mangaAddons: w.mangaAddons.filter((x) => x.id !== a.id),
                }))
              }
            >
              Uninstall
            </button>
          </div>
        ))}
      </section>
      <section className="settings-section">
        <h2>Your OPDS & Calibre library</h2>
        <p>
          Browse OPDS 1 and 2 catalogs, navigation pages and acquisitions.
          Connect private library credentials in Accounts. EPUB, PDF, TXT and
          CBZ editions open inside Mochi.
        </p>
        <form
          className="filter-bar"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => browse());
          }}
        >
          <input
            aria-label="Browse OPDS URL"
            type="url"
            required
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            placeholder="https://library.example/opds"
          />
          <button className="button primary" disabled={busy}>
            Browse OPDS
          </button>
        </form>
        <div className="row">
          <button
            className="button"
            disabled={busy}
            onClick={() =>
              void run(() =>
                browse("https://www.gutenberg.org/ebooks/search.opds/?query="),
              )
            }
          >
            Browse Gutenberg OPDS
          </button>
          <a className="button" href="/opds-example.json" download>
            Download book-addon example
          </a>
          <button
            className="text-link"
            onClick={() => app.navigate("/developers")}
          >
            How to build a book source
          </button>
        </div>
        {catalog && (
          <>
            <div className="filter-bar">
              {catalog.links.map((l) => (
                <button
                  key={l.url}
                  className="button"
                  disabled={busy}
                  onClick={() => void run(() => browse(l.url))}
                >
                  {l.title}
                </button>
              ))}
              <button
                className="button"
                disabled={!catalog.items.length}
                onClick={() => catalog.items.forEach(app.add)}
              >
                Add all listed books
              </button>
            </div>
            {catalog.unsupported > 0 && (
              <p>
                {catalog.unsupported} entries need an unsupported format or
                acquisition permission.
              </p>
            )}
            <div className="opds-results">
              {catalog.items.map((m) => (
                <article key={m.id}>
                  <strong>{m.title}</strong>
                  <p>
                    {m.creator} · {m.fileType?.toUpperCase()}
                  </p>
                  <button className="button" onClick={() => app.setSelected(m)}>
                    Open edition
                  </button>
                  <button
                    className="button primary"
                    onClick={() => app.resume(m)}
                  >
                    Read book
                  </button>
                </article>
              ))}
            </div>
          </>
        )}
      </section>
      <section className="settings-section">
        <h2>Your research desk</h2>
        <form
          className="filter-bar"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const d = await api<{ item: Media }>(
                "/papers/doi?doi=" + encodeURIComponent(doi),
              );
              app.setSelected(d.item);
            });
          }}
        >
          <input
            aria-label="Find paper by DOI"
            value={doi}
            onChange={(e) => setDoi(e.target.value)}
            required
            placeholder="10.1371/journal.pone.0280868"
          />
          <button className="button" disabled={busy}>
            Find DOI & open-access PDF
          </button>
        </form>
        <div className="filter-bar">
          <label>
            Import BibTeX / RIS
            <input
              aria-label="Import citation file"
              type="file"
              accept=".bib,.ris"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void run(() => citation(f));
                e.target.value = "";
              }}
            />
          </label>
          <button
            className="button"
            onClick={() => void run(() => exportCitations("bibtex"))}
          >
            Export BibTeX
          </button>
          <button
            className="button"
            onClick={() => void run(() => exportCitations("ris"))}
          >
            Export RIS
          </button>
        </div>
        <form
          className="filter-bar"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const d = await api<any>(
                "/papers/zotero?library=" + encodeURIComponent(zotero),
              );
              for (const { data: m } of d.items)
                app.add({
                  id: "zotero:" + m.key,
                  canonicalId: m.DOI ? "doi:" + m.DOI.toLowerCase() : undefined,
                  identifiers: { doi: m.DOI },
                  title: m.title || "Untitled",
                  creator: (m.creators || [])
                    .map((a: any) =>
                      [a.firstName, a.lastName].filter(Boolean).join(" "),
                    )
                    .join(", "),
                  kind: "paper",
                  cover: "",
                  year: 0,
                  description: m.abstractNote || "",
                  tags: ["Zotero"],
                  source: "Zotero",
                  total: 100,
                  unit: "%",
                  url: m.url,
                });
              app.toast(d.items.length + " references imported");
            });
          }}
        >
          <input
            aria-label="Public Zotero library"
            inputMode="numeric"
            value={zotero}
            onChange={(e) => setZotero(e.target.value)}
          />
          <button className="button" disabled={busy}>
            Import public Zotero library
          </button>
        </form>
      </section>
            <section className="settings-section" aria-label="Source health">
        <div className="row">
          <h2>Source health</h2>
          <button
            className="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                for (const s of healthRows) {
                  const h = await api<any>("/source-health", {
                    method: "POST",
                    body: JSON.stringify({ endpoint: s.endpoint }),
                  });
                  const verdict = classifySourceHealth(h);
                  setHealth((v) => ({
                    ...v,
                    [s.id]: {
                      ...h,
                      state: verdict.state,
                      reason: verdict.reason,
                      retryable: verdict.retryable,
                      message: verdict.message || h.message,
                    },
                  }));
                }
              })
            }
          >
            Check all sources
          </button>
        </div>
        <p>
          Live checks show reachability at the time of the request and label the
          source as healthy, degraded or dead with its reason. Nothing is
          pre-labelled from a recorded fixture: unchecked sources stay
          unchecked until you test them. If a source is dead or degraded, use
          Search all sources to find another edition or healthy source.
        </p>
        {healthRows.map((s) => (
          <div className="setting-row" key={s.id}>
            <div>
              <strong>{s.name}</strong>
              <p>
                {health[s.id]
                  ? health[s.id].state +
                    " · " +
                    health[s.id].reason +
                    " · " +
                    new Date(health[s.id].checkedAt).toLocaleString() +
                    " · " +
                    health[s.id].latencyMs +
                    "ms"
                  : "Not checked on this device"}
              </p>
              {health[s.id]?.message && <p>{health[s.id].message}</p>}
              {health[s.id] && health[s.id].state !== "healthy" && (
                <button
                  className="text-link"
                  onClick={() =>
                    app.navigate(
                      "/search?kind=manga&q=" + encodeURIComponent(s.name),
                    )
                  }
                >
                  Search another edition
                </button>
              )}
            </div>
            <button
              className="button"
              disabled={busy}
              title={
                health[s.id] && health[s.id].state !== "healthy"
                  ? "Retry source check"
                  : undefined
              }
              onClick={() =>
                void run(async () => {
                  const h = await api<any>("/source-health", {
                    method: "POST",
                    body: JSON.stringify({ endpoint: s.endpoint }),
                  });
                  const verdict = classifySourceHealth(h);
                  setHealth((v) => ({
                    ...v,
                    [s.id]: {
                      ...h,
                      state: verdict.state,
                      reason: verdict.reason,
                      retryable: verdict.retryable,
                      message: verdict.message || h.message,
                    },
                  }));
                })
              }
            >
              Check source
            </button>
          </div>
        ))}
        {healthRows.some((s) => health[s.id]) && (
          <div className="row">
            <p role="status">
              {["healthy", "degraded", "dead"]
                .map(
                  (state) =>
                    state +
                    " " +
                    Object.values(health).filter(
                      (h: any) => h?.state === state,
                    ).length,
                )
                .join(" · ")}
            </p>
            <button
              className="button"
              onClick={() =>
                downloadBlob(
                  new Blob(
                    [
                      JSON.stringify(
                        {
                          report: "mochi-source-health/1",
                          mode: "device",
                          sources: health,
                        },
                        null,
                        2,
                      ),
                    ],
                    { type: "application/json" },
                  ),
                  "mochi-source-health.json",
                )
              }
            >
              Export source health
            </button>
          </div>
        )}
      </section>
      {busy && <p role="status">Mochi is checking your source… ✿</p>}
      {error && (
        <p className="reader-notice" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
