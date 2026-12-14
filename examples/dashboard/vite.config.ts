import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    exclude: ["@brainwires/react-skia-pack"]
  },
  build: {
    rollupOptions: {
      // Two pages: the dashboard and a test page with 30+ canvases for the
      // WebGL budget / context-loss fallback (served at /stress/).
      input: {
        main: "index.html",
        stress: "stress/index.html"
      }
    }
  }
})
