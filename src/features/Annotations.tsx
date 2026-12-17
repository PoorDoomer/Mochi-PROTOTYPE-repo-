import { useState } from "react";
import { pageForOffset } from "../core/textPages";
import { useApp } from "../core/Store";
import { exportJson } from "../core/workspace";
export function Annotations({
  mediaId,
  page,
  starts,
  selection,
  onNavigate,
}: {
  mediaId: string;
  page: number;
  starts?: number[];
  selection?: () => string;
  onNavigate?: (page: number) => void;
}) {
  const app = useApp(),
    [open, setOpen] = useState(false),
    [quote, setQuote] = useState(""),
    [note, setNote] = useState(""),
    [kind, setKind] = useState<"highlight" | "note" | "bookmark">("highlight");
  const notes = app.workspace.annotations
    .filter((a) => a.mediaId === mediaId)
    .map((a) =>
      starts?.length
        ? { ...a, page: pageForOffset(starts, a.textOffset ?? a.page * 5000) }
        : a,
    );
  return (
    <section className="annotations">
      <button
        className="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Notes & bookmarks · {notes.length}
      </button>
      {open && (
        <div className="annotation-panel">
          <h2>Keep a little thought</h2>
          <p>
            Select a passage, then capture it here. Notes stay on this device
            and can be exported or synced.
          </p>
          <div className="filter-bar">
            <button
              className="button"
              onClick={() =>
                setQuote(
                  (
                    selection?.() ||
                    window.getSelection()?.toString() ||
                    ""
                  ).slice(0, 4000),
                )
              }
            >
              Use selected text
            </button>
            <select
              aria-label="Annotation type"
              value={kind}
              onChange={(e) => setKind(e.target.value as any)}
            >
              <option value="highlight">Highlight</option>
              <option value="note">Note</option>
              <option value="bookmark">Bookmark</option>
            </select>
            <button
              className="button"
              onClick={() =>
                exportJson(
                  { schemaVersion: 1, mediaId, annotations: notes },
                  "mochi-annotations.json",
                )
              }
            >
              Export annotations
            </button>
          </div>
          <label>
            Passage
            <textarea
              aria-label="Annotation passage"
              value={quote}
              onChange={(e) => setQuote(e.target.value)}
              maxLength={4000}
            />
          </label>
          <label>
            Your thought
            <textarea
              aria-label="Annotation note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={4000}
            />
          </label>
          <button
            className="button primary"
            disabled={kind !== "bookmark" && !quote.trim() && !note.trim()}
            onClick={() => {
              const date = new Date().toISOString();
              app.setWorkspace((w) => ({
                ...w,
                annotations: [
                  ...w.annotations,
                  {
                    id: crypto.randomUUID(),
                    mediaId,
                    page,
                    textOffset: starts?.[page],
                    quote,
                    note,
                    kind,
                    color: "#ffe6a1",
                    createdAt: date,
                    updatedAt: date,
                  },
                ],
              }));
              setQuote("");
              setNote("");
              app.toast(
                kind === "bookmark"
                  ? "Bookmark tucked away ♡"
                  : "Thought saved ♡",
              );
            }}
          >
            Save annotation
          </button>
          <div className="annotation-list">
            {notes.map((a) => (
              <article key={a.id}>
                <div className="row">
                  <button
                    className="text-link"
                    onClick={() => onNavigate?.(a.page)}
                  >
                    {a.kind} · Page / chapter {a.page + 1}
                  </button>
                  <button
                    className="icon-button"
                    aria-label={"Delete annotation " + a.id}
                    onClick={() =>
                      app.setWorkspace((w) => ({
                        ...w,
                        annotations: w.annotations.filter((n) => n.id !== a.id),
                        deleted: {
                          ...w.deleted,
                          ["annotation:" + a.id]: new Date().toISOString(),
                        },
                      }))
                    }
                  >
                    ×
                  </button>
                </div>
                {a.quote && <blockquote>{a.quote}</blockquote>}
                {a.note && <p>{a.note}</p>}
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
