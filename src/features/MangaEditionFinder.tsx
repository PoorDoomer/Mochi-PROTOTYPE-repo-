import { useEffect, useRef, useState } from "react";
import { BookOpen, RefreshCw, Search } from "lucide-react";
import { useApp } from "../core/Store";
import { useViewState } from "../core/navigation";
import { mangaApi, mangaSources, mangaPath } from "../providers/manga";
import { exactEdition, discussionWork } from "../../shared/media-identity";
import type { Media } from "../core/types";
import { Cover } from "../components/ui";
import { Loading } from "../components/Loading";

export function MangaEditionFinder({ title }: { title: string }) {
  const app = useApp();
  const [items, setItems] = useViewState<Media[]>("matched-editions", []);
  const [states, setStates] = useViewState<Record<string, string>>(
    "edition-states",
    {},
  );
  const [complete, setComplete] = useViewState("edition-complete", false);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const original = app.entries.find(
    (e) => exactEdition(e.media, { title }) && e.media.kind === "manga",
  )?.media || { title };
  async function search() {
    request.current?.abort();
    const c = new AbortController();
    request.current = c;
    setLoading(true);
    setComplete(false);
    setItems([]);
    const sources = [
      ...mangaSources,
      ...app.workspace.mangaAddons.filter((a) => a.enabled),
    ];
    setStates(Object.fromEntries(sources.map((s) => [s.name, "Searching…"])));
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(3, sources.length) }, async () => {
        while (!c.signal.aborted) {
          const source = sources[next++];
          if (!source) return;
          try {
            const result = await mangaApi<{ items: Media[] }>(
              source.id,
              "search",
              { q: title },
              c.signal,
            );
            if (c.signal.aborted) return;
            const matches = result.items.filter(
              (m) => m.sourceId && exactEdition(original, m),
            );
            setItems((v) => [
              ...new Map(
                [...v, ...matches].map((m) => [
                  m.mangaSource + ":" + m.sourceId,
                  m,
                ]),
              ).values(),
            ]);
            setStates((v) => ({
              ...v,
              [source.name]: matches.length
                ? matches.length + " matching editions"
                : "No exact title match",
            }));
          } catch (e) {
            if (!c.signal.aborted)
              setStates((v) => ({
                ...v,
                [source.name]: "Unavailable · " + (e as Error).message,
              }));
          }
        }
      }),
    );
    if (!c.signal.aborted) {
      setLoading(false);
      setComplete(true);
    }
  }
  useEffect(() => {
    if (!complete) void search();
    return () => request.current?.abort();
  }, [title]);
  const entries = Object.entries(states);
  const answered = entries.filter(([, state]) => !state.startsWith("Unavailable")).length;
  const allUnavailable = complete && entries.length > 0 && answered === 0;
  return (
    <>
      <div className="intro-banner edition-banner">
        <div>
          <span className="eyebrow">SAME STORY, YOUR CHOICE OF EDITION</span>
          <h2>Read {title}</h2>
          <p>
            Choose the edition that feels right — each source keeps its own
            chapter list.
          </p>
        </div>
        <BookOpen size={54} strokeWidth={1} />
      </div>
      <div className="manga-results">
        {items.map((m) => (
          <button
            className="manga-result"
            key={m.mangaSource + ":" + m.sourceId}
            onClick={() => {
              if ("id" in original)
                app.setWorkspace((w) => ({
                  ...w,
                  editionLinks: {
                    ...w.editionLinks,
                    [m.id]: discussionWork(original as Media, w.editionLinks),
                  },
                }));
              app.navigate(mangaPath(m.mangaSource!, m.sourceId!));
            }}
          >
            <Cover media={m} />
            <span>
              <strong>{m.title}</strong>
              <small>{m.source} · View chapters</small>
            </span>
          </button>
        ))}
      </div>
      {loading && (
        <Loading
          label={
            items.length
              ? "Checking more editions…"
              : "Mochi is finding this exact story…"
          }
        />
      )}
      {complete && !items.length && (
        <div className="reader-notice edition-empty">
          <h3>
            {allUnavailable
              ? "The shelves are taking a little nap"
              : "No exact edition found"}
          </h3>
          <p>
            {allUnavailable
              ? "The manga sources didn't answer just now. Give it another try in a moment, or search a known alternate title."
              : "Sources sometimes use another translated title. Try a known alternate title — we never substitute an unrelated story."}
          </p>
        </div>
      )}
      <details
        className="settings-section source-results"
        open={complete && !items.length}
      >
        <summary>Source results</summary>
        <div className="source-search-status">
          {entries.map(([name, state]) => (
            <p
              key={name}
              className={
                "source-state " +
                (state.startsWith("Unavailable")
                  ? "is-error"
                  : state.includes("matching")
                    ? "is-match"
                    : state === "Searching…"
                      ? "is-searching"
                      : "")
              }
            >
              <strong>{name}</strong>
              <span>{state}</span>
            </p>
          ))}
        </div>
      </details>
      <div className="row edition-actions">
        <button
          className="button"
          disabled={loading}
          onClick={() => void search()}
        >
          <RefreshCw size={15} />
          Check sources again
        </button>
        <button
          className="button primary"
          onClick={() => app.navigate("/manga?q=" + encodeURIComponent(title))}
        >
          <Search size={15} />
          Search an alternate title
        </button>
        <button className="button subtle" onClick={() => app.back("/explore")}>
          Back to discoveries
        </button>
      </div>
    </>
  );
}
