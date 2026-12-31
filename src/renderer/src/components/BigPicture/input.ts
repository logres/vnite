export type BigPictureAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'confirm'
  | 'back'
  | 'artwork'
  | 'gallery'
  | 'music'
  | 'effects'
  | 'library'
  | 'escape'
  | 'previous'
  | 'next'
  | 'previousGroup'
  | 'nextGroup'
  | 'menu'

type Direction = 'left' | 'right' | 'up' | 'down'
type ButtonAction = Exclude<BigPictureAction, Direction>

const BUTTONS: readonly [number, ButtonAction][] = [
  [9, 'menu'],
  [8, 'gallery'],
  [10, 'effects'],
  [11, 'music'],
  [0, 'confirm'],
  [1, 'back'],
  [2, 'artwork'],
  [3, 'library'],
  [4, 'previous'],
  [5, 'next'],
  [6, 'previousGroup'],
  [7, 'nextGroup']
]
const INITIAL_REPEAT_MS = 350
const REPEAT_MS = 110
const STICK_ENGAGE = 0.55
const STICK_RELEASE = 0.35

interface PadState {
  buttons: Set<ButtonAction>
  horizontal: 'left' | 'right' | null
  vertical: 'up' | 'down' | null
  direction: Direction | null
  nextRepeat: number
  blockedDirection: Direction | null
}

function pressed(pad: Gamepad, index: number): boolean {
  const button = pad.buttons[index]
  return Boolean(button && (button.pressed || button.value >= 0.5))
}

function axisDirection<T extends string>(
  value: number | undefined,
  previous: T | null,
  negative: T,
  positive: T
): T | null {
  const axis = Number.isFinite(value) ? (value as number) : 0
  if (axis <= -STICK_ENGAGE) return negative
  if (axis >= STICK_ENGAGE) return positive
  if (Math.abs(axis) <= STICK_RELEASE) return null
  return previous
}

function newState(): PadState {
  return {
    buttons: new Set(),
    horizontal: null,
    vertical: null,
    direction: null,
    nextRepeat: 0,
    blockedDirection: null
  }
}

export function createGamepadReader(): {
  poll(pads: readonly (Gamepad | null)[], now: number): BigPictureAction | null
  reset(): void
} {
  const states = new Map<number, PadState>()

  return {
    poll(pads, now) {
      let result: BigPictureAction | null = null
      const connected = new Set<number>()

      for (const pad of pads) {
        if (!pad || pad.mapping !== 'standard') continue
        connected.add(pad.index)
        let state = states.get(pad.index)
        if (!state) {
          state = newState()
          states.set(pad.index, state)
        }

        const currentButtons = new Set<ButtonAction>()
        for (const [index, action] of BUTTONS) {
          // Some controllers report "pressed" at the slightest trigger touch.
          // Use separate pull/release thresholds so one pull changes one group.
          if (index === 6 || index === 7) {
            const threshold = state.buttons.has(action) ? STICK_RELEASE : STICK_ENGAGE
            if (!(pad.buttons[index]?.value >= threshold)) continue
          } else if (!pressed(pad, index)) continue
          currentButtons.add(action)
          if (!state.buttons.has(action) && result === null) result = action
        }
        state.buttons = currentButtons

        state.horizontal = axisDirection(pad.axes[0], state.horizontal, 'left', 'right')
        state.vertical = axisDirection(pad.axes[1], state.vertical, 'up', 'down')
        const direction: Direction | null =
          (pressed(pad, 12) && 'up') ||
          (pressed(pad, 13) && 'down') ||
          (pressed(pad, 14) && 'left') ||
          (pressed(pad, 15) && 'right') ||
          state.horizontal ||
          state.vertical

        if (direction !== state.blockedDirection) state.blockedDirection = null
        if (direction !== state.direction) {
          state.direction = direction
          state.nextRepeat = now + INITIAL_REPEAT_MS
          if (direction && direction !== state.blockedDirection && result === null)
            result = direction
        } else if (direction && direction !== state.blockedDirection && now >= state.nextRepeat) {
          state.nextRepeat = now + REPEAT_MS
          if (result === null) result = direction
        }
      }

      for (const index of states.keys()) {
        if (!connected.has(index)) states.delete(index)
      }
      return result
    },
    reset() {
      for (const state of states.values()) {
        state.blockedDirection = state.direction
        state.nextRepeat = Infinity
      }
    }
  }
}
