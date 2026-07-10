import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import * as dotenv from 'dotenv'
import { app, BrowserWindow, desktopCapturer, globalShortcut, session } from 'electron'
import { join } from 'path'
import { registerHotkeys } from './hotkey'
import { registerIpcHandlers } from './ipc'

dotenv.config()

// Grant the renderer's getDisplayMedia() request system-audio loopback so we
// can hear the *other party* in a meeting (their voice comes out of the
// speakers, not the mic). macOS routes this through a CoreAudio tap on 13+.
function enableLoopbackAudio(): void {
  session.defaultSession.setDisplayMediaRequestHandler(
    (_request, callback) => {
      desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
        // `audio: 'loopback'` captures system output. Types only formally allow
        // this on Windows, but Electron 39 honors it on macOS too — cast through.
        callback({
          video: sources[0],
          audio: 'loopback'
        } as Parameters<typeof callback>[0])
      })
    },
    // We supply the source ourselves; no system picker.
    { useSystemPicker: false }
  )
}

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
      nodeIntegration: false,
      // Keep audio capture/VAD running when the overlay isn't focused.
      backgroundThrottling: false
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

  enableLoopbackAudio()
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
