import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // index.html uses %VITE_PRODUCT_NAME%: give it a value even when no .env exists (e.g. a fresh deploy).
  process.env.VITE_PRODUCT_NAME = env.VITE_PRODUCT_NAME?.trim() || "Target Trek CA";
  // In development the API is proxied, so the browser sees one origin and cookies just work.
  const proxy = { "/api/ca": { target: env.CA_DEV_API || "http://localhost:5001", changeOrigin: true } };
  return {
    plugins: [react()],
    server: { port: 5175, strictPort: true, proxy },
    preview: { port: 4175, proxy },
  };
});
