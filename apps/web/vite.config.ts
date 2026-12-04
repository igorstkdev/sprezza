import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // SPREZZA_API_URL permite apontar para a API dos testes e2e (porta 3402).
    proxy: { "/api": process.env.SPREZZA_API_URL ?? "http://localhost:3401" },
  },
});
