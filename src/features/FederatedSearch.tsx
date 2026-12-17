import { useEffect, useRef, useState } from "react";
import { useViewState, withParams } from "../core/navigation";
import { useApp } from "../core/Store";
import { api, addonCatalog, searchProvider } from "../providers";
import { mangaApi, mangaSources } from "../providers/manga";
import { discussionWork } from "../../shared/media-identity";
import { FormatStamp, kindLabels, Cover, MediaCard } from "../components/ui";
import { catalog } from "../core/catalog";
import { actionLabel } from "../core/journeys";
import { Search } from "lucide-react";
import { titleKey } from "../core/workspace";
import type { Media } from "../core/types";
export function FederatedSearch({ initial = "" }: { initial?: string }) {
  const app = useApp();
  const params = new URLSearchParams(app.search);
  const committed = params.get("q") ?? initial;
  const requested = params.get("kind") || "";
  const kind = Object.hasOwn(kindLabels, requested) ? requested : "";
  const [limit, setLimit] = useViewState("edition-limit", 24);
  const [query, setQuery] = useViewState("federated-query", committed),
    [items, setItems] = useViewState<Media[]>("federated-items", []),
    [states, setStates] = useViewState<Record<string, string>>(
      "federated-states",
      {},
    ),
    [busy, setBusy] = useState(false);
  const [complete, setComplete] = useViewState("federated-complete", false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  function cancel() {
    generation.current++;
    controller.current?.abort();
    setBusy(false);
    setComplete(true);
    setStates((v) =>
      Object.fromEntries(
        Object.entries(v).map(([name, state]) => [
          name,
          state === "Searching…" ? "Cancelled" : state,
        ]),
      ),
    );
  }
  async function search(q = query, filter = kind, restoring = false) {
    q = q.trim();
    app.navigate(withParams("/search", { q, kind: filter }), { replace: true });
    if (!restoring) setLimit(24);
    if (!q.trim()) {
      cancel();
      setItems([]);
      setStates({});
      return;
    }
    controller.current?.abort();
    const g = ++generation.current;
    controller.current = new AbortController();
    const signal = controller.current.signal;
    setBusy(true);
    setComplete(false);
    const accepts = (type: string) => !filter || type === filter;
    const local = [...app.entries.map((e) => e.media), ...catalog].filter(
      (m) =>
        accepts(m.kind) &&
        [m.title, m.creator, ...(m.alternateTitles || [])].some((t) =>
          t?.toLowerCase().includes(q.toLowerCase()),
        ),
    );
    if (!restoring)
      setItems([
        ...new Map(local.map((m) => [m.id + "@" + m.source, m])).values(),
      ]);
    const jobs: { name: string; run: () => Promise<Media[]> }[] = [];
    if (app.online) {
      if (accepts("book"))
        jobs.push({
          name: "Gutenberg",
          run: async () =>
            (
              await api<{ items: Media[] }>(
                "/books/public?q=" + encodeURIComponent(q),
                { signal },
              )
            ).items,
        });
      const sources = [
        ...mangaSources,
        ...app.workspace.mangaAddons.filter((a) => a.enabled),
      ];
      function addManga(s: (typeof sources)[number]) {
        if (accepts("manga"))
          jobs.push({
            name: s.name,
            run: async () =>
              (
                await mangaApi<{ items: Media[] }>(
                  s.id,
                  "search",
                  { q },
                  signal,
                )
              ).items,
          });
      }
      addManga(sources[0]);
      for (const a of app.addons.filter((a) => a.enabled)) {
        const searchable = a.catalogs.filter(
          (c) => accepts(c.type) && c.extra?.some((x) => x.name === "search"),
        );
        const types = new Set<string>();
        for (const c of searchable) {
          if (types.has(c.type)) continue;
          types.add(c.type);
          jobs.push({
            name: a.name + " · " + c.type,
            run: () => addonCatalog(a, c, q, signal),
          });
        }
      }
      for (const [type, name] of [
        ["anime", "MAL / Kitsu"],
        ["paper", "Crossref"],
        ["book", "Open Library"],
      ]) {
        if (accepts(type))
          jobs.push({
            name,
            run: async () => (await searchProvider(type, q, signal)).items,
          });
      }
      sources.slice(1).forEach(addManga);
      for (const source of [
        "standardebooks",
        "archive",
        "arxiv",
        "europepmc",
        "openalex",
      ]) {
        if (
          accepts(
            ["standardebooks", "archive"].includes(source) ? "book" : "paper",
          )
        )
          jobs.push({
            name: source,
            run: async () =>
              (
                await api<{ items: Media[] }>(
                  "/catalogs?" + new URLSearchParams({ source, q }),
                  { signal },
                )
              ).items,
          });
      }
    }
    if (restoring) {
      for (let i = jobs.length - 1; i >= 0; i--) {
        const status = states[jobs[i].name];
        if (status && status !== "Searching…") jobs.splice(i, 1);
      }
    }
    setStates({
      ...(restoring ? states : {}),
      ...Object.fromEntries(jobs.map((j) => [j.name, "Searching…"])),
    });
    let next = 0;
    const worker = async () => {
      while (!signal.aborted) {
        const j = jobs[next++];
        if (!j) return;
        try {
          const result = (await j.run()).filter(
            (m) =>
              m &&
              typeof m.title === "string" &&
              typeof m.id === "string" &&
              accepts(m.kind),
          );
          if (g !== generation.current) return;
          setItems((v) => {
            const map = new Map(v.map((m) => [m.id + "@" + m.source, m]));
            result.forEach((m) => map.set(m.id + "@" + m.source, m));
            return [...map.values()].slice(0, 1000);
          });
          setStates((v) => ({ ...v, [j.name]: result.length + " editions" }));
        } catch (e) {
          if (g === generation.current)
            setStates((v) => ({
              ...v,
              [j.name]: "Unavailable · " + (e as Error).message,
            }));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, worker));
    if (g === generation.current) {
      setBusy(false);
      setComplete(true);
    }
  }
  useEffect(() => {
    if (committed && !complete)
      void search(
        committed,
        kind,
        items.length > 0 || Object.keys(states).length > 0,
      );
    return () => {
      generation.current++;
      controller.current?.abort();
    };
  }, []);
  const groups = new Map<string, Media[]>();
  const entries = new Map(app.entries.map((e) => [e.media.id, e]));
  const rank = (m: Media) => {
    const e = entries.get(m.id);
    return (
      (e?.reader || e?.position ? 8 : 0) +
      (e?.offline ||
      m.localFile ||
      m.mangaSource === "mochi" ||
      m.textUrl?.startsWith("/assets/")
        ? 4
        : 0) +
      (m.mangaSource || m.textUrl || m.addonId ? 2 : 0) +
      (e ? 1 : 0)
    );
  };
  for (const m of items) {
    const key = titleKey(m);
    const list = groups.get(key);
    if (list) list.push(m);
    else groups.set(key, [m]);
  }
  const ranked = [...groups.entries()]
    .map(([key, editions]) => {
      editions.sort((a, b) => rank(b) - rank(a));
      const first = editions[0];
      const term = titleKey({ ...first, title: committed }).split(":")[1];
      const title = key.split(":")[1];
      return {
        key,
        editions,
        score:
          (title === term ? 100 : title.includes(term) ? 30 : 0) + rank(first),
      };
    })
    .sort((a, b) => b.score - a.score);
  const statesList = Object.entries(states),
    unavailable = statesList.filter(([, v]) =>
      v.startsWith("Unavailable"),
    ).length;
  const starter = catalog
    .filter((m) => !kind || kind === m.kind)
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, 4);
  return (
    <>
      <div
        className="category-tabs search-kinds"
        role="group"
        aria-label="Search format"
      >
        {[["", "All"], ...Object.entries(kindLabels)].map(([k, label]) => (
          <button
            key={k}
            className={kind === k ? "active" : ""}
            aria-pressed={kind === k}
            onClick={() => {
              if (k !== kind) void search(query, k);
            }}
          >
            <FormatStamp kind={k} />
            {label}
          </button>
        ))}
      </div>
      <form
        className="discover-search"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <Search size={20} />
        <input
          type="search"
          aria-label="Search all sources"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          required
          maxLength={150}
          placeholder={
            kind === "manga"
              ? "Find manga or manhwa…"
              : "A title, author or idea…"
          }
        />
        <button className="button primary">
          {busy ? "Search this instead" : kind ? "Search" : "Search everywhere"}
        </button>
        {busy && (
          <button className="button" type="button" onClick={cancel}>
            Cancel search
          </button>
        )}
      </form>
      {!committed && (
        <section className="search-start">
          <div className="shelf-options">
            <h2>{kind === "manga" ? "Manga & manhwa" : "From your shelves"}</h2>
            <button
              className="text-link"
              onClick={() =>
                app.navigate(
                  kind === "manga"
                    ? "/manga"
                    : withParams("/explore", { kind }),
                )
              }
            >
              {kind === "manga"
                ? "Browse by manga source"
                : "Browse popular titles"}{" "}
              →
            </button>
          </div>
          <div className="media-grid home-grid">
            {starter.map((m) => (
              <MediaCard
                key={m.id}
                media={m}
                entry={entries.get(m.id)}
                onOpen={app.setSelected}
                onAdd={app.add}
              />
            ))}
          </div>
        </section>
      )}
      {committed && (
        <div className="search-feedback">
          <p role="status">
            {groups.size} titles{" "}
            {busy
              ? " · Searching…"
              : statesList.some(([, v]) => v === "Cancelled")
                ? " · Cancelled"
                : ""}
          </p>
          {statesList.length > 0 && (
            <details>
              <summary>
                Sources · {statesList.length}
                {unavailable ? " · " + unavailable + " unavailable" : ""}
              </summary>
              <div className="source-search-status">
                {statesList.map(([name, state]) => (
                  <span className="pill" key={name}>
                    {name} · {state}
                  </span>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
      {!app.online && (
        <p>Offline search covers your library and included titles.</p>
      )}
      <div className="edition-groups">
        {ranked.slice(0, limit).map(({ key, editions }) => {
          const main = editions[0];
          const row = (m: Media, i: number) => {
            const e = entries.get(m.id),
              action = actionLabel(m, e);
            return (
              <div className="edition-choice" key={m.id + "@" + m.source}>
                <div>
                  <strong>{m.source}</strong>
                  <p>
                    {kindLabels[m.kind]}
                    {m.year ? " · " + m.year : ""}
                    {m.mangaSource || m.textUrl || m.localFile
                      ? " · Reader available"
                      : action === "Find editions"
                        ? " · Metadata"
                        : ""}
                    {e?.offline ? " · On this device" : ""}
                  </p>
                </div>
                <div className="edition-actions">
                  {action !== "Find editions" && (
                    <button
                      className="button primary"
                      onClick={() => app.resume(m)}
                    >
                      {action}
                    </button>
                  )}
                  <button className="button" onClick={() => app.setSelected(m)}>
                    Edition details
                  </button>
                  {i > 0 && (
                    <button
                      className="text-link"
                      onClick={() => {
                        const canonical = discussionWork(
                          editions[0],
                          app.workspace.editionLinks,
                        );
                        app.setWorkspace((w) => ({
                          ...w,
                          editionLinks: {
                            ...w.editionLinks,
                            [m.id]: canonical,
                            [editions[0].id]: canonical,
                          },
                        }));
                        app.toast("Editions share one discussion ♡");
                      }}
                    >
                      Link to this work
                    </button>
                  )}
                </div>
              </div>
            );
          };
          return (
            <article className="edition-result" key={key}>
              <button
                className="cover-button"
                data-title-id={main.id}
                onClick={() => app.setSelected(main)}
                aria-label={"Open " + main.title}
              >
                <Cover media={main} />
              </button>
              <div>
                <h3>{main.title}</h3>
                {row(main, 0)}
                {editions.length > 1 && (
                  <details>
                    <summary>
                      {editions.length - 1} other{" "}
                      {editions.length === 2 ? "edition" : "editions"}
                    </summary>
                    {editions.slice(1).map((m, i) => row(m, i + 1))}
                  </details>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {groups.size > limit && (
        <button className="button" onClick={() => setLimit((n) => n + 24)}>
          Show more titles
        </button>
      )}
      {!busy && committed && complete && !items.length && (
        <div className="reader-notice">
          <h3>No editions found yet ✿</h3>
          <p>Try an alternate title or check the source status above.</p>
          {kind && (
            <button className="button" onClick={() => void search(query, "")}>
              Search all formats
            </button>
          )}{" "}
          <button className="button" onClick={() => app.navigate("/sources")}>
            Manage sources
          </button>
        </div>
      )}
    </>
  );
}
