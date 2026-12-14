"use client"

import { useState, useEffect, useRef } from "react"
import { createAnimation, easing, type EasingFunction } from "./animation"

/**
 * React hooks for animating values. Kept apart from ./animation so the
 * `./utils` entry has no React dependency (usable from Server Components).
 */

// React hook for animations
export function useAnimation(
  target: number,
  config: {
    duration?: number
    easing?: EasingFunction
    immediate?: boolean
  } = {}
): [number, boolean] {
  const { duration = 300, easing: easingFn = easing.easeOutCubic, immediate = false } = config
  const [value, setValue] = useState(target)
  const [isAnimating, setIsAnimating] = useState(false)
  // Latest displayed value, so a new target animates from where the value
  // currently is rather than from the previous target (avoids jumps/jitter).
  const valueRef = useRef(target)
  const prevTarget = useRef(target)

  useEffect(() => {
    if (immediate || prevTarget.current === target) {
      valueRef.current = target
      prevTarget.current = target
      setValue(target)
      setIsAnimating(false)
      return
    }

    prevTarget.current = target
    setIsAnimating(true)

    const cancel = createAnimation(valueRef.current, target, {
      duration,
      easing: easingFn,
      onUpdate: (v) => {
        valueRef.current = v
        setValue(v)
      },
      onComplete: () => setIsAnimating(false)
    })

    return () => {
      // Cancelled mid-flight (new target, config change or unmount). The next
      // effect run (if any) sets isAnimating again as appropriate.
      cancel()
      setIsAnimating(false)
    }
  }, [target, duration, easingFn, immediate])

  return [value, isAnimating]
}

// Spring physics hook
export function useSpring(
  target: number,
  config: {
    tension?: number
    friction?: number
    mass?: number
    precision?: number
  } = {}
): number {
  const { tension = 170, friction = 26, mass = 1, precision = 0.01 } = config

  const [value, setValue] = useState(target)
  const valueRef = useRef(target)
  const velocityRef = useRef(0)
  const animationRef = useRef<number | null>(null)
  const targetRef = useRef(target)

  // Update target ref when target changes and start animation
  useEffect(() => {
    targetRef.current = target

    // Start animation if target changed and not already animating
    if (animationRef.current === null && valueRef.current !== target) {
      let lastTime = performance.now()

      const tick = (now: number) => {
        const dt = Math.min((now - lastTime) / 1000, 0.064) // Cap at ~16fps minimum
        lastTime = now

        const currentValue = valueRef.current
        const displacement = currentValue - targetRef.current
        const springForce = -tension * displacement
        const dampingForce = -friction * velocityRef.current
        const acceleration = (springForce + dampingForce) / mass

        velocityRef.current += acceleration * dt
        const newValue = currentValue + velocityRef.current * dt

        // Check if we should stop
        if (
          Math.abs(velocityRef.current) < precision &&
          Math.abs(newValue - targetRef.current) < precision
        ) {
          valueRef.current = targetRef.current
          setValue(targetRef.current)
          velocityRef.current = 0
          animationRef.current = null
          return
        }

        valueRef.current = newValue
        setValue(newValue)
        animationRef.current = requestAnimationFrame(tick)
      }

      animationRef.current = requestAnimationFrame(tick)
    }

    return () => {
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current)
        animationRef.current = null
      }
    }
  }, [target, tension, friction, mass, precision])

  return value
}

// Hook for running continuous animations
export function useAnimationLoop(
  callback: (deltaTime: number, elapsed: number) => void,
  enabled: boolean = true
): void {
  const callbackRef = useRef(callback)
  callbackRef.current = callback

  useEffect(() => {
    if (!enabled) return

    let animationId: number
    let startTime: number | null = null
    let lastTime: number | null = null

    const tick = (now: number) => {
      if (startTime === null) startTime = now
      if (lastTime === null) lastTime = now

      const deltaTime = now - lastTime
      const elapsed = now - startTime

      callbackRef.current(deltaTime, elapsed)

      lastTime = now
      animationId = requestAnimationFrame(tick)
    }

    animationId = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(animationId)
    }
  }, [enabled])
}
