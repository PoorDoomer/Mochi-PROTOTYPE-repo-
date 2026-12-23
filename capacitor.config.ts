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
      launchShowDuration: 400,
      backgroundColor: "#fff6f9",
      showSpinner: false,
    },
    StatusBar: { style: "LIGHT", backgroundColor: "#fff6f9" },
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
