import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import * as dotenv from 'dotenv'
import { app, BrowserWindow, globalShortcut } from 'electron'
import { join } from 'path'
import { registerHotkeys } from './hotkey'
import { registerIpcHandlers } from './ipc'

dotenv.config()

function createOverlay(): BrowserWindow {
  const overlay = new BrowserWindow({
    width: 380,
    height: 56,
    x: 20,
    y: 20,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  overlay.setAlwaysOnTop(true, 'screen-saver')
  overlay.setContentProtection(true)

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    overlay.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    overlay.loadFile(join(__dirname, '../renderer/index.html'))
  }

  overlay.on('ready-to-show', () => {
    overlay.show()
  })

  return overlay
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.desktop-agent')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpcHandlers()

  const overlay = createOverlay()
  registerHotkeys(overlay)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const newOverlay = createOverlay()
      registerHotkeys(newOverlay)
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
