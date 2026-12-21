import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { getAppEnv } from '../../utils/env'

const SAFE_UPLOAD_FILENAME_RE = /^[a-f0-9]{32,64}\.(webp|png|jpg)$/

export default defineEventHandler(async (event) => {
  const filename = getRouterParam(event, 'filename') || ''
  if (!SAFE_UPLOAD_FILENAME_RE.test(filename)) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const uploadsDir = resolve(getAppEnv().UPLOADS_DIR)
  const filePath = join(uploadsDir, filename)
  const data = await readFile(filePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  })

  const ext = filename.split('.').pop()
  const contentType = ext === 'png' ? 'image/png' : ext === 'jpg' ? 'image/jpeg' : 'image/webp'

  setResponseHeader(event, 'Content-Type', contentType)
  setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
  setResponseHeader(event, 'Cache-Control', 'public, max-age=31536000, immutable')

  return data
})
