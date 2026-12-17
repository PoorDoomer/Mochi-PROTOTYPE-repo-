import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { communitySession, sharedForum } from "./community";
import { useNavigation, type NavigateOptions } from "./navigation";
import type { Entry, Media, Preferences, Addon, User, Thread } from "./types";
import {
  storage,
  saveFile,
  removeFile,
  removeAssociatedDownloads,
} from "./storage";
import { api } from "../providers";
import { readWorkspace, resumePath, type Workspace } from "./workspace";
import { startDownloads, cancelMediaDownloads } from "./downloads";
interface State {
  entries: Entry[];
  prefs: Preferences;
  addons: Addon[];
  user: User | null;
  communityUser: Pick<User, "id" | "name"> | null;
  forumError: string;
  online: boolean;
  toast: (m: string) => void;
  notice: string;
  add: (m: Media) => void;
  update: (
    id: string,
    p: Partial<Entry> | ((entry: Entry) => Partial<Entry>),
  ) => void;
  remove: (id: string) => Promise<void>;
  setPrefs: (p: Partial<Preferences>) => void;
  setAddons: (a: Addon[]) => void;
  importFiles: (files: FileList | File[]) => Promise<void>;
  navigate: (path: string, options?: NavigateOptions) => void;
  back: (fallback: string, to?: string) => void;
  search: string;
  navigationKey: string;
  backLabel: string;
  path: string;
  selected: Media | null;
  setSelected: (m: Media | null) => void;
  threads: Thread[];
  refreshThreads: () => Promise<void>;
  adminConfigured: boolean;
  workspace: Workspace;
  setWorkspace: (
    patch: Partial<Workspace> | ((w: Workspace) => Workspace),
  ) => void;
  replaceLibrary: (entries: Entry[]) => void;
  resume: (media: Media) => void;
}
const Context = createContext<State | null>(null);
export const useApp = () => {
  const s = useContext(Context);
  if (!s) throw new Error("Mochi store missing");
  return s;
};
export function Store({ children }: { children: React.ReactNode }) {
  const navigation = useNavigation();
  const { path, navigate, selected, setSelected } = navigation;
  const [entries, setEntries] = useState<Entry[]>(storage.entries),
    [prefs, changePrefs] = useState<Preferences>(storage.prefs),
    [addons, changeAddons] = useState<Addon[]>(storage.addons),
    [user, setUser] = useState<User | null>(null),
    [online, setOnline] = useState(navigator.onLine),
    [notice, notify] = useState(""),
    [threads, setThreads] = useState<Thread[]>([]),
    [adminConfigured, setAdminConfigured] = useState(false);
  const [forumError, setForumError] = useState("");
  const [session, setSession] = useState(communitySession);
  const [remote, setRemote] = useState(sharedForum);
  useEffect(() => {
    const update = () => {
      setSession(communitySession());
      setRemote(sharedForum());
      setThreads([]);
      void refreshThreads();
    };
    window.addEventListener("mochi:community-session", update);
    const id = session
      ? window.setTimeout(update, Math.max(0, session.expires - Date.now()))
      : undefined;
    return () => {
      window.removeEventListener("mochi:community-session", update);
      clearTimeout(id);
    };
  }, [session]);
  const [workspace, changeWorkspace] = useState(readWorkspace);
  useEffect(() => {
    startDownloads();
    const done = (e: Event) =>
      setEntries((v) =>
        v.map((x) =>
          x.media.id === (e as CustomEvent).detail
            ? { ...x, offline: true }
            : x,
        ),
      );
    window.addEventListener("mochi:downloaded", done);
    const storageError = (e: Event) =>
      notify((e as CustomEvent<string>).detail);
    window.addEventListener("mochi:storage-error", storageError);
    return () => {
      window.removeEventListener("mochi:downloaded", done);
      window.removeEventListener("mochi:storage-error", storageError);
    };
  }, []);
  useEffect(() => {
    try {
      storage.save("workspace", workspace);
    } catch (e) {
      notify((e as Error).message);
    }
  }, [workspace]);
  useEffect(() => {
    try {
      storage.save("library", entries);
    } catch (e) {
      notify((e as Error).message);
    }
  }, [entries]);
  useEffect(() => {
    try {
      storage.save("preferences", prefs);
    } catch (e) {
      notify((e as Error).message);
    }
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.dataset.density = prefs.density;
    document.documentElement.dataset.cardSize = prefs.cardSize;
    document.documentElement.dataset.motion = prefs.reducedMotion
      ? "reduced"
      : "full";
    document.documentElement.style.fontSize = prefs.fontSize + "px";
    document.documentElement.style.setProperty(
      "--custom-radius",
      prefs.roundness + "px",
    );
    document.documentElement.style.setProperty(
      "--custom-accent",
      /^#[a-f0-9]{6}$/i.test(prefs.accent) ? prefs.accent : "",
    );
  }, [prefs]);
  useEffect(() => {
    try {
      storage.save("addons", addons);
    } catch (e) {
      notify((e as Error).message);
    }
  }, [addons]);
  const forumRequest = useRef<AbortController | null>(null);
  const refreshThreads = useCallback(async () => {
    forumRequest.current?.abort();
    const request = (forumRequest.current = new AbortController());
    try {
      const r = await api<{ threads: Thread[] }>("/forum", {
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      setThreads(r.threads);
      setForumError("");
    } catch {
      if (!request.signal.aborted)
        setForumError(
          "The forum couldn’t be reached. Your drafts are still here.",
        );
    }
  }, []);
  useEffect(() => {
    let active = true;
    const identity = () =>
      api<{ user: User | null; adminConfigured: boolean }>("/session")
        .then((r) => {
          if (active) {
            setUser(r.user);
            setAdminConfigured(r.adminConfigured);
          }
        })
        .catch(() => {});
    void identity();
    void refreshThreads();
    const on = () => {
        setOnline(true);
        void identity();
        void refreshThreads();
      },
      off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    if ("serviceWorker" in navigator && import.meta.env.PROD)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => {
      active = false;
      forumRequest.current?.abort();
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(""), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  const add = (m: Media) => {
    if (entries.some((e) => e.media.id === m.id)) {
      notify("Already tucked into your library ♡");
      return;
    }
    setEntries((v) =>
      v.some((e) => e.media.id === m.id)
        ? v
        : [
            ...v,
            {
              media: m,
              progress: 0,
              shelf: "Planned",
              favorite: false,
              addedAt: new Date().toISOString(),
            },
          ],
    );
    notify("Added to your library ♡");
  };
  const update = (
    id: string,
    patch: Partial<Entry> | ((entry: Entry) => Partial<Entry>),
  ) =>
    setEntries((v) => {
      let changed = false;
      const next = v.map((e) => {
        if (e.media.id !== id) return e;
        const p = typeof patch === "function" ? patch(e) : patch;
        if (
          Object.entries(p).some(([k, value]) => e[k as keyof Entry] !== value)
        ) {
          changed = true;
          return { ...e, ...p, updatedAt: new Date().toISOString() };
        }
        return e;
      });
      return changed ? next : v;
    });
  async function importFiles(files: FileList | File[]) {
    let count = 0;
    for (const f of Array.from(files)) {
      const ext = f.name.split(".").pop()?.toLowerCase() || "";
      if (!["epub", "pdf", "txt", "cbz", "mp4", "webm"].includes(ext)) {
        notify("Supported files: EPUB, PDF, TXT, CBZ, MP4, and WebM.");
        continue;
      }
      if (f.size > 100 * 1024 * 1024) {
        notify(f.name + " exceeds the 100 MB file limit.");
        continue;
      }
      const id = "local:" + crypto.randomUUID();
      try {
        await saveFile(id, f);
      } catch {
        notify(
          "Couldn’t save " +
            f.name +
            ". Free some device storage and try again.",
        );
        continue;
      }
      const media: Media = {
        id,
        title: f.name.replace(/\.[^.]+$/, ""),
        creator: "Your local collection",
        kind: ["mp4", "webm"].includes(ext)
          ? "movie"
          : ext === "cbz"
            ? "manga"
            : "book",
        cover: "",
        year: new Date().getFullYear(),
        description:
          "Imported from your device. Stored locally for offline reading.",
        tags: ["Local file", "Offline"],
        source: "Local files",
        total: 100,
        unit: "%",
        localFile: true,
        fileType: ext,
      };
      setEntries((v) => [
        ...v,
        {
          media,
          progress: 0,
          shelf: "Planned",
          favorite: false,
          offline: true,
          addedAt: new Date().toISOString(),
        },
      ]);
      count++;
    }
    if (count)
      notify(
        count +
          " file" +
          (count > 1 ? "s" : "") +
          " added. Ready for offline adventures ♡",
      );
  }
  return (
    <Context.Provider
      value={{
        ...navigation,
        entries,
        prefs,
        addons,
        user,
        communityUser: remote ? (session?.user ?? null) : user,
        forumError,
        online,
        toast: notify,
        notice,
        add,
        update,
        remove: async (id) => {
          try {
            cancelMediaDownloads(id);
            await removeFile(id);
            await removeAssociatedDownloads(id);
            setEntries((v) => v.filter((e) => e.media.id !== id));
            changeWorkspace((w) => ({
              ...w,
              deleted: { ...w.deleted, [id]: new Date().toISOString() },
            }));
            notify("Removed from this device.");
          } catch {
            notify(
              "Couldn’t remove the downloaded files. Try again after reloading.",
            );
          }
        },
        setPrefs: (p) => changePrefs((v) => ({ ...v, ...p })),
        setAddons: changeAddons,
        importFiles,
        navigate,
        path,
        selected,
        setSelected,
        threads,
        refreshThreads,
        adminConfigured,
        workspace,
        setWorkspace: (p) =>
          changeWorkspace((w) =>
            typeof p === "function" ? p(w) : { ...w, ...p },
          ),
        replaceLibrary: setEntries,
        resume: (media) => {
          const entry = entries.find((e) => e.media.id === media.id);
          const path = resumePath(media, entry);
          if (path.startsWith("/read/")) {
            if (!entry) add(media);
            else update(media.id, { lastOpenedAt: new Date().toISOString() });
          }
          notify("");
          navigate(path, { focusTitle: media.id });
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
