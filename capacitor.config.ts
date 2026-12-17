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
  },
};
export default config;
