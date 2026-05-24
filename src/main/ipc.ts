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
    if (!win) return
    const [curW] = win.getSize()
    win.setSize(width === 0 ? curW : width, height)
  })

  ipcMain.handle('gemini:ask', async (event, base64Image: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return

    const [curW, curH] = win.getSize()
    if (curH < 526) win.setSize(curW, 526)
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
