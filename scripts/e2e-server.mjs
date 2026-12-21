import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

const host = '127.0.0.1'

// The servers run the prebuilt .output: refuse to test a bundle older than the sources.
function assertFreshBuild() {
  const bundle = '.output/server/index.mjs'
  if (!existsSync(bundle)) throw new Error('No production build. Run `pnpm build` first.')
  const builtAt = statSync(bundle).mtimeMs
  const newest = (path) => {
    const info = statSync(path)
    if (!info.isDirectory()) return info.mtimeMs
    return readdirSync(path).reduce((max, name) => Math.max(max, newest(join(path, name))), 0)
  }
  const sourcesAt = Math.max(...['app', 'server', 'shared', 'public', 'nuxt.config.ts'].map(newest))
  if (sourcesAt > builtAt) {
    throw new Error('.output is older than the sources. Run `pnpm build` before the E2E suite.')
  }
}

// Own the Nitro processes directly. Stopping a shell wrapper on Windows can leave SQLite locked.
export default async function startServers() {
  const { stop, database, accounts } = await startFixtures(3123)
  // Only the local Playwright workers receive the path to this disposable fixture.
  process.env.WHEEL_E2E_DATABASE = database
  Object.assign(process.env, accounts)
  return stop
}

// Timing runs use separate servers and a fresh database, including their own rate limits.
export async function startFixtures(firstPort) {
  assertFreshBuild()
  const origin = 'http://' + host + ':' + firstPort
  const spinOrigin = 'http://wheel.localhost:' + (firstPort + 1)
  const fixtures = [
    { port: firstPort, name: 'e2e', publicOrigin: origin, adminOrigin: origin },
    {
      port: firstPort + 1,
      name: 'e2e-multi-host',
      publicOrigin: spinOrigin,
      adminOrigin: 'http://admin-wheel.localhost:' + (firstPort + 1),
    },
  ]
  const accounts = {
    SEED_ADMIN_EMAIL: 'admin@example.test',
    SEED_ADMIN_PASSWORD: randomUUID(),
    SEED_RECEPTION_EMAIL: 'reception@example.test',
    SEED_RECEPTION_PASSWORD: randomUUID(),
  }
  const children = []
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'reme-wheel-e2e-'))
  async function stop() {
    await Promise.all(
      children.map(async (child) => {
        if (child.exitCode !== null || child.signalCode !== null) return
        const done = once(child, 'exit')
        child.kill()
        await done
      })
    )
    rmSync(fixtureRoot, { recursive: true, force: true, maxRetries: 5 })
  }

  try {
    for (const { port, name, publicOrigin, adminOrigin } of fixtures) {
      // Fail before starting a second service on an occupied port.
      const probe = createServer().listen(port, host)
      await once(probe, 'listening')
      probe.close()
      await once(probe, 'close')

      const env = {
        // Never inherit deployment settings, proxy URLs or listener overrides.
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TEMP: fixtureRoot,
        TMPDIR: fixtureRoot,
        HOST: host,
        PORT: String(port),
        NODE_ENV: 'production',
        E2E_FIXTURES: '1',
        ALTCHA_ENABLED: 'false',
        TELEGRAM_API_BASE_URL: 'https://api.telegram.org',
        NUXT_PUBLIC_ADMIN_ORIGIN: adminOrigin,
        TELEGRAM_BOT_TOKEN: '',
        GIFT_TELEGRAM_NAME: 'test_clinic_bot',
        GIFT_TELEGRAM_TOKEN: 'test-guest-telegram',
        GIFT_TELEGRAM_SECRET: 't'.repeat(40),
        GIFT_MAX_NAME: 'test_max_bot',
        GIFT_MAX_TOKEN: 'test-guest-max',
        GIFT_MAX_SECRET: 'm'.repeat(40),
        DATABASE_PATH: join(fixtureRoot, name + '-wheel.db'),
        UPLOADS_DIR: join(fixtureRoot, name + '-uploads'),
        PUBLIC_APP_ORIGIN: publicOrigin,
        ADMIN_APP_ORIGIN: adminOrigin,
        NUXT_PUBLIC_APP_ORIGIN: publicOrigin,
        BETTER_AUTH_URL: adminOrigin,
        BETTER_AUTH_SECRET: randomUUID(),
        SPIN_RATE_LIMIT_PER_HOUR_PER_IP: '100',
        SPIN_RATE_LIMIT_PER_30S_PER_IP: '100',
        TILDA_ALLOWED_ORIGINS:
          port !== firstPort ? 'http://tilda.localhost:3125' : 'http://127.0.0.1:3125',
      }
      execFileSync(process.execPath, ['scripts/seed.mjs'], {
        env: { ...env, ...accounts, NODE_ENV: 'test' },
      })
      const child = spawn(
        process.execPath,
        ['--import', './tests/e2e/fixtures/gift-providers.mjs', '.output/server/index.mjs'],
        { env, stdio: 'inherit' }
      )
      await once(child, 'spawn')
      children.push(child)
      const deadline = Date.now() + 45_000
      while (true) {
        if (child.exitCode !== null || child.signalCode || Date.now() >= deadline) {
          throw new Error('Nitro did not become ready on port ' + port)
        }
        const response = await fetch('http://' + host + ':' + port + '/api/healthz', {
          signal: AbortSignal.timeout(1500),
        }).catch(() => null)
        if (response?.ok) break
        await delay(250)
      }
    }
    return { stop, origin, spinOrigin, accounts, database: join(fixtureRoot, 'e2e-wheel.db') }
  } catch (error) {
    await stop()
    throw error
  }
}
