import { desktopCapturer } from 'electron'

export async function captureScreen(): Promise<string> {
  // Ekran görüntüsünü yakala
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 1920, height: 1080 }
  })

  if (!sources.length) throw new Error('No screen sources found')

  return sources[0].thumbnail.toJPEG(85).toString('base64')
}
