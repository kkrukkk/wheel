// Loaded exclusively by the Playwright Nitro child. Never send test contacts to a messenger.
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
  if (url.hostname === 'api.telegram.org') return Response.json({ ok: true })
  if (url.hostname.endsWith('.max.ru')) return Response.json({ message: {} })
  return originalFetch(input, init)
}
