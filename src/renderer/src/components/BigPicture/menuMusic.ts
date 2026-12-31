type Track = 'menu' | 'game'
type Channel = {
  audio: HTMLAudioElement
  ramp?: number
  timer?: number
}

// One player per Big Picture session. A change of tile should not restart
// the menu loop, and a failed or slow preview must never leave two songs playing.
export function createMenuMusic(
  menuUrl: string,
  report: (track?: Track) => void
): {
  setSelection: (active: boolean, url?: string, automatic?: boolean) => void
  leave: () => void
  stop: () => void
} {
  let menu: Channel | undefined
  let preview: Channel | undefined
  let fading: Channel | undefined
  let dwell: number | undefined
  const retiring = new Set<Channel>()
  let enabled = false
  let selected: string | undefined

  function release(channel?: Channel): void {
    if (!channel) return
    window.clearInterval(channel.ramp)
    window.clearTimeout(channel.timer)
    const a = channel.audio
    a.onerror = null
    a.onended = null
    a.pause()
    a.removeAttribute('src')
    a.load()
  }

  function fade(channel: Channel, target: number, ms: number, done?: () => void): void {
    window.clearInterval(channel.ramp)
    const start = channel.audio.volume
    const at = performance.now()
    channel.ramp = window.setInterval(() => {
      const progress = Math.min(1, (performance.now() - at) / ms)
      channel.audio.volume = start + (target - start) * progress
      if (progress === 1) {
        window.clearInterval(channel.ramp)
        done?.()
      }
    }, 40)
  }

  function playMenu(): void {
    if (!enabled) return
    if (!menu) {
      const a = new Audio()
      a.loop = true
      a.volume = 0
      menu = { audio: a }
    }
    const channel = menu
    function failed(): void {
      if (menu !== channel) return
      menu = undefined
      release(channel)
      if (!preview) report()
    }
    channel.audio.onerror = failed
    if (!channel.audio.src) channel.audio.src = menuUrl
    void channel.audio
      .play()
      .then(() => {
        if (menu !== channel || !enabled || (preview && !preview.audio.paused)) return
        report('menu')
        fade(channel, 0.13, 1600)
      })
      .catch(failed)
  }

  function clearPreview(fadeMs = 0): void {
    window.clearTimeout(dwell)
    const channel = preview
    preview = undefined
    if (fadeMs && channel && !channel.audio.paused && channel.audio.volume > 0) {
      window.clearTimeout(channel.timer)
      release(fading)
      fading = channel
      fade(channel, 0, fadeMs, () => {
        release(channel)
        fading = undefined
      })
    } else release(channel)
  }

  function playGame(url: string): void {
    const a = new Audio()
    const channel: Channel = { audio: a }
    preview = channel
    function finish(): void {
      if (channel !== preview) return
      clearPreview()
      report()
      playMenu()
    }
    a.volume = 0
    a.onerror = finish
    a.onended = finish
    channel.timer = window.setTimeout(finish, 7000)
    a.src = url
    void a
      .play()
      .then(() => {
        if (preview !== channel) return
        window.clearTimeout(channel.timer)
        report('game')
        if (menu) {
          const background = menu
          fade(background, 0, 650, () => background.audio.pause())
        }
        fade(channel, 0.18, 1000)
        // Restore the menu near the end of a short clip or after the 30s sample.
        const seconds = Number.isFinite(a.duration) ? Math.min(30, a.duration) : 30
        channel.timer = window.setTimeout(
          () => {
            if (preview === channel) fade(channel, 0, 1000, finish)
          },
          Math.max(0, seconds - 1) * 1000
        )
      })
      .catch(finish)
  }

  // The layer stays mounted during the native resize. Fade the audible
  // channels across it, but release immediately on blur, launch or unmount.
  function leave(): void {
    window.clearTimeout(dwell)
    enabled = false
    selected = undefined
    for (const channel of [menu, preview, fading]) {
      if (!channel) continue
      window.clearTimeout(channel.timer)
      if (channel.audio.paused || channel.audio.volume === 0) release(channel)
      else {
        retiring.add(channel)
        fade(channel, 0, 160, () => {
          retiring.delete(channel)
          release(channel)
        })
      }
    }
    menu = preview = fading = undefined
    report()
  }

  function setSelection(active: boolean, url?: string, automatic = false): void {
    for (const channel of retiring) release(channel)
    retiring.clear()
    if (enabled === active && selected === url) return
    const blend = enabled && active && automatic
    enabled = active
    selected = url
    clearPreview(blend ? 1000 : active ? 220 : 0)
    if (!active) {
      release(fading)
      fading = undefined
      const old = menu
      menu = undefined
      release(old)
      report()
      return
    }
    // A timed slide is deliberate. Start its local track during the dissolve
    // without waking the menu loop between two game tracks.
    if (blend) {
      if (url) playGame(url)
      else playMenu()
      return
    }
    // Keep the old menu position during quick passes over playable entries.
    if (menu) playMenu()
    else report()
    if (url) dwell = window.setTimeout(() => playGame(url), 1600)
    else if (!menu) dwell = window.setTimeout(playMenu, 400)
  }
  return { setSelection, leave, stop: (): void => setSelection(false) }
}
