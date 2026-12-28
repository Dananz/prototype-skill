// Browser-only and self-contained. The inline renderer embeds the same transport as the shell.
export function createPlayer(read = async src => {
  const response = await fetch(src)
  if (!response.ok) throw Error('Audio unavailable')
  return response.arrayBuffer()
}) {
  const listeners = new Set(), pending = new Map(), summaries = new Map()
  let decoder, context, gain, source, frame, start, generation = 0
  let state = { src: '', playing: false, time: 0, loop: false, error: false }
  function update(patch) {
    state = { ...state, ...patch }
    listeners.forEach(fn => fn())
  }
  // Keep short previews ready for immediate comparison, with a 16 MiB PCM budget.
  const buffers = new Map()
  let samples = 0
  function remember(src, buffer) {
    const size = b => b.length * b.numberOfChannels
    const limit = 4 * 1024 * 1024
    if (size(buffer) > limit) return buffer
    while (samples + size(buffer) > limit) {
      const [key, oldest] = buffers.entries().next().value
      samples -= size(oldest)
      buffers.delete(key)
    }
    samples += size(buffer)
    buffers.set(src, buffer)
    return buffer
  }
  function decode(src) {
    if (buffers.has(src)) return Promise.resolve(buffers.get(src))
    if (!pending.has(src)) {
      decoder ??= new OfflineAudioContext(1, 1, 48000)
      pending.set(src, read(src).then(bytes => decoder.decodeAudioData(bytes)).then(buffer => remember(src, buffer)).finally(() => pending.delete(src)))
    }
    return pending.get(src)
  }
  async function preview(src) {
    if (summaries.has(src)) return summaries.get(src)
    const buffer = await decode(src)
    const peaks = Array(96).fill(0)
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const data = buffer.getChannelData(c)
      for (let i = 0; i < data.length; i++) {
        const j = Math.floor(i * peaks.length / data.length)
        peaks[j] = Math.max(peaks[j], Math.abs(data[i]))
      }
    }
    const max = Math.max(...peaks) || 1
    const path = peaks.map((v, i) => {
      const h = Math.max(.25, 22 * v / max)
      return 'M' + (i * 4 + 2) + ' ' + (24 - h).toFixed(2) + 'v' + (2 * h).toFixed(2)
    }).join('')
    const result = { duration: buffer.duration, path }
    summaries.set(src, result)
    return result
  }
  const position = () => source ? (context.currentTime - start) % source.buffer.duration : state.time
  function tick() {
    if (!source) return
    update({ time: position() })
    frame = requestAnimationFrame(tick)
  }
  function stop() {
    generation++
    cancelAnimationFrame(frame)
    if (source) {
      source.onended = null
      source.stop()
      source.disconnect()
      source = null
    }
  }
  function pause() {
    if (!state.playing) return
    const time = position()
    stop()
    update({ playing: false, time })
  }
  function reset() {
    stop()
    update({ src: '', playing: false, time: 0, error: false, loop: false })
  }
  async function play(src, time = 0) {
    stop()
    const request = generation
    update({ src, time, playing: true, error: false })
    try {
      if (!context) {
        context = new AudioContext()
        gain = context.createGain()
        gain.gain.value = .55
        gain.connect(context.destination)
      }
      // Resume in the original click, before awaiting the file. A newer click wins.
      const [buffer] = await Promise.all([decode(src), context.resume()])
      if (generation !== request) return
      source = context.createBufferSource()
      source.buffer = buffer
      source.loop = state.loop
      source.connect(gain)
      source.onended = () => {
        if (generation !== request) return
        source.disconnect()
        source = null
        cancelAnimationFrame(frame)
        update({ playing: false, time: 0 })
      }
      const offset = time >= 0 && time < buffer.duration ? time : 0
      start = context.currentTime - offset
      source.start(0, offset)
      tick()
    } catch {
      if (generation !== request) return
      stop()
      update({ playing: false, time: 0, error: true })
    }
  }
  function toggle(src) {
    if (state.src === src && state.playing) pause()
    else play(src, src === state.src ? state.time : 0)
  }
  function loop(value) {
    if (source) {
      start = context.currentTime - position()
      source.loop = value
    }
    update({ loop: value })
  }
  const hide = () => { if (document.hidden) pause() }
  document.addEventListener('visibilitychange', hide)
  window.addEventListener('pagehide', reset)
  function dispose() {
    stop()
    listeners.clear()
    document.removeEventListener('visibilitychange', hide)
    window.removeEventListener('pagehide', reset)
    context?.close()
  }
  function clock(time, duration = time) {
    if (!Number.isFinite(time)) return ''
    return Math.floor(time / 60) + ':' + String(Math.floor(time % 60)).padStart(2, '0') +
      (duration < 1 ? '.' + Math.floor(time * 100).toString().padStart(2, '0') : '')
  }
  return { preview, clock, toggle, play, pause, loop, reset, dispose, get: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) } }
}
