import React, { useEffect, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { catalog } from "./core/catalog";
import { routeInfo } from "./core/routes";
import { SyncService } from "./core/SyncService";
import { Store, useApp } from "./core/Store";
import { canWatchVideo, isVideoKind } from "./core/nativeStreaming";
import { Shell } from "./components/Shell";
import { Home } from "./features/Home";
import { preloadBookReader, preloadMangaReader } from "./core/preload";
import { translator } from "./core/i18n";
const Library = lazy(() =>
  import("./features/Library").then((m) => ({ default: m.Library })),
);
const Discover = lazy(() =>
  import("./features/Discover").then((m) => ({ default: m.Discover })),
);
const Sources = lazy(() =>
  import("./features/Sources").then((m) => ({ default: m.Sources })),
);
const Community = lazy(() =>
  import("./features/Community").then((m) => ({ default: m.Community })),
);
const Appearance = lazy(() =>
  import("./features/Appearance").then((m) => ({ default: m.Appearance })),
);
const Accounts = lazy(() =>
  import("./features/Accounts").then((m) => ({ default: m.Accounts })),
);
const About = lazy(() =>
  import("./features/About").then((m) => ({ default: m.About })),
);
const Admin = lazy(() =>
  import("./features/Admin").then((m) => ({ default: m.Admin })),
);
import { Details } from "./features/Details";
import { Loading } from "./components/Loading";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { KawaiiIntro } from "./components/KawaiiIntro";
import { hideNativeSplash } from "./core/nativeSplash";
const Guide = lazy(() =>
  import("./features/Guide").then((m) => ({ default: m.Guide })),
);
const Developers = lazy(() =>
  import("./features/Guide").then((m) => ({ default: m.Developers })),
);
const LocalAuth = lazy(() =>
  import("./features/LocalAuth").then((m) => ({ default: m.LocalAuth })),
);
const AuthRoute = lazy(() =>
  import("./features/AuthRoute").then((m) => ({ default: m.AuthRoute })),
);
const MangaBrowser = lazy(() =>
  import("./features/Manga").then((m) => ({ default: m.MangaBrowser })),
);
const MangaEditionFinder = lazy(() =>
  import("./features/MangaEditionFinder").then((m) => ({
    default: m.MangaEditionFinder,
  })),
);
const MangaTitle = lazy(() =>
  import("./features/Manga").then((m) => ({ default: m.MangaTitle })),
);
const MangaReader = lazy(() =>
  preloadMangaReader().then((m) => ({ default: m.MangaReader })),
);
const ReaderPage = lazy(() =>
  preloadBookReader().then((m) => ({ default: m.ReaderPage })),
);
const Statistics = lazy(() =>
  import("./features/Statistics").then((m) => ({ default: m.Statistics })),
);
const HistoryPage = lazy(() =>
  import("./features/History").then((m) => ({ default: m.HistoryPage })),
);
const Downloads = lazy(() =>
  import("./features/Downloads").then((m) => ({ default: m.Downloads })),
);
import "./styles.css";
import "./journeys.css";
import "./studio.css";
import "./motion.css";
import "./reader.css";
import "./library.css";
import "./community.css";
import "./discovery.css";
import "./i18n.css";
import "./intro.css";
const ProviderHub = lazy(() =>
  import("./features/ProviderHub").then((m) => ({ default: m.ProviderHub })),
);
const FederatedSearch = lazy(() =>
  import("./features/FederatedSearch").then((m) => ({
    default: m.FederatedSearch,
  })),
);
function ReaderBoot() {
  let surface = "ink";
  if (!/^\/read\/manga\//.test(location.pathname)) surface = "paper";
  else {
    try {
      const saved = JSON.parse(
        localStorage.getItem("mochi.manga.reader") || "{}",
      ) as { background?: string };
      if (saved.background === "paper") surface = "paper";
    } catch {}
  }
  return (
    <div
      className={"reader-boot reader-boot-" + surface}
      role="status"
      aria-label="Opening reader"
    >
      <span className="reader-boot-line" aria-hidden="true" />
    </div>
  );
}
function App() {
  const app = useApp();
  const t = translator(app.prefs.language);
  useEffect(() => {
    document.title = t(routeInfo(app.path).label) + " — Mochi";
  }, [app.path, app.prefs.language]);
  useEffect(() => {
    hideNativeSplash();
    // Warm both reader chunks when the browser is idle so the first tap on a
    // resume button or chapter row does not wait for a network round-trip.
    const idle = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | undefined;
    let timer: number | undefined;
    const warm = () => {
      void preloadBookReader().catch(() => {});
      void preloadMangaReader().catch(() => {});
    };
    if (typeof idle.requestIdleCallback === "function")
      idleId = idle.requestIdleCallback(warm, { timeout: 2500 });
    else timer = window.setTimeout(warm, 1200);
    return () => {
      if (idleId !== undefined) idle.cancelIdleCallback?.(idleId);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    const isMangaReader = /^\/read\/manga\//.test(location.pathname);
    const isFileReader = /^\/read\//.test(location.pathname) && !isMangaReader;
    if (isMangaReader) {
      let surface = "ink";
      try {
        const saved = JSON.parse(
          localStorage.getItem("mochi.manga.reader") || "{}",
        ) as { background?: string };
        if (saved.background === "paper") surface = "paper";
      } catch {}
      root.dataset.readerSurface = surface;
    } else if (isFileReader) root.dataset.readerSurface = "paper";
    else delete root.dataset.readerSurface;
    if (isMangaReader && app.prefs.language === "ar") root.dir = "rtl";
  }, [app.path]);
  let page;
  let validPath = app.path;
  try {
    decodeURIComponent(app.path);
  } catch {
    validPath = "/invalid-link";
  }
  const detailRoute = validPath.match(/^\/title\/([^/]+)$/);
  const readerRoute = validPath.match(
    /^\/read\/manga\/([^/]+)\/([^/]+)\/([^/]+)$/,
  );
  const titleRoute = validPath.match(/^\/manga\/title\/([^/]+)\/([^/]+)$/);
  const searchRoute = validPath.match(/^\/search\/(.*)$/);
  const mangaSearch = validPath.match(/^\/manga\/search\/(.*)$/);
  const sourceRoute = validPath.match(/^\/manga\/source\/([^/]+)$/);
  const fileReader = validPath.match(/^\/read\/([^/]+)$/);
  const immersive = !!readerRoute || !!fileReader;
  switch (validPath) {
    case "/":
      page = <Home />;
      break;
    case "/library":
      page = <Library />;
      break;
    case "/downloads":
      page = <Downloads />;
      break;
    case "/statistics":
      page = <Statistics />;
      break;
      case "/history":
      page = <HistoryPage />;
      break;
    case "/explore":
      page =
        new URLSearchParams(app.search).get("scope") === "all" ? (
          <FederatedSearch />
        ) : (
          <Discover />
        );
      break;
    case "/workbench":
      page = <ProviderHub />;
      break;
    case "/search":
      page = <FederatedSearch />;
      break;
    case "/sources":
      page = <Sources />;
      break;
    case "/community":
      page = <Community key={app.communityUser?.id || "guest"} />;
      break;
    case "/appearance":
      page = <Appearance />;
      break;
    case "/accounts":
      page = <Accounts />;
      break;
    case "/about":
      page = <About />;
      break;
    case "/admin":
      page = <Admin />;
      break;
    case "/guide":
      page = <Guide />;
      break;
    case "/developers":
    case "/dev":
      page = <Developers />;
      break;
    case "/local-auth":
      page = <LocalAuth />;
      break;
    case "/auth/signin":
      page = <AuthRoute action="signin" />;
      break;
    case "/auth/signout":
      page = <AuthRoute action="signout" />;
      break;
    case "/manga":
      page = <MangaBrowser />;
      break;
    default:
      if (searchRoute) {
        page = <FederatedSearch initial={decodeURIComponent(searchRoute[1])} />;
        break;
      }
      if (detailRoute) {
        const id = decodeURIComponent(detailRoute[1]);
        const media =
          app.selected?.id === id
            ? app.selected
            : (app.entries.find((e) => e.media.id === id)?.media ??
              catalog.find((m) => m.id === id));
        page = media ? (
          isVideoKind(media.kind) && !media.localFile && !canWatchVideo() ? (
            <div className="reader-notice">
              <h2>{t("This page lives in the Mochi apps")}</h2>
              <p>
                {t(
                  "Movies and anime are available in Mochi Desktop and the Mochi mobile apps. The web app is for manga, books and your reading files.",
                )}
              </p>
              <div className="row">
                <button
                  className="button primary"
                  onClick={() => app.navigate("/")}
                >
                  {t("Back to home")}
                </button>
                <button
                  className="button"
                  onClick={() => app.navigate("/library")}
                >
                  {t("My library")}
                </button>
              </div>
            </div>
          ) : (
            <Details
              key={id}
              media={media}
              onClose={() => app.setSelected(null)}
            />
          )
        ) : (
          <div className="reader-notice">
            <h2>{t("This edition isn’t saved on this device")}</h2>
            <p>{t("Search the catalog to open it again.")}</p>
            <button
              className="button primary"
              onClick={() => app.navigate("/search")}
            >
              {t("Search all sources")}
            </button>
          </div>
        );
      } else if (readerRoute) {
        const readerSource = readerRoute[1];
        const readerId = decodeURIComponent(readerRoute[2]);
        page = (
          <MangaReader
            key={readerSource + "/" + readerId}
            source={readerSource}
            id={readerId}
            chapter={decodeURIComponent(readerRoute[3])}
          />
        );
      }
      else if (titleRoute)
        page = (
          <MangaTitle
            key={app.path}
            source={titleRoute[1]}
            id={decodeURIComponent(titleRoute[2])}
          />
        );
      else if (sourceRoute)
        page = <MangaBrowser key={app.path} initialSource={sourceRoute[1]} />;
      else if (mangaSearch)
        page = (
          <MangaEditionFinder
            key={app.path}
            title={decodeURIComponent(mangaSearch[1])}
          />
        );
      else if (fileReader)
        page = (
          <ReaderPage key={decodeURIComponent(fileReader[1])} id={decodeURIComponent(fileReader[1])} />
        );
      else
        page = (
          <div className="reader-notice">
            <h2>{t("This little path is uncharted")}</h2>
            <p>{t("Try the navigation to find your way home.")}</p>
            <button
              className="button primary"
              onClick={() => app.navigate("/")}
            >
              {t("Back to home")}
            </button>
          </div>
        );
  }
  return (
    <>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document
            .getElementById("main-content")
            ?.focus({ preventScroll: true });
        }}
      >
        {t("Skip to content")}
      </a>
      {immersive ? (
        <ErrorBoundary
          resetKey={app.navigationKey}
          language={app.prefs.language}
        >
          <Suspense fallback={<ReaderBoot />}>{page}</Suspense>
        </ErrorBoundary>
      ) : (
        <Shell>
          <ErrorBoundary
            resetKey={app.navigationKey}
            language={app.prefs.language}
          >
            <Suspense fallback={<Loading />}>{page}</Suspense>
          </ErrorBoundary>
        </Shell>
      )}
      {immersive && app.notice && (
        <div className="toast reader-toast" role="status">
          {app.notice}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <Store>
      <SyncService />
      <App />
      <KawaiiIntro />
    </Store>
  </ErrorBoundary>,
);
