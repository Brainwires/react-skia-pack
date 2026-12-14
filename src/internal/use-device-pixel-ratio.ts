"use client"

import { useEffect, useState } from "react"

function readDevicePixelRatio(): number {
  if (typeof window === "undefined") return 1
  return window.devicePixelRatio || 1
}

/**
 * Tracks `window.devicePixelRatio`, re-rendering when it changes (browser
 * zoom, moving the window between displays). Uses a `(resolution: Xdppx)`
 * media query that is re-subscribed after every change, since the query is
 * only exact for the ratio it was created with.
 */
export function useDevicePixelRatio(): number {
  const [dpr, setDpr] = useState(readDevicePixelRatio)

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return

    let disposed = false
    let unsubscribe: (() => void) | null = null

    const subscribe = () => {
      if (disposed) return
      const current = readDevicePixelRatio()
      setDpr(current)

      const query = window.matchMedia(`(resolution: ${current}dppx)`)
      const onChange = () => {
        unsubscribe?.()
        unsubscribe = null
        subscribe()
      }

      if (typeof query.addEventListener === "function") {
        query.addEventListener("change", onChange)
        unsubscribe = () => query.removeEventListener("change", onChange)
      } else if (typeof query.addListener === "function") {
        // Safari < 14
        query.addListener(onChange)
        unsubscribe = () => query.removeListener(onChange)
      }
    }

    subscribe()

    return () => {
      disposed = true
      unsubscribe?.()
      unsubscribe = null
    }
  }, [])

  return dpr
}
