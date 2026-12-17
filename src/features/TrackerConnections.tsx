import { useEffect, useState } from "react";
import { useApp } from "../core/Store";
import { api } from "../providers";
import type { Media } from "../core/types";
import { exportJson, downloadBlob } from "../core/workspace";
export function TrackerConnections() {
  const app = useApp(),
    [provider, setProvider] = useState("anilist"),
    [token, setToken] = useState(""),
    [library, setLibrary] = useState(""),
    [endpoint, setEndpoint] = useState(""),
    [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [connected, setConnected] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [id, setId] = useState(""),
    [progress, setProgress] = useState(0),
    [kind, setKind] = useState("anime"),
    [status, setStatus] = useState("CURRENT");
  const refresh = () =>
    api<{ providers: string[] }>("/connections")
      .then((d) => setConnected(d.providers))
      .catch(() => {});
  useEffect(() => {
    if (app.user) void refresh();
  }, [app.user?.id]);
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
  async function importList() {
    const d = await api<any>("/trackers/import", {
      method: "POST",
      body: JSON.stringify({ provider }),
    });
    const records = provider === "zotero" ? d.items : d.entries;
    for (const r of records) {
      const m = r.media || r.node || r.data || r;
      const anime =
        provider === "anilist" ? m.type === "ANIME" : r.kind !== "manga";
      const media: Media =
        provider === "zotero"
          ? {
              id: "zotero:" + m.key,
              title: m.title || "Untitled paper",
              creator: (m.creators || [])
                .map((a: any) =>
                  [a.firstName, a.lastName].filter(Boolean).join(" "),
                )
                .join(", "),
              kind: "paper",
              cover: "",
              year: Number((m.date || "").slice(0, 4)) || 0,
              description: m.abstractNote || "",
              tags: (m.tags || []).map((t: any) => t.tag),
              source: "Zotero",
              total: 100,
              unit: "%",
              url: m.url,
              canonicalId: m.DOI ? "doi:" + m.DOI.toLowerCase() : undefined,
              identifiers: { doi: m.DOI },
            }
          : {
              id: provider + ":" + (anime ? "anime" : "manga") + ":" + m.id,
              title:
                typeof m.title === "string"
                  ? m.title
                  : m.title?.english || m.title?.romaji,
              creator: provider,
              kind: anime ? "anime" : "manga",
              cover: m.coverImage?.large || m.main_picture?.large || "",
              year: m.seasonYear || 0,
              description: (m.description || "").replace(/<[^>]+>/g, ""),
              tags: m.genres || [],
              source: provider,
              total:
                m.episodes ||
                m.chapters ||
                m.num_episodes ||
                m.num_chapters ||
                100,
              unit: anime ? "episodes" : "chapters",
              canonicalId: m.idMal
                ? "mal:" + (anime ? "anime" : "manga") + ":" + m.idMal
                : undefined,
              identifiers: {
                anilist: provider === "anilist" ? m.id : undefined,
                mal: provider === "mal" ? m.id : m.idMal,
              },
            };
      app.add(media);
      const p =
        r.progress ??
        r.list_status?.num_episodes_watched ??
        r.list_status?.num_chapters_read ??
        0;
      app.update(media.id, {
        progress: p,
        shelf:
          r.status === "COMPLETED" || r.list_status?.status === "completed"
            ? "Completed"
            : p
              ? "In progress"
              : "Planned",
      });
    }
    app.toast(records.length + " entries imported ♡");
  }
  const csv = (s: unknown) => '"' + String(s ?? "").replaceAll('"', '""') + '"';
  return (
    <section className="settings-section">
      <h2>Live connections</h2>
      <p>
        Connect an existing AniList / MAL access token, a scoped Zotero API key,
        or your private HTTPS OPDS library. Tokens are verified before being
        saved in the encrypted server vault. Sign-in is required for private
        connections.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api("/connections", {
              method: "POST",
              body: JSON.stringify({
                provider,
                token,
                library,
                endpoint,
                username,
                password,
              }),
            });
            setToken("");
            setPassword("");
            await refresh();
            app.toast("Connection verified ♡");
          });
        }}
      >
        <div className="filter-bar">
          <label>
            Provider
            <select
              aria-label="Connection provider"
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value);
                setStatus(e.target.value === "mal" ? "watching" : "CURRENT");
              }}
            >
              <option value="anilist">AniList</option>
              <option value="mal">MyAnimeList</option>
              <option value="zotero">Zotero</option>
              <option value="opds">Private OPDS / Calibre</option>
            </select>
          </label>
          {provider === "opds" ? (
            <>
              <input
                aria-label="Private OPDS URL"
                type="url"
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="https://library.example/opds"
                required
              />
              <input
                aria-label="OPDS username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              <input
                aria-label="OPDS password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </>
          ) : (
            <input
              aria-label="Provider access token"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
              placeholder="Access token / API key"
            />
          )}
          {provider === "zotero" && (
            <input
              aria-label="Zotero library ID"
              inputMode="numeric"
              value={library}
              onChange={(e) => setLibrary(e.target.value)}
              required
            />
          )}
          <button className="button primary" disabled={busy || !app.user}>
            Verify & connect
          </button>
        </div>
      </form>
      {connected.length > 0 && (
        <p>Verified connections: {connected.join(", ")}</p>
      )}
      {connected.includes(provider) && (
        <div className="filter-bar">
          {provider !== "opds" && (
            <button
              className="button"
              disabled={busy}
              onClick={() => void run(importList)}
            >
              Import connected list
            </button>
          )}
          <button
            className="button danger"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api("/connections", {
                  method: "POST",
                  body: JSON.stringify({ provider, disconnect: true }),
                });
                await refresh();
              })
            }
          >
            Disconnect {provider}
          </button>
        </div>
      )}
      {connected.includes(provider) &&
        ["mal", "anilist"].includes(provider) && (
          <details>
            <summary>Update a tracker entry</summary>
            <p>
              Use completed chapter / episode counts here. Reader page
              percentages are kept separately.
            </p>
            <form
              className="filter-bar"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await api("/trackers/write", {
                    method: "POST",
                    body: JSON.stringify({
                      provider,
                      id: Number(id),
                      progress,
                      status,
                      kind,
                    }),
                  });
                  app.toast("Tracker updated ♡");
                });
              }}
            >
              <input
                aria-label="Tracker media ID"
                value={id}
                inputMode="numeric"
                onChange={(e) => setId(e.target.value)}
                required
              />
              <label>
                Completed count
                <input
                  aria-label="Tracker completed count"
                  type="number"
                  min="0"
                  max="100000"
                  value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                />
              </label>
              <select
                aria-label="Tracker type"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  if (provider === "mal")
                    setStatus(
                      e.target.value === "manga" ? "reading" : "watching",
                    );
                }}
              >
                <option value="anime">Anime</option>
                <option value="manga">Manga</option>
              </select>
              <select
                aria-label="Tracker status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {(provider === "anilist"
                  ? [
                      "CURRENT",
                      "COMPLETED",
                      "PAUSED",
                      "DROPPED",
                      "PLANNING",
                      "REPEATING",
                    ]
                  : [
                      kind === "anime" ? "watching" : "reading",
                      "completed",
                      "on_hold",
                      "dropped",
                      kind === "anime" ? "plan_to_watch" : "plan_to_read",
                    ]
                ).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <button className="button" disabled={busy}>
                Send tracker update
              </button>
            </form>
          </details>
        )}
      {error && <p role="alert">{error}</p>}
      <h3>Goodreads export</h3>
      <p>Use Goodreads’ CSV import/export to move books between libraries.</p>
      <button
        className="button"
        onClick={() => {
          const rows = [
            ["Title", "Author", "ISBN", "Exclusive Shelf"],
            ...app.entries
              .filter((e) => e.media.kind === "book")
              .map((e) => [
                e.media.title,
                e.media.creator,
                e.media.identifiers?.isbn || "",
                e.shelf === "Completed"
                  ? "read"
                  : e.shelf === "In progress"
                    ? "currently-reading"
                    : "to-read",
              ]),
          ];
          downloadBlob(
            new Blob([rows.map((r) => r.map(csv).join(",")).join("\r\n")], {
              type: "text/csv",
            }),
            "mochi-goodreads.csv",
          );
        }}
      >
        Export Goodreads CSV
      </button>
    </section>
  );
}
