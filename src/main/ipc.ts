import { BrowserWindow, ipcMain } from 'electron'
import { captureScreen } from './capturer'
import { askOpenAI, askOpenAIVoice } from './openai'
import { UtterancePayload, VOICE_CONTEXT_SIZE } from '../shared/voice'

// Rolling transcript context for the voice feature. Kept in memory only —
// never persisted, never logged in full (privacy: opt-in, no recordings).
const recentTranscripts: string[] = []

// Serializes utterance processing so back-to-back utterances keep their spoken
// order — otherwise out-of-order OpenAI responses could corrupt the transcript
// context and interleave answer events in the overlay.
let voiceQueue: Promise<void> = Promise.resolve()

async function processUtterance(win: BrowserWindow, payload: UtterancePayload): Promise<void> {
  try {
    // Diagnostic: which capture path and how long the utterance was.
    const seconds = ((payload.wavBase64.length * 0.75 - 44) / 2 / payload.sampleRate).toFixed(1)
    console.log(`[Voice] utterance source=${payload.source} duration=${seconds}s`)

    const result = await askOpenAIVoice(payload.wavBase64, recentTranscripts)

    if (result.transcript) {
      recentTranscripts.push(result.transcript)
      if (recentTranscripts.length > VOICE_CONTEXT_SIZE) recentTranscripts.shift()
    }

    // Stay silent unless it's an actual question with an answer.
    if (!result.isQuestion || !result.answer) return

    if (win.isDestroyed()) return
    win.setSize(380, 526)
    win.show()
    win.webContents.send('answer:start')
    win.webContents.send('answer:chunk', result.answer)
    win.webContents.send('answer:done')
  } catch (err) {
    if (win.isDestroyed()) return
    const message = err instanceof Error ? err.message : String(err)
    win.webContents.send('answer:error', message)
    win.webContents.send('answer:done')
  }
}

export function registerIpcHandlers(): void {
  // Use macOS screencapture CLI — bypasses desktopCapturer permission issues
  ipcMain.handle('capture:screen', async () => {
    return await captureScreen()
  })

  // Renderer sends base64 image → main streams OpenAI chunks back
  ipcMain.handle('window:resize', (event, width: number, height: number) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) win.setSize(width, height)
  })

  ipcMain.handle('openai:ask', async (event, base64Image: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return

    win.setSize(380, 526)
    win.show()
    win.webContents.send('answer:start')
    try {
      await askOpenAI(base64Image, (chunk) => {
        win.webContents.send('answer:chunk', chunk)
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      win.webContents.send('answer:error', message)
    } finally {
      win.webContents.send('answer:done')
    }
  })

  // Renderer sends a completed utterance (WAV) → main transcribes, decides if
  // it's a question, and only then streams an answer back to the overlay.
  // Chained through voiceQueue so utterances are processed in arrival order.
  ipcMain.handle('voice:utterance', (event, payload: UtterancePayload) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return undefined
    voiceQueue = voiceQueue.then(() => processUtterance(win, payload))
    return voiceQueue
  })

  // Hotkey resets the rolling context (e.g. when a new topic starts).
  ipcMain.handle('voice:reset-context', () => {
    recentTranscripts.length = 0
  })
}
