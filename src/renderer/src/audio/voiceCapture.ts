import { UtterancePayload, VOICE_SAMPLE_RATE, VoiceCaptureMode } from '../../../shared/voice'

// Energy-based VAD tuning. Values are RMS of normalized [-1, 1] samples.
const ABSOLUTE_SPEECH_FLOOR = 0.012 // hard minimum so silence never trips
const NOISE_FLOOR_MULTIPLIER = 3.2 // start threshold = noiseFloor * this
// Asymmetric noise-floor tracking: drop quickly toward quieter levels, rise
// slowly. This makes noiseFloor track the *floor* (not the average), so loud
// ambient/speech tails can't drag the threshold up over time and deafen VAD.
const NOISE_DOWN_EMA = 0.15 // fast adapt down
const NOISE_UP_EMA = 0.004 // slow adapt up
const NOISE_FLOOR_CAP = 0.022 // hard cap → start threshold ≤ ~0.07
const CONTINUE_RATIO = 0.6 // hysteresis: continue threshold = start * this
const SILENCE_HANG_MS = 800 // trailing silence that ends an utterance
const MIN_SPEECH_MS = 400 // discard blips shorter than this
const MAX_UTTERANCE_MS = 20000 // force-flush very long monologues
const WATCHDOG_MS = 4000 // alert if no audio callback for this long

type StatusHandler = (status: 'listening' | 'thinking') => void
type UtteranceHandler = (payload: UtterancePayload) => void
type ErrorHandler = (message: string) => void

interface Handlers {
  onStatus: StatusHandler
  onUtterance: UtteranceHandler
  onError: ErrorHandler
}

/**
 * Captures the *other party's* audio (system loopback) and emits complete
 * utterances. Tries native macOS loopback first, falls back to a BlackHole
 * virtual input device if the native stream is dead (silent).
 */
export class VoiceCapture {
  private stream: MediaStream | null = null
  private audioCtx: AudioContext | null = null
  private processor: ScriptProcessorNode | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private handlers: Handlers | null = null
  private actualSource: 'native' | 'blackhole' = 'native'

  // VAD state
  private speaking = false
  private noiseFloor = 0.008
  private silenceMs = 0
  private speechMs = 0
  private buffer: Float32Array[] = []

  // Liveness: detect a dead/ended stream or a suspended AudioContext.
  private lastAudioAt = 0
  private watchdog: ReturnType<typeof setInterval> | null = null
  private muteTimer: ReturnType<typeof setTimeout> | null = null

  get running(): boolean {
    return this.stream !== null
  }

  async start(mode: VoiceCaptureMode, handlers: Handlers): Promise<void> {
    if (this.running) return
    this.handlers = handlers

    const { stream, source } = await this.acquireStream(mode)
    this.stream = stream
    this.actualSource = source

    try {
      // AudioContext resamples the device's rate down to 16 kHz mono for us.
      this.audioCtx = new AudioContext({ sampleRate: VOICE_SAMPLE_RATE })
      this.source = this.audioCtx.createMediaStreamSource(stream)
      this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1)

      this.processor.onaudioprocess = (e): void => {
        this.lastAudioAt = performance.now()
        this.onAudio(e.inputBuffer.getChannelData(0))
      }
      this.source.connect(this.processor)
      // ScriptProcessor needs a sink to pump; route to a muted gain node.
      const sink = this.audioCtx.createGain()
      sink.gain.value = 0
      this.processor.connect(sink)
      sink.connect(this.audioCtx.destination)

      // The capture can silently die: loopback track ends, gets muted, or the
      // AudioContext is throttled/suspended. Surface it instead of going deaf.
      const track = stream.getAudioTracks()[0]
      track.onended = (): void => this.fail('Ses akışı sonlandı (loopback durdu).')
      // mute can fire transiently ("no source right now"); only fail if it
      // stays muted for a while. unmute cancels the pending failure.
      track.onmute = (): void => {
        if (this.muteTimer) clearTimeout(this.muteTimer)
        this.muteTimer = setTimeout(() => {
          if (track.muted) this.fail('Ses akışı sessize alındı.')
        }, 6000)
      }
      track.onunmute = (): void => {
        if (this.muteTimer) clearTimeout(this.muteTimer)
        this.muteTimer = null
      }
      this.lastAudioAt = performance.now()
      this.watchdog = setInterval(() => {
        if (this.audioCtx?.state === 'suspended') void this.audioCtx.resume()
        if (track.readyState === 'ended') {
          this.fail('Ses akışı sonlandı (loopback durdu).')
        } else if (performance.now() - this.lastAudioAt > WATCHDOG_MS) {
          this.fail('Ses akışı durdu (audio callback gelmiyor).')
        }
      }, WATCHDOG_MS)
    } catch (err) {
      // Don't leak the acquired stream/context on partial setup failure.
      this.stop()
      throw err
    }

    handlers.onStatus('listening')
  }

  stop(): void {
    if (this.watchdog) clearInterval(this.watchdog)
    this.watchdog = null
    if (this.muteTimer) clearTimeout(this.muteTimer)
    this.muteTimer = null
    this.processor?.disconnect()
    this.source?.disconnect()
    void this.audioCtx?.close()
    this.stream?.getTracks().forEach((t) => t.stop())
    this.processor = null
    this.source = null
    this.audioCtx = null
    this.stream = null
    this.resetVad()
  }

  /** Report a fatal capture failure and tear down. */
  private fail(message: string): void {
    if (!this.running) return
    const onError = this.handlers?.onError
    this.stop()
    onError?.(message)
  }

  /** Immediately flush whatever is buffered (hotkey "force answer"). */
  forceFlush(): void {
    if (this.speaking || this.buffer.length) this.flush()
  }

  // ── Stream acquisition with native → BlackHole fallback ──

  private async acquireStream(
    mode: VoiceCaptureMode
  ): Promise<{ stream: MediaStream; source: 'native' | 'blackhole' }> {
    if (mode === 'blackhole') {
      return { stream: await this.getBlackHoleStream(), source: 'blackhole' }
    }

    if (mode === 'native') {
      return { stream: await this.getNativeStream(), source: 'native' }
    }

    // auto: prefer native loopback; fall back to BlackHole only if native is
    // unavailable or yields no usable audio track. We deliberately do NOT
    // discard a working native stream just because it's momentarily silent —
    // the other party may simply not be speaking yet.
    try {
      const stream = await this.getNativeStream()
      const track = stream.getAudioTracks()[0]
      if (track && track.readyState === 'live') return { stream, source: 'native' }
      stream.getTracks().forEach((t) => t.stop())
    } catch {
      // native unavailable; fall through to BlackHole
    }
    return { stream: await this.getBlackHoleStream(), source: 'blackhole' }
  }

  private async getNativeStream(): Promise<MediaStream> {
    // Main process' setDisplayMediaRequestHandler grants loopback audio.
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: true
    })
    // We only need the audio; drop the video track immediately.
    stream.getVideoTracks().forEach((t) => {
      t.stop()
      stream.removeTrack(t)
    })
    if (!stream.getAudioTracks().length) {
      stream.getTracks().forEach((t) => t.stop())
      throw new Error('Native loopback returned no audio track')
    }
    return stream
  }

  private async getBlackHoleStream(): Promise<MediaStream> {
    let devices = await navigator.mediaDevices.enumerateDevices()
    // Device labels are hidden until audio permission is granted at least once.
    // Only if they're hidden do we briefly open the default input to reveal
    // them — avoids touching the mic when permission is already in place.
    if (!devices.some((d) => d.kind === 'audioinput' && d.label)) {
      try {
        const probe = await navigator.mediaDevices.getUserMedia({ audio: true })
        probe.getTracks().forEach((t) => t.stop())
        devices = await navigator.mediaDevices.enumerateDevices()
      } catch {
        // permission denied; the match below will fail with a clear error
      }
    }
    const bh = devices.find((d) => d.kind === 'audioinput' && /blackhole/i.test(d.label))
    if (!bh) {
      throw new Error(
        'Native ses yakalama başarısız ve BlackHole bulunamadı. ' +
          'BlackHole kurup Multi-Output Device ile toplantı sesini yönlendirin.'
      )
    }
    return navigator.mediaDevices.getUserMedia({
      audio: { deviceId: { exact: bh.deviceId } }
    })
  }

  // ── VAD + utterance buffering ──

  private onAudio(frame: Float32Array): void {
    const level = rms(frame)
    const frameMs = (frame.length / VOICE_SAMPLE_RATE) * 1000

    // Track the noise floor ONLY between utterances (never during speech, so a
    // long talk can't drag it up). Adapt down fast, up slow, and cap it.
    if (!this.speaking) {
      const ema = level < this.noiseFloor ? NOISE_DOWN_EMA : NOISE_UP_EMA
      this.noiseFloor = Math.min(NOISE_FLOOR_CAP, this.noiseFloor * (1 - ema) + level * ema)
    }

    const startThreshold = Math.max(ABSOLUTE_SPEECH_FLOOR, this.noiseFloor * NOISE_FLOOR_MULTIPLIER)
    // Hysteresis: once speaking, a lower bar keeps us latched through brief dips.
    const active = this.speaking ? level > startThreshold * CONTINUE_RATIO : level > startThreshold

    if (active) {
      if (!this.speaking) {
        this.speaking = true
        this.speechMs = 0
      }
      this.silenceMs = 0
      this.speechMs += frameMs
      this.buffer.push(new Float32Array(frame))
      if (this.speechMs >= MAX_UTTERANCE_MS) this.flush()
    } else if (this.speaking) {
      this.silenceMs += frameMs
      this.buffer.push(new Float32Array(frame)) // keep trailing audio
      if (this.silenceMs >= SILENCE_HANG_MS) this.flush()
    }
  }

  private flush(): void {
    const hadSpeech = this.speechMs >= MIN_SPEECH_MS
    const chunks = this.buffer
    this.resetVad()

    if (!hadSpeech || !chunks.length || !this.handlers) return

    const wavBase64 = encodeWavBase64(mergeFloat32(chunks), VOICE_SAMPLE_RATE)
    // Show "thinking" until the answer (or silence) comes back; the renderer
    // flips us back to "listening" on answer:done.
    this.handlers.onStatus('thinking')
    this.handlers.onUtterance({
      wavBase64,
      sampleRate: VOICE_SAMPLE_RATE,
      source: this.actualSource
    })
  }

  private resetVad(): void {
    this.speaking = false
    this.silenceMs = 0
    this.speechMs = 0
    this.buffer = []
  }
}

// ── Helpers ──

function rms(frame: Float32Array): number {
  let sum = 0
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i]
  return Math.sqrt(sum / frame.length)
}

function mergeFloat32(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const out = new Float32Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

function encodeWavBase64(samples: Float32Array, sampleRate: number): string {
  const bytesPerSample = 2
  const dataSize = samples.length * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  const writeStr = (offset: number, str: string): void => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i))
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * bytesPerSample, true) // byte rate
  view.setUint16(32, bytesPerSample, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
    offset += 2
  }

  // Base64-encode without blowing the call stack on large buffers.
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}
