export const isMobile = () =>
  !!(
    window as Window & { Capacitor?: { isNativePlatform: () => boolean } }
  ).Capacitor?.isNativePlatform();
const configuredHostedOrigin = (
  import.meta.env?.VITE_MOCHI_PUBLIC_ORIGIN as string | undefined
)?.replace(/\/+$/, "");
export const hostedOrigin =
  configuredHostedOrigin ||
  (typeof window !== "undefined" &&
  typeof location !== "undefined" &&
  !isMobile() &&
  !window.mochiDesktop
    ? location.origin
    : "");
export const apiOrigin = () =>
  localStorage.getItem("mochi.apiOrigin") ||
  (isMobile() ? hostedOrigin : location.origin);
