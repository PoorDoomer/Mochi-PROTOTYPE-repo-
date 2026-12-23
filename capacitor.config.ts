import type { CapacitorConfig } from "@capacitor/cli";
const config: CapacitorConfig = {
  appId: "org.mochi.mobile",
  appName: "Mochi",
  webDir: "dist/client",
  server: { androidScheme: "https" },
  android: { allowMixedContent: false },
  ios: { contentInset: "automatic", preferredContentMode: "mobile" },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      launchShowDuration: 0,
      backgroundColor: "#fcfafb",
      showSpinner: false,
    },
    StatusBar: { style: "LIGHT", backgroundColor: "#fcfafb" },
    // Edge-to-edge insets for the reader: inject --safe-area-inset-* alongside
    // env(safe-area-inset-*). Initial hint matches index.html viewport-fit=cover.
    SystemBars: {
      insetsHandling: "css",
      initialViewportFitValueHint: "cover",
      style: "LIGHT",
    },
  },
};
export default config;
