import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import './assets/overlay.css'

const PILL_W = 380
const PILL_H = 56
const SOLUTION_H = 460

async function captureScreen(): Promise<string> {
  return await window.api.captureScreen()
}

function EyeIcon({ open }: { open: boolean }): React.JSX.Element {
  return open ? (
    <svg width="15" height="11" viewBox="0 0 15 11" fill="none">
      <path d="M7.5 0C4 0 1 5.5 1 5.5s3 5.5 6.5 5.5S14 5.5 14 5.5 11 0 7.5 0z" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="7.5" cy="5.5" r="2.2" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  ) : (
    <svg width="15" height="11" viewBox="0 0 15 11" fill="none">
      <path d="M7.5 0C4 0 1 5.5 1 5.5s3 5.5 6.5 5.5S14 5.5 14 5.5 11 0 7.5 0z" stroke="currentColor" strokeWidth="1.2" />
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
  const answerRef = useRef<HTMLDivElement>(null)

  const hasContent = !!(answer || loading || error)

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
        await window.api.askGemini(base64)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        setLoading(false)
      }
    }
    const onChunk = (_: unknown, chunk: string): void => {
      setAnswer((prev) => prev + chunk)
      answerRef.current?.scrollTo(0, answerRef.current.scrollHeight)
    }
    const onDone = (): void => setLoading(false)
    const onClear = (): void => {
      setAnswer('')
      setError('')
      setLoading(false)
      setShowSolution(true)
      window.api.resizeWindow(PILL_W, PILL_H)
    }
    const onError = (_: unknown, msg: string): void => setError(msg)

    window.api.on('hotkey:trigger', onTrigger as Parameters<typeof window.api.on>[1])
    window.api.on('answer:chunk', onChunk as Parameters<typeof window.api.on>[1])
    window.api.on('answer:done', onDone)
    window.api.on('answer:clear', onClear)
    window.api.on('answer:error', onError as Parameters<typeof window.api.on>[1])

    return () => {
      window.api.off('hotkey:trigger', onTrigger as Parameters<typeof window.api.on>[1])
      window.api.off('answer:chunk', onChunk as Parameters<typeof window.api.on>[1])
      window.api.off('answer:done', onDone)
      window.api.off('answer:clear', onClear)
      window.api.off('answer:error', onError as Parameters<typeof window.api.on>[1])
    }
  }, [])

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
        <span className="brand">Ghost Brain</span>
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
