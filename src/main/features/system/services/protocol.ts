import { protocol, app } from 'electron'
import { baseDBManager } from '~/core/database'
import { fileTypeFromBuffer } from 'file-type'
import path from 'path'
import { artworkVariant } from './artworkCache'

export function setupProtocols(): void {
  protocol.handle('attachment', async (request: Request) => {
    try {
      const url = new URL(request.url)
      const dbName = decodeURIComponent(url.host)

      // Split before decoding so encoded path separators and special characters stay intact.
      const pathSegments = url.pathname.split('/').filter((segment) => segment !== '')

      // Verify path validity
      if (pathSegments.length < 2) {
        throw new Error(`Insufficient route segments：${url.pathname}`)
      }

      // Extract document IDs and attachment paths
      const [encodedDocId, ...encodedAttachmentParts] = pathSegments
      const docId = decodeURIComponent(encodedDocId)
      const attachmentId = encodedAttachmentParts.map(decodeURIComponent).join('/')

      const variant = url.searchParams.get('bp')
      if (
        dbName === 'game' &&
        /^images\/(cover|background|wideCover)\.webp$/.test(attachmentId) &&
        (variant === 'tile' || variant === 'preview')
      ) {
        const digest = await baseDBManager.attachmentDigest(dbName, docId, attachmentId)
        if (!digest) return new Response(null, { status: 404 })
        const data = await artworkVariant(
          app.getPath('userData'),
          digest,
          variant,
          async () => (await baseDBManager.getAttachment(dbName, docId, attachmentId)) as Buffer
        ).catch(() => undefined)
        if (data)
          return new Response(new Uint8Array(data), {
            headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' }
          })
      }

      const isAttachmentExists = await baseDBManager.checkAttachment(dbName, docId, attachmentId)
      if (!isAttachmentExists) {
        return new Response(null, { status: 404 })
      }

      const attachment = await baseDBManager.getAttachment(dbName, docId, attachmentId)

      const fileType = await fileTypeFromBuffer(attachment as Uint8Array)
      const contentType = fileType ? fileType.mime : 'application/octet-stream'

      return new Response(attachment, {
        status: 200,
        headers: {
          'content-type': contentType,
          'cache-control': 'public, max-age=3600'
        }
      })
    } catch (error) {
      console.error('Protocol error:', error)
      return new Response('Error loading file', { status: 404 })
    }
  })

  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient('vnite', process.execPath, [path.resolve(process.argv[1])])
    }
  } else {
    app.setAsDefaultProtocolClient('vnite')
  }
}
