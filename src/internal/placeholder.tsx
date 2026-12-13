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
 * failed to load. Styled inline, so it needs no CSS framework. The background
 * follows the shadcn `--muted` variable when it holds a full color. The text
 * keeps the 1.x `text-muted-foreground text-sm` classes, so Tailwind / shadcn
 * apps (including v3, whose variables are bare HSL triplets that cannot be used
 * in `var()` directly) still theme it; elsewhere the inline color applies.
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
        color: foreground,
        borderRadius: "var(--radius, 0.5rem)",
        fontSize: 14,
        lineHeight: 1.4,
        ...style
      }}
    >
      <span className="text-muted-foreground text-sm">{children}</span>
    </div>
  )
}
