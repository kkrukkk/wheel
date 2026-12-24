import { expect, it } from 'vitest'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createDatabaseHandle, runDatabaseMigrations } from '../../server/db/client'
import { afterVisit } from '../../server/utils/public-campaign'
import { createTestDb, seedActiveCampaign } from './campaign-fixture'

const yandex = 'https://yandex.ru/maps/org/example/1/reviews/'

it('shows the look of a published campaign and says nothing about a draft', () => {
  const { sqlite, ...rest } = createTestDb(':memory:')
  try {
    seedActiveCampaign({ sqlite, ...rest }, { id: 'open', slug: 'open' })
    seedActiveCampaign({ sqlite, ...rest }, { id: 'draft', slug: 'draft' })
    sqlite.exec("UPDATE campaigns SET status='DRAFT' WHERE id='draft'")
    sqlite.exec("UPDATE clinic_settings SET default_sqns_booking_url='https://sqns.ru/clinic'")
    expect(afterVisit(sqlite, 'draft')).toEqual({
      reviews: [],
      bookingUrl: 'https://sqns.ru/clinic',
      campaign: null,
    })
    expect(afterVisit(sqlite, 'draft')).toEqual(afterVisit(sqlite, 'never-existed'))
    expect(afterVisit(sqlite, 'open').campaign).toMatchObject({ slug: 'open', open: true })

    // A friend is not invited to a campaign that gives nothing; the page keeps its look.
    for (const status of ['PAUSED', 'ENDED']) {
      sqlite.prepare("UPDATE campaigns SET status=? WHERE id='open'").run(status)
      expect(afterVisit(sqlite, 'open').campaign).toMatchObject({ slug: 'open', open: false })
    }

    sqlite
      .prepare('UPDATE clinic_settings SET review_links_json=?')
      .run(JSON.stringify({ yandex, twoGis: 'http://2gis.ru/', prodoctorov: '' }))
    expect(afterVisit(sqlite, 'open').reviews).toEqual([
      { key: 'yandex', label: 'Яндекс Карты', url: yandex },
    ])
  } finally {
    sqlite.close()
  }
})

it('upgrades a database of the first release without touching its settings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reme-upgrade-'))
  const handle = createDatabaseHandle(join(dir, 'wheel.db'))
  try {
    const first = join(dir, 'drizzle')
    cpSync(resolve('drizzle'), first, { recursive: true })
    const journalPath = join(first, 'meta/_journal.json')
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: unknown[] }
    journal.entries.length = 1
    writeFileSync(journalPath, JSON.stringify(journal))

    runDatabaseMigrations(handle, first)
    handle.sqlite.exec("UPDATE clinic_settings SET yandex_metrica_id='42'")
    expect(handle.sqlite.prepare('SELECT * FROM clinic_settings').get()).not.toHaveProperty(
      'review_links_json'
    )
    runDatabaseMigrations(handle)
    expect(handle.sqlite.prepare('SELECT * FROM clinic_settings').get()).toMatchObject({
      yandex_metrica_id: '42',
      review_links_json: '{}',
    })
  } finally {
    handle.sqlite.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
