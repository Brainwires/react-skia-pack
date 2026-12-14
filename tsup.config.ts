import { readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { defineConfig, type Options } from "tsup"

const USE_CLIENT = '"use client";'

async function listJsFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = await Promise.all(
    entries.map((entry) => {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) return listJsFiles(full)
      return /\.(c|m)?js$/.test(entry.name) ? [full] : []
    })
  )
  return files.flat()
}

/**
 * The esbuild banner puts `"use client";` first in every output, but tsup's
 * CJS code-splitting pass (sucrase) prepends `"use strict";Object.defineProperty(...)`
 * in front of it, which pushes it out of the directive prologue. Move it back to
 * the very start of line 1. This only reorders text within line 1 (total length is
 * unchanged), so line numbers and every source-map mapping after the moved segment
 * remain valid.
 */
async function ensureUseClientFirst(outDir: string): Promise<void> {
  for (const file of await listJsFiles(outDir)) {
    if (isServerSafeOutput(outDir, file)) continue
    const code = await readFile(file, "utf8")
    if (code.startsWith(USE_CLIENT)) continue
    const firstLineEnd = code.indexOf("\n") === -1 ? code.length : code.indexOf("\n")
    const idx = code.indexOf(USE_CLIENT)
    if (idx === -1 || idx > firstLineEnd) {
      throw new Error(`"use client" banner missing from line 1 of ${file}`)
    }
    const fixed = USE_CLIENT + code.slice(0, idx) + code.slice(idx + USE_CLIENT.length)
    await writeFile(file, fixed)
  }
}

/**
 * Entries without React: built separately, without the "use client" banner,
 * so Server Components can call them (e.g. scales or colors for SSR markup).
 * They must not import React or the client entries' modules.
 */
const SERVER_SAFE_ENTRIES = {
  "primitives/index": "src/primitives/index.ts",
  "utils/index": "src/utils/index.ts"
}

function isServerSafeOutput(outDir: string, file: string): boolean {
  return Object.keys(SERVER_SAFE_ENTRIES).some((name) => file.startsWith(join(outDir, name) + "."))
}

async function ensureNoUseClient(outDir: string): Promise<void> {
  for (const name of Object.keys(SERVER_SAFE_ENTRIES)) {
    for (const ext of [".js", ".mjs"]) {
      const file = join(outDir, name + ext)
      const code = await readFile(file, "utf8")
      if (code.includes(USE_CLIENT) || /\brequire\("react"\)|from "react"/.test(code)) {
        throw new Error(`${file} must stay server-safe (no "use client", no React import)`)
      }
    }
  }
}

const shared: Options = {
  format: ["cjs", "esm"],
  dts: true,
  sourcemap: true,
  // `npm run build` empties dist first; the two builds run in parallel
  clean: false,
  external: ["react", "react-dom", "canvaskit-wasm"]
}

export default defineConfig([
  {
    ...shared,
    entry: {
      index: "src/index.ts",
      "charts/index": "src/charts/index.ts",
      "widgets/index": "src/widgets/index.ts"
    },
    splitting: true,
    // No `treeshake: true`: it routes output through rollup, which strips the
    // "use client" directive. esbuild already tree-shakes ESM output.
    esbuildOptions(options) {
      options.banner = {
        js: USE_CLIENT
      }
    },
    async onSuccess() {
      await ensureUseClientFirst("dist")
    }
  },
  {
    ...shared,
    entry: SERVER_SAFE_ENTRIES,
    // Self-contained files: no chunks shared with (or named like) the client build's
    splitting: false,
    async onSuccess() {
      await ensureNoUseClient("dist")
    }
  }
])
