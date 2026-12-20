export type Swipe = 'left' | 'right' | 'previous' | 'next'
type Contact = { identifier: number; clientX: number; clientY: number }
type Gesture = 'tap' | Swipe
type Offset = { x: number; y: number }

export type CoverTap = { game: string; x: number; y: number; time: number }

export function doubleTap(
  previous: CoverTap | undefined,
  tap: CoverTap,
  shortSide: number
): boolean {
  if (!previous || tap.game !== previous.game) return false
  const elapsed = tap.time - previous.time
  return (
    elapsed > 0 &&
    elapsed <= 340 &&
    Math.hypot(tap.x - previous.x, tap.y - previous.y) <= Math.max(12, shortSide * 0.04)
  )
}

// Use the short side of the actual viewport, not screen pixels or a particular
// phone model. A trip outside the tap radius can never turn back into a tap.
export class TouchStroke {
  private start: Contact
  private time: number
  private slop: number
  private threshold: number
  private moved = false

  constructor(contact: Contact, time: number, shortSide: number) {
    this.start = contact
    this.time = time
    this.slop = Math.max(7, shortSide * 0.022)
    this.threshold = Math.max(22, shortSide * 0.09)
  }

  track(contact: Contact): Offset {
    const x = contact.clientX - this.start.clientX
    const y = contact.clientY - this.start.clientY
    if (Math.hypot(x, y) > this.slop) this.moved = true
    if (!this.moved) return { x: 0, y: 0 }
    const follow = (d: number): number => this.threshold * 0.54 * Math.tanh(d / this.threshold)
    return Math.abs(x) >= Math.abs(y) ? { x: follow(x), y: 0 } : { x: 0, y: follow(y) }
  }

  finish(contact: Contact, time: number): Gesture | undefined {
    if (contact.identifier !== this.start.identifier) return
    this.track(contact)
    if (!this.moved) return time - this.time < 520 ? 'tap' : undefined
    const dx = contact.clientX - this.start.clientX
    const dy = contact.clientY - this.start.clientY
    if (Math.abs(dx) >= Math.max(this.threshold, 1.3 * Math.abs(dy))) {
      return dx < 0 ? 'right' : 'left'
    }
    if (Math.abs(dy) >= Math.max(this.threshold, 1.3 * Math.abs(dx))) {
      return dy < 0 ? 'next' : 'previous'
    }
    return undefined
  }
}
