import { useEffect, useState } from "react";

function isNativeAndroid() {
  if (typeof window === "undefined") return false;
  const preview = (
    window as Window & { mochiPreviewIntro?: boolean }
  ).mochiPreviewIntro;
  if (preview === true) return true;
  const capacitor = (
    window as Window & {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        getPlatform?: () => string;
      };
    }
  ).Capacitor;
  if (!capacitor) return false;
  const platform =
    typeof capacitor.getPlatform === "function"
      ? capacitor.getPlatform()
      : "";
  const native =
    typeof capacitor.isNativePlatform === "function"
      ? capacitor.isNativePlatform()
      : false;
  return (
    platform === "android" ||
    (native && /Android/i.test(navigator.userAgent || ""))
  );
}

/**
 * A cozy launch veil for the Android shell. It animates the Mochi lockup in,
 * holds for a beat, then fades away so the app appears underneath.
 */
export function KawaiiIntro() {
  const [visible, setVisible] = useState(() => {
    if (!isNativeAndroid()) return false;
    // The launch veil is a light sakura greeting. Never show it in the dark
    // theme, where a pink flash is jarring and hides the midnight splash.
    try {
      const prefs = JSON.parse(
        localStorage.getItem("mochi.preferences") || "{}",
      ) as { theme?: string };
      if (
        prefs.theme === "midnight" ||
        document.documentElement.dataset.theme === "midnight"
      )
        return false;
      if (sessionStorage.getItem("mochi.intro.seen") === "1") return false;
      sessionStorage.setItem("mochi.intro.seen", "1");
    } catch {}
    return true;
  });
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const reduced =
      typeof matchMedia === "function" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches;
    const leaveTimer = window.setTimeout(
      () => setLeaving(true),
      reduced ? 600 : 1500,
    );
    const doneTimer = window.setTimeout(
      () => setVisible(false),
      reduced ? 820 : 1950,
    );
    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(doneTimer);
    };
  }, [visible]);
  function skip() {
    setLeaving(true);
    window.setTimeout(() => setVisible(false), 360);
  }
  if (!visible) return null;
  return (
    <div
      className={"kawaii-intro" + (leaving ? " leaving" : "")}
      role="status"
      aria-label="Mochi"
      onClick={skip}
    >
      <div className="kawaii-bloom kawaii-bloom-one" aria-hidden="true" />
      <div className="kawaii-bloom kawaii-bloom-two" aria-hidden="true" />
      <div className="kawaii-sparkles" aria-hidden="true">
        <span>✦</span>
        <span>♡</span>
        <span>✿</span>
        <span>✦</span>
        <span>♡</span>
        <span>✧</span>
      </div>
      <div className="kawaii-lockup">
        <div className="kawaii-brandrow">
          <img
            className="kawaii-cat"
            src="/assets/sprouts-0.webp"
            width={180}
            height={180}
            alt=""
            draggable={false}
          />
          <span className="kawaii-word">mochi</span>
        </div>
        <p className="kawaii-tagline">your little media universe</p>
      </div>
    </div>
  );
}
