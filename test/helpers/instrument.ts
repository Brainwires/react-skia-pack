/* eslint-disable @typescript-eslint/no-explicit-any */
// CanvasKit instrumentation for smoke tests:
// - a Canvas proxy that flags every non-finite numeric argument (including
//   numbers inside typed arrays and the bounds of Path arguments);
// - a CanvasKit proxy that tracks every Paint / PathBuilder / Path / Font and
//   every *.Make* factory result (TextBlob, Shader, MaskFilter, ImageFilter,
//   ColorFilter, PathEffect) created through it, so a frame can assert that
//   all of them were deleted (zero net leaks).
import type { Canvas, CanvasKit } from "canvaskit-wasm"

const isNumArray = (v: unknown): v is ArrayLike<number> =>
  ArrayBuffer.isView(v) || (Array.isArray(v) && v.every((x) => typeof x === "number"))

/** Description of the first non-finite number in `value`, or null. */
export function findNonFinite(value: unknown, where: string): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? null : `${where}=${value}`
  if (isNumArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (typeof value[i] === "number" && !Number.isFinite(value[i])) return `${where}[${i}]=${value[i]}`
    }
    return null
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const r = findNonFinite(value[i], `${where}[${i}]`)
      if (r) return r
    }
  }
  return null
}

interface Tracked {
  obj: any
  kind: string
}

export interface FactoryCall {
  kind: string
  method: string
  args: unknown[]
}

export interface Tracker {
  violations: string[]
  /** Every ck.<Namespace>.Make* call made through the instrumented ck. */
  factoryCalls: FactoryCall[]
  counts: Record<string, number>
  add<T>(obj: T, kind: string): T
  /** Tracked objects that are still alive, grouped by kind. */
  leaks(): Record<string, number>
  /** Tracked objects still alive. */
  alive(): Tracked[]
  /** Deletes anything left over so one case cannot exhaust WASM memory for the next. */
  cleanup(): void
}

export function createTracker(): Tracker {
  const tracked: Tracked[] = []
  const counts: Record<string, number> = {}
  const isAlive = ({ obj }: Tracked) => {
    try {
      return typeof obj.isDeleted === "function" ? !obj.isDeleted() : false
    } catch {
      return false
    }
  }
  return {
    violations: [],
    factoryCalls: [],
    counts,
    add(obj, kind) {
      if (obj && typeof obj === "object") {
        tracked.push({ obj, kind })
        counts[kind] = (counts[kind] ?? 0) + 1
      }
      return obj
    },
    alive() {
      return tracked.filter(isAlive)
    },
    leaks() {
      const byKind: Record<string, number> = {}
      for (const t of tracked.filter(isAlive)) byKind[t.kind] = (byKind[t.kind] ?? 0) + 1
      return byKind
    },
    cleanup() {
      for (const t of tracked.filter(isAlive)) {
        try {
          t.obj.delete()
        } catch {
          // already gone
        }
      }
      tracked.length = 0
    }
  }
}

function checkArgs(tracker: Tracker, method: string, args: unknown[]) {
  args.forEach((arg: any, i) => {
    const bad = findNonFinite(arg, `${method}.arg${i}`)
    if (bad) tracker.violations.push(bad)
    // Paths: the coordinates live inside the object, so check its bounds.
    if (arg && typeof arg === "object" && typeof arg.getBounds === "function" && typeof arg.isEmpty === "function") {
      const badBounds = findNonFinite(Array.from(arg.getBounds() as Float32Array), `${method}.arg${i}.bounds`)
      if (badBounds) tracker.violations.push(badBounds)
    }
  })
}

export interface CanvasCall {
  method: string
  args: unknown[]
  /** Tight bounds [l, t, r, b] of the first Path argument, read at call time (Paths are usually deleted right after). */
  pathBounds?: number[]
}

const isPathLike = (arg: any) =>
  !!arg && typeof arg === "object" && typeof arg.getBounds === "function" && typeof arg.isEmpty === "function"

/** Canvas proxy: validates every numeric argument and records every call. */
export function instrumentCanvas(canvas: Canvas, tracker: Tracker, calls: CanvasCall[] = []): Canvas {
  return new Proxy(canvas, {
    get(target, prop) {
      const v = (target as any)[prop]
      if (typeof v !== "function") return v
      return (...args: unknown[]) => {
        checkArgs(tracker, `canvas.${String(prop)}`, args)
        const path = args.find(isPathLike) as any
        calls.push({
          method: String(prop),
          args,
          ...(path ? { pathBounds: Array.from((path.computeTightBounds?.() ?? path.getBounds()) as Float32Array) } : {})
        })
        return v.apply(target, args)
      }
    }
  })
}

const VALIDATED_PAINT_METHODS = ["setColor", "setColorComponents", "setStrokeWidth", "setAlphaf", "setStrokeMiter"]
const PATH_BUILDER_SKIP = new Set(["constructor", "delete", "isDeleted", "detachAndDelete", "detach", "snapshot", "clone"])

function wrapMethods(obj: any, tracker: Tracker, kind: string, methods: Iterable<string>) {
  for (const m of methods) {
    const fn = obj[m]
    if (typeof fn !== "function") continue
    obj[m] = (...args: unknown[]) => {
      checkArgs(tracker, `${kind}.${m}`, args)
      return fn.apply(obj, args)
    }
  }
}

function methodNames(proto: object | null): string[] {
  const names = new Set<string>()
  while (proto && proto !== Object.prototype) {
    for (const k of Object.getOwnPropertyNames(proto)) names.add(k)
    proto = Object.getPrototypeOf(proto)
  }
  return [...names]
}

const FACTORY_NAMESPACES = ["TextBlob", "Shader", "MaskFilter", "ImageFilter", "ColorFilter", "PathEffect"] as const

/** ck proxy: tracks object lifetimes and validates Paint / PathBuilder numeric input. */
export function instrumentCanvasKit(ck: CanvasKit, tracker: Tracker): CanvasKit {
  const kit = ck as any
  const trackPath = (p: any) => tracker.add(p, "Path")

  function Paint(...a: any[]) {
    const p = tracker.add(new kit.Paint(...a), "Paint")
    wrapMethods(p, tracker, "Paint", VALIDATED_PAINT_METHODS)
    return p
  }
  function PathBuilder(...a: any[]) {
    const b = tracker.add(new kit.PathBuilder(...a), "PathBuilder")
    wrapMethods(
      b,
      tracker,
      "PathBuilder",
      methodNames(Object.getPrototypeOf(b)).filter((m) => !PATH_BUILDER_SKIP.has(m))
    )
    for (const m of ["detachAndDelete", "detach", "snapshot"]) {
      const fn = b[m]
      if (typeof fn === "function") b[m] = (...args: unknown[]) => trackPath(fn.apply(b, args))
    }
    return b
  }
  function Font(...a: any[]) {
    return tracker.add(new kit.Font(...a), "Font")
  }
  const wrapFactory = (ns: any, kind: string) =>
    new Proxy(ns, {
      get(target, prop) {
        const v = target[prop]
        if (typeof v === "function" && /^Make/.test(String(prop))) {
          return (...args: unknown[]) => {
            checkArgs(tracker, `${kind}.${String(prop)}`, args)
            tracker.factoryCalls.push({ kind, method: String(prop), args })
            return tracker.add(v.apply(target, args), kind)
          }
        }
        return v
      }
    })
  const factories: Record<string, unknown> = {}
  for (const ns of FACTORY_NAMESPACES) if (kit[ns]) factories[ns] = wrapFactory(kit[ns], ns)

  return new Proxy(kit, {
    get(target, prop) {
      switch (prop) {
        case "Paint":
          return Paint
        case "PathBuilder":
          return PathBuilder
        case "Font":
          return Font
        default:
          if (typeof prop === "string" && prop in factories) return factories[prop]
          return target[prop]
      }
    }
  }) as CanvasKit
}
