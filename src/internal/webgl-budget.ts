/**
 * Module-level budget of live WebGL-backed surfaces.
 *
 * Browsers cap the number of simultaneously live WebGL contexts per page
 * (Chrome evicts the least-recently-used context once ~16 exist). Each
 * WebGL-backed Skia surface owns one context, so a dashboard full of charts
 * would otherwise start losing contexts. The surface hook consults this
 * counter in "auto" mode and falls back to the software rasterizer once the
 * configured maximum is reached.
 *
 * Callers must release exactly once per acquisition; the surface hook
 * guarantees that with an idempotent dispose wrapper.
 */

let liveWebGLSurfaces = 0

/** Number of WebGL-backed surfaces currently alive in this page. */
export function liveWebGLCount(): number {
  return liveWebGLSurfaces
}

/**
 * Records a newly created WebGL-backed surface and returns a release
 * function. The release function is idempotent: calling it more than once
 * only decrements the counter the first time.
 */
export function acquireWebGL(): () => void {
  liveWebGLSurfaces++
  let released = false
  return () => {
    if (released) return
    released = true
    liveWebGLSurfaces = Math.max(0, liveWebGLSurfaces - 1)
  }
}
