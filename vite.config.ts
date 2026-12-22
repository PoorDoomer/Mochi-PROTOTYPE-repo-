import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/auth": "http://127.0.0.1:8787",
      "/signin-with-chatgpt": "http://127.0.0.1:8787",
      "/signout-with-chatgpt": "http://127.0.0.1:8787",
    },
  },
  build: { outDir: "dist/client" },
});
