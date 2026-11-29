import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // In development the API is proxied, so the browser sees one origin and cookies just work.
  const proxy = { "/api/kids": { target: env.KIDS_DEV_API || "http://localhost:5001", changeOrigin: true } };
  return {
    plugins: [react()],
    server: { port: 5174, proxy },
    preview: { port: 4174, proxy },
  };
});
