import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// `npm run build` -> Supabase build (needs VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).
// `npm run build:claude` -> build that stores data in the Claude artifact database.
// `npm run build:app` -> installable phone app (PWA) that keeps all data on the phone.
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@backend": path.resolve(__dirname, `./src/lib/backend/${mode === "claude" ? "claude" : mode === "app" ? "local" : "supabase"}.ts`),
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: { outDir: mode === "claude" ? "dist-claude" : mode === "app" ? "dist-app" : "dist", assetsInlineLimit: 0 },
  test: { environment: "node" },
}));
