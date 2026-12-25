import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useFocusScope } from "../core/focus";
import { useOverlayBack } from "../core/navigation";

/**
 * Reading-safe slide-over panel: stays above the reader chrome without
 * disturbing page scroll, traps focus while open, restores focus on close and
 * closes on Escape/backdrop without leaking the key to the reader's own
 * shortcut handler.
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
  const panel = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Focus trap + restore; mount-only so parent re-renders (for example each
  // keystroke in chapter search) never steal focus from the focused control.
  useFocusScope(panel, true, () => onCloseRef.current());
  useOverlayBack(true, () => onCloseRef.current());
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onCloseRef.current();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  return (
    <div
      className="reader-drawer-backdrop"
      data-reader-drawer
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        className={"reader-drawer " + className}
        role="dialog"
        aria-modal="true"
        aria-label={label || title}
        tabIndex={-1}
      >
        <header className="reader-drawer-head">
          <div>
            <span className="reader-drawer-kicker">Mochi reader</span>
            <h2>{title}</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label={"Close " + (label || title)}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <div className="reader-drawer-body">{children}</div>
      </div>
    </div>
  );
}
