import { readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { defineConfig } from "tsup"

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

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "charts/index": "src/charts/index.ts",
    "widgets/index": "src/widgets/index.ts",
    "primitives/index": "src/primitives/index.ts",
    "utils/index": "src/utils/index.ts"
  },
  format: ["cjs", "esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: true,
  // No `treeshake: true`: it routes output through rollup, which strips the
  // "use client" directive. esbuild already tree-shakes ESM output.
  external: ["react", "react-dom", "canvaskit-wasm"],
  esbuildOptions(options) {
    options.banner = {
      js: USE_CLIENT
    }
  },
  async onSuccess() {
    await ensureUseClientFirst("dist")
  }
})
