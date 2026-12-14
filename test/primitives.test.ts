/* eslint-disable @typescript-eslint/no-explicit-any */
// Primitives against real CanvasKit 0.42: path generators produce sane, finite
// geometry; PathBuilder-based helpers own and free their builders; effects
// return exactly one live object; image helpers handle edge cases.
import { afterAll, describe, expect, it, vi } from "vitest"
import type { Path } from "canvaskit-wasm"
import * as P from "../src/primitives"
import * as effects from "../src/primitives/effects"
import * as image from "../src/primitives/image"
import * as pathUtils from "../src/primitives/path-utils"
import { getCanvasKit } from "./helpers/canvaskit"
import { createTracker, instrumentCanvasKit } from "./helpers/instrument"

const ck = await getCanvasKit()

type Bounds = [number, number, number, number]
const boundsOf = (p: Path) => Array.from(p.getBounds()) as Bounds

/** Finite, non-inverted bounds; within 1.5px of `exp` when given. */
function expectSaneBounds(p: Path, exp?: Bounds) {
  const [l, t, r, b] = boundsOf(p)
  expect([l, t, r, b].every(Number.isFinite), `finite bounds ${[l, t, r, b]}`).toBe(true)
  expect(r).toBeGreaterThanOrEqual(l)
  expect(b).toBeGreaterThanOrEqual(t)
  if (exp) {
    ;[l, t, r, b].forEach((v, i) => expect(Math.abs(v - exp[i]), `bound ${i}: ${v} vs ${exp[i]}`).toBeLessThanOrEqual(1.5))
  } else {
    expect(r - l > 0 || b - t > 0).toBe(true)
  }
}

const owned: Path[] = []
function keep<T extends Path>(p: T): T {
  owned.push(p)
  return p
}
afterAll(() => {
  for (const p of owned) if (!p.isDeleted()) p.delete()
})

const pts = [{ x: 10, y: 10 }, { x: 100, y: 20 }, { x: 80, y: 90 }, { x: 20, y: 70 }]

describe("path generators", () => {
  const generators: Array<[string, () => Path, Bounds?]> = [
    ["createRoundedRectPath", () => P.createRoundedRectPath(ck, 10, 20, 100, 50, 8), [10, 20, 110, 70]],
    ["createCirclePath", () => P.createCirclePath(ck, 50, 50, 25), [25, 25, 75, 75]],
    ["createPolygonPath", () => P.createPolygonPath(ck, pts, true), [10, 10, 100, 90]],
    ["pathFromPoints", () => P.pathFromPoints(ck, pts, false), [10, 10, 100, 90]],
    ["smoothPathFromPoints", () => P.smoothPathFromPoints(ck, pts, 1, false)],
    ["smoothPathFromPoints (2 points)", () => P.smoothPathFromPoints(ck, pts.slice(0, 2)), [10, 10, 100, 20]],
    ["roundedPolygonPath", () => P.roundedPolygonPath(ck, pts, 5)],
    ["wavePath", () => P.wavePath(ck, 0, 100, 200, 20, 2), [0, 80, 200, 120]],
    ["zigzagPath", () => P.zigzagPath(ck, 0, 100, 200, 10, 8), [0, 90, 200, 110]],
    ["spiralPath", () => P.spiralPath(ck, 150, 150, 5, 50, 3)],
    ["heartPath", () => P.heartPath(ck, 100, 100, 80)],
    ["arrowPath", () => P.arrowPath(ck, 10, 10, 100, 100)],
    ["roundedRectPath (number)", () => P.roundedRectPath(ck, 10, 10, 100, 60, 10), [10, 10, 110, 70]],
    ["roundedRectPath (array)", () => P.roundedRectPath(ck, 10, 10, 100, 60, [0, 5, 10, 20]), [10, 10, 110, 70]]
  ]
  it.each(generators)("%s", (_name, make, exp) => {
    const p = keep(make())
    expect(p.isEmpty()).toBe(false)
    expectSaneBounds(p, exp)
  })

  it("createPolygonPath([]) is an empty Path", () => {
    expect(keep(P.createPolygonPath(ck, [], true)).isEmpty()).toBe(true)
  })

  it("builder helpers chain and detachAndDelete frees the builder", () => {
    const b = P.createPath(ck)
    expect(typeof b.detachAndDelete).toBe("function")
    P.moveTo(b, 0, 0)
    P.lineTo(b, 50, 0)
    P.quadTo(b, 60, 10, 50, 20)
    P.cubicTo(b, 40, 30, 10, 30, 0, 20)
    expect(P.closePath(b)).toBe(b)
    const p = keep(b.detachAndDelete())
    expect(b.isDeleted()).toBe(true)
    expectSaneBounds(p)
  })
})

describe("path operations", () => {
  const a1 = keep(P.createCirclePath(ck, 50, 50, 30))
  const a2 = keep(P.createCirclePath(ck, 80, 50, 30))

  it("combinePaths union / intersect / single / empty, inputs untouched", () => {
    expectSaneBounds(keep(P.combinePaths(ck, [a1, a2], "union")), [20, 20, 110, 80])
    expectSaneBounds(keep(P.combinePaths(ck, [a1, a2], "intersect")), [50, 24, 80, 76])
    expectSaneBounds(keep(P.combinePaths(ck, [a1])), [20, 20, 80, 80])
    expect(keep(P.combinePaths(ck, [])).isEmpty()).toBe(true)
    expect(a1.isDeleted() || a2.isDeleted()).toBe(false)
    expectSaneBounds(a1, [20, 20, 80, 80])
  })

  it("transformPath returns a transformed copy", () => {
    const sq = keep(P.pathFromPoints(ck, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], true))
    expectSaneBounds(keep(P.transformPath(ck, sq, [2, 0, 5, 0, 2, 7, 0, 0, 1])), [5, 7, 25, 27])
    expectSaneBounds(sq, [0, 0, 10, 10])
  })

  it("dashPath: simple, general (4 intervals), phase, odd intervals, on a circle", () => {
    const line = keep(P.pathFromPoints(ck, [{ x: 0, y: 0 }, { x: 100, y: 0 }]))
    const d2 = keep(P.dashPath(ck, line, [10, 10]))
    expectSaneBounds(d2, [0, 0, 90, 0])
    expect(d2.countPoints()).toBe(10) // 5 dashes
    // period 22: [0,10],[15,17],[22,32],[37,39],[44,54],[59,61],[66,76],[81,83],[88,98] = 9 segments
    expect(keep(P.dashPath(ck, line, [10, 5, 2, 5])).countPoints()).toBe(18)
    expect(Math.abs(keep(P.dashPath(ck, line, [10, 5, 2, 5], 5)).getBounds()[0])).toBeLessThan(1e-3)
    expect(keep(P.dashPath(ck, line, [10, 5, 2])).equals(line)).toBe(true)
    expectSaneBounds(keep(P.dashPath(ck, a1, [4, 4, 1, 4])))
  })

  it("PathBuilder copy constructor and arcToOval (used by sparkline / pie)", () => {
    const line = keep(P.pathFromPoints(ck, [{ x: 0, y: 0 }, { x: 100, y: 0 }]))
    const pb = new ck.PathBuilder(line)
    pb.lineTo(100, 50)
    pb.lineTo(0, 50)
    pb.close()
    const fromCopy = keep(pb.detachAndDelete())
    expect(fromCopy.countPoints()).toBe(line.countPoints() + 2)
    expectSaneBounds(fromCopy, [0, 0, 100, 50])
    expect(line.countPoints()).toBe(2)

    const pb2 = new ck.PathBuilder()
    pb2.moveTo(0, 0)
    pb2.arcToOval(ck.LTRBRect(0, 0, 10, 10), 0, 90, false)
    pb2.close()
    expect(keep(pb2.detachAndDelete()).isEmpty()).toBe(false)
  })
})

describe("draw helpers", () => {
  it("draw every shape without throwing or leaking, and paint pixels", () => {
    const surface = ck.MakeSurface(300, 300)!
    const canvas = surface.getCanvas()
    const tracker = createTracker()
    const kit = instrumentCanvasKit(ck, tracker)
    const paint = new ck.Paint()
    paint.setColor(ck.Color(255, 0, 0, 1))
    const stroke = new ck.Paint()
    stroke.setStyle(ck.PaintStyle.Stroke)
    stroke.setStrokeWidth(2)
    stroke.setColor(ck.BLACK)

    P.drawRoundedRect(canvas, kit, 5, 5, 50, 30, 5, paint)
    P.drawRoundedRectComplex(canvas, kit, 5, 5, 50, 30, [2, 4, 6, 8], paint)
    P.drawCircle(canvas, kit, 50, 50, 10, paint)
    P.drawEllipse(canvas, kit, 50, 50, 10, 5, paint)
    P.drawPolygon(canvas, kit, 100, 100, 20, 6, 0, paint)
    P.drawPolygonFromPoints(canvas, kit, pts, true, paint)
    P.drawStar(canvas, kit, 100, 100, 5, 30, 12, 0, paint)
    P.drawArc(canvas, kit, 100, 100, 30, 0, 90, true, paint)
    P.drawArcRing(canvas, kit, 150, 150, 20, 40, 0, 120, paint)
    P.drawLine(canvas, kit, 0, 0, 100, 100, stroke)
    P.drawLines(canvas, kit, [[{ x: 0, y: 0 }, { x: 10, y: 10 }], [{ x: 20, y: 0 }, { x: 30, y: 10 }]], stroke)
    P.drawPolyline(canvas, kit, pts, stroke)
    P.drawSmoothCurve(canvas, kit, pts, 1, stroke)
    P.drawRing(canvas, kit, 200, 200, 20, 40, paint)
    P.drawCapsule(canvas, kit, 10, 200, 80, 20, paint)
    P.drawCross(canvas, kit, 250, 50, 40, 8, paint)
    surface.flush()

    expect(tracker.leaks()).toEqual({})
    const img = surface.makeImageSnapshot()
    const px = img.readPixels(0, 0, {
      width: 300, height: 300, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB
    })!
    let painted = 0
    for (let i = 3; i < px.length; i += 4) if (px[i] > 0) painted++
    expect(painted).toBeGreaterThan(1000)
    img.delete()
    paint.delete()
    stroke.delete()
    surface.dispose()
  })
  it("line helpers stroke even with a default (Fill-style) paint", () => {
    const fill = new ck.Paint()
    fill.setColor(ck.BLACK)
    fill.setStrokeWidth(2)
    const draws: Array<[string, (c: any) => void]> = [
      ["drawLine", (c) => P.drawLine(c, ck, 5, 50, 95, 50, fill)],
      ["drawLines", (c) => P.drawLines(c, ck, [[{ x: 5, y: 50 }, { x: 95, y: 50 }]], fill)],
      // A V shape: filled it would cover the triangle's interior, stroked only its two edges
      ["drawPolyline", (c) => P.drawPolyline(c, ck, [{ x: 5, y: 5 }, { x: 50, y: 95 }, { x: 95, y: 5 }], fill)],
      ["drawSmoothCurve", (c) => P.drawSmoothCurve(c, ck, [{ x: 5, y: 5 }, { x: 50, y: 95 }, { x: 95, y: 5 }], 1, fill)]
    ]
    for (const [name, draw] of draws) {
      const surface = ck.MakeSurface(100, 100)!
      draw(surface.getCanvas())
      surface.flush()
      const img = surface.makeImageSnapshot()
      const px = img.readPixels(0, 0, {
        width: 100, height: 100, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB
      })!
      let painted = 0
      for (let i = 3; i < px.length; i += 4) if (px[i] > 0) painted++
      expect(painted, `${name} painted`).toBeGreaterThan(50)
      // Not filled: the inside of the V (around 50,30) stays empty
      expect(px[(30 * 100 + 50) * 4 + 3], `${name} not filled`).toBe(0)
      img.delete()
      surface.dispose()
    }
    fill.delete()
  })
})

describe("path-utils edge cases stay finite", () => {
  const cases: Array<[string, (kit: typeof ck) => Path]> = [
    ["roundedPolygonPath with duplicate points", (kit) =>
      pathUtils.roundedPolygonPath(kit, [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 0 }], 3)],
    ["roundedPolygonPath all points equal", (kit) =>
      pathUtils.roundedPolygonPath(kit, [{ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 1 }], 3)],
    ["zigzagPath 0 segments", (kit) => pathUtils.zigzagPath(kit, 0, 0, 100, 10, 0)],
    ["zigzagPath NaN segments", (kit) => pathUtils.zigzagPath(kit, 0, 0, 100, 10, NaN)],
    ["spiralPath 0 steps", (kit) => pathUtils.spiralPath(kit, 0, 0, 1, 10, 2, 0)]
  ]
  it.each(cases)("%s", (_name, make) => {
    const tracker = createTracker()
    const p = make(instrumentCanvasKit(ck, tracker))
    expect(Array.from(p.getBounds()).every(Number.isFinite)).toBe(true)
    expect(tracker.violations, "non-finite PathBuilder arguments").toEqual([])
    p.delete()
    expect(tracker.leaks()).toEqual({})
  })
})

describe("effects ownership", () => {
  const color = [0, 0, 0, 0.5] as const
  const cases: Array<[string, (kit: typeof ck) => any]> = [
    ["createInnerShadow", (kit) => effects.createInnerShadow(kit, 2, 3, 4, color)],
    ["createColorMatrixFilter", (kit) => effects.createColorMatrixFilter(kit, effects.colorMatrices.grayscale)],
    ["createShadowFromConfig (spread)", (kit) =>
      effects.createShadowFromConfig(kit, { offsetX: 1, offsetY: 2, blur: 3, color, spread: 2 })],
    ["createMultipleShadows", (kit) =>
      effects.createMultipleShadows(kit, [effects.shadowPresets.sm, { ...effects.shadowPresets.md, spread: 1 }, effects.shadowPresets.lg])]
  ]
  it.each(cases)("%s: only the returned object stays alive", (_name, make) => {
    const tracker = createTracker()
    const ret = make(instrumentCanvasKit(ck, tracker))
    expect(ret).toBeTruthy()
    const alive = tracker.alive()
    expect(alive.map((a) => a.kind)).toHaveLength(1)
    expect(alive[0].obj).toBe(ret)
    ret.delete()
  })

  it("applyBlurMask leaves nothing alive", () => {
    const tracker = createTracker()
    const paint = new ck.Paint()
    effects.applyBlurMask(paint, instrumentCanvasKit(ck, tracker), 3)
    expect(tracker.alive()).toHaveLength(0)
    paint.delete()
  })

  it("createInnerShadow uses its color on the inner edge only", () => {
    const surface = ck.MakeSurface(40, 40)!
    const c = surface.getCanvas()
    c.clear(ck.TRANSPARENT)
    const f = effects.createInnerShadow(ck, 4, 4, 2, [1, 0, 0, 1])
    const p = new ck.Paint()
    p.setColor(ck.Color4f(1, 1, 1, 1))
    p.setImageFilter(f)
    c.drawRect(ck.LTRBRect(10, 10, 30, 30), p)
    const info = { width: 1, height: 1, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB }
    const edge = c.readPixels(11, 11, info)!
    expect(edge[0]).toBeGreaterThan(200)
    expect(edge[1]).toBeLessThan(200)
    const center = c.readPixels(25, 25, info)!
    expect(center[0]).toBeGreaterThan(240)
    expect(center[1]).toBeGreaterThan(240)
    p.delete()
    f.delete()
    surface.delete()
  })
})

describe("image helpers", () => {
  it("loadImage dedupes in-flight loads, caches, and clearImageCache frees only cached images", async () => {
    let decodes = 0
    const fakeCk: any = {
      MakeImageFromEncoded: () => {
        decodes++
        return { id: decodes, deleted: false, delete() { this.deleted = true }, width: () => 1, height: () => 1 }
      }
    }
    const fetchMock = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5))
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) }
    })
    vi.stubGlobal("fetch", fetchMock)
    try {
      const [a, b] = await Promise.all([image.loadImage(fakeCk, "x.png"), image.loadImage(fakeCk, "x.png")])
      const c = await image.loadImage(fakeCk, "x.png")
      expect(decodes).toBe(1)
      expect(a).toBe(b)
      expect(b).toBe(c)
      const d = await image.loadImage(fakeCk, "x.png", false)
      expect(decodes).toBe(2)
      expect(d).not.toBe(a)
      image.clearImageCache()
      expect((a as any).deleted).toBe(true)
      expect((d as any).deleted).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("drawTiledImage returns for a zero-size image (no infinite loop)", () => {
    const surface = ck.MakeSurface(10, 10)!
    image.drawTiledImage(surface.getCanvas(), ck, { width: () => 0, height: () => 0 } as any, 0, 0, 10, 10)
    surface.delete()
  })

  it("image draw helpers work without a paint", () => {
    const surface = ck.MakeSurface(10, 10)!
    const canvas = surface.getCanvas()
    const real = ck.MakeImage(
      { width: 2, height: 2, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB },
      new Uint8Array(16).fill(255),
      8
    )!
    expect(() => {
      image.drawImageFit(canvas, ck, real, { x: 0, y: 0, width: 10, height: 10 }, "contain")
      image.drawImageFit(canvas, ck, real, { x: 0, y: 0, width: 10, height: 10 }, "cover")
      image.drawImageScaled(canvas, ck, real, 0, 0, 2)
      image.drawCircularImage(canvas, ck, real, 5, 5, 4)
      image.drawImageRect(canvas, ck, real, 0, 0, 2, 2, 0, 0, 5, 5)
    }).not.toThrow()
    real.delete()
    surface.delete()
  })
})
