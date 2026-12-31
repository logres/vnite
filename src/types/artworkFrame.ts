export type ArtworkFrame = {
  x?: number
  y?: number
  // Percent of the source to leave outside the view, in CSS inset order.
  inset?: [top: number, right: number, bottom: number, left: number]
  hideLogo?: true
}

// Local display preferences. A replacement background gets its own framing.
export type ArtworkFrames = Record<string, ArtworkFrame & { background: string }>
