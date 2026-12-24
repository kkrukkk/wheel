import type { GiftMethod } from './gift-delivery'

export const mechanics = ['wheel', 'envelope', 'scratch', 'quiz', 'invite'] as const
export type Mechanic = (typeof mechanics)[number]

/** Campaigns saved with the retired lotto open as the scratch card that replaced it. */
export const readMechanic = (saved: unknown) => (saved === 'lotto' ? 'scratch' : saved)

export const revealLabels: Record<Mechanic, string> = {
  wheel: 'Колесо вращается…',
  envelope: 'Открываем конверт…',
  scratch: 'Найдите три одинаковых подарка',
  quiz: 'Подбираем подарок…',
  invite: 'Сохраняем…',
}

export const mechanicLabels = {
  wheel: 'Колесо',
  envelope: 'Конверт',
  scratch: 'Скретч-карта',
  quiz: 'Подбор',
  invite: 'Приглашение',
}

export const mechanicCopy = {
  wheel: {
    headline: 'Подарки к вашему визиту',
    ctaLabel: 'Крутить колесо',
    metaTitle: 'Колесо фортуны — Re’Me Clinic',
    metaDescription: 'Крутите колесо и узнайте, какой подарок можно получить в Re’Me Clinic.',
  },
  envelope: {
    headline: 'Подарки к вашему визиту',
    ctaLabel: 'Открыть конверт',
    metaTitle: 'Конверт с подарком — Re’Me Clinic',
    metaDescription: 'Откройте конверт и узнайте, какой подарок вас ждёт в Re’Me Clinic.',
  },
  scratch: {
    headline: 'Подарки к вашему визиту',
    ctaLabel: 'Узнать подарок',
    metaTitle: 'Скретч-карта с подарком — Re’Me Clinic',
    metaDescription: 'Сотрите золотой слой, найдите три одинаковых и узнайте свой подарок.',
  },
  quiz: {
    headline: 'Подберём подарок к вашему визиту',
    ctaLabel: 'Подобрать подарок',
    metaTitle: 'Подбор подарка — Re’Me Clinic',
    metaDescription:
      'Ответьте на несколько вопросов, и мы предложим подарок, который вам подойдёт.',
  },
  invite: {
    headline: 'Подарок к вашему визиту',
    ctaLabel: 'Получить подарок',
    metaTitle: 'Приглашение в Re’Me Clinic',
    metaDescription: 'Оставьте номер телефона, и приглашение откроется сразу.',
  },
}

/** The stock words of the lotto and of the first scratch card make no sense over this one. */
const RETIRED_COPY: Record<string, string> = {
  'Открыть окошко': mechanicCopy.scratch.ctaLabel,
  'Лото с подарками — Re’Me Clinic': mechanicCopy.scratch.metaTitle,
  'Выберите одно из девяти окошек и узнайте свой подарок в Re’Me Clinic.':
    mechanicCopy.scratch.metaDescription,
  'Получить открытку': mechanicCopy.scratch.ctaLabel,
  'Подарочная открытка — Re’Me Clinic': mechanicCopy.scratch.metaTitle,
  'Сотрите золотое покрытие и откройте подарок от Re’Me Clinic.':
    mechanicCopy.scratch.metaDescription,
}
export const readStockCopy = (saved: unknown) =>
  typeof saved === 'string' ? (RETIRED_COPY[saved] ?? saved) : saved

// Preserve a marketer’s own copy when switching the interaction.
export function changeMechanic(
  appearance: typeof mechanicCopy.wheel & {
    mechanic: Mechanic
    giftMethod: GiftMethod
    pageLayout: 'form_first' | 'spin_first'
    compareLayouts: boolean
    allowRespin: boolean
  },
  next: Mechanic
) {
  // An invitation has nothing to draw: the phone is its only step, and there is one attempt.
  if (next === 'invite')
    Object.assign(appearance, {
      giftMethod: 'phone',
      pageLayout: 'form_first',
      compareLayouts: false,
      allowRespin: false,
    })
  // The answers choose the gift, so it is reserved before the phone, and once.
  if (next === 'quiz')
    Object.assign(appearance, {
      pageLayout: 'spin_first',
      compareLayouts: false,
      allowRespin: false,
    })
  for (const key of ['headline', 'ctaLabel', 'metaTitle', 'metaDescription'] as const) {
    if (appearance[key] === mechanicCopy[appearance.mechanic][key])
      appearance[key] = mechanicCopy[next][key]
  }
  appearance.mechanic = next
}
