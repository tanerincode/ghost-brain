import { useCallback, useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import './assets/overlay.css'
import { VoiceCapture } from './audio/voiceCapture'
import { VoiceStatus } from '../../shared/voice'

const PILL_W = 380
const PILL_H = 56
const SOLUTION_H = 460

async function captureScreen(): Promise<string> {
  return await window.api.captureScreen()
}

function MicIcon({ on }: { on: boolean }): React.JSX.Element {
  return (
    <svg width="13" height="15" viewBox="0 0 13 15" fill="none">
      <rect
        x="4"
        y="1"
        width="5"
        height="9"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.2"
        fill={on ? 'currentColor' : 'none'}
      />
      <path d="M1.5 7v0a5 5 0 0 0 10 0" stroke="currentColor" strokeWidth="1.2" />
      <line x1="6.5" y1="12" x2="6.5" y2="14.5" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

function EyeIcon({ open }: { open: boolean }): React.JSX.Element {
  return open ? (
    <svg width="15" height="11" viewBox="0 0 15 11" fill="none">
      <path
        d="M7.5 0C4 0 1 5.5 1 5.5s3 5.5 6.5 5.5S14 5.5 14 5.5 11 0 7.5 0z"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <circle cx="7.5" cy="5.5" r="2.2" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  ) : (
    <svg width="15" height="11" viewBox="0 0 15 11" fill="none">
      <path
        d="M7.5 0C4 0 1 5.5 1 5.5s3 5.5 6.5 5.5S14 5.5 14 5.5 11 0 7.5 0z"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <circle cx="7.5" cy="5.5" r="2.2" stroke="currentColor" strokeWidth="1.2" />
      <line x1="1" y1="10" x2="14" y2="1" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

function App(): React.JSX.Element {
  const [answer, setAnswer] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showSolution, setShowSolution] = useState(true)
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle')
  const answerRef = useRef<HTMLDivElement>(null)
  const inFlightRef = useRef(0)
  const [voice] = useState(() => new VoiceCapture())

  const toggleVoice = useCallback(async (): Promise<void> => {
    if (voice.running) {
      voice.stop()
      setVoiceStatus('idle')
      return
    }
    try {
      setError('')
      await voice.start('auto', {
        onStatus: (s) => setVoiceStatus(s),
        onUtterance: (payload) => {
          // Track in-flight utterances so we only return to "listening" once
          // every queued round-trip has resolved (back-to-back speech).
          inFlightRef.current += 1
          void window.api.sendUtterance(payload).finally(() => {
            inFlightRef.current -= 1
            if (voice.running && inFlightRef.current === 0) {
              setVoiceStatus((s) => (s === 'thinking' ? 'listening' : s))
            }
          })
        },
        onError: (msg) => {
          setError(msg)
          voice.stop()
          setVoiceStatus('error')
        }
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setVoiceStatus('error')
    }
  }, [voice])

  const toggleSolution = (): void => {
    const next = !showSolution
    setShowSolution(next)
    window.api.resizeWindow(PILL_W, next ? PILL_H + 10 + SOLUTION_H : PILL_H)
  }

  useEffect(() => {
    const onTrigger = async (): Promise<void> => {
      try {
        setAnswer('')
        setError('')
        setLoading(true)
        setShowSolution(true)
        const base64 = await captureScreen()
        await window.api.askOpenAI(base64)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        setLoading(false)
      }
    }
    const onStart = (): void => {
      setAnswer('')
      setError('')
      setLoading(true)
      setShowSolution(true)
    }
    const onChunk = (_: unknown, chunk: string): void => {
      setAnswer((prev) => prev + chunk)
      answerRef.current?.scrollTo(0, answerRef.current.scrollHeight)
    }
    const onDone = (): void => {
      setLoading(false)
      // Voice keeps running between questions; return the dot to "listening"
      // only when no other utterance is still being processed.
      if (voice.running && inFlightRef.current === 0) setVoiceStatus('listening')
    }
    const onClear = (): void => {
      setAnswer('')
      setError('')
      setLoading(false)
      setShowSolution(true)
      window.api.resizeWindow(PILL_W, PILL_H)
    }
    const onError = (_: unknown, msg: string): void => setError(msg)
    const onVoiceToggle = (): void => {
      void toggleVoice()
    }
    const onVoiceForce = (): void => voice.forceFlush()

    window.api.on('hotkey:trigger', onTrigger as Parameters<typeof window.api.on>[1])
    window.api.on('answer:start', onStart)
    window.api.on('answer:chunk', onChunk as Parameters<typeof window.api.on>[1])
    window.api.on('answer:done', onDone)
    window.api.on('answer:clear', onClear)
    window.api.on('answer:error', onError as Parameters<typeof window.api.on>[1])
    window.api.on('voice:toggle', onVoiceToggle)
    window.api.on('voice:force', onVoiceForce)

    return () => {
      window.api.off('hotkey:trigger', onTrigger as Parameters<typeof window.api.on>[1])
      window.api.off('answer:start', onStart)
      window.api.off('answer:chunk', onChunk as Parameters<typeof window.api.on>[1])
      window.api.off('answer:done', onDone)
      window.api.off('answer:clear', onClear)
      window.api.off('answer:error', onError as Parameters<typeof window.api.on>[1])
      window.api.off('voice:toggle', onVoiceToggle)
      window.api.off('voice:force', onVoiceForce)
      voice.stop()
    }
  }, [voice, toggleVoice])

  return (
    <div className="app-root">
      {/* ── Pill ── */}
      <div className="pill">
        <div className="diamond-wrap">
          <div className="diamond" />
          <button className="eye-btn" onClick={toggleSolution}>
            <EyeIcon open={showSolution} />
          </button>
        </div>
        <button
          className={`mic-btn${voiceStatus !== 'idle' ? ' mic-on' : ''}`}
          onClick={() => void toggleVoice()}
          title="Toggle voice (⌘⇧V)"
        >
          <MicIcon on={voiceStatus !== 'idle' && voiceStatus !== 'error'} />
        </button>
        <span className="brand">Ghost Brain</span>
        {voiceStatus === 'listening' && <span className="voice-dot listening" />}
        {voiceStatus === 'thinking' && <span className="voice-dot thinking" />}
        {loading && <span className="pulse" />}
      </div>

      {/* ── Solution panel ── */}
      {showSolution && (
        <div className="solution-panel">
          <div className="solution-header">
            <span>SOLUTION</span>
          </div>
          <div className="solution-body" ref={answerRef}>
            {error && <span className="sol-error">⚠ {error}</span>}
            {answer ? (
              <ReactMarkdown>{answer}</ReactMarkdown>
            ) : (
              loading && <span className="hint">analyzing screen…</span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default App
