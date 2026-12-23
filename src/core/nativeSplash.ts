import { Capacitor } from "@capacitor/core";

let hidden = false;

/**
 * Native splash is held (launchAutoHide: false) until React has committed its
 * first frame, so the WebView never flashes an unstyled or wrong-theme screen.
 */
export function hideNativeSplash(delayMs = 0): void {
  let native = false;
  try {
    native =
      Capacitor.isNativePlatform() &&
      (Capacitor.getPlatform() === "android" ||
        Capacitor.getPlatform() === "ios");
  } catch {
    native = false;
  }
  if (!native) return;
  const run = () => {
    if (hidden) return;
    hidden = true;
    void import("@capacitor/splash-screen")
      .then(({ SplashScreen }) =>
        SplashScreen.hide({ fadeOutDuration: 0 }).catch(() => {}),
      )
      .catch(() => {});
  };
  if (delayMs > 0) window.setTimeout(run, delayMs);
  else
    requestAnimationFrame(() =>
      requestAnimationFrame(() => window.setTimeout(run, 0)),
    );
}
