import { ElectronAPI } from '@electron-toolkit/preload'
import { UtterancePayload } from '../shared/voice'

type EventCallback = (event: Electron.IpcRendererEvent, ...args: unknown[]) => void

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      captureScreen: () => Promise<string>
      askOpenAI: (base64: string) => Promise<void>
      resizeWindow: (w: number, h: number) => Promise<void>
      sendUtterance: (payload: UtterancePayload) => Promise<void>
      resetVoiceContext: () => Promise<void>
      on: (channel: string, callback: EventCallback) => void
      off: (channel: string, callback: EventCallback) => void
    }
  }
}
