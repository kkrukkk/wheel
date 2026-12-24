// Synthetic development seed. Never runs in production (use `pnpm db:provision-admin` there).
//
//   pnpm db:seed             staff accounts + campaigns, only into an empty campaign table
//   pnpm db:seed -- --reset  wipes campaigns, leads, certificates, events, audit and staff
//                            sessions first (staff accounts stay), then seeds again
//
// NODE_ENV=test (the E2E server) gets two live campaigns, one per entry mode,
// and one draft. Everything else gets one campaign per preset and lifecycle state.
// Patient activity is not written here: `pnpm db:demo` creates it through the real API.
import { hashPassword } from 'better-auth/crypto'
import { randomUUID } from 'node:crypto'
import { developmentSettings } from './development.mjs'
const { formatMskDateYmd } = await import('../shared/domain/msk.ts')
const { openMigratedDatabase, ensureAppendOnlyAuditTriggers } =
  await import('../server/db/client.ts')
const { defaultFormFields, buildDefaultAppearance, buildDefaultLegal, buildDefaultResult } =
  await import('../shared/schemas/campaign.ts')
const { CLINIC_PLACE, DEMO_SQNS_URL: defaultSqns } = await import('../shared/constants/clinic.ts')
const { matchEventCopy } = await import('../shared/domain/invite.ts')
const { getPresetById } = await import('../shared/constants/presets.ts')
const { backdropPath, presetBackdrop } = await import('../shared/constants/campaign-art.ts')
const { wheelColors } = await import('../shared/domain/wheel.ts')

const { dbPath, admin, reception } = developmentSettings()
const reset = process.argv.includes('--reset') || process.env.SEED_RESET === '1'
const withDemoCampaigns = process.env.NODE_ENV !== 'test'

const DAY = 24 * 3600 * 1000
const { sqlite } = openMigratedDatabase(dbPath)
try {
  // A reset is the one place the append-only audit log may be emptied: a synthetic database
  // rebuilt from scratch. The triggers come back before anything else runs.
  if (reset) {
    sqlite.transaction(() => {
      sqlite.exec(`
        DROP TRIGGER IF EXISTS trg_audit_logs_no_update;
        DROP TRIGGER IF EXISTS trg_audit_logs_no_delete;
        DELETE FROM spin_holds;
        DELETE FROM journeys;
        DELETE FROM follow_up_calls;
        DELETE FROM campaign_versions;
        DELETE FROM telegram_deliveries;
        DELETE FROM campaign_events;
        DELETE FROM entitlements;
        DELETE FROM leads;
        DELETE FROM policy_editions;
        DELETE FROM campaign_sectors;
        DELETE FROM campaigns;
        DELETE FROM audit_logs;
        DELETE FROM session;
      `)
      ensureAppendOnlyAuditTriggers(sqlite)
    })()
    console.log(`Reset demo data in ${dbPath} (staff accounts kept, staff signed out)`)
  }

  const now = Date.now()

  if (process.env.E2E_FIXTURES === '1' && process.env.NODE_ENV === 'test') {
    sqlite.exec(
      "UPDATE clinic_settings SET yandex_metrica_id='12345678',vk_pixel_id='1234567' WHERE id=1"
    )
  }

  // 2. Staff accounts (idempotent)
  async function ensureStaff({ email, name, role, password }) {
    const existing = sqlite.prepare('SELECT id FROM user WHERE email = ?').get(email)
    if (existing) return existing.id

    const userId = randomUUID()
    const passwordHash = await hashPassword(password)
    sqlite
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, role, is_active, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, 1, ?, ?)`
      )
      .run(userId, name, email, role, now, now)

    sqlite
      .prepare(
        `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
         VALUES (?, ?, 'credential', ?, ?, ?, ?)`
      )
      .run(randomUUID(), userId, userId, passwordHash, now, now)

    return userId
  }

  const adminId = await ensureStaff(admin)
  await ensureStaff(reception)

  // 3. Shared campaign building blocks
  // Keep the single-field demo as a fixture for campaigns created before the name preset.
  const form = { fields: defaultFormFields('phone') }
  const legal = {
    ...buildDefaultLegal(),
    pdnDocument: 'Учебный документ. Обработка номера телефона для выдачи тестового сертификата.',
    privacyDocument:
      'Учебный документ. В демонстрационной базе используются только синтетические данные.',
    rulesUrl: '',
    rulesSummaryText: '',
  }
  const baseResult = buildDefaultResult(defaultSqns)

  const insCampaign = sqlite.prepare(
    `INSERT INTO campaigns
       (id, slug, name, status, is_archived, is_guaranteed_prize, starts_at_ms, ends_at_ms, show_countdown, exhausted_sector_mode, exhausted_alerted, cooldown_mode, cooldown_days, validity_mode, validity_fixed_date, validity_relative_days, redemption_hard_cutoff_date, theme_preset, appearance_config_json, form_config_json, legal_config_json, result_config_json, published_at_ms, created_by_user_id, created_at_ms, updated_at_ms)
     VALUES (@id, @slug, @name, @status, 0, 1, @startsAtMs, @endsAtMs, 1, 'MARK_DEPLETED', 0, @cooldownMode, @cooldownDays, 'RELATIVE_DAYS', NULL, @validityDays, @hardCutoff, @preset, @appearance, @form, @legal, @result, @publishedAtMs, @adminId, @createdAtMs, @createdAtMs)`
  )

  const insSector = sqlite.prepare(
    `INSERT INTO campaign_sectors
       (id, campaign_id, display_order, status, short_label, full_title, color_hex, prize_type, prize_payload_json, offer_rules_json, weight, stock_cap, issued_count, code_mode, code_prefix, static_code, low_stock_threshold, created_at_ms, updated_at_ms)
     VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'REME-', ?, ?, ?, ?)`
  )

  /** One campaign and its prizes; wedge colours always come from the preset's own palette. */
  function seedCampaign({
    id,
    slug,
    name,
    status,
    preset,
    appearance,
    result = {},
    startsAtMs = null,
    endsAtMs = null,
    publishedAtMs = null,
    createdAtMs = now,
    cooldownMode = 'INDEPENDENT',
    cooldownDays = null,
    validityDays = 21,
    hardCutoff = null,
    sectors,
  }) {
    const draft = {
      appearance: {
        ...buildDefaultAppearance(preset, appearance.mechanic),
        backgroundImagePath: backdropPath(presetBackdrop(preset).id),
        ...appearance,
      },
      form: structuredClone(form),
      result: { ...baseResult, ...result },
    }
    matchEventCopy(draft)
    insCampaign.run({
      id,
      slug,
      name,
      status,
      startsAtMs,
      endsAtMs,
      cooldownMode,
      cooldownDays,
      validityDays,
      hardCutoff,
      preset,
      appearance: JSON.stringify(draft.appearance),
      form: JSON.stringify(draft.form),
      legal: JSON.stringify(legal),
      result: JSON.stringify(draft.result),
      publishedAtMs,
      adminId,
      createdAtMs,
    })
    const palette = wheelColors(getPresetById(preset).wheel, sectors.length)
    sectors.forEach((s, idx) => {
      insSector.run(
        s.id ?? `${id}-${idx}`,
        id,
        idx,
        s.shortLabel,
        s.fullTitle,
        palette[idx],
        s.prizeType,
        JSON.stringify({ ...s.payload, featured: slug === 'first-visit' && idx === 1 }),
        JSON.stringify(s.rules),
        s.weight,
        s.stockCap,
        s.staticCode ? 'STATIC' : 'AUTO_GENERATED',
        s.staticCode ?? null,
        s.lowStockThreshold,
        createdAtMs,
        createdAtMs
      )
    })
  }

  const rules = (eligibleServicesText, minCheckRub = null) => ({
    eligibleServicesText,
    minCheckRub,
    stackableWithOtherPromos: false,
    stackableWithLoyaltyBonuses: false,
  })

  const fixed = (amountRub, shortSublabel, serviceLine) => ({
    // A plain space between thousands, as staff type it; display typography adds the no-break.
    shortLabel: `${String(amountRub).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₽`,
    prizeType: 'FIXED_DISCOUNT',
    payload: { amountRub, shortSublabel, serviceLine },
  })
  const percent = (value, shortSublabel, serviceLine) => ({
    shortLabel: `−${value}%`,
    prizeType: 'PERCENT_DISCOUNT',
    payload: { percent: value, shortSublabel, serviceLine },
  })
  const gift = (shortLabel, giftName, shortSublabel, serviceLine) => ({
    shortLabel,
    prizeType: 'FREE_SERVICE_OR_GIFT',
    payload: { giftName, shortSublabel, serviceLine, benefitKind: 'GIFT', valuationRub: 2500 },
  })

  const campaignCount = sqlite.prepare('SELECT COUNT(*) AS cnt FROM campaigns').get().cnt
  if (campaignCount === 0) {
    // 4. The active BELLARTI campaign: the E2E suite drives it, so its ids, slug, prizes, weights
    //    and stock stay fixed. Published last, so the home page leads to it.
    const bellartiId = 'cmp-bellarti-winter'
    seedCampaign({
      id: bellartiId,
      slug: 'bellarti-winter',
      name: 'BELLARTI «Белая коза» — зимняя акция',
      status: 'ACTIVE',
      preset: 'reme-graphite',
      appearance: {
        headline: 'Подарки к вашему визиту',
        backgroundImagePath: '/campaign-art/pearls.webp',
      },
      result: { sqnsBookingUrl: `${defaultSqns}#/combo/bellarti` },
      startsAtMs: now - DAY,
      endsAtMs: now + 90 * DAY,
      publishedAtMs: now,
      hardCutoff: formatMskDateYmd(now + 111 * DAY),
      sectors: [
        {
          id: 'sec-6000',
          ...fixed(6000, 'BELLARTI', 'на процедуру BELLARTI «Белая коза»'),
          fullTitle: 'Сертификат 6 000 ₽ на процедуру BELLARTI «Белая коза»',
          rules: rules('BELLARTI «Белая коза»', 18000),
          weight: 8,
          stockCap: 10,
          lowStockThreshold: 3,
        },
        {
          id: 'sec-4000',
          ...fixed(4000, 'BELLARTI', 'на процедуру BELLARTI «Белая коза»'),
          fullTitle: 'Сертификат 4 000 ₽ на процедуру BELLARTI «Белая коза»',
          rules: rules('BELLARTI «Белая коза»', 12000),
          weight: 14,
          stockCap: 25,
          lowStockThreshold: 5,
        },
        {
          id: 'sec-massage',
          ...gift(
            'Массаж',
            'Массаж лица 45 мин',
            '45 минут',
            '45 минут авторского массажа лица, шеи и декольте в подарок'
          ),
          fullTitle: '45 минут авторского массажа лица, шеи и декольте в подарок',
          rules: rules('Авторский массаж лица, шеи и декольте'),
          weight: 18,
          stockCap: 15,
          lowStockThreshold: 3,
        },
        {
          id: 'sec-3000',
          ...fixed(3000, 'инъекции', 'на инъекционную косметологию в Re’Me Clinic'),
          fullTitle: 'Сертификат 3 000 ₽ на инъекционную косметологию',
          rules: rules('Инъекционные процедуры клиники', 10000),
          weight: 22,
          stockCap: null,
          lowStockThreshold: 5,
        },
        {
          id: 'sec-10pct',
          ...percent(10, 'Morpheus8', 'на аппаратный RF-лифтинг Morpheus8'),
          fullTitle: 'Скидка 10% на RF-лифтинг Morpheus8',
          rules: rules('Аппаратный RF-лифтинг Morpheus8'),
          weight: 20,
          stockCap: null,
          lowStockThreshold: 5,
        },
        {
          id: 'sec-1500',
          ...fixed(1500, 'уход Re’Me', 'на уходовые процедуры Re’Me Clinic'),
          fullTitle: 'Сертификат 1 500 ₽ на уходовые процедуры Re’Me Clinic',
          rules: rules('Уходовые программы и диагностика'),
          weight: 18,
          stockCap: null,
          lowStockThreshold: 5,
        },
      ],
    })

    // 5. A draft being prepared for spring: staff see Draft next to Active.
    seedCampaign({
      id: 'cmp-travertine-draft',
      slug: 'spring-care',
      name: 'Весенние уходовые программы',
      status: 'DRAFT',
      preset: 'amethyst',
      appearance: {
        headline: 'Весна для вашей кожи',
        subtitle: 'Подарок на уходовые программы Re’Me Clinic',
      },
      cooldownMode: 'CLINIC_COOLDOWN_DAYS',
      cooldownDays: 30,
      validityDays: 14,
      createdAtMs: now - 2 * DAY,
      sectors: [
        {
          ...fixed(2000, 'уход', 'на уходовые программы Re’Me Clinic'),
          fullTitle: 'Сертификат 2 000 ₽ на уходовые программы',
          rules: rules('Уходовые программы клиники', 6000),
          weight: 20,
          stockCap: 30,
          lowStockThreshold: 5,
        },
        {
          ...percent(15, 'пилинг', 'на курс пилингов'),
          fullTitle: 'Скидка 15% на курс пилингов',
          rules: rules('Химические пилинги'),
          weight: 20,
          stockCap: null,
          lowStockThreshold: 5,
        },
        {
          ...gift('Диагностика', 'Диагностика кожи', 'кожи', 'кожи на аппарате в подарок'),
          fullTitle: 'Аппаратная диагностика кожи в подарок',
          rules: rules('Диагностика кожи'),
          weight: 25,
          stockCap: 40,
          lowStockThreshold: 5,
        },
        {
          ...fixed(1000, 'уход', 'на любую уходовую процедуру'),
          fullTitle: 'Сертификат 1 000 ₽ на любую уходовую процедуру',
          rules: rules('Уходовые процедуры клиники'),
          weight: 35,
          stockCap: null,
          lowStockThreshold: 5,
        },
      ],
    })

    // 6. A second live campaign, for QR codes at the reception desk.
    seedCampaign({
      id: 'cmp-first-visit',
      slug: 'first-visit',
      name: 'Подарок к первому визиту',
      status: 'ACTIVE',
      preset: 'malachite',
      appearance: {
        pageLayout: 'spin_first',
        allowRespin: true,
        headline: 'Подарок к первому визиту',
        subtitle: 'Оставьте номер, и колесо выберет ваш подарок.',
      },
      startsAtMs: now - 12 * DAY,
      endsAtMs: now + 60 * DAY,
      publishedAtMs: now - 12 * DAY,
      createdAtMs: now - 14 * DAY,
      validityDays: 30,
      sectors: [
        {
          ...gift(
            'Консультация',
            'Консультация косметолога',
            'косметолога',
            'консультация косметолога с планом ухода в подарок'
          ),
          fullTitle: 'Консультация косметолога с планом ухода в подарок',
          rules: rules('Первичная консультация косметолога'),
          weight: 30,
          stockCap: 40,
          lowStockThreshold: 5,
        },
        {
          ...fixed(2000, 'уход', 'на первую уходовую процедуру'),
          fullTitle: 'Сертификат 2 000 ₽ на первую уходовую процедуру',
          rules: rules('Уходовые процедуры клиники', 6000),
          weight: 20,
          stockCap: 20,
          lowStockThreshold: 4,
        },
        {
          ...percent(15, 'пилинг', 'на первый пилинг'),
          fullTitle: 'Скидка 15% на первый пилинг',
          rules: rules('Химические пилинги'),
          weight: 20,
          stockCap: null,
          lowStockThreshold: 5,
        },
        {
          ...gift('Диагностика', 'Диагностика кожи', 'кожи', 'кожи на аппарате в подарок'),
          fullTitle: 'Аппаратная диагностика кожи в подарок',
          rules: rules('Диагностика кожи'),
          weight: 15,
          stockCap: 15,
          lowStockThreshold: 3,
        },
        {
          ...fixed(1000, 'инъекции', 'на инъекционную процедуру'),
          fullTitle: 'Сертификат 1 000 ₽ на инъекционную процедуру',
          rules: rules('Инъекционные процедуры клиники', 8000),
          weight: 10,
          stockCap: null,
          lowStockThreshold: 5,
        },
        {
          ...percent(10, 'Morpheus8', 'на RF-лифтинг Morpheus8'),
          fullTitle: 'Скидка 10% на RF-лифтинг Morpheus8',
          rules: rules('Аппаратный RF-лифтинг Morpheus8'),
          weight: 5,
          stockCap: null,
          lowStockThreshold: 5,
        },
      ],
    })

    if (withDemoCampaigns) {
      // 7. An evening event on the dark preset, paused between dates.
      seedCampaign({
        id: 'cmp-evening',
        slug: 'evening-glow',
        name: 'Вечер красоты в Re’Me',
        status: 'PAUSED',
        preset: 'mineral-fig',
        appearance: {
          mechanic: 'scratch',
          headline: 'Вечер красоты в Re’Me',
          subtitle: 'Подарки гостям закрытого вечера клиники',
        },
        startsAtMs: now - 20 * DAY,
        endsAtMs: now + 40 * DAY,
        publishedAtMs: now - 20 * DAY,
        createdAtMs: now - 25 * DAY,
        validityDays: 14,
        sectors: [
          {
            ...fixed(5000, 'BELLARTI', 'на процедуру BELLARTI «Белая коза»'),
            fullTitle: 'Сертификат 5 000 ₽ на процедуру BELLARTI «Белая коза»',
            rules: rules('BELLARTI «Белая коза»', 15000),
            weight: 10,
            stockCap: 8,
            lowStockThreshold: 2,
          },
          {
            ...gift('Массаж', 'Массаж лица 45 мин', '45 минут', '45 минут авторского массажа лица'),
            fullTitle: '45 минут авторского массажа лица в подарок',
            rules: rules('Авторский массаж лица, шеи и декольте'),
            weight: 25,
            stockCap: 20,
            lowStockThreshold: 3,
          },
          {
            ...percent(20, 'уход', 'на уходовую программу'),
            fullTitle: 'Скидка 20% на уходовую программу',
            rules: rules('Уходовые программы клиники'),
            weight: 35,
            stockCap: null,
            lowStockThreshold: 5,
          },
          {
            ...fixed(2500, 'инъекции', 'на инъекционную косметологию'),
            fullTitle: 'Сертификат 2 500 ₽ на инъекционную косметологию',
            rules: rules('Инъекционные процедуры клиники', 9000),
            weight: 30,
            stockCap: null,
            lowStockThreshold: 5,
          },
        ],
      })

      // 8. A finished autumn course: the ended page and its archive of results.
      seedCampaign({
        id: 'cmp-morpheus-autumn',
        slug: 'morpheus-autumn',
        name: 'Morpheus8 — осенний курс',
        status: 'ENDED',
        preset: 'reme-graphite',
        appearance: {
          headline: 'Осенний курс Morpheus8',
          subtitle: 'Подарки к курсу RF-лифтинга',
        },
        result: {
          customEndedHeadline: 'Осенний курс завершён',
          customEndedDescription: 'Следите за новыми акциями Re’Me Clinic.',
        },
        startsAtMs: now - 70 * DAY,
        endsAtMs: now - 5 * DAY,
        publishedAtMs: now - 70 * DAY,
        createdAtMs: now - 72 * DAY,
        sectors: [
          {
            ...percent(15, 'Morpheus8', 'на курс RF-лифтинга Morpheus8'),
            fullTitle: 'Скидка 15% на курс RF-лифтинга Morpheus8',
            rules: rules('Аппаратный RF-лифтинг Morpheus8'),
            weight: 25,
            stockCap: 20,
            lowStockThreshold: 3,
          },
          {
            ...fixed(3000, 'Morpheus8', 'на процедуру Morpheus8'),
            fullTitle: 'Сертификат 3 000 ₽ на процедуру Morpheus8',
            rules: rules('Аппаратный RF-лифтинг Morpheus8', 20000),
            weight: 20,
            stockCap: 15,
            lowStockThreshold: 3,
          },
          {
            ...gift(
              'Маска',
              'Восстанавливающая маска',
              'после',
              'восстанавливающая маска после процедуры'
            ),
            fullTitle: 'Восстанавливающая маска после процедуры в подарок',
            rules: rules('Постпроцедурный уход'),
            weight: 30,
            stockCap: null,
            lowStockThreshold: 5,
          },
          {
            ...fixed(1500, 'уход', 'на домашний уход'),
            fullTitle: 'Сертификат 1 500 ₽ на средства домашнего ухода',
            rules: rules('Косметика для домашнего ухода'),
            weight: 25,
            stockCap: null,
            lowStockThreshold: 5,
          },
        ],
      })

      // 9. Stress data for the redeem desk: a long campaign name, a prize title that runs to three
      //    lines and one shared promo code for every guest. `pnpm db:demo` issues it to several phones.
      seedCampaign({
        id: 'cmp-open-days',
        slug: 'open-days',
        name: 'Дни открытых дверей Re’Me Clinic: консультация косметолога, диагностика кожи и подарки к первой процедуре',
        status: 'ACTIVE',
        preset: 'cherry-velvet',
        appearance: {
          mechanic: 'envelope',
          headline: 'Дни открытых дверей',
          subtitle:
            'Один промокод для всех гостей: администратор найдёт подарок по номеру телефона.',
        },
        startsAtMs: now - 3 * DAY,
        endsAtMs: now + 30 * DAY,
        publishedAtMs: now - 3 * DAY,
        createdAtMs: now - 4 * DAY,
        validityDays: 30,
        sectors: [
          {
            ...gift(
              'Уход',
              'Программа ухода',
              'в подарок',
              'комплексная программа ухода в подарок'
            ),
            fullTitle:
              'Комплексная программа ухода в подарок: консультация косметолога, аппаратная диагностика кожи, бережное очищение и восстанавливающая маска после процедуры',
            rules: rules(
              'Консультация косметолога, аппаратная диагностика кожи, уходовые процедуры и постпроцедурный уход',
              7500
            ),
            staticCode: 'OPENDAYS',
            weight: 60,
            stockCap: null,
            lowStockThreshold: 5,
          },
          {
            ...fixed(1000, 'уход', 'на любую уходовую процедуру'),
            fullTitle: 'Сертификат 1 000 ₽ на любую уходовую процедуру',
            rules: rules('Уходовые процедуры клиники'),
            staticCode: 'OPENDAYS',
            weight: 40,
            stockCap: null,
            lowStockThreshold: 5,
          },
        ],
      })

      // 10. An invitation to an evening at the clinic: one gift, a date, a place and forty seats.
      seedCampaign({
        id: 'cmp-new-year-evening',
        slug: 'new-year-evening',
        name: 'Новогодний вечер',
        status: 'ACTIVE',
        preset: 'midnight-ruby',
        appearance: {
          mechanic: 'invite',
          headline: 'Новогодний вечер в Re’Me',
          event: { date: formatMskDateYmd(now + 5 * DAY), time: '19:00', place: CLINIC_PLACE },
        },
        startsAtMs: now - 2 * DAY,
        publishedAtMs: now - 2 * DAY,
        createdAtMs: now - 3 * DAY,
        sectors: [
          {
            ...gift('Ритуал', 'SPA-ритуал для лица', 'для лица', 'SPA-ритуал для лица в подарок'),
            fullTitle: 'SPA-ритуал для лица в подарок гостям вечера',
            rules: rules('Ритуалы для лица'),
            weight: 10,
            stockCap: 40,
            lowStockThreshold: 5,
          },
        ],
      })

      // 11. Three questions instead of a draw: every gift names the answers it suits.
      const suiting = (line, answers, minCheckRub) => ({
        ...rules(line, minCheckRub),
        quizAnswers: answers,
      })
      seedCampaign({
        id: 'cmp-gift-finder',
        slug: 'gift-finder',
        name: 'Подбор подарка',
        status: 'ACTIVE',
        preset: 'coffee-amber',
        appearance: { mechanic: 'quiz' },
        startsAtMs: now - 6 * DAY,
        endsAtMs: now + 40 * DAY,
        publishedAtMs: now - 6 * DAY,
        createdAtMs: now - 7 * DAY,
        sectors: [
          {
            ...gift('Массаж', 'Массаж лица 45 мин', '45 минут', '45 минут массажа лица в подарок'),
            fullTitle: '45 минут авторского массажа лица в подарок',
            rules: suiting('Авторский массаж лица', ['rest', 'hands', 'soon']),
            weight: 10,
            stockCap: 30,
            lowStockThreshold: 5,
          },
          {
            ...fixed(3000, 'инъекции', 'на инъекционную косметологию в Re’Me Clinic'),
            fullTitle: 'Сертификат 3 000 ₽ на инъекционную косметологию',
            rules: suiting(
              'Инъекционные процедуры клиники',
              ['care', 'doctor', 'soon', 'later'],
              10000
            ),
            weight: 10,
            stockCap: null,
            lowStockThreshold: 5,
          },
          {
            ...percent(10, 'Morpheus8', 'на аппаратный RF-лифтинг Morpheus8'),
            fullTitle: 'Скидка 10% на RF-лифтинг Morpheus8',
            rules: suiting('Аппаратный RF-лифтинг Morpheus8', ['new', 'device', 'month']),
            weight: 10,
            stockCap: null,
            lowStockThreshold: 5,
          },
          {
            ...fixed(1500, 'уход Re’Me', 'на уходовые процедуры Re’Me Clinic'),
            fullTitle: 'Сертификат 1 500 ₽ на уходовые процедуры Re’Me Clinic',
            rules: suiting('Уходовые программы и диагностика', ['care', 'hands', 'month', 'later']),
            weight: 10,
            stockCap: null,
            lowStockThreshold: 5,
          },
        ],
      })
    }

    sqlite
      .prepare(
        `INSERT INTO audit_logs (category, action, actor_user_id, actor_role, entity_type, entity_id, reason, created_at_ms)
         VALUES ('CONFIG', 'SEED_BOOTSTRAP', ?, 'admin_marketer', 'campaign', ?, 'Initial clinic seed', ?)`
      )
      .run(adminId, bellartiId, now)
  }

  const total = sqlite.prepare('SELECT COUNT(*) AS cnt FROM campaigns').get().cnt
  console.log(`Seed complete for ${dbPath} (${total} campaigns)`)
} finally {
  sqlite.close()
}
