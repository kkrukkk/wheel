import { expect, it } from 'vitest'
import { createAppLogger } from '../../server/utils/logger'

it('redacts contact fields, structured exceptions, credentials and identifiers in actual Pino output', () => {
  let output = ''
  const log = createAppLogger(
    {
      write: (text: string) => {
        output += text
      },
    },
    'info'
  )
  const marker = 'PRIVATE-SYNTHETIC'
  log.warn(
    {
      requestId: 'readable',
      req: {
        headers: {
          cookie: marker,
          authorization: marker,
          'x-forwarded-for': marker,
          'x-real-ip': marker,
          'user-agent': marker,
        },
        url: '/search?q=' + marker,
        body: { phone: marker },
      },
      res: { headers: { 'set-cookie': marker } },
      err: new Error(marker),
      phone: marker,
      phone_number: marker,
      clientIp: marker,
      context: {
        ip: marker,
        ip_address: marker,
        chatId: marker,
        telegramChatIds: [marker],
        botToken: marker,
      },
      newPassword: marker,
      currentPassword: marker,
      canonical_phone: marker,
      customerName: marker,
      attribution: { utm_source: marker },
      tags: { gclid: marker, fbclid: marker, yclid: marker, rb_clickid: marker, ymUid: marker },
      visit: { journey: marker, entryUrl: marker, referrer: marker, altchaPayload: marker },
      payload: {
        displayName: marker,
        email: marker,
        details: { token: marker, utm_campaign: marker, code: marker },
      },
      nested: { idempotencyKey: marker, recoverySecret: marker, password: marker, reason: marker },
    },
    'Synthetic error'
  )
  expect(output).not.toContain(marker)
  expect(JSON.parse(output)).toMatchObject({ requestId: 'readable', msg: 'Synthetic error' })
})
