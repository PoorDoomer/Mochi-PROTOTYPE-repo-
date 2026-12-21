import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/**
 * Reading-safe slide-over panel: stays above the reader chrome without
 * disturbing page scroll, and closes on Escape/backdrop without leaking the
 * key to the reader's own shortcut handler.
 */
export function ReaderDrawer({
  title,
  label,
  onClose,
  children,
  className = "",
}: {
  title: string;
  label?: string;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <div
      className="reader-drawer-backdrop"
      data-reader-drawer
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panel}
        className={"reader-drawer " + className}
        role="dialog"
        aria-modal="true"
        aria-label={label || title}
      >
        <header className="reader-drawer-head">
          <div>
            <span className="reader-drawer-kicker">Mochi reader</span>
            <h2>{title}</h2>
          </div>
          <button
            ref={closeButton}
            type="button"
            className="icon-button"
            aria-label={"Close " + (label || title)}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <div className="reader-drawer-body">{children}</div>
      </aside>
    </div>
  );
}
