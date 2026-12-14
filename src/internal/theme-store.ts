"use client"

import { useSyncExternalStore } from "react"

/**
 * Shared dark-theme store.
 *
 * Tracks whether `document.documentElement` carries the `dark` class (the
 * Tailwind / shadcn convention). A single MutationObserver is created lazily
 * when the first component subscribes and disconnected when the last one
 * unsubscribes, instead of one observer per canvas instance.
 */

type Listener = () => void

const listeners = new Set<Listener>()
let observer: MutationObserver | null = null

function readIsDark(): boolean {
  if (typeof document === "undefined") return false
  return document.documentElement.classList.contains("dark")
}

function notify() {
  listeners.forEach((listener) => listener())
}

function subscribeTheme(listener: Listener): () => void {
  listeners.add(listener)

  if (
    !observer &&
    typeof document !== "undefined" &&
    typeof MutationObserver !== "undefined"
  ) {
    observer = new MutationObserver(notify)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"]
    })
  }

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && observer) {
      observer.disconnect()
      observer = null
    }
  }
}

function getThemeSnapshot(): boolean {
  return readIsDark()
}

function getThemeServerSnapshot(): boolean {
  return false
}

/**
 * Returns true while the document root has the `dark` class. SSR-safe
 * (always false on the server and during hydration's first pass).
 */
export function useIsDarkTheme(): boolean {
  return useSyncExternalStore(subscribeTheme, getThemeSnapshot, getThemeServerSnapshot)
}
