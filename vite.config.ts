import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// The published app has no server and no key: its pages send the file to Shipholm's speech to text
// (api.shipholm.com/transcribe) and ask the speech service's open model list through
// /.shipholm/proxy/status. Shipholm answers only a published app's own pages, so here the dev
// server stands in for both, with a key of your own from .env.local (never committed).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "KLANG_");
  const base = (env.KLANG_BASE_URL || "https://pianissimo.autoversio.ai/v1").replace(/\/+$/, "");
  const to = (path: string) => ({
    target: base + path,
    changeOrigin: true,
    ignorePath: true,
    headers: env.KLANG_API_KEY ? { Authorization: `Bearer ${env.KLANG_API_KEY}` } : undefined,
  });
  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        "/dev/transcribe": to("/audio/transcriptions"),
        "/.shipholm/proxy/status": to("/models"),
      },
    },
  };
});
