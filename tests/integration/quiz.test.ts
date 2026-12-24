import { expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import {
  buildPublicCampaignDTO,
  getClinicSettingsRow,
  type DbCampaignRow,
  type DbSectorRow,
} from '../../server/utils/campaign-mapper'
import {
  applyCampaignPayloadLive,
  loadAdminCampaignDetail,
} from '../../server/utils/campaign-service'
import { executeAtomicSpin } from '../../server/utils/spin-engine'
import { holdPrize } from '../../server/utils/spin-holds'
import { PRIZE_HOLD_MS } from '../../shared/constants/domain'
import { starterQuiz } from '../../shared/domain/quiz'
import { createTestDb, seedActiveCampaign } from './campaign-fixture'

const LINKS: Record<string, string[]> = {
  'gift-massage': ['rest', 'hands', 'soon'],
  'gift-device': ['new', 'device', 'month'],
  'gift-care': ['care', 'doctor', 'later'],
}
const forMassage = ['rest', 'hands', 'soon']

function setup() {
  const handle = createTestDb(':memory:')
  const { sqlite } = handle
  seedActiveCampaign(handle, {
    id: 'finder',
    slug: 'finder',
    sectors: [
      // The weights of a wheel stay in the campaign and must not matter here.
      { id: 'gift-care', shortLabel: '1 500 ₽', weight: 9000, stockCap: null },
      { id: 'gift-massage', shortLabel: '3 000 ₽', weight: 1, stockCap: 1 },
      { id: 'gift-device', shortLabel: '2 000 ₽', weight: 1, stockCap: null },
    ],
  })
  const payload = structuredClone(loadAdminCampaignDetail(sqlite, 'finder')!.live)
  Object.assign(payload.appearance, {
    mechanic: 'quiz',
    pageLayout: 'spin_first',
    quiz: starterQuiz(),
  })
  for (const sector of payload.sectors) sector.quizAnswers = LINKS[sector.id!]
  expect(
    applyCampaignPayloadLive(sqlite, {
      campaignId: 'finder',
      payload,
      actorUserId: 'u-admin',
      actorRole: 'admin_marketer',
      auditAction: 'CAMPAIGN_UPDATE_LIVE',
    })
  ).toEqual({ ok: true })
  const row = () =>
    sqlite.prepare("SELECT * FROM campaigns WHERE id='finder'").get() as DbCampaignRow
  const revision = row().offer_revision
  return {
    sqlite,
    row,
    ask: (answers?: string[], token?: string, nowMs?: number) =>
      holdPrize(
        sqlite,
        { slug: 'finder', action: 'draw', revision, answers, token, journey: randomUUID() },
        nowMs
      ),
    claim: (token: string, sectorId: string, phone: string) =>
      executeAtomicSpin(sqlite, {
        campaignSlug: 'finder',
        canonicalPhone: phone,
        idempotencyKey: randomUUID(),
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Integration',
        revision,
        token,
        selection: { sectorId, respun: false },
      }),
  }
}

it('reserves the gift that suits the answers, never a random one', () => {
  const t = setup()
  try {
    for (const [sectorId, answers] of Object.entries(LINKS).filter(([id]) => id !== 'gift-massage'))
      for (let i = 0; i < 5; i += 1)
        expect(t.ask(answers)).toMatchObject({ ok: true, prize: { winningSectorId: sectorId } })

    const first = t.ask(forMassage)
    if (!first.ok) throw new Error(first.code)
    expect(first.prize).toMatchObject({ winningSectorId: 'gift-massage', canRespin: false })
    // The only massage is reserved: the next guest gets what suits the most of what is left.
    expect(t.ask(forMassage)).toMatchObject({ ok: true, prize: { winningSectorId: 'gift-care' } })
    // The guest who has a reservation cannot look through the other gifts by answering again.
    expect(t.ask(LINKS['gift-device'], first.token)).toMatchObject({
      ok: true,
      prize: { winningSectorId: 'gift-massage' },
    })

    expect(t.claim(first.token, 'gift-massage', '+79160000001')).toMatchObject({ ok: true })
    const issued = t.sqlite
      .prepare("SELECT issued_count FROM campaign_sectors WHERE id='gift-massage'")
      .pluck()
      .get()
    expect(issued).toBe(1)
    const later = Date.now() + PRIZE_HOLD_MS * 2
    expect(t.ask(forMassage, undefined, later)).toMatchObject({
      ok: true,
      prize: { winningSectorId: 'gift-care' },
    })
  } finally {
    t.sqlite.close()
  }
})

it('refuses missing and foreign answers and reserves nothing for them', () => {
  const t = setup()
  try {
    for (const answers of [undefined, [], ['rest', 'hands'], ['rest', 'hands', 'other']])
      expect(t.ask(answers)).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' })
    expect(t.sqlite.prepare('SELECT count(*) FROM spin_holds').pluck().get()).toBe(0)
  } finally {
    t.sqlite.close()
  }
})

it('publishes the questions without a hint of where they lead and keeps no answers', () => {
  const t = setup()
  try {
    const held = t.ask(forMassage)
    if (!held.ok) throw new Error(held.code)
    expect(t.claim(held.token, 'gift-massage', '+79160000002')).toMatchObject({ ok: true })
    const sectors = t.sqlite
      .prepare("SELECT * FROM campaign_sectors WHERE campaign_id='finder'")
      .all() as DbSectorRow[]
    const page = buildPublicCampaignDTO(t.row(), sectors, getClinicSettingsRow(t.sqlite))
    expect(page.appearance.quiz).toEqual(starterQuiz())
    const { quiz: _quiz, ...appearance } = page.appearance
    const rest = JSON.stringify({ ...page, appearance })
    expect(rest).not.toMatch(/quizAnswers|weight|stock/i)
    expect(rest).not.toMatch(/"(?:rest|hands|soon|device|doctor)"/)

    // Only the campaign itself, its editions and its journal know the answers.
    const tables = t.sqlite
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='table'
          AND name NOT IN ('campaigns','campaign_sectors','campaign_versions','audit_logs')`
      )
      .pluck()
      .all() as string[]
    expect(tables).toContain('spin_holds')
    for (const table of tables)
      expect(JSON.stringify(t.sqlite.prepare(`SELECT * FROM "${table}"`).all())).not.toMatch(
        /\b(?:rest|hands|soon)\b/
      )
  } finally {
    t.sqlite.close()
  }
})
