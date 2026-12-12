"use client"

import type { CSSProperties, ReactNode } from "react"

interface SkiaPlaceholderProps {
  width: number
  height: number
  className?: string
  style?: CSSProperties
  isDark: boolean
  /** Marks the placeholder as busy (loading) for assistive technology. */
  busy?: boolean
  children: ReactNode
}

/**
 * Neutral box shown in place of a canvas while CanvasKit loads or after it
 * failed to load. Styled inline with CSS-variable hooks (shadcn names) that
 * fall back to sensible defaults, so it needs no CSS framework and injects no
 * class names beyond the consumer's own.
 */
export function SkiaPlaceholder({
  width,
  height,
  className,
  style,
  isDark,
  busy,
  children
}: SkiaPlaceholderProps) {
  const background = isDark ? "#27272a" : "#f4f4f5"
  const foreground = isDark ? "#a1a1aa" : "#71717a"

  return (
    <div
      className={className}
      aria-busy={busy ? true : undefined}
      style={{
        width,
        height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        backgroundColor: `var(--muted, ${background})`,
        color: `var(--muted-foreground, ${foreground})`,
        borderRadius: "var(--radius, 0.5rem)",
        fontSize: 14,
        lineHeight: 1.4,
        ...style
      }}
    >
      <span>{children}</span>
    </div>
  )
}
