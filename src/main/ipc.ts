import { BrowserWindow, ipcMain } from 'electron'
import { captureScreen } from './capturer'
import { askGemini } from './gemini'

export function registerIpcHandlers(): void {
  // Use macOS screencapture CLI — bypasses desktopCapturer permission issues
  ipcMain.handle('capture:screen', async () => {
    return await captureScreen()
  })

  // Renderer sends base64 image → main streams Gemini chunks back
  ipcMain.handle('window:resize', (event, width: number, height: number) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) win.setSize(width, height)
  })

  ipcMain.handle('gemini:ask', async (event, base64Image: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return

    win.setSize(380, 526)
    win.show()
    win.webContents.send('answer:start')
    try {
      await askGemini(base64Image, (chunk) => {
        win.webContents.send('answer:chunk', chunk)
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      win.webContents.send('answer:error', message)
    } finally {
      win.webContents.send('answer:done')
    }
  })
}
