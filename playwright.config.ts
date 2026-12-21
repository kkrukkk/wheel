import { defineConfig, devices } from '@playwright/test'

import { isLoopbackHostname } from './shared/domain/hosts'

// DNS host isolation and the keyboard/mouse workflow only run on desktop Chromium.
// Mobile projects exercise the separate-origin inline embed and both staff roles directly.
const desktopOnly = [
  '**/multi-host.spec.ts',
  '**/access-and-recovery.spec.ts',
  '**/staff-desktop.spec.ts',
  ...(process.env.E2E_BASE_URL ? ['**/inline.spec.ts'] : []),
]
const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3123'

if (process.env.E2E_BASE_URL) {
  const target = new URL(baseURL)
  if (
    !isLoopbackHostname(target.hostname) ||
    target.origin !== baseURL ||
    !process.env.SEED_ADMIN_PASSWORD ||
    !process.env.SEED_RECEPTION_PASSWORD
  ) {
    throw new Error('Use a loopback E2E_BASE_URL and the two isolated seed passwords.')
  }
}

// The three browser projects share one local Nitro process. Model separate guests
// behind the clinic's proxy so their combined events don't exhaust one IP's hourly quota.
function localGuest(octet: number) {
  return process.env.E2E_BASE_URL ? {} : { extraHTTPHeaders: { 'X-Real-IP': '192.0.2.' + octet } }
}

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  timeout: 45_000,
  use: {
    baseURL,
    trace: 'on-first-retry',
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
  },
  globalSetup: process.env.E2E_BASE_URL ? undefined : './scripts/e2e-server.mjs',
  projects: [
    {
      name: 'mobile-android-360',
      testIgnore: desktopOnly,
      use: {
        ...devices['Pixel 5'],
        ...localGuest(1),
        viewport: { width: 360, height: 640 },
      },
    },
    {
      name: 'mobile-ios-390',
      testIgnore: desktopOnly,
      use: {
        browserName: 'webkit',
        ...localGuest(2),
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'desktop-1440',
      testIgnore: process.env.E2E_BASE_URL ? ['**/multi-host.spec.ts', '**/inline.spec.ts'] : [],
      use: {
        ...devices['Desktop Chrome'],
        ...localGuest(3),
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
})
