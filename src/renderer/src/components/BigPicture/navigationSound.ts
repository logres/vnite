import type { Focus, Move } from './navigation'

export type SoundLevel = 'soft' | 'normal' | 'off'
export type Cue =
  | 'move'
  | 'hover'
  | 'section'
  | 'confirm'
  | 'back'
  | 'launch'
  | 'level'
  | 'enter'
  | 'exit'

// Seven stereo clips share one local WAV. Each range includes a short silent
// tail so resampling at the output device never crosses into the next sound.
const tick = [0, 0.16] as const
const confirm = [0.4, 0.32] as const
// The first Windows output can take longer than the 420 ms cover fade.
// Finish the 870 ms cue inside the following 1100 ms artwork reveal.
const entryDeadline = 620
const clips = {
  move: tick,
  hover: tick,
  level: tick,
  section: [0.16, 0.24],
  confirm,
  back: [0.72, 0.28],
  launch: [1, 0.68],
  enter: [1.68, 0.87],
  exit: [2.55, 0.45]
} as const

export function navigationCue(from: Focus, to: Focus, action: Move | 'page'): Cue | undefined {
  if (!from.id || !to.id) return
  if (from.library && !to.library) return action === 'back' ? 'back' : 'confirm'
  if (from.library?.key !== to.library?.key || from.row?.key !== to.row?.key) return 'section'
  if (from.id === to.id) return
  if (action === 'previous' || action === 'next' || action === 'page') return 'section'
  return 'move'
}

export function soundLevel(saved: string | null, musicMuted: boolean): SoundLevel {
  if (saved === 'off' || saved === 'normal' || saved === 'soft') return saved
  return musicMuted ? 'off' : 'soft'
}

export function nextLevel(level: SoundLevel): SoundLevel {
  return level === 'soft' ? 'normal' : level === 'normal' ? 'off' : 'soft'
}

export type NavigationAudio = {
  play: (cue: Cue, level: SoundLevel) => void
  close: () => void
}

// One short-lived voice per action. Repeated navigation can interrupt a tail,
// but must never build a queue or replay keys after a blur.
export function createNavigationAudio(url: string): NavigationAudio {
  // On Windows, constructing the first AudioContext can synchronously wait for
  // Chromium's output service. Let the media pipeline open it asynchronously.
  // This element only preloads the local bank and is never played.
  const preload = new Audio()
  const request = new AbortController()
  let context: AudioContext | undefined
  let samples: AudioBuffer | undefined
  let last = -Infinity
  let voice: GainNode | undefined
  let sequence = 0
  let pending: { cue: 'level' | 'enter'; level: SoundLevel; until: number } | undefined
  let launchEnds = 0

  function release(): void {
    preload.oncanplay = null
    preload.onerror = null
    preload.removeAttribute('src')
    preload.load()
  }

  async function prepare(): Promise<void> {
    preload.oncanplay = null
    const response = await fetch(url, { signal: request.signal })
    const bytes = await response.arrayBuffer()
    if (request.signal.aborted) return
    context = new AudioContext({ latencyHint: 'interactive' })
    const decoded = await context.decodeAudioData(bytes)
    if (request.signal.aborted) return
    samples = decoded
    release()
    if (pending && performance.now() <= pending.until) await play(pending.cue, pending.level)
    pending = undefined
  }
  preload.oncanplay = () => void prepare().catch(close)
  preload.onerror = close
  preload.preload = 'auto'
  preload.src = url
  preload.load()

  async function play(cue: Cue, level: SoundLevel): Promise<void> {
    if (level === 'off' || request.signal.aborted) return
    if (!context || !samples) {
      // Entry may wait briefly for the audio device, but only while the
      // picture is still opening. Any interaction supersedes that cue.
      pending =
        cue === 'enter' || cue === 'level'
          ? { cue, level, until: performance.now() + (cue === 'enter' ? entryDeadline : 900) }
          : undefined
      return
    }
    const now = performance.now()
    const elapsed = now - last
    const browsing = cue === 'move' || cue === 'hover' || cue === 'section'
    // Allow each 110 ms stick repeat, thin faster keyboard/wheel bursts.
    if (browsing && elapsed < 88) return
    last = browsing ? now : -Infinity
    const token = ++sequence
    if (context.state === 'suspended') await context.resume()
    if (request.signal.aborted || token !== sequence || performance.now() - now > 85) return
    const start = context.currentTime
    voice?.gain.setTargetAtTime(0, start, 0.006)
    const source = context.createBufferSource()
    source.buffer = samples
    const gain = context.createGain()
    const weight = browsing && elapsed < 200 ? 0.58 : 1
    gain.gain.value = (level === 'soft' ? 0.115 : 0.2) * weight * (cue === 'hover' ? 0.65 : 1)
    voice = gain
    source.connect(gain).connect(context.destination)
    source.onended = () => {
      if (voice === gain) voice = undefined
      source.disconnect()
      gain.disconnect()
    }
    const [offset, duration] = clips[cue]
    source.start(start, offset, duration)
    launchEnds = cue === 'launch' ? performance.now() + duration * 1000 : 0
  }

  function close(): void {
    if (request.signal.aborted) return
    request.abort()
    release()
    const dispose = (): void => void context?.close().catch(() => {})
    // A fast launcher can claim focus within 25 ms. Let only the already
    // started launch cue finish, without delaying the game or accepting input.
    const tail = launchEnds - performance.now()
    if (tail > 0 && context?.state === 'running') setTimeout(dispose, tail)
    else dispose()
  }
  return {
    play: (cue, level) => {
      // Audio is optional, including when the output device is removed mid-session.
      void play(cue, level).catch(() => {})
    },
    close
  }
}
