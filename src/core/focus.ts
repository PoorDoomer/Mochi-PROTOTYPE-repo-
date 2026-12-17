import { useEffect, useRef, type RefObject } from "react";
const scopes: HTMLElement[] = [];
export function useFocusScope(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  close: () => void,
  trigger?: RefObject<HTMLElement | null>,
) {
  const callback = useRef(close);
  callback.current = close;
  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    const previous =
      trigger?.current ?? (document.activeElement as HTMLElement | null);
    const controls = () =>
      [
        ...root.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
        ),
      ].filter(
        (el) => el.getClientRects().length && !el.closest("[hidden],[inert]"),
      );
    scopes.push(root);
    (
      root.querySelector<HTMLElement>("[data-initial-focus]") ||
      controls()[0] ||
      root
    ).focus();
    const key = (event: KeyboardEvent) => {
      if (scopes[scopes.length - 1] !== root) return;
      if (event.key === "Escape") {
        event.preventDefault();
        callback.current();
      }
      if (event.key === "Tab") {
        const elements = controls(),
          first = elements[0],
          last = elements[elements.length - 1];
        if (!elements.length) {
          event.preventDefault();
          root.focus();
        } else if (
          event.shiftKey &&
          (document.activeElement === first ||
            !root.contains(document.activeElement))
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            !root.contains(document.activeElement))
        ) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", key);
    return () => {
      scopes.splice(scopes.indexOf(root), 1);
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", key);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [active, ref, trigger]);
}
