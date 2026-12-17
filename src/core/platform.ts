export const isMobile = () =>
  !!(
    window as Window & { Capacitor?: { isNativePlatform: () => boolean } }
  ).Capacitor?.isNativePlatform();
export const hostedOrigin =
  "https://mochi-media-garden.poordoomer.chatgpt.site";
export const apiOrigin = () =>
  localStorage.getItem("mochi.apiOrigin") ||
  (isMobile() ? hostedOrigin : location.origin);
