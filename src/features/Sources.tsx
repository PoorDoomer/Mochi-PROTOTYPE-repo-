import { useState, useRef, useEffect } from "react";
import {
  Plus,
  Search,
  Blocks,
  ExternalLink,
  Check,
  Trash2,
  Upload,
  Link,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { mangaSources } from "../providers/manga";
import { ProviderHub } from "./ProviderHub";
import { useViewState } from "../core/navigation";
import { useApp } from "../core/Store";
import { canWatchVideo } from "../core/nativeStreaming";
import {
  providerDefinitions,
  installAddon,
  api,
  addonCatalog,
} from "../providers";
import { Modal, Empty } from "../components/ui";
import type { Media } from "../core/types";
import { TORRENTIO_ID } from "../providers/stremio";
import { configuredTorrentio } from "../providers/torrentio";
import { TorrentioSetup } from "./TorrentioSetup";
import { translator } from "../core/i18n";
function SourceCheck({ endpoint }: { endpoint: string }) {
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const check = async () => {
    controller.current?.abort();
    const c = (controller.current = new AbortController());
    setMessage("Checking…");
    try {
      const t = performance.now();
      const d = await api<{ name: string }>("/addons/manifest", {
        method: "POST",
        signal: c.signal,
        body: JSON.stringify({ endpoint }),
      });
      if (!c.signal.aborted)
        setMessage(
          d.name
            ? "Manifest available · " +
                Math.round(performance.now() - t) +
                " ms"
            : "Incomplete manifest",
        );
    } catch {
      if (!c.signal.aborted)
        setMessage("Manifest unavailable. Check setup or retry.");
    }
  };
  return (
    <div className="addon-check">
      <button
        className="text-link"
        disabled={message === "Checking…"}
        onClick={() => void check()}
      >
        Check connection
      </button>{" "}
      <span role="status">{message}</span>
    </div>
  );
}
export function Sources() {
  const app = useApp(),
    t = translator(app.prefs.language),
    [tab, setTab] = useViewState("tab", "All sources"),
    [search, setSearch] = useViewState("search", ""),
    [dialog, setDialog] = useState(() =>
      new URLSearchParams(location.search).get("configure") === "torrentio"
        ? "torrentio"
        : "",
    ),
    [endpoint, setEndpoint] = useState(""),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [provider, setProvider] = useState<
      (typeof providerDefinitions)[number] | null
    >(null);
  const ref = useRef<HTMLInputElement>(null);
  async function install() {
    setError("");
    setLoading(true);
    try {
      let official = false;
      try {
        official =
          new URL(endpoint.trim().replace(/^stremio:\/\//i, "https://"))
            .hostname === "torrentio.strem.fun";
      } catch {
        /* The manifest installer reports malformed URLs. */
      }
      const addon = official
        ? configuredTorrentio(
            app.addons.find((a) => a.id === TORRENTIO_ID),
            endpoint,
          )
        : await installAddon(endpoint);
      app.setAddons([...app.addons.filter((a) => a.id !== addon.id), addon]);
      app.toast(
        official
          ? "Torrentio settings saved in Mochi. Streams are checked when you play."
          : addon.name + " is ready to explore ♡",
      );
      setDialog("");
      setEndpoint("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function opds() {
    try {
      const url = new URL(endpoint);
      if (url.protocol !== "https:" || url.username || url.password)
        throw Error(
          "Use a public HTTPS catalog URL. Connect private credentials in Accounts.",
        );
      app.navigate("/workbench?opds=" + encodeURIComponent(url.href));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const videoAllowed = canWatchVideo();
  const sources = providerDefinitions.filter(
    (p) =>
      (videoAllowed || (p.category !== "Movies" && p.id !== "jikan")) &&
      (tab === "All sources" ||
        tab === p.category ||
        (tab === "Installed" &&
          (p.status === "Built in" || p.status === "Read in Mochi"))) &&
      (p.name + " " + p.subtitle).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <div className="intro-banner">
        {app.prefs.mascot && (
          <img src="/assets/sprouts-4.webp" width="100" height="100" alt="" />
        )}
        <div>
          <span className="eyebrow">{t("SOURCES & ADDONS")}</span>
          <h2>{t("Connect a new source")}</h2>
          <p>
            {videoAllowed
              ? t(
                  "Add a Stremio manifest or browse manga, OPDS and research catalogs.",
                )
              : t(
                  "Add manga, book and paper sources, plus reader addons. Films and anime live in the Mochi apps.",
                )}
          </p>
        </div>
        <div className="row">
          <button
            className="button"
            onClick={() => app.navigate("/workbench")}
            title={t("Library tools & source health")}
          >
            {t("Open library tools")}
          </button>
          <button
            className="button primary"
            onClick={() => {
              setDialog("addon");
              setError("");
            }}
          >
            <Plus size={16} />
            Install addon
          </button>
        </div>
      </div>
      <div className="library-tabs">
        {[
          ["All sources", "All sources"],
          ["Installed", "Installed"],
          ["Books", "Books"],
          ["Anime & manga", videoAllowed ? "Anime & manga" : "Manga"],
          ...(videoAllowed ? [["Movies", "Movies"]] : []),
          ["Research", "Papers"],
        ].map(([value, label]) => (
          <button
            className={tab === value ? "active" : ""}
            key={value}
            onClick={() => setTab(value)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className="filter-bar">
        <div className="inline-search">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a source…"
            aria-label="Find a source"
          />
        </div>
        <span className="muted">Modular by nature. Personal by choice.</span>
      </div>
      {app.addons.length > 0 && (
        <section className="installed-addons">
          <h2>{t("Your installed addons")}</h2>
          {app.addons
            .filter((a) =>
              [a.name, ...a.types]
                .join(" ")
                .toLowerCase()
                .includes(search.trim().toLowerCase()),
            )
            .map((a) => (
              <div className="addon-row" key={a.id}>
                <span
                  aria-hidden="true"
                  className="source-icon"
                  style={{ background: "#eee4f4", color: "#9980b3" }}
                >
                  <Blocks size={25} />
                </span>
                <div>
                  <strong>
                    {a.name}
                    <span className="pill">v{a.version}</span>
                  </strong>
                  <p>
                    {a.types.join(" · ")} ·{" "}
                    {a.resources
                      .map((r) => (typeof r === "string" ? r : r.name))
                      .join(", ")}
                  </p>
                  <SourceCheck key={a.endpoint} endpoint={a.endpoint} />
                  {a.id === TORRENTIO_ID && (
                    <p className="addon-help">
                      Choose a movie or episode in Mochi Desktop or the Mochi
                      mobile apps to see streams.
                    </p>
                  )}
                </div>
                {a.id === TORRENTIO_ID ? (
                  <button
                    className="button small torrentio-configure"
                    onClick={() => setDialog("torrentio")}
                  >
                    Configure Torrentio
                  </button>
                ) : (
                  <button
                    className="button small"
                    disabled={!a.enabled}
                    onClick={() => {
                      const kind = a.catalogs[0]?.type || "movie";
                      app.navigate(
                        "/explore?" +
                          new URLSearchParams({
                            kind,
                            ...(a.catalogs.length ? { source: a.id } : {}),
                          }),
                      );
                      if (!a.catalogs.length)
                        app.toast(
                          a.name +
                            " is available when you open a compatible title.",
                        );
                    }}
                  >
                    {a.catalogs.length ? "Browse" : "Find a title"}
                  </button>
                )}
                <button
                  className={"switch " + (a.enabled ? "on" : "")}
                  role="switch"
                  aria-label={"Enable " + a.name}
                  aria-checked={a.enabled}
                  onClick={() =>
                    app.setAddons(
                      app.addons.map((v) =>
                        v.id === a.id ? { ...v, enabled: !v.enabled } : v,
                      ),
                    )
                  }
                >
                  <span />
                </button>
                <button
                  className="icon-button"
                  aria-label={"Uninstall " + a.name}
                  onClick={() => {
                    app.setAddons(app.addons.filter((v) => v.id !== a.id));
                    app.toast("Addon uninstalled.");
                  }}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            ))}
        </section>
      )}
      <div className="source-grid">
        {sources.map((p) => (
          <article className="source-card" key={p.id}>
            <div className="source-card-head">
              <span
                aria-hidden="true"
                className="source-icon"
                style={{ background: p.color + "20", color: p.color }}
              >
                {p.initial}
              </span>
              <span
                className={
                  "source-status " + (p.status === "Built in" ? "builtin" : "")
                }
              >
                {p.status === "Built in" && <Check size={12} />} {p.status}
              </span>
            </div>
            <h3>{p.name}</h3>
            <p>{p.subtitle}</p>
            <span className="source-category">{p.category}</span>
            <button
              className="text-link"
              onClick={() => {
                if (mangaSources.some((s) => s.id === p.id)) {
                  app.navigate("/manga/source/" + p.id);
                } else if (
                  [
                    "gutenberg",
                    "standardebooks",
                    "internetarchive",
                    "arxiv",
                    "europepmc",
                    "openalex",
                    "openlibrary",
                    "crossref",
                    "jikan",
                    "cinemeta",
                  ].includes(p.id)
                ) {
                  const kind = [
                    "arxiv",
                    "europepmc",
                    "openalex",
                    "crossref",
                  ].includes(p.id)
                    ? "paper"
                    : p.id === "jikan"
                      ? "anime"
                      : p.id === "cinemeta"
                        ? "movie"
                        : "book";
                  const source =
                    p.id === "internetarchive"
                      ? "archive"
                      : ["openlibrary", "crossref"].includes(p.id)
                        ? "metadata"
                        : ["gutenberg", "arxiv", "jikan", "cinemeta"].includes(
                              p.id,
                            )
                          ? "builtin"
                          : p.id;
                  app.navigate(
                    "/explore?" + new URLSearchParams({ kind, source }),
                  );
                } else if (p.id === "stremio") {
                  setDialog("addon");
                  setError("");
                } else if (
                  ["opds", "calibre", "kavita", "komga"].includes(p.id)
                ) {
                  setDialog("opds");
                  setError("");
                } else if (p.id === "local") {
                  ref.current?.click();
                } else setProvider(p);
              }}
            >
              {mangaSources.some((s) => s.id === p.id)
                ? "Read manga"
                : ["Built in", "Read in Mochi"].includes(p.status)
                  ? "Browse source"
                  : p.id === "stremio"
                    ? "Install an addon"
                    : p.id === "local"
                      ? "Import a file"
                      : ["opds", "calibre", "kavita", "komga"].includes(p.id)
                        ? "Connect a catalog"
                        : "Explore options"}
              <ArrowRight size={14} />
            </button>
          </article>
        ))}
      </div>
      <input
        ref={ref}
        className="hidden"
        type="file"
        multiple
        accept=".epub,.pdf,.txt,.cbz,.mp4,.webm"
        aria-label="Import source media files"
        onChange={(e) => {
          if (e.target.files) app.importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="source-note">
        <div>
          <strong>Build a little world of your own</strong>
          <p>
            Developer recipes, protocol contracts and a working addon starter.
          </p>
          <div className="row">
            <button
              className="button"
              onClick={() => app.navigate("/developers")}
            >
              {t("Open developer garden")}
            </button>
            <button
              className="button"
              onClick={() => app.navigate("/workbench")}
            >
              {t("Open library tools")}
            </button>
          </div>
        </div>
      </div>
      <div className="source-note">
        <Blocks size={22} />
        <div>
          <strong>Open by design</strong>
          <p>
            Stremio catalog, meta, stream, and subtitle HTTP resources are
            supported. Direct HTTPS video works in the browser. Torrent streams,
            DRM, external players, and native codecs need a compatible native
            client.
          </p>
        </div>
      </div>
      {dialog === "torrentio" && (
        <TorrentioSetup
          addon={app.addons.find((a) => a.id === TORRENTIO_ID)}
          onClose={() => setDialog("")}
          onSave={(addon) => {
            app.setAddons([
              ...app.addons.filter((a) => a.id !== addon.id),
              addon,
            ]);
            app.toast(
              "Torrentio settings saved in Mochi. Streams are checked when you play.",
            );
          }}
        />
      )}
      {dialog && dialog !== "torrentio" && (
        <Modal
          title={
            dialog === "addon"
              ? "A new world, one addon away"
              : "Connect your OPDS library"
          }
          onClose={() => setDialog("")}
        >
          <form
            className="modal-body"
            onSubmit={(e) => {
              e.preventDefault();
              dialog === "addon" ? install() : opds();
            }}
          >
            <p>
              {dialog === "addon"
                ? "Paste a Stremio addon manifest URL. Mochi checks the manifest before installing it."
                : "Paste a public HTTPS OPDS 1 catalog with book acquisition entries."}
            </p>
            <label className="field-label">
              {dialog === "addon" ? "Manifest URL" : "OPDS catalog URL"}
              <input
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder={
                  dialog === "addon"
                    ? "https://your-addon.example/manifest.json"
                    : "https://your-library.example/opds"
                }
                required
                aria-label={
                  dialog === "addon" ? "Manifest URL" : "OPDS catalog URL"
                }
              />
            </label>
            {dialog === "addon" && (
              <>
                <button
                  className="text-link"
                  type="button"
                  onClick={() =>
                    setEndpoint("https://v3-cinemeta.strem.io/manifest.json")
                  }
                >
                  Try the official Cinemeta metadata addon
                </button>
                <button
                  className="text-link"
                  type="button"
                  onClick={() =>
                    setEndpoint("https://torrentio.strem.fun/manifest.json")
                  }
                >
                  Use the default Torrentio addon
                </button>
              </>
            )}
            {error && (
              <div className="error-box" role="alert">
                {error}
              </div>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="button"
                onClick={() => setDialog("")}
              >
                Maybe later
              </button>
              <button className="button primary" disabled={loading}>
                {loading ? (
                  <RefreshCw size={15} className="spin" />
                ) : (
                  <Plus size={15} />
                )}{" "}
                {loading
                  ? "Checking source…"
                  : dialog === "addon"
                    ? "Install addon"
                    : "Import catalog"}
              </button>
            </div>
            <p className="small-note muted">
              Only public HTTPS endpoints are supported. Installed manifest URLs
              and addon preferences stay on this device.
            </p>
          </form>
        </Modal>
      )}
      {provider && (
        <Modal title={provider.name} onClose={() => setProvider(null)}>
          <div className="modal-body prose">
            <p>{provider.description}</p>
            <p className="small-note">
              {provider.status === "External search"
                ? "This source opens in its own website. Install a compatible addon or import a file to read in Mochi."
                : ""}
            </p>
            {"searchUrl" in provider && provider.searchUrl ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  window.open(
                    provider.searchUrl!.replace(
                      "{query}",
                      encodeURIComponent(endpoint),
                    ),
                    "_blank",
                    "noopener,noreferrer",
                  );
                }}
              >
                <label className="field-label">
                  Book or paper title
                  <input
                    value={endpoint}
                    onChange={(e) => setEndpoint(e.target.value)}
                    required
                    placeholder="What are you looking for?"
                  />
                </label>
                <button className="button primary">
                  Open external search <ExternalLink size={15} />
                </button>
              </form>
            ) : provider.id === "kindle" ? (
              <div className="row">
                <a
                  className="button"
                  href="https://read.amazon.com"
                  target="_blank"
                  rel="noreferrer"
                >
                  Kindle web reader
                  <ExternalLink size={15} />
                </a>
                <button
                  className="button primary"
                  onClick={() => ref.current?.click()}
                >
                  <Upload size={15} />
                  Import DRM-free files
                </button>
              </div>
            ) : (
              <button
                className="button primary"
                onClick={() => {
                  setProvider(null);
                  app.navigate("/explore");
                }}
              >
                Start exploring
                <ArrowRight size={15} />
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
