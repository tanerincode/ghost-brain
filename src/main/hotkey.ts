import { BrowserWindow, globalShortcut } from 'electron'

export function registerHotkeys(overlayWindow: BrowserWindow): void {
  // Hide overlay → wait → capture → (ipc shows overlay after capture)
  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    overlayWindow.hide()
    setTimeout(() => {
      overlayWindow.webContents.send('hotkey:trigger')
    }, 200)
  })

  // Toggle overlay visibility
  globalShortcut.register('CommandOrControl+Shift+H', () => {
    if (overlayWindow.isVisible()) {
      overlayWindow.hide()
    } else {
      overlayWindow.show()
    }
  })

  // Clear current answer
  globalShortcut.register('CommandOrControl+Shift+C', () => {
    overlayWindow.webContents.send('answer:clear')
  })

  // Toggle voice listening (meeting mode)
  globalShortcut.register('CommandOrControl+Shift+V', () => {
    overlayWindow.webContents.send('voice:toggle')
  })

  // Force-answer the current/last utterance immediately
  globalShortcut.register('CommandOrControl+Shift+A', () => {
    overlayWindow.webContents.send('voice:force')
  })
}
