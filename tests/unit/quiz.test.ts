import { describe, expect, it } from 'vitest'
import { completeAnswers, healthWord, starterQuiz, suitableGift } from '../../shared/domain/quiz'
import { switchMechanic } from '../../shared/domain/switch-mechanic'
import { validateCampaignConfig } from '../../shared/domain/campaign-validation'
import { campaignChanges } from '../../shared/domain/campaign-changes'
import {
  editorIssueFromValidation,
  editorIssueFromZod,
  type FieldIssueLike,
} from '../../shared/domain/field-errors'
import {
  buildDefaultAppearance,
  buildDefaultLegal,
  buildDefaultResult,
  buildStarterSectors,
  campaignEditorPayloadSchema,
  defaultFormFields,
} from '../../shared/schemas/campaign'

/** A new wheel turned into a quiz. */
function draft() {
  const payload = campaignEditorPayloadSchema.parse({
    name: 'Подбор',
    slug: 'finder',
    cooldownMode: 'INDEPENDENT',
    validityMode: 'RELATIVE_DAYS',
    validityRelativeDays: 14,
    themePreset: 'reme-graphite',
    appearance: buildDefaultAppearance('reme-graphite'),
    form: { fields: defaultFormFields() },
    legal: { ...buildDefaultLegal(), pdnDocument: 'Согласие', privacyDocument: 'Политика' },
    result: buildDefaultResult(),
    sectors: buildStarterSectors('reme-graphite'),
  })
  switchMechanic(payload, 'quiz')
  return payload
}
const codes = (payload: ReturnType<typeof draft>) =>
  validateCampaignConfig(payload).issues.filter((issue) => issue.code.startsWith('QUIZ'))

describe('the gift that suits the answers', () => {
  const gifts = [
    { id: 'first', quizAnswers: ['a1', 'b1'] },
    { id: 'second', quizAnswers: ['a2', 'b1'] },
    { id: 'plain' },
  ]
  it('takes the most points, then the order of the list, and always finds one', () => {
    expect(suitableGift(gifts, ['a2', 'b1'])?.id).toBe('second')
    expect(suitableGift(gifts, ['a3', 'b1'])?.id).toBe('first')
    expect(suitableGift(gifts, ['a3', 'b3'])?.id).toBe('first')
    // The best one is taken by somebody else: the next one that suits.
    expect(suitableGift(gifts.slice(1), ['a1', 'b1'])?.id).toBe('second')
    expect(suitableGift([], ['a1'])).toBeUndefined()
  })

  it('wants one answer to every question, each from its own question', () => {
    const quiz = starterQuiz()
    expect(completeAnswers(quiz, ['rest', 'hands', 'soon'])).toBe(true)
    for (const wrong of [
      undefined,
      [],
      ['rest', 'hands'],
      ['hands', 'rest', 'soon'],
      ['rest', 'hands', 'soon', 'soon'],
      ['rest', 'hands', 'nothing'],
    ])
      expect(completeAnswers(quiz, wrong)).toBe(false)
  })

  it('leads every set of starter answers to a gift, and every starter gift can be reached', () => {
    const { sectors, appearance } = draft()
    const [one, two, three] = appearance.quiz.map((q) => q.answers.map((a) => a.id))
    const reached = new Set(
      one!.flatMap((a) =>
        two!.flatMap((b) => three!.map((c) => suitableGift(sectors, [a, b, c])!.shortLabel))
      )
    )
    expect([...reached].sort()).toEqual(sectors.map((s) => s.shortLabel).sort())
  })
})

describe('a quiz in the editor', () => {
  it('opens with questions first and passes the checks with the starter gifts', () => {
    const payload = draft()
    expect(payload.appearance).toMatchObject({
      mechanic: 'quiz',
      pageLayout: 'spin_first',
      compareLayouts: false,
      allowRespin: false,
      headline: 'Подберём подарок к вашему визиту',
    })
    expect(codes(payload)).toEqual([])
    // Going to a wheel and back keeps the questions the marketer has written.
    payload.appearance.quiz[0]!.text = 'Свой вопрос'
    switchMechanic(payload, 'wheel')
    switchMechanic(payload, 'quiz')
    expect(payload.appearance.quiz[0]!.text).toBe('Свой вопрос')
  })

  it('saves a half-written question and explains what is missing before it is published', () => {
    const payload = draft()
    const [first, second] = payload.appearance.quiz
    first!.text = ''
    second!.text = 'Есть ли у вас хронические заболевания?'
    second!.answers[0]!.label = ''
    for (const gift of payload.sectors)
      gift.quizAnswers = gift.quizAnswers?.filter((id) => !['soon', 'month', 'later'].includes(id))
    expect(campaignEditorPayloadSchema.safeParse(payload).success).toBe(true)
    expect(codes(payload).map(({ code, field }) => [code, field])).toEqual([
      ['QUIZ_TEXT', 'appearance.quiz.0.text'],
      ['QUIZ_HEALTH', 'appearance.quiz.1.text'],
      ['QUIZ_ANSWER', 'appearance.quiz.1.answers.0.label'],
      ['QUIZ_NO_GIFTS', 'appearance.quiz.2.answers'],
    ])
    expect(editorIssueFromValidation(codes(payload)[2]!)).toMatchObject({
      target: 'appearance.quiz.1.answers.0.label',
      place: 'Вопрос 2 · Ответ',
    })
    payload.appearance.quiz = payload.appearance.quiz.slice(0, 1)
    expect(codes(payload).map(({ code }) => code)).toContain('QUIZ_LENGTH')
  })

  it('points a rejected field at its question', () => {
    const payload = draft()
    payload.appearance.quiz[1]!.text = 'я'.repeat(200)
    const result = campaignEditorPayloadSchema.safeParse(payload)
    expect(editorIssueFromZod(result.error!.issues[0] as FieldIssueLike)).toMatchObject({
      tab: 'campaign',
      target: 'appearance.quiz.1.text',
    })
  })

  it('refuses the settings of a draw and names answers that lead nowhere', () => {
    const payload = draft()
    payload.appearance.allowRespin = true
    expect(codes(payload).map(({ code }) => code)).toEqual(['QUIZ_SETUP'])
    payload.appearance.allowRespin = false
    for (const gift of payload.sectors)
      gift.quizAnswers = gift.quizAnswers?.filter((id) => id !== 'later')
    const { issues, warnings } = validateCampaignConfig(payload)
    expect(issues.filter(({ code }) => code.startsWith('QUIZ'))).toEqual([])
    expect(warnings.find(({ code }) => code === 'QUIZ_IDLE_ANSWER')?.message).toContain(
      '«Пока присматриваюсь»'
    )
  })

  it('shows changed questions and links among the changes to publish', () => {
    const before = draft()
    const after = structuredClone(before)
    after.appearance.quiz[0]!.text = 'Другой вопрос'
    after.sectors[2]!.quizAnswers = ['rest']
    expect(campaignChanges(before, after).map(({ label }) => label)).toEqual([
      'Вопросы подбора',
      expect.stringMatching(/^Подарок 3/),
    ])
  })
})

it('asks nobody about health, without stumbling over ordinary words', () => {
  for (const text of ['Есть ли аллергия?', 'Вы беременны?', 'Ваш диагноз', 'Какие симптомы?'])
    expect(healthWord(text)).toBeTruthy()
  for (const text of ['Чего хочется больше?', 'Как здорово!', 'Больно красиво', 'Уход за кожей'])
    expect(healthWord(text)).toBeUndefined()
})
