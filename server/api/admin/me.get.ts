import {
  resolveEffectiveAdminOrigin,
  resolveEffectivePublicOrigin,
} from '../../../shared/domain/hosts'
import { getAppEnv } from '../../utils/env'
import { requireStaff } from '../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, {
    roles: ['admin_marketer', 'reception'],
  })
  const env = getAppEnv()
  const hostHeader = getRequestHeader(event, 'host')

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
    },
    publicAppOrigin: resolveEffectivePublicOrigin({
      publicOrigin: env.PUBLIC_APP_ORIGIN,
      hostHeader,
      nodeEnv: env.NODE_ENV,
    }),
    adminAppOrigin: resolveEffectiveAdminOrigin({
      adminOrigin: env.ADMIN_APP_ORIGIN,
      hostHeader,
      nodeEnv: env.NODE_ENV,
    }),
  }
})
