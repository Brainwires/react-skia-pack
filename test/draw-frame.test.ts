// drawFrame (DPR scaling, save/restore balance, error isolation) against real
// CanvasKit, and the module-level WebGL budget.
import { describe, expect, it } from "vitest"
import { drawFrame } from "../src/internal/draw-frame"
import { acquireWebGL, liveWebGLCount } from "../src/internal/webgl-budget"
import { getCanvasKit } from "./helpers/canvaskit"

const ck = await getCanvasKit()

describe("drawFrame", () => {
  const W = 20
  const H = 10
  const DPR = 2

  it("scales for DPR, isolates a throwing frame and keeps the canvas clean", () => {
    const surface = ck.MakeSurface(W * DPR, H * DPR)!
    const canvas = surface.getCanvas()
    const baseSaveCount = canvas.getSaveCount()
    const errors: Array<{ stage: string; err: unknown }> = []
    const onError = (stage: "draw" | "flush", err: unknown) => errors.push({ stage, err })
    const pixelAt = (x: number, y: number) =>
      Array.from(
        canvas.readPixels(x, y, {
          width: 1, height: 1, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB
        })!
      )

    // 1. Normal frame: logical rect (0,0)-(10,5) covers device (0,0)-(20,10)
    let received: [number, number] | null = null
    drawFrame(ck, surface, DPR, W, H, (c, kit, w, h) => {
      received = [w, h]
      const p = new kit.Paint()
      p.setColor(kit.Color(255, 0, 0, 1))
      c.drawRect(kit.LTRBRect(0, 0, 10, 5), p)
      p.delete()
    }, onError)
    expect(received).toEqual([W, H])
    expect(errors).toHaveLength(0)
    expect(canvas.getSaveCount()).toBe(baseSaveCount)
    expect(pixelAt(19, 9)).toEqual([255, 0, 0, 255])
    expect(pixelAt(21, 9)[3]).toBe(0)

    // 2. Throwing frame that also leaves saves, a translate and a clip behind
    drawFrame(ck, surface, DPR, W, H, (c) => {
      c.save()
      c.save()
      c.translate(1000, 1000)
      c.clipRect(ck.LTRBRect(0, 0, 1, 1), ck.ClipOp.Intersect, false)
      throw new Error("boom")
    }, onError)
    expect(errors).toHaveLength(1)
    expect(errors[0].stage).toBe("draw")
    expect((errors[0].err as Error).message).toBe("boom")
    expect(canvas.getSaveCount()).toBe(baseSaveCount)

    // 3. The next frame draws with a clean matrix / clip
    drawFrame(ck, surface, DPR, W, H, (c, kit) => {
      const p = new kit.Paint()
      p.setColor(kit.Color(0, 0, 255, 1))
      c.drawRect(kit.LTRBRect(10, 0, 20, 10), p)
      p.delete()
    }, onError)
    expect(errors).toHaveLength(1)
    expect(pixelAt(39, 19)).toEqual([0, 0, 255, 255])
    expect(pixelAt(0, 0)).toEqual([255, 0, 0, 255])

    surface.dispose()
    expect(surface.isDeleted()).toBe(true)
  })

  it("reports a getCanvas failure as a flush error instead of throwing", () => {
    const errors: string[] = []
    const broken = { getCanvas: () => { throw new Error("gone") } }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    drawFrame(ck, broken as any, 1, 1, 1, () => {}, (stage) => errors.push(stage))
    expect(errors).toEqual(["flush"])
  })
})

describe("webgl budget", () => {
  it("counts acquisitions and releases idempotently", () => {
    const start = liveWebGLCount()
    const r1 = acquireWebGL()
    const r2 = acquireWebGL()
    expect(liveWebGLCount()).toBe(start + 2)
    r1()
    r1()
    r1()
    expect(liveWebGLCount()).toBe(start + 1)
    r2()
    expect(liveWebGLCount()).toBe(start)
  })

  it("never goes negative", () => {
    const r = acquireWebGL()
    r()
    r()
    expect(liveWebGLCount()).toBeGreaterThanOrEqual(0)
  })
})
