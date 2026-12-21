import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'

export async function capture(page: Page, name: string, project = '') {
  if (!process.env.E2E_SCREENSHOTS) return
  const directory = join('test-results', 'screenshots')
  await mkdir(directory, { recursive: true })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.screenshot({
    path: join(directory, `${name}${project ? `-${project}` : ''}.png`),
    fullPage: true,
    animations: 'disabled',
  })
}
