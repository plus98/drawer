import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The Python server (app/server.py, port 8765) owns the API and the photos.
// In dev, Vite proxies to it; in production, it serves the built dist/.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": import.meta.dirname } },
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8765", "/processed": "http://127.0.0.1:8765" },
  },
});
