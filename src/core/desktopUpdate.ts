import { useCallback, useEffect, useRef, useState } from "react";
import type { DesktopUpdateInfo } from "./desktopBridge";

const DISMISS_KEY = "mochi.update.dismissed";
const AUTO_CHECK_MS = 6 * 60 * 60 * 1000;
const FOCUS_CHECK_MS = 60 * 60 * 1000;

export function useDesktopUpdate() {
  const bridge = typeof window === "undefined" ? undefined : window.mochiDesktop;
  const supported = typeof bridge?.checkUpdate === "function";
  const [info, setInfo] = useState<DesktopUpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [dismissedVersion, setDismissedVersion] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) || "";
    } catch {
      return "";
    }
  });
  const checkingRef = useRef(false);
  const checkedAt = useRef(0);
  const checkedRef = useRef(false);

  const check = useCallback(async (force = false) => {
    const current = window.mochiDesktop;
    if (typeof current?.checkUpdate !== "function") return;
    if (checkingRef.current) return;
    if (
      !force &&
      checkedRef.current &&
      Date.now() - checkedAt.current < FOCUS_CHECK_MS
    )
      return;
    checkingRef.current = true;
    setChecking(true);
    if (force) setCheckError("");
    try {
      const result = await current.checkUpdate({ force });
      checkedAt.current = Date.now();
      checkedRef.current = true;
      setChecked(true);
      setInfo(result);
      if (force && result?.error) setCheckError(result.error);
    } catch (error) {
      if (force)
        setCheckError(
          (error as Error).message || "Could not check for updates.",
        );
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!supported) return;
    void check();
    const timer = window.setInterval(() => void check(), AUTO_CHECK_MS);
    const onFocus = () => {
      if (!checkedRef.current || Date.now() - checkedAt.current >= FOCUS_CHECK_MS)
        void check();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [supported, check]);

  const latestVersion =
    info?.latestVersion ||
    info?.tagName?.replace(/^desktop-v/i, "") ||
    "";
  const available = !!info?.available && !!latestVersion;
  const dismissed = !!latestVersion && dismissedVersion === latestVersion;
  const dismiss = useCallback(() => {
    if (!latestVersion) return;
    setDismissedVersion(latestVersion);
    try {
      localStorage.setItem(DISMISS_KEY, latestVersion);
    } catch {}
  }, [latestVersion]);
  const open = useCallback(
    async (url?: string) => {
      const target = url || info?.downloadUrl || info?.pageUrl;
      if (!target) return;
      try {
        const current = window.mochiDesktop;
        if (current?.openUpdate) await current.openUpdate(target);
        else window.open(target, "_blank", "noopener,noreferrer");
      } catch (error) {
        setCheckError(
          (error as Error).message || "Could not open the update link.",
        );
      }
    },
    [info?.downloadUrl, info?.pageUrl],
  );
  return {
    supported,
    info,
    available,
    version: latestVersion,
    dismissed,
    checking,
    checked,
    checkError,
    check,
    dismiss,
    open,
  };
}
