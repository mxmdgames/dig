import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Served from a subpath on GitHub Pages (/dig/game/), so use a relative
// base: all built asset URLs are emitted relative to the page and work
// from any subpath.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
});
