import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
} from "react";

import { routeInfo } from "./routes";
import type { Media } from "./types";
type Visit = { key: string; url: string; depth: number };
type HistoryEntry = Visit & {
  trail: Visit[];
  scroll: number;
  detail?: Media;
  focusTitle?: string;
  chapterReturn?: { url: string; distance: number };
};
export type NavigateOptions = {
  replace?: boolean;
  detail?: Media;
  focusTitle?: string;
};
// The in-reader return action goes to the originating list. Browser Back
// still traverses individual chapters and title pages in chronological order.
const isReadingStep = (url: string) => /^\/(?:read|manga\/title|title)\//.test(url);
const views = new Map<string, Record<string, unknown>>();
const scrolls = new Map<string, number>();
const limit = 48;
function remember<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  map.set(key, value);
  if (map.size > limit) map.delete(map.keys().next().value!);
}
const currentUrl = () => location.pathname + location.search;
function entry(): HistoryEntry {
  const stored = history.state?.mochi;
  if (stored?.key && stored.url === currentUrl()) return stored;
  const next = {
    key: crypto.randomUUID(),
    depth: 0,
    url: currentUrl(),
    trail: [],
    scroll: 0,
  };
  history.replaceState({ ...history.state, mochi: next }, "");
  return next;
}
function checkpoint(current: HistoryEntry) {
  if (history.state?.mochi?.key !== current.key || history.state?.mochiDialog)
    return;
  remember(scrolls, current.key, window.scrollY);
  history.replaceState(
    { ...history.state, mochi: { ...current, scroll: window.scrollY } },
    "",
  );
}
// View state is tab-local and bounded. URLs own shareable filters; IndexedDB and
// preferences own durable data. This cache never becomes a second user database.
export function useViewState<T>(name: string, initial: T | (() => T)) {
  const key = entry().key;
  const [value, set] = useState<T>(() => {
    const cached = views.get(key);
    return cached && Object.hasOwn(cached, name)
      ? (cached[name] as T)
      : typeof initial === "function"
        ? (initial as () => T)()
        : initial;
  });
  useLayoutEffect(() => {
    remember(views, key, { ...views.get(key), [name]: value });
  }, [key, name, value]);
  return [value, set] as const;
}
export function useNavigation() {
  const [visit, setVisit] = useState(entry);
  useEffect(() => {
    const old = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const scroll = () => {
      if (!history.state?.mochiDialog)
        remember(
          scrolls,
          history.state?.mochi?.key || visit.key,
          window.scrollY,
        );
    };
    const pop = () => {
      const next = entry();
      startTransition(() => setVisit(next));
    };
    const hide = () => checkpoint(entry());
    window.addEventListener("popstate", pop);
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("pagehide", hide);
    return () => {
      history.scrollRestoration = old;
      window.removeEventListener("popstate", pop);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("pagehide", hide);
    };
  }, []);
  useLayoutEffect(() => {
    // Reader positions are owned by their reader, not by page scroll history.
    const target = visit.url.startsWith("/read/")
      ? 0
      : (scrolls.get(visit.key) ?? visit.scroll);
    let finished = false;
    const stop = () => {
      finished = true;
      resize.disconnect();
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
    };
    const restore = () => {
      if (
        finished ||
        document.documentElement.scrollHeight - innerHeight < target
      )
        return;
      window.scrollTo({ top: target, behavior: "instant" });
      if (visit.focusTitle) {
        const trigger = document.querySelector<HTMLElement>(
          '[data-title-id="' + CSS.escape(visit.focusTitle) + '"]',
        );
        if (!trigger && document.querySelector(".loading-garden")) return;
        trigger?.focus({ preventScroll: true });
      }
      stop();
    };
    const resize = new ResizeObserver(restore);
    resize.observe(document.body);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("pointerdown", stop);
    window.addEventListener("keydown", stop);
    restore();
    return stop;
  }, [visit.key]);
  function navigate(path: string, options: NavigateOptions = {}) {
    const url = new URL(path, location.origin);
    if (url.origin !== location.origin)
      throw new Error("Navigation must stay inside Mochi.");
    const destination = url.pathname + url.search;
    if (destination === currentUrl()) return;
    const current = entry();
    current.focusTitle = options.focusTitle ?? options.detail?.id;
    checkpoint(current);
    const next: HistoryEntry = options.replace
      ? { ...current, url: destination, detail: options.detail }
      : {
          key: crypto.randomUUID(),
          depth: current.depth + 1,
          url: destination,
          detail: options.detail,
          chapterReturn: destination.startsWith("/read/manga/")
            ? current.url.startsWith("/manga/title/")
              ? { url: current.url, distance: 1 }
              : current.chapterReturn
                ? {
                    ...current.chapterReturn,
                    distance: current.chapterReturn.distance + 1,
                  }
                : undefined
            : undefined,
          scroll: 0,
          trail: [
            ...current.trail,
            { key: current.key, url: current.url, depth: current.depth },
          ].slice(-32),
        };
    history[
      options.replace || history.state?.mochiDialog
        ? "replaceState"
        : "pushState"
    ](
      { ...history.state, mochiDialog: undefined, mochi: next },
      "",
      destination,
    );
    startTransition(() => setVisit(next));
  }
  function back(fallback: string, to?: string) {
    const current = entry();
    if (to && current.chapterReturn?.url.split("?")[0] === to) {
      checkpoint(current);
      history.go(-current.chapterReturn.distance);
      return;
    }
    let index = current.trail.length - 1;
    if (to)
      while (
        index >= 0 &&
        (to === "@browse"
          ? isReadingStep(current.trail[index].url)
          : current.trail[index].url.split("?")[0] !== to)
      )
        index--;
    if (index >= 0) {
      checkpoint(current);
      history.go(current.trail[index].depth - current.depth);
    } else navigate(fallback);
  }

  function setSelected(media: Media | null) {
    if (!media) {
      back("/explore");
      return;
    }
    navigate("/title/" + encodeURIComponent(media.id), { detail: media });
  }
  let returnVisit: Visit | undefined;
  for (let index = visit.trail.length - 1; index >= 0; index--) {
    const candidate = visit.trail[index];
    if (!isReadingStep(candidate.url)) {
      returnVisit = candidate;
      break;
    }
  }
  const returnPath = returnVisit?.url.split("?")[0];
  const backLabel = returnPath
    ? returnPath.startsWith("/manga")
      ? "Manga sources"
      : returnPath === "/library"
        ? "Back to library"
        : "Back to " + routeInfo(returnPath).label.toLowerCase()
    : "";
  return {
    path: visit.url.split("?")[0],
    search: visit.url.includes("?")
      ? "?" + visit.url.split("?").slice(1).join("?")
      : "",
    navigationKey: visit.key,
    backLabel,
    selected: visit.detail || null,
    setSelected,
    navigate,
    back,
  };
}
export function withParams(
  path: string,
  values: Record<string, string | number | boolean | null | undefined>,
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (
      value !== "" &&
      value !== null &&
      value !== undefined &&
      value !== false
    )
      params.set(key, String(value));
  return path + (params.size ? "?" + params : "");
}

export function useUrlState<
  T extends Record<string, string | boolean | number>,
>(
  navigation: {
    path: string;
    search: string;
    navigate: (url: string, options?: NavigateOptions) => void;
  },
  defaults: T,
) {
  const [state, setState] = useState<T>(() => {
    const params = new URLSearchParams(navigation.search);
    return Object.fromEntries(
      Object.entries(defaults).map(([key, fallback]) => {
        const raw = params.get(key);
        const value =
          raw === null
            ? fallback
            : typeof fallback === "boolean"
              ? raw === "true"
              : typeof fallback === "number"
                ? Math.max(0, Math.min(10000, Math.trunc(Number(raw)) || 0))
                : raw;
        return [key, value];
      }),
    ) as T;
  });
  useLayoutEffect(() => {
    const values = Object.fromEntries(
      Object.entries(state).map(([key, value]) => [
        key,
        value === defaults[key] ? null : value,
      ]),
    );
    const url = withParams(navigation.path, values);
    if (url !== navigation.path + navigation.search)
      navigation.navigate(url, { replace: true });
  }, [state]);
  return [state, setState] as const;
}

// Generic dialogs use a transient same-URL entry. Navigation consumes that
// entry, while an ordinary dismiss returns to the untouched underlying visit.
export function useModalHistory(close: () => void) {
  const callback = useRef(close);
  callback.current = close;
  useEffect(() => {
    const id = crypto.randomUUID();
    history.pushState({ ...history.state, mochiDialog: id }, "");
    const pop = () => {
      if (history.state?.mochiDialog !== id) callback.current();
    };
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("popstate", pop);
      if (history.state?.mochiDialog === id) history.back();
    };
  }, []);
}

/**
 * Pushes a transient history entry while an in-reader overlay is open so a
 * browser Back press closes that overlay (settings, drawers, shortcuts) before
 * leaving the reader. Dismissing the overlay normally pops the transient entry.
 */
export function useOverlayBack(open: boolean, close: () => void) {
  const callback = useRef(close);
  callback.current = close;
  useEffect(() => {
    if (!open) return;
    const id = crypto.randomUUID();
    history.pushState({ ...history.state, mochiDialog: id }, "");
    const pop = () => {
      if (history.state?.mochiDialog !== id) callback.current();
    };
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("popstate", pop);
      if (history.state?.mochiDialog === id) history.back();
    };
  }, [open]);
}
