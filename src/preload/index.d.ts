import { ElectronAPI } from '@electron-toolkit/preload'

type EventCallback = (event: Electron.IpcRendererEvent, ...args: unknown[]) => void

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      captureScreen: () => Promise<string>
      askGemini: (base64: string) => Promise<void>
      resizeWindow: (w: number, h: number) => Promise<void>
      on: (channel: string, callback: EventCallback) => void
      off: (channel: string, callback: EventCallback) => void
    }
  }
}
