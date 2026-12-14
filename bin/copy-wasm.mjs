#!/usr/bin/env node
// Copies the CanvasKit WASM runtime and the default font (Inter, SIL OFL 1.1)
// shipped with @brainwires/react-skia-pack into an app's static directory.
// Dependency-free.
import { copyFile, mkdir, stat } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const FILES = ["canvaskit.js", "canvaskit.wasm", "Inter-Regular.ttf", "Inter-LICENSE.txt"]
const DEFAULT_DEST = "public/wasm/canvaskit"
const SOURCE_DIR = fileURLToPath(new URL("../public/wasm/canvaskit/", import.meta.url))

const USAGE = `Usage: react-skia-pack copy-wasm [destDir]

Copies ${FILES.join(", ")} into destDir
(default: ${DEFAULT_DEST}), resolved relative to the current working
directory. Serve that directory statically and point
<SkiaProvider wasmPath="..."> at its URL (the default wasmPath is
"/wasm/canvaskit/"; the default font is loaded from the same directory).

Options:
  -h, --help   Show this help`

async function copyWasm(destArg) {
  const dest = resolve(process.cwd(), destArg ?? DEFAULT_DEST)
  await mkdir(dest, { recursive: true })
  for (const file of FILES) {
    const from = resolve(SOURCE_DIR, file)
    const to = resolve(dest, file)
    await copyFile(from, to)
    const { size } = await stat(to)
    console.log(`react-skia-pack: copied ${file} (${(size / 1024).toFixed(0)} KB) -> ${to}`)
  }
}

async function main(argv) {
  if (argv.includes("-h") || argv.includes("--help")) {
    console.log(USAGE)
    return 0
  }
  const [command, ...rest] = argv
  if (command !== "copy-wasm" || rest.length > 1) {
    console.error(command ? `Unknown or invalid command: ${argv.join(" ")}\n` : "No command given.\n")
    console.error(USAGE)
    return 1
  }
  try {
    await copyWasm(rest[0])
    return 0
  } catch (err) {
    console.error(`react-skia-pack: failed to copy CanvasKit WASM / font files: ${err instanceof Error ? err.message : err}`)
    return 1
  }
}

process.exitCode = await main(process.argv.slice(2))
