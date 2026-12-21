import { z } from 'zod'
import { getSqlite } from '../../../../db/client'
import { requireStaff } from '../../../../utils/staff-guard'
import { throwApiError } from '../../../../utils/errors'
import { readPublishedConfiguration } from '../../../../utils/campaign-service'
import { formatMskDateTimeRu } from '../../../../../shared/domain/msk'

const querySchema = z.strictObject({ revision: z.coerce.number().int().positive().optional() })
export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id')!
  const query = querySchema.safeParse(getQuery(event))
  if (!query.success)
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_QUERY',
      message: 'Проверьте номер версии.',
    })
  const sqlite = getSqlite()
  const versions = sqlite
    .prepare(
      'SELECT revision,published_ms FROM campaign_versions WHERE campaign_id=? ORDER BY revision DESC'
    )
    .all(id) as { revision: number; published_ms: number }[]
  const revision = query.data.revision ?? versions[1]?.revision ?? versions[0]?.revision
  const editor = revision ? readPublishedConfiguration(sqlite, id, revision) : null
  if (revision && !editor)
    throwApiError(event, {
      statusCode: 404,
      code: 'VERSION_NOT_FOUND',
      message: 'Версия не найдена или больше не поддерживается.',
    })
  return {
    versions: versions.map((v) => ({
      revision: v.revision,
      published: formatMskDateTimeRu(v.published_ms),
    })),
    revision,
    editor,
  }
})
