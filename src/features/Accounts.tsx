import { useEffect, useRef, useState } from "react";
import {
  Upload,
  ArrowUpRight,
  Check,
  Link,
  User,
  RefreshCw,
  Library,
} from "lucide-react";
import { CommunityConnection } from "../components/CommunityConnection";
import { WorkspaceTools } from "./WorkspaceTools";
import { TrackerConnections } from "./TrackerConnections";
import { LocalAccountSecurity } from "./LocalAccountSecurity";
import { useApp } from "../core/Store";
import { api } from "../providers";
import { storage } from "../core/storage";
import { isMobile, hostedOrigin } from "../core/platform";
import { sharedForum } from "../core/community";
import type { Media } from "../core/types";
import { Modal } from "../components/ui";
import { validateSnapshot } from "../core/workspace";
import { translator } from "../core/i18n";
function csvRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some(Boolean)) rows.push(row);
  return rows;
}
type AccountTab = "account" | "sync" | "imports";
const tabIcons = { account: User, sync: RefreshCw, imports: Library };
const tabLabels: Record<AccountTab, string> = {
  account: "Account",
  sync: "Sync & backups",
  imports: "Trackers & imports",
};
export function Accounts() {
  const app = useApp(),
    t = translator(app.prefs.language),
    [modal, setModal] = useState(""),
    [username, setUsername] = useState(""),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [tab, setTab] = useState<AccountTab>(() => {
      const requested = new URLSearchParams(
        typeof location !== "undefined" ? location.search : "",
      ).get("tab");
      return requested === "sync" || requested === "imports"
        ? requested
        : "account";
    });
  const mal = useRef<HTMLInputElement>(null),
    goodreads = useRef<HTMLInputElement>(null),
    backup = useRef<HTMLInputElement>(null);
  const accountUser = app.communityUser || app.user;
  const signedIn = !!accountUser;
  const nativeShared = typeof window !== "undefined" && sharedForum();
  const [localAuthActive, setLocalAuthActive] = useState(false);
  useEffect(() => {
    let active = true;
    if (!app.user || typeof window === "undefined") {
      setLocalAuthActive(false);
      return;
    }
    api<{ configured?: boolean; mode?: string }>("/local-auth/status")
      .then((status) => {
        if (active)
          setLocalAuthActive(
            status.configured === true && status.mode === "local",
          );
      })
      .catch(() => {
        if (active) setLocalAuthActive(false);
      });
    return () => {
      active = false;
    };
  }, [app.user?.id]);
  function selectTab(next: AccountTab) {
    setTab(next);
    if (typeof history !== "undefined" && history.replaceState)
      history.replaceState(
        {},
        "",
        next === "account" ? "/accounts" : "/accounts?tab=" + next,
      );
  }
  async function importMAL(file: File) {
    try {
      const doc = new DOMParser().parseFromString(
        await file.text(),
        "text/xml",
      );
      if (doc.querySelector("parsererror"))
        throw new Error(t("This XML file could not be read."));
      const nodes = [
        ...Array.from(doc.getElementsByTagName("anime")),
        ...Array.from(doc.getElementsByTagName("manga")),
      ];
      if (!nodes.length)
        throw new Error(
          t("No anime or manga entries found in the MAL export."),
        );
      const batch: Parameters<typeof app.importEntries>[0] = [];
      for (const n of nodes) {
        const isAnime = n.tagName === "anime";
        const get = (tag: string) =>
          n.getElementsByTagName(tag)[0]?.textContent || "";
        const id = get(isAnime ? "series_animedb_id" : "series_mangadb_id"),
          title = get("series_title");
        if (!/^\d+$/.test(id) || !title.trim()) continue;
        const total =
          Number(get(isAnime ? "series_episodes" : "series_chapters")) || 100;
        const media: Media = {
          id: "mal:" + (isAnime ? "anime" : "manga") + ":" + id,
          title,
          kind: isAnime ? "anime" : "manga",
          creator: "MyAnimeList import",
          cover: "",
          year: 0,
          description: "Imported from your MyAnimeList list.",
          tags: ["MAL import"],
          source: "MyAnimeList",
          total,
          unit: isAnime ? "episodes" : "chapters",
          url:
            "https://myanimelist.net/" +
            (isAnime ? "anime" : "manga") +
            "/" +
            id,
        };
        const status = get("my_status");
        batch.push({
          media,
          progress:
            Number(get(isAnime ? "my_watched_episodes" : "my_read_chapters")) ||
            0,
          shelf: /completed/i.test(status)
            ? "Completed"
            : /watching|reading/i.test(status)
              ? "In progress"
              : /hold/i.test(status)
                ? "On hold"
                : "Planned",
        });
      }
      const count = app.importEntries(batch);
      storage.save("tracker.mal", { imported: new Date().toISOString() });
      app.toast(
        t("{count} MAL entries imported. {skipped} invalid rows skipped.", {
          count,
          skipped: nodes.length - batch.length,
        }),
      );
    } catch (e) {
      app.toast((e as Error).message);
    }
  }
  async function importGoodreads(file: File) {
    try {
      const rows = csvRows(await file.text());
      const header = rows.shift() || [];
      if (!header.includes("Title"))
        throw new Error(
          t("Choose a Goodreads library export CSV with a Title column."),
        );
      const index = (key: string) => header.indexOf(key);
      const batch: Parameters<typeof app.importEntries>[0] = [];
      for (const r of rows) {
        const title = r[index("Title")];
        if (!title) continue;
        const isbn = (r[index("ISBN13")] || r[index("ISBN")] || "").replace(
          /[^0-9X]/g,
          "",
        );
        const bookId = r[index("Book Id")];
        if (!isbn && !/^\d+$/.test(bookId || "")) continue;
        const id = isbn ? "isbn:" + isbn : "goodreads:" + bookId;
        const media: Media = {
          id,
          title,
          kind: "book",
          creator: r[index("Author")] || "Unknown author",
          cover: isbn
            ? "https://covers.openlibrary.org/b/isbn/" + isbn + "-L.jpg"
            : "",
          year: Number(r[index("Original Publication Year")]) || 0,
          description: "Imported from your Goodreads library.",
          tags: ["Goodreads import"],
          source: "Goodreads",
          total: Number(r[index("Number of Pages")]) || 100,
          unit: "pages",
          url: "https://www.goodreads.com/book/show/" + r[index("Book Id")],
        };
        batch.push({
          media,
          progress: r[index("Exclusive Shelf")] === "read" ? media.total : 0,
          shelf:
            r[index("Exclusive Shelf")] === "read"
              ? "Completed"
              : r[index("Exclusive Shelf")] === "currently-reading"
                ? "In progress"
                : "Planned",
        });
      }
      const count = app.importEntries(batch);
      storage.save("tracker.goodreads", { imported: new Date().toISOString() });
      app.toast(t("{count} books imported from Goodreads ♡", { count }));
    } catch (e) {
      app.toast((e as Error).message);
    }
  }
  async function aniList() {
    setLoading(true);
    setError("");
    try {
      const d = await api<{ lists: { entries: any[] }[] }>("/anilist", {
        method: "POST",
        body: JSON.stringify({ username }),
      });
      const batch: Parameters<typeof app.importEntries>[0] = [];
      for (const list of d.lists || [])
        for (const e of list.entries) {
          const m = e?.media;
          if (!Number.isSafeInteger(m?.id) || !m.title) continue;
          const id = m.idMal ? "mal:anime:" + m.idMal : "anilist:" + m.id;
          const media: Media = {
            id,
            title: m.title.english || m.title.romaji,
            kind: "anime",
            creator: "AniList",
            cover: m.coverImage.large,
            year: m.seasonYear || 0,
            description: (m.description || "").replace(/<[^>]*>/g, ""),
            tags: m.genres || [],
            source: "AniList",
            total: m.episodes || 100,
            unit: "episodes",
            url: "https://anilist.co/anime/" + m.id,
          };
          batch.push({
            media,
            progress: Number.isFinite(e.progress) ? e.progress : 0,
            shelf:
              e.status === "COMPLETED"
                ? "Completed"
                : e.status === "CURRENT"
                  ? "In progress"
                  : e.status === "PAUSED"
                    ? "On hold"
                    : "Planned",
          });
        }
      const count = app.importEntries(batch);
      storage.save("tracker.anilist", {
        username,
        imported: new Date().toISOString(),
      });
      app.toast(
        t("{count} AniList entries imported. This is a one-way snapshot.", {
          count,
        }),
      );
      setModal("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function restore(file: File) {
    try {
      if (file.size > 10 * 1024 * 1024)
        throw Error(t("Metadata backup exceeds 10 MB."));
      const d = JSON.parse(await file.text());
      if (d.version !== 1 || !Array.isArray(d.entries))
        throw new Error(t("Choose a Mochi v1 library backup."));
      validateSnapshot({
        schemaVersion: 2,
        entries: d.entries,
        preferences: app.prefs,
        addons: app.addons,
        workspace: app.workspace,
        exportedAt: new Date().toISOString(),
      });
      const entries = new Map(app.entries.map((e) => [e.media.id, e]));
      for (const e of d.entries) {
        const m = {
          ...e.media,
          cover: /^(https:\/\/|\/assets\/)/.test(e.media.cover || "")
            ? e.media.cover
            : "",
          url: /^https:\/\//.test(e.media.url || "") ? e.media.url : undefined,
          textUrl: /^(https:\/\/|\/assets\/)/.test(e.media.textUrl || "")
            ? e.media.textUrl
            : undefined,
        };
        const existing = entries.get(m.id);
        entries.set(m.id, {
          ...(existing || e),
          media: existing?.media || m,
          progress: Math.max(0, Math.min(m.total, Number(e.progress) || 0)),
          shelf: ["Planned", "In progress", "Completed", "On hold"].includes(
            e.shelf,
          )
            ? e.shelf
            : "Planned",
          favorite: !!e.favorite,
          offline: existing?.offline || false,
          updatedAt: new Date().toISOString(),
        });
      }
      app.replaceLibrary([...entries.values()]);
      app.toast(
        t(
          "{count} library entries restored. Import original local files again on a new device.",
          { count: d.entries.length },
        ),
      );
    } catch (e) {
      app.toast((e as Error).message);
    }
  }
  return (
    <>
      <div className="intro-banner">
        <div>
          <span className="eyebrow">{t("YOUR MOCHI ACCOUNT")}</span>
          <h2>
            {signedIn
              ? t("Hello, {name}.", { name: accountUser!.name })
              : t("A calm little corner for your account.")}
          </h2>
          <p>
            {signedIn
              ? t(
                  "Manage your community account, optional cloud sync, backups and imports.",
                )
              : t(
                  "Sign in to join the community and keep your reading in sync. Browsing and your library stay open as a guest.",
                )}
          </p>
        </div>
        <User size={54} strokeWidth={1} />
      </div>
      <div
        className="library-tabs account-tabs"
        role="tablist"
        aria-label={t("Account sections")}
      >
        {(Object.keys(tabLabels) as AccountTab[]).map((id) => {
          const Icon = tabIcons[id];
          return (
            <button
              key={id}
              role="tab"
              id={"account-tab-" + id}
              aria-selected={tab === id}
              aria-controls={"account-panel-" + id}
              className={tab === id ? "active" : ""}
              onClick={() => selectTab(id)}
            >
              <Icon size={16} />
              {t(tabLabels[id])}
            </button>
          );
        })}
      </div>
      <div
        id="account-panel-account"
        role="tabpanel"
        aria-labelledby="account-tab-account"
        hidden={tab !== "account"}
      >
        <section className="settings-section">
          <h2>{t("Your account")}</h2>
          <div className="setting-row">
            <div>
              <strong>
                {app.communityUser
                  ? t("Community account")
                  : app.user
                    ? t("Mochi account")
                    : t("Guest mode")}
              </strong>
              <p>
                {accountUser
                  ? t("Signed in as {name}.", { name: accountUser.name })
                  : t(
                      "Browsing as a guest. Sign in when you want to join a discussion or sync across devices.",
                    )}
              </p>
              {app.user?.banned && (
                <p className="account-warning" role="alert">
                  {t(
                    "Your community posting is currently suspended. Contact the site owner if you think this is a mistake.",
                  )}
                </p>
              )}
            </div>
            {accountUser ? (
              app.user && !nativeShared ? (
                <a className="button" href="/auth/signout?return_to=/">
                  {t("Sign out")}
                </a>
              ) : (
                <span className="pill">
                  <Check size={13} /> {t("Connected")}
                </span>
              )
            ) : isMobile() ? (
              hostedOrigin ? (
                <a
                  className="button primary"
                  href={hostedOrigin + "/auth/signin?return_to=/accounts"}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("Open Mochi site")} <ArrowUpRight size={15} />
                </a>
              ) : (
                <span className="pill">{t("Not connected")}</span>
              )
            ) : (
              <a
                className="button primary"
                href="/auth/signin?return_to=/accounts"
              >
                {t("Sign in or create account")} <ArrowUpRight size={15} />
              </a>
            )}
          </div>
          {app.user?.admin && (
            <div className="setting-row">
              <div>
                <strong>{t("Owner dashboard")}</strong>
                <p>
                  {t(
                    "Manage discussions, review reports and keep the community kind.",
                  )}
                </p>
              </div>
              <button className="button" onClick={() => app.navigate("/admin")}>
                {t("Admin dashboard")} <ArrowUpRight size={15} />
              </button>
            </div>
          )}
        </section>
        {localAuthActive && app.user && (
          <LocalAccountSecurity
            key={app.user.id}
            isOwner={!!app.user.admin}
          />
        )}
        <CommunityConnection
          key={app.communityUser?.id || app.user?.id || "guest"}
        />
      </div>
      <div
        id="account-panel-sync"
        role="tabpanel"
        aria-labelledby="account-tab-sync"
        hidden={tab !== "sync"}
      >
        <WorkspaceTools />
        <section className="settings-section">
          <h2>{t("Older library backup")}</h2>
          <div className="setting-row">
            <div>
              <strong>{t("Restore your library")}</strong>
              <p>
                {t(
                  "Import a library JSON exported from another browser. Media files stay separate.",
                )}
              </p>
            </div>
            <button className="button" onClick={() => backup.current?.click()}>
              <Upload size={16} />
              {t("Restore backup")}
            </button>
          </div>
        </section>
      </div>
      <div
        id="account-panel-imports"
        role="tabpanel"
        aria-labelledby="account-tab-imports"
        hidden={tab !== "imports"}
      >
        <TrackerConnections />
        <div className="intro-banner">
          <div>
            <span className="eyebrow">{t("YOUR TASTE, ALL TOGETHER")}</span>
            <h2>{t("Bring your other little universes.")}</h2>
            <p>
              {t("Import your lists without giving Mochi your passwords.")}
            </p>
          </div>
          <Link size={50} strokeWidth={1} />
        </div>
        <div className="source-grid tracker-grid">
          {[
            [
              "M",
              "MyAnimeList",
              "Anime & manga lists",
              "Import official XML exports with progress and reading status.",
              () => mal.current?.click(),
              "Import MAL XML",
              "#638dc5",
            ],
            [
              "g",
              "Goodreads",
              "Your bookshelves",
              "Bring books and reading shelves from a Goodreads CSV export.",
              () => goodreads.current?.click(),
              "Import Goodreads CSV",
              "#ae976b",
            ],
            [
              "A",
              "AniList",
              "Public anime profiles",
              "Import your public anime list by username. This is a one-way snapshot.",
              () => {
                setModal("anilist");
                setError("");
              },
              "Import public profile",
              "#8e9fca",
            ],
          ].map(([initial, name, subtitle, desc, action, label, color]) => (
            <article className="source-card" key={String(name)}>
              <div className="source-card-head">
                <span
                  aria-hidden="true"
                  className="source-icon"
                  style={{
                    color: String(color),
                    background: String(color) + "20",
                  }}
                >
                  {String(initial)}
                </span>
                <span className="source-status">{t("Import supported")}</span>
              </div>
              <h3>{String(name)}</h3>
              <p>{t(String(subtitle))}</p>
              <p className="tracker-description">{t(String(desc))}</p>
              <button className="button" onClick={action as () => void}>
                <Upload size={15} />
                {t(String(label))}
              </button>
            </article>
          ))}
        </div>
        <div className="source-note">
          <Check size={24} />
          <div>
            <strong>{t("Your data deserves a little honesty.")}</strong>
            <p>
              {t(
                "These are imports, not continuous account sync. MAL OAuth needs a registered client. Goodreads no longer issues public API keys. No passwords or access tokens are stored in your browser.",
              )}
            </p>
          </div>
        </div>
      </div>
      <input
        ref={mal}
        type="file"
        accept=".xml"
        className="hidden"
        aria-label={t("Import MAL XML")}
        onChange={(e) => {
          if (e.target.files?.[0]) importMAL(e.target.files[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={goodreads}
        type="file"
        accept=".csv"
        className="hidden"
        aria-label={t("Import Goodreads CSV")}
        onChange={(e) => {
          if (e.target.files?.[0]) importGoodreads(e.target.files[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={backup}
        type="file"
        accept=".json"
        className="hidden"
        aria-label={t("Restore library backup")}
        onChange={(e) => {
          if (e.target.files?.[0]) restore(e.target.files[0]);
          e.target.value = "";
        }}
      />
      {modal && (
        <Modal
          title={t("Bring your AniList favorites")}
          onClose={() => setModal("")}
        >
          <form
            className="modal-body"
            onSubmit={(e) => {
              e.preventDefault();
              aniList();
            }}
          >
            <label className="field-label">
              {t("Public AniList username")}
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                placeholder={t("Your AniList username")}
              />
            </label>
            <p>
              {t(
                "Your profile must be public. Importing won’t change your AniList account.",
              )}
            </p>
            {error && (
              <div className="error-box" role="alert">
                {error}
              </div>
            )}
            <div className="modal-actions">
              <button
                className="button"
                type="button"
                onClick={() => setModal("")}
              >
                {t("Cancel")}
              </button>
              <button className="button primary" disabled={loading}>
                {loading ? t("Importing…") : t("Import my list")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
