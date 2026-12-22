import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type CSSProperties,
} from "react";
import {
  PanelLeft,
  House,
  Compass,
  Library,
  MessageCircle,
  Blocks,
  Download,
  Palette,
  ShieldCheck,
  Search,
  Bell,
  ChevronDown,
  WifiOff,
  ArrowUpRight,
  Menu,
  X,
  HelpCircle,
  Moon,
  Sun,
  Sparkles,
  BookOpen,
  BarChart3,
  Clock,
  Check,
  Globe,
} from "lucide-react";
import { useViewState } from "../core/navigation";
import { useApp } from "../core/Store";
import { useDesktopUpdate } from "../core/desktopUpdate";
import { sharedForum } from "../core/community";

import { useFocusScope } from "../core/focus";
import { routeInfo } from "../core/routes";
import { canWatchVideo } from "../core/nativeStreaming";
import { Modal } from "./ui";
import { interfaceLanguages, translator } from "../core/i18n";
import { normalizeInterfaceLanguage } from "../../shared/languages";
function GlobalSearch({ open }: { open: () => void }) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const [query, setQuery] = useViewState("quick-query", "");
  const timer = useRef<number | null>(null);
  function clearAuto() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }
  useEffect(() => clearAuto, []);
  function searchUrl(value: string) {
    return (
      "/search" + (value.trim() ? "?q=" + encodeURIComponent(value.trim()) : "")
    );
  }
  return (
    <form
      className="global-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        clearAuto();
        app.navigate(searchUrl(query));
      }}
    >
      <button aria-label={t("Submit search")}>
        <Search size={19} />
      </button>
      <input
        type="search"
        aria-label={t("Search all media")}
        maxLength={150}
        placeholder={
          canWatchVideo()
            ? t("Search manga, books, movies…")
            : t("Search manga, books, papers…")
        }
        value={query}
        onChange={(e) => {
          const value = e.target.value;
          setQuery(value);
          clearAuto();
          timer.current = window.setTimeout(() => {
            timer.current = null;
            // Clearing the field outside the search page should not navigate.
            if (!value.trim() && location.pathname !== "/search") return;
            if (location.pathname !== "/search")
              try {
                // Hand keyboard focus to the big search bar on the search page.
                sessionStorage.setItem("mochi.autofocus-search", "1");
              } catch {}
            app.navigate(searchUrl(value), {
              replace: location.pathname === "/search",
            });
          }, 350);
        }}
      />
      <button
        type="button"
        aria-label={t("Open command palette")}
        title={t("Jump to… (Ctrl + K)")}
        onClick={open}
      >
        <kbd>⌘ K</kbd>
      </button>
    </form>
  );
}
export function Shell({ children }: { children: React.ReactNode }) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const update = useDesktopUpdate();
  const [compact, setCompact] = useState(
    () => localStorage.getItem("mochi.sidebar") === "compact",
  );
  const [palette, setPalette] = useState(false),
    [term, setTerm] = useState("");
  const [mobile, setMobile] = useState(false),
    [notifications, setNotifications] = useState(false),
    [profile, setProfile] = useState(false),
    [languageMenu, setLanguageMenu] = useState(false);
  const [narrow, setNarrow] = useState(
    () => matchMedia("(max-width:760px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(max-width:760px)");
    const resize = () => {
      setNarrow(media.matches);
      if (!media.matches) setMobile(false);
    };
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        mobile ||
        profile ||
        document.querySelector('[role="dialog"]') ||
        e.altKey ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      if (
        e.key !== "/" &&
        !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")
      )
        return;
      if (e.key !== "/") {
        e.preventDefault();
        setTerm("");
        setPalette(true);
        return;
      }
      const field =
        document.querySelector<HTMLInputElement>(".discover-search input") ||
        document.querySelector<HTMLInputElement>(".global-search input");
      if (field && field.getClientRects().length) {
        e.preventDefault();
        field.focus();
        field.select();
      } else {
        e.preventDefault();
        app.navigate("/search");
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [mobile, profile, app.selected]);
  const menuButton = useRef<HTMLButtonElement>(null);
  const updatesButton = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null),
    profilePanel = useRef<HTMLDivElement>(null),
    languagePanel = useRef<HTMLDivElement>(null);
  useFocusScope(drawer, mobile, () => setMobile(false), menuButton);
  useEffect(() => {
    setProfile(false);
    setLanguageMenu(false);
    setPalette(false);
    setMobile(false);
  }, [app.navigationKey]);
  useLayoutEffect(() => {
    if (!languageMenu) return;
    const wrap = languagePanel.current;
    const menu = wrap?.querySelector<HTMLElement>(".language-menu");
    const trigger =
      wrap?.querySelector<HTMLElement>(".language-button") || wrap;
    if (!wrap || !menu || !trigger) return;
    const place = () => {
      const rect = trigger.getBoundingClientRect();
      const margin = 12;
      const width = Math.min(menu.offsetWidth, innerWidth - margin * 2);
      const left = Math.max(
        margin,
        Math.min(innerWidth - width - margin, rect.right - width),
      );
      menu.style.left = left + "px";
      menu.style.top = rect.bottom + 10 + "px";
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [languageMenu]);
  useEffect(() => {
    if (!languageMenu) return;
    const dismiss = (e: PointerEvent) => {
      if (!languagePanel.current?.contains(e.target as Node))
        setLanguageMenu(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setLanguageMenu(false);
        languagePanel.current
          ?.querySelector<HTMLButtonElement>("button")
          ?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [languageMenu]);
  useEffect(() => {
    if (!profile) return;
    const dismiss = (e: PointerEvent) => {
      if (!profilePanel.current?.contains(e.target as Node)) setProfile(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setProfile(false);
        profilePanel.current
          ?.querySelector<HTMLButtonElement>("button")
          ?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [profile]);
  const nav = [
    ["/", t("Home"), House],
    ["/explore", t("Discover"), Compass],
    ["/manga", t("Read manga"), BookOpen],
    ["/library", t("My library"), Library],
    ["/history", t("History"), Clock],
    ["/community", t("Community"), MessageCircle],
    ["/workbench", t("Library tools"), Blocks],
    ["/sources", t("Sources & addons"), Blocks],
    ["/downloads", t("Offline downloads"), Download],
    ["/statistics", t("Reading history"), BarChart3],
  ] as const;
  const rawRoute = routeInfo(app.path);
  const route = {
    ...rawRoute,
    label: t(rawRoute.label),
    title: t(rawRoute.title),
  };
  const links = [
    ["/", t("Home"), House],
    ["/explore", t("Discover"), Compass],
    ["/search", t("Search"), Search],
    ["/library", t("Library"), Library],
    ["/community", t("Forum"), MessageCircle],
  ] as const;
  const section = route.group === "/manga" ? "/explore" : route.group;
  const activeIndex = links.findIndex(([url]) => url === section);
  const night = app.prefs.theme === "midnight";
  const day = useRef(night ? "sakura" : app.prefs.theme);
  const home = app.path === "/";
  const brand = (
    <a
      className="station-logo"
      href="/"
      aria-label={t("Mochi home")}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        setMobile(false);
        app.navigate("/");
      }}
    >
      <img width="48" height="48" src="/assets/sprouts-0.webp" alt="" />
      mochi
    </a>
  );
  const jump = term.trim().toLowerCase();
  const guest = t("Guest");
  const displayName = app.communityUser?.name || app.user?.name || guest;
  const signedIn = displayName !== guest;
  const nativeShared = sharedForum();
  const signInHref =
    "/auth/signin?return_to=" +
    encodeURIComponent(location.pathname + location.search);
  return (
    <div className={"app-shell station" + (compact ? " simple-nav" : "")}>
      <aside
        inert={!mobile}
        ref={drawer}
        role={mobile ? "dialog" : undefined}
        aria-modal={mobile || undefined}
        tabIndex={-1}
        id="primary-navigation"
        aria-label={t("Primary navigation")}
        className={"sidebar " + (mobile ? "mobile-open" : "")}
      >
        {brand}
        <button
          className="mobile-close icon-button"
          onClick={() => setMobile(false)}
          aria-label={t("Close navigation")}
        >
          <X />
        </button>
        <div className="drawer-jumps">
          <button
            onClick={() => {
              setMobile(false);
              app.navigate("/search?kind=manga");
            }}
          >
            <img src="/assets/sprouts-1.webp" width="56" height="56" alt="" />
            {t("Find manga")}
          </button>
          <button
            onClick={() => {
              setMobile(false);
              app.navigate(
                canWatchVideo() ? "/explore?kind=movie" : "/explore?kind=book",
              );
            }}
          >
            <img src="/assets/sprouts-3.webp" width="56" height="56" alt="" />
            {canWatchVideo() ? t("Movies") : t("Books")}
          </button>
        </div>
        <span className="nav-label">{t("Your space")}</span>
        <nav>
          {nav.map(([path, label, Icon]) => (
            <button
              key={path}
              aria-label={label}
              title={label}
              onClick={() => {
                app.navigate(path);
                setMobile(false);
              }}
              className={"nav-item " + (route.group === path ? "active" : "")}
              aria-current={route.group === path ? "page" : undefined}
            >
              <Icon size={19} />
              <span>{label}</span>
              {path === "/library" && app.entries.length > 0 && (
                <span className="nav-count">{app.entries.length}</span>
              )}
              {path === "/history" && app.history.length > 0 && (
                <span className="nav-count">{app.history.length}</span>
              )}
              {route.group === path && <span className="active-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {!narrow && (
            <button
              className="nav-item"
              aria-pressed={compact}
              onClick={() => {
                setCompact(!compact);
                localStorage.setItem(
                  "mochi.sidebar",
                  compact ? "full" : "compact",
                );
              }}
            >
              <PanelLeft size={19} />
              <span>{t("Compact navigation")}</span>
            </button>
          )}
          <button
            aria-label={t("Make it yours")}
            title={t("Make it yours")}
            className={
              "nav-item " + (app.path === "/appearance" ? "active" : "")
            }
            onClick={() => {
              app.navigate("/appearance");
              setMobile(false);
            }}
          >
            <Palette size={19} />
            <span>{t("Make it yours")}</span>
          </button>
          <button
            aria-label={t("Admin dashboard")}
            title={t("Admin dashboard")}
            className={"nav-item " + (app.path === "/admin" ? "active" : "")}
            onClick={() => {
              app.navigate("/admin");
              setMobile(false);
            }}
          >
            <ShieldCheck size={19} />
            <span>{t("Admin dashboard")}</span>
          </button>
          <button
            className="sidebar-help"
            aria-label={t("A little help")}
            title={t("A little help")}
            onClick={() => {
              app.navigate("/guide");
              setMobile(false);
            }}
          >
            <HelpCircle size={15} /> {t("A little help")}{" "}
            <ArrowUpRight size={13} />
          </button>
          <div className="sidebar-version">
            <span>{t("Made for your kind of magic")}</span>
            <span>
              {`v${(import.meta.env?.VITE_MOCHI_VERSION || "5.0.0").split(".").slice(0, 2).join(".")} ♡`}
            </span>
          </div>
        </div>
      </aside>
      {mobile && (
        <button
          className="mobile-backdrop"
          tabIndex={-1}
          aria-hidden="true"
          aria-label={t("Close navigation")}
          onClick={() => setMobile(false)}
        />
      )}
      <div className="main-shell" inert={mobile} aria-hidden={mobile || undefined}>
        <header className={"station-header" + (home ? " at-home" : "")}>
          <div className="station-bar">
            <button
              className="icon-button"
              ref={menuButton}
              aria-label={t("Open navigation")}
              aria-expanded={mobile}
              aria-controls="primary-navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={22} />
            </button>
            {brand}
            <nav className="station-nav" aria-label={t("Main")}>
              {nav
                .filter(([path]) =>
                  ["/", "/explore", "/library", "/community"].includes(path),
                )
                .map(([path, label, Icon]) => {
                  const active =
                    route.group === path ||
                    (path === "/explore" &&
                      ["/search", "/manga"].includes(route.group));
                  return (
                    <button
                      key={path}
                      className={"nav-item" + (active ? " active" : "")}
                      title={label}
                      aria-label={label}
                      aria-current={active ? "page" : undefined}
                      onClick={() => app.navigate(path)}
                    >
                      <Icon size={18} />
                      <span>{label}</span>
                    </button>
                  );
                })}
            </nav>
            {route.group === "/search" ? (
              <button
                className="jump-button"
                onClick={() => {
                  setTerm("");
                  setPalette(true);
                }}
              >
                <Search size={17} />
                {t("Jump to…")}
                <kbd>Ctrl K</kbd>
              </button>
            ) : (
              <GlobalSearch
                key={app.navigationKey}
                open={() => {
                  setTerm("");
                  setPalette(true);
                }}
              />
            )}
            <div className="station-actions">
              {!home && route.group !== "/search" && (
                <button
                  aria-label={t("Search all media")}
                  className="icon-button mini-search"
                  onClick={() => app.navigate("/search")}
                >
                  <Search size={19} />
                </button>
              )}
              <div className="language-wrap" ref={languagePanel}>
                <button
                  className={
                    "icon-button language-button" +
                    (languageMenu ? " active" : "")
                  }
                  aria-label={t("Change language")}
                  title={t("Language")}
                  aria-expanded={languageMenu}
                  aria-controls="language-panel"
                  onClick={() => {
                    setProfile(false);
                    setLanguageMenu((open) => !open);
                  }}
                >
                  <Globe size={19} />
                </button>
                {languageMenu && (
                  <div
                    className="language-menu"
                    id="language-panel"
                    role="menu"
                    aria-label={t("Interface language")}
                  >
                    <div className="language-menu-head">
                      <Globe size={16} aria-hidden="true" />
                      <div>
                        <strong>{t("Language")}</strong>
                        <span>{t("Choose your interface language")}</span>
                      </div>
                    </div>
                    {interfaceLanguages.map((language) => {
                      const active =
                        normalizeInterfaceLanguage(app.prefs.language) ===
                        language.code;
                      return (
                        <button
                          key={language.code}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          className={
                            "language-option" + (active ? " selected" : "")
                          }
                          onClick={() => {
                            app.setPrefs({ language: language.code });
                            setLanguageMenu(false);
                          }}
                        >
                          <span className="language-code">
                            {language.code.toUpperCase()}
                          </span>
                          <span className="language-labels">
                            <strong>{language.label}</strong>
                            {language.label !== language.englishLabel && (
                              <small>{language.englishLabel}</small>
                            )}
                          </span>
                          {active && <Check size={16} aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <button
                className="icon-button"
                aria-label={
                  night ? t("Switch to day theme") : t("Switch to night theme")
                }
                onClick={() => {
                  if (!night) day.current = app.prefs.theme;
                  app.setPrefs({ theme: night ? day.current : "midnight" });
                }}
              >
                {night ? <Sun size={20} /> : <Moon size={20} />}
              </button>
              <button
                ref={updatesButton}
                className="icon-button bell-button"
                aria-label={
                  update.available
                    ? t("What's new, update {version} available", {
                        version: update.version,
                      })
                    : t("What's new")
                }
                onClick={() => setNotifications(true)}
              >
                <Bell size={19} />
                {update.available && (
                  <span className="bell-dot" aria-hidden="true" />
                )}
              </button>
              <div className="profile-wrap" ref={profilePanel}>
                <button
                  aria-label={t("Open profile menu")}
                  className="profile-button"
                  onClick={() => {
                    setProfile(!profile);
                    setLanguageMenu(false);
                  }}
                  aria-expanded={profile}
                  aria-controls="profile-panel"
                >
                  <span className="avatar">
                    {signedIn ? (
                      displayName.slice(0, 1).toUpperCase()
                    ) : (
                      <img
                        src="/assets/sprouts-5.webp"
                        width={36}
                        height={36}
                        alt=""
                      />
                    )}
                  </span>
                  <span>{displayName}</span>
                  <ChevronDown size={14} />
                </button>
                {profile && (
                  <div className="profile-menu" id="profile-panel">
                    <strong>
                      {signedIn ? displayName : t("Welcome, wanderer ♡")}
                    </strong>
                    <p>
                      {signedIn
                        ? nativeShared && app.communityUser
                          ? t("Connected to the shared Mochi community.")
                          : t("Signed in to your Mochi account.")
                        : t("Your library stays on this device.")}
                    </p>
                    {!signedIn &&
                      (nativeShared ? (
                        <button
                          className="button primary profile-signin"
                          onClick={() => {
                            setProfile(false);
                            app.navigate("/accounts");
                          }}
                        >
                          {t("Connect your account")}
                        </button>
                      ) : (
                        <a className="button primary profile-signin" href={signInHref}>
                          {t("Sign in or create account")}
                        </a>
                      ))}
                    {[
                      ["/accounts", t("Account & sync")],
                      ["/history", t("Recently opened")],
                      ["/statistics", t("Reading stats")],
                      ["/sources", t("Sources & addons")],
                      ["/appearance", t("Make it yours")],
                      ["/downloads", t("Offline downloads")],
                    ].map(([url, name]) => (
                      <button
                        key={url}
                        onClick={() => {
                          setProfile(false);
                          app.navigate(url);
                        }}
                      >
                        {name}
                      </button>
                    ))}
                    {signedIn &&
                      (nativeShared && app.communityUser && !app.user ? (
                        <button
                          onClick={() => {
                            setProfile(false);
                            app.navigate("/accounts");
                          }}
                        >
                          {t("Manage connection")}
                        </button>
                      ) : (
                        <a href="/auth/signout?return_to=/">{t("Sign out")}</a>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>
        {!app.online && (
          <div className="offline-banner">
            <WifiOff size={16} />{" "}
            {t(
              "You’re offline. Your downloaded files and library are still here.",
            )}
          </div>
        )}
        {update.available && !update.dismissed && (
          <div className="update-banner" role="status" aria-live="polite">
            <Sparkles size={17} aria-hidden="true" />
            <div className="update-banner-copy">
              <strong>
                {t("Mochi {version} is available", { version: update.version })}
              </strong>
              <span>{t("A new desktop update is ready to download.")}</span>
            </div>
            <button
              className="button primary"
              onClick={() => void update.open()}
            >
              <Download size={15} /> {t("Get update")}
            </button>
            {update.info?.pageUrl && (
              <button
                className="text-link"
                onClick={() => void update.open(update.info?.pageUrl)}
              >
                {t("Release notes")}
              </button>
            )}
            <button
              className="icon-button"
              aria-label={t("Dismiss update notification")}
              onClick={update.dismiss}
            >
              <X size={16} />
            </button>
          </div>
        )}
        <main id="main-content" tabIndex={-1} key={app.navigationKey}>
          {home ? (
            <h1 className="station-sr">{route.title}</h1>
          ) : (
            route.group !== "/title" && (
              <div className="station-heading">
                <h1>{route.label}</h1>
                {["/manga", "/explore", "/search"].includes(route.group) && (
                  <button
                    className="text-link"
                    onClick={() => app.navigate("/sources")}
                  >
                    <Blocks size={17} />
                    {t("Sources")}
                  </button>
                )}
              </div>
            )
          )}
          {children}
          <footer className="page-footer">
            <span>
              mochi. <span>{t("Little escapes. Big feelings.")}</span>
            </span>
            <div className="footer-links">
              <button onClick={() => app.navigate("/guide")}>
                {t("User guide")}
              </button>
              <button onClick={() => app.navigate("/about")}>
                {t("About & privacy")}
              </button>
              <button onClick={() => app.navigate("/developers")}>
                {t("Developers")}
              </button>
              <a href="/mochi-source.zip" target="_blank" rel="noreferrer">
                {t("Open source ♡")}
              </a>
            </div>
          </footer>
        </main>
      </div>
      {narrow && !mobile && (
        <nav
          className="pocket-nav"
          aria-label={t("Quick navigation")}
          style={{ "--active": Math.max(0, activeIndex) } as CSSProperties}
        >
          <i
            className="nav-glide"
            aria-hidden="true"
            hidden={activeIndex < 0}
          />
          {links.map(([url, label, Icon]) => (
            <a
              key={url}
              href={url}
              aria-current={section === url ? "page" : undefined}
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                e.preventDefault();
                app.navigate(url);
              }}
            >
              <Icon size={21} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
      )}
      {palette && (
        <Modal title={t("Jump to…")} onClose={() => setPalette(false)}>
          <div className="modal-body jump-palette">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPalette(false);
                app.navigate(
                  "/search" +
                    (jump ? "?q=" + encodeURIComponent(term.trim()) : ""),
                );
              }}
            >
              <input
                data-initial-focus
                type="search"
                aria-label={t("Search commands and library")}
                placeholder={t("A title, a shelf, or a page…")}
                maxLength={150}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
              <button className="button primary">
                <Search size={18} />
                {t("Search all sources")}
              </button>
            </form>
            {app.entries
              .filter((e) => e.media.title.toLowerCase().includes(jump))
              .slice(0, 4)
              .map((e) => (
                <button
                  key={e.media.id}
                  onClick={() => {
                    setPalette(false);
                    app.resume(e.media);
                  }}
                >
                  <BookOpen size={17} />
                  {e.media.title}
                </button>
              ))}
            {nav
              .filter(([, label]) => label.toLowerCase().includes(jump))
              .map(([url, label, Icon]) => (
                <button
                  key={url}
                  onClick={() => {
                    setPalette(false);
                    app.navigate(url);
                  }}
                >
                  <Icon size={17} />
                  {label}
                </button>
              ))}
          </div>
        </Modal>
      )}
      {app.notice && (
        <div className="toast" role="status">
          <Sparkles size={16} />
          {app.notice}
        </div>
      )}
      {notifications && (
        <Modal
          title={t("Fresh from the Mochi garden")}
          onClose={() => setNotifications(false)}
          trigger={updatesButton}
        >
          <div className="modal-body prose">
            {update.available && (
              <section
                className="update-modal-card"
                aria-label={t("Desktop update")}
              >
                <span className="pill">
                  {update.info?.prerelease
                    ? t("UPDATE · TEST BUILD")
                    : t("UPDATE AVAILABLE")}
                </span>
                <h3>
                  {t("Mochi {version} is ready", { version: update.version })}
                </h3>
                {update.info?.releaseName && (
                  <p>{update.info.releaseName}</p>
                )}
                {update.info?.notes && (
                  <p className="update-notes">{update.info.notes}</p>
                )}
                <div className="row update-modal-actions">
                  <button
                    className="button primary"
                    onClick={() => void update.open()}
                  >
                    <Download size={16} /> {t("Download update")}
                  </button>
                  {update.info?.pageUrl && (
                    <button
                      className="button"
                      onClick={() => void update.open(update.info?.pageUrl)}
                    >
                      {t("View release")} <ArrowUpRight size={15} />
                    </button>
                  )}
                </div>
                {update.info?.assetName && (
                  <p className="muted">
                    {t("Installer: {name}", { name: update.info.assetName })}
                  </p>
                )}
              </section>
            )}
            <span className="pill">{t("VERSION 4.0")}</span>
            <h3>{t("Your media has a new home ✿")}</h3>
            <p>
              {t(
                "Read The Last Delivery from the home page, explore books and manga or pick up a chapter on your library shelf.",
              )}
            </p>
            <p>
              {t(
                "Press / to search or Ctrl + K to jump to a title, shelf or page.",
              )}
            </p>
            <button
              className="button primary"
              onClick={() => {
                setNotifications(false);
                app.navigate("/sources");
              }}
            >
              {t("Explore sources")} <ArrowUpRight size={16} />
            </button>
            {update.supported && (
              <div className="update-check-row">
                {update.checking ? (
                  <span role="status">{t("Checking for updates…")}</span>
                ) : update.checkError ? (
                  <span role="alert">{update.checkError}</span>
                ) : update.checked && !update.available ? (
                  <span role="status">
                    {t("You're on the latest version")}
                    {update.info?.currentVersion
                      ? ` (${update.info.currentVersion})`
                      : ""}
                    .
                  </span>
                ) : null}
                <button
                  className="text-link"
                  disabled={update.checking}
                  onClick={() => void update.check(true)}
                >
                  {t("Check for updates")}
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
