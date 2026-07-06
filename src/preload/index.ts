import { electronAPI } from '@electron-toolkit/preload'
import { contextBridge, ipcRenderer } from 'electron'
import { UtterancePayload } from '../shared/voice'

type EventCallback = (event: Electron.IpcRendererEvent, ...args: unknown[]) => void

const api = {
  // Capture screen via screencapture CLI in main process
  captureScreen: (): Promise<string> => ipcRenderer.invoke('capture:screen'),

  // Ask OpenAI with a base64 image (handled in main, streams chunks back)
  askOpenAI: (base64: string): Promise<void> => ipcRenderer.invoke('openai:ask', base64),
  resizeWindow: (w: number, h: number): Promise<void> => ipcRenderer.invoke('window:resize', w, h),

  // Voice: send a completed utterance (WAV) to be transcribed/answered.
  sendUtterance: (payload: UtterancePayload): Promise<void> =>
    ipcRenderer.invoke('voice:utterance', payload),
  resetVoiceContext: (): Promise<void> => ipcRenderer.invoke('voice:reset-context'),

  on: (channel: string, callback: EventCallback) => {
    const valid = [
      'answer:start',
      'answer:chunk',
      'answer:done',
      'answer:clear',
      'answer:error',
      'hotkey:trigger',
      'voice:toggle',
      'voice:force'
    ]
    if (valid.includes(channel)) ipcRenderer.on(channel, callback)
  },
  off: (channel: string, callback: EventCallback) => {
    ipcRenderer.removeListener(channel, callback)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
