import { electronAPI } from '@electron-toolkit/preload'
import { contextBridge, ipcRenderer } from 'electron'

type EventCallback = (event: Electron.IpcRendererEvent, ...args: unknown[]) => void

const api = {
  // Capture screen via screencapture CLI in main process
  captureScreen: (): Promise<string> => ipcRenderer.invoke('capture:screen'),

  // Ask Gemini with a base64 image (handled in main, streams chunks back)
  askGemini: (base64: string): Promise<void> => ipcRenderer.invoke('gemini:ask', base64),
  resizeWindow: (w: number, h: number): Promise<void> => ipcRenderer.invoke('window:resize', w, h),

  on: (channel: string, callback: EventCallback) => {
    const valid = [
      'answer:start',
      'answer:chunk',
      'answer:done',
      'answer:clear',
      'answer:error',
      'hotkey:trigger'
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
