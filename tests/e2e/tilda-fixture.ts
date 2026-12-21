import { once } from 'node:events'
import { createServer } from 'node:http'

// Use a real origin on loopback. Chromium blocks a synthetic page.route() document
// from navigating a child frame to an address on the local network.
export async function startTildaFixture(render: (host: string) => string) {
  const fixture = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html lang="ru"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Тест клиники</title></head><body style="margin:0">' +
        render(req.headers.host ?? '') +
        '</body></html>'
    )
  })
  fixture.listen(3125, '127.0.0.1')
  await once(fixture, 'listening')
  return fixture
}
