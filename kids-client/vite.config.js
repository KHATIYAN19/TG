import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // In development the API is proxied, so the browser sees one origin and cookies just work.
  const proxy = { "/api/kids": { target: env.KIDS_DEV_API || "http://localhost:5001", changeOrigin: true } };
  return {
    plugins: [react()],
    // React and friends change rarely: in their own file, a new release doesn't make shoppers download them again.
    build: {
      rolldownOptions: {
        output: { codeSplitting: { groups: [{ name: "vendor", test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ }] } },
      },
    },
    server: { port: 5174, proxy },
    preview: { port: 4174, proxy },
  };
});
