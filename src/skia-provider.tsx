"use client"

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react"

// Types only - we load the actual library dynamically
import type { CanvasKit, Typeface } from "canvaskit-wasm"
import { registerShapingFont } from "./internal/shaping"

// Default CanvasKit path - can be overridden via props
const DEFAULT_CANVASKIT_PATH = "/wasm/canvaskit/"
const DEFAULT_MAX_WEBGL_CONTEXTS = 8

/**
 * How canvases pick their rasterizer.
 *
 * - `"auto"` (default): WebGL while fewer than `maxWebGLContexts` WebGL
 *   surfaces are alive on the page, software (CPU) afterwards.
 * - `"webgl"`: always try WebGL; fall back to software only if the browser
 *   refuses to create a context.
 * - `"software"`: always use the CPU rasterizer.
 */
export type SkiaRenderer = "auto" | "webgl" | "software"

export interface SkiaContextValue {
  canvasKit: CanvasKit | null
  typeface: Typeface | null
  isLoading: boolean
  error: Error | null
  renderer: SkiaRenderer
  maxWebGLContexts: number
}

const SkiaContext = createContext<SkiaContextValue | undefined>(undefined)

// Global state to ensure we only load CanvasKit once
let canvasKitInstance: CanvasKit | null = null
let canvasKitPromise: Promise<CanvasKit> | null = null
let defaultTypeface: Typeface | null = null

// Font bytes (per URL, fetched in parallel with CanvasKit) and the typefaces
// made from them. Failed fetches/decodes are dropped so a later mount retries.
const fontDataCache = new Map<string, Promise<ArrayBuffer>>()
const typefaceCache = new Map<string, Typeface>()

/** File name of the bundled default font, served next to canvaskit.js/.wasm. */
const DEFAULT_FONT_FILE = "Inter-Regular.ttf"

type CanvasKitInitFn = (config: { locateFile: (file: string) => string }) => Promise<CanvasKit>

function getGlobalCanvasKitInit(): CanvasKitInitFn | undefined {
  if (typeof window === "undefined") return undefined
  return (window as unknown as { CanvasKitInit?: CanvasKitInitFn }).CanvasKitInit
}

/**
 * Detect if CanvasKit is already available globally (e.g., from react-native-skia)
 */
function detectExistingCanvasKit(): CanvasKit | null {
  if (typeof window === "undefined") return null

  // Check for global CanvasKit instance (react-native-skia pattern)
  const globalCanvasKit = (window as unknown as { CanvasKit?: CanvasKit }).CanvasKit
  if (globalCanvasKit && typeof globalCanvasKit.MakeSurface === "function") {
    return globalCanvasKit
  }

  return null
}

/** CanvasKit's embedded monospace typeface (null on builds without one). */
function getDefaultTypeface(ck: CanvasKit): Typeface | null {
  if (!defaultTypeface && typeof ck.Typeface?.GetDefault === "function") {
    defaultTypeface = ck.Typeface.GetDefault()
  }
  return defaultTypeface
}

/** Starts (or reuses) the download of a font file. */
function fetchFontData(url: string): Promise<ArrayBuffer> {
  let pending = fontDataCache.get(url)
  if (!pending) {
    pending = (async () => {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.arrayBuffer()
    })()
    fontDataCache.set(url, pending)
    // Mark as handled: the error is reported once in loadTypeface().
    pending.catch(() => {})
  }
  return pending
}

/**
 * Resolves the typeface for `fontUrl`, falling back to CanvasKit's default
 * typeface (with one console.warn) when the font cannot be fetched or decoded.
 * Never rejects, so a font problem never blocks rendering.
 */
async function loadTypeface(
  ck: CanvasKit,
  fontUrl: string | null,
  fontData: Promise<ArrayBuffer> | null
): Promise<Typeface | null> {
  if (fontUrl === null) return getDefaultTypeface(ck)
  const cached = typefaceCache.get(fontUrl)
  if (cached) return cached
  fontData ??= fetchFontData(fontUrl)
  try {
    const data = await fontData
    const typeface = ck.Typeface.MakeTypefaceFromData(data)
    if (!typeface) throw new Error("CanvasKit could not decode the font data")
    typefaceCache.set(fontUrl, typeface)
    try {
      registerShapingFont(ck, typeface, data)
    } catch (err) {
      console.warn("[Skia] Text shaping unavailable; text is drawn without kerning:", err)
    }
    return typeface
  } catch (err) {
    if (fontDataCache.get(fontUrl) === fontData) fontDataCache.delete(fontUrl)
    console.warn(
      `[Skia] Failed to load font from ${fontUrl}; falling back to CanvasKit's default (monospace) typeface:`,
      err
    )
    return getDefaultTypeface(ck)
  }
}

function normalizeWasmPath(wasmPath: string): string {
  return wasmPath.endsWith("/") ? wasmPath : `${wasmPath}/`
}

/**
 * Loads CanvasKit once per page. The first call decides the `wasmPath`; later
 * calls (even with a different path) share the same in-flight promise or
 * cached instance, because only one CanvasKit module can be initialised per
 * page. A failed attempt resets the cache so the next provider mount retries.
 */
function loadCanvasKit(wasmPath: string = DEFAULT_CANVASKIT_PATH): Promise<CanvasKit> {
  // Return cached instance
  if (canvasKitInstance) {
    return Promise.resolve(canvasKitInstance)
  }

  // Check for existing CanvasKit before loading
  const existing = detectExistingCanvasKit()
  if (existing) {
    canvasKitInstance = existing
    return Promise.resolve(existing)
  }

  // Return existing promise if loading is in progress
  if (canvasKitPromise) {
    return canvasKitPromise
  }

  const path = normalizeWasmPath(wasmPath)

  const promise = new Promise<CanvasKit>((resolve, reject) => {
    const runInit = (init: CanvasKitInitFn) => {
      init({ locateFile: (file: string) => path + file })
        .then((ck) => {
          canvasKitInstance = ck
          resolve(ck)
        })
        .catch(reject)
    }

    // Check if CanvasKitInit is already loaded (from a previous script)
    const preloaded = getGlobalCanvasKitInit()
    if (preloaded) {
      runInit(preloaded)
      return
    }

    // Load the CanvasKit script from configured path
    const script = document.createElement("script")
    script.src = `${path}canvaskit.js`
    script.async = true

    script.onload = () => {
      const init = getGlobalCanvasKitInit()
      if (!init) {
        reject(new Error("CanvasKitInit not found after script load"))
        return
      }
      runInit(init)
    }

    script.onerror = () => {
      // Drop the dead tag so a retry inserts a fresh one.
      script.remove()
      reject(new Error(`Failed to load CanvasKit script from ${path}`))
    }

    document.head.appendChild(script)
  })

  canvasKitPromise = promise

  // Reset on rejection (script error or init failure) so a later provider
  // mount can retry instead of reusing a rejected promise forever.
  promise.catch(() => {
    if (canvasKitPromise === promise) {
      canvasKitPromise = null
    }
  })

  return promise
}

export interface SkiaProviderProps {
  children: ReactNode
  /**
   * Optional fallback content to display while CanvasKit is loading
   */
  fallback?: ReactNode
  /**
   * Path to the CanvasKit WASM files. A trailing slash is added if missing.
   *
   * Only one CanvasKit instance exists per page: the first provider to load
   * decides the path, and providers mounted later reuse that instance even if
   * they pass a different `wasmPath`.
   * @default "/wasm/canvaskit/"
   * @example "https://unpkg.com/canvaskit-wasm@0.42.0/bin/full/"
   */
  wasmPath?: string
  /**
   * Rasterizer policy for all canvases under this provider.
   * @default "auto"
   */
  renderer?: SkiaRenderer
  /**
   * In `"auto"` mode, the number of WebGL-backed canvases allowed on the page
   * before new canvases switch to software rendering. Browsers lose contexts
   * once roughly 16 are alive, so keep headroom for the rest of the app.
   * @default 8
   */
  maxWebGLContexts?: number
  /**
   * URL of the TTF/OTF/WOFF font used for all canvas text. It is fetched in
   * parallel with CanvasKit; the provider stays loading until both are done.
   *
   * Defaults to the Inter Regular font (SIL OFL 1.1) bundled with this
   * package and copied next to `canvaskit.js` / `canvaskit.wasm` by
   * `react-skia-pack copy-wasm`, i.e. `${wasmPath}Inter-Regular.ttf`.
   * Pass `null` to skip the download and use CanvasKit's built-in monospace
   * typeface. If the font cannot be fetched or decoded, the provider warns
   * once and falls back to that built-in typeface (rendering is not blocked).
   *
   * When `wasmPath` points at a CDN copy of canvaskit-wasm itself (e.g.
   * unpkg), the font is not there: pass `fontUrl` explicitly, or the
   * monospace fallback is used.
   * @default `${wasmPath}Inter-Regular.ttf`
   */
  fontUrl?: string | null
}

export function SkiaProvider({
  children,
  fallback,
  wasmPath = DEFAULT_CANVASKIT_PATH,
  renderer = "auto",
  maxWebGLContexts = DEFAULT_MAX_WEBGL_CONTEXTS,
  fontUrl
}: SkiaProviderProps) {
  const [canvasKit, setCanvasKit] = useState<CanvasKit | null>(null)
  const [typeface, setTypeface] = useState<Typeface | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  const normalizedWasmPath = normalizeWasmPath(wasmPath)
  const resolvedFontUrl = fontUrl === undefined ? `${normalizedWasmPath}${DEFAULT_FONT_FILE}` : fontUrl

  useEffect(() => {
    let mounted = true

    // Start the font download before awaiting CanvasKit so both load in parallel.
    const fontData =
      resolvedFontUrl === null || typefaceCache.has(resolvedFontUrl) ? null : fetchFontData(resolvedFontUrl)

    loadCanvasKit(normalizedWasmPath)
      .then(async (ck) => {
        if (!mounted) return
        const loadedTypeface = await loadTypeface(ck, resolvedFontUrl, fontData)
        if (!mounted) return
        setCanvasKit(ck)
        setTypeface(loadedTypeface)
        setError(null)
        setIsLoading(false)
      })
      .catch((err) => {
        if (mounted) {
          console.error("[Skia] Failed to load CanvasKit:", err)
          setError(err instanceof Error ? err : new Error(String(err)))
          setIsLoading(false)
        }
      })

    return () => {
      mounted = false
    }
  }, [normalizedWasmPath, resolvedFontUrl])

  const value = useMemo<SkiaContextValue>(
    () => ({ canvasKit, typeface, isLoading, error, renderer, maxWebGLContexts }),
    [canvasKit, typeface, isLoading, error, renderer, maxWebGLContexts]
  )

  if (isLoading && fallback) {
    return <>{fallback}</>
  }

  return (
    <SkiaContext.Provider value={value}>
      {children}
    </SkiaContext.Provider>
  )
}

/**
 * Access the CanvasKit context. Throws when rendered outside a `<SkiaProvider>`.
 */
export function useSkia(): SkiaContextValue {
  const context = useContext(SkiaContext)
  if (context === undefined) {
    throw new Error("useSkia must be used within a <SkiaProvider>")
  }
  return context
}

export function useCanvasKit(): CanvasKit | null {
  const { canvasKit } = useSkia()
  return canvasKit
}

export function useTypeface(): Typeface | null {
  const { typeface } = useSkia()
  return typeface
}
