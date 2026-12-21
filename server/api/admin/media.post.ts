import { getSqlite } from '../../db/client'
import { writeAuditLog } from '../../utils/audit'
import { throwApiError } from '../../utils/errors'
import { MAX_UPLOAD_BYTES, sanitizeAndStoreImage } from '../../utils/media-sanitizer'
import { requireStaff } from '../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })

  const formParts = await readMultipartFormData(event)
  const filePart = formParts?.find((p) => p.name === 'file' || p.filename)

  if (!filePart || !filePart.data || filePart.data.length === 0) {
    throwApiError(event, {
      statusCode: 400,
      code: 'NO_FILE',
      message: 'Выберите изображение формата PNG, JPG или WebP.',
    })
  }

  if (filePart.data.length > MAX_UPLOAD_BYTES) {
    throwApiError(event, {
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
      message: 'Размер файла превышает допустимый лимит 5 МБ.',
    })
  }

  try {
    const stored = await sanitizeAndStoreImage(filePart.data, {
      originalFilename: filePart.filename,
    })

    writeAuditLog(getSqlite(), {
      category: 'CONFIG',
      action: 'MEDIA_UPLOAD',
      actorUserId: user.id,
      actorRole: user.role,
      entityType: 'media',
      entityId: stored.filename,
      diff: { width: stored.width, height: stored.height, bytes: stored.bytes },
    })

    return {
      path: stored.publicPath,
      filename: stored.filename,
      width: stored.width,
      height: stored.height,
      bytes: stored.bytes,
    }
  } catch (err) {
    // A failed disk write is a server fault (500), not a broken image.
    if ((err as NodeJS.ErrnoException)?.syscall) throw err
    const code = err instanceof Error ? err.message : 'UPLOAD_FAILED'
    if (code === 'SVG_FORBIDDEN') {
      throwApiError(event, {
        statusCode: 400,
        code: 'SVG_FORBIDDEN',
        message:
          'Файлы SVG запрещены по правилам безопасности. Загрузите растровое изображение PNG, JPG или WebP.',
      })
    }
    if (code === 'UNSUPPORTED_IMAGE_TYPE') {
      throwApiError(event, {
        statusCode: 400,
        code: 'UNSUPPORTED_IMAGE_TYPE',
        message: 'Поддерживаются только изображения форматов PNG, JPG и WebP.',
      })
    }
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_IMAGE',
      message: 'Не удалось обработать изображение. Проверьте целостность файла.',
    })
  }
})
