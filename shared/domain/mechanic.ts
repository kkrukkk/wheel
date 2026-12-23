export const mechanics = ['wheel', 'envelope', 'scratch'] as const
export type Mechanic = (typeof mechanics)[number]

/** Campaigns saved with the retired lotto open as the scratch card that replaced it. */
export const readMechanic = (saved: unknown) => (saved === 'lotto' ? 'scratch' : saved)

export const revealLabels: Record<Mechanic, string> = {
  wheel: 'Колесо вращается…',
  envelope: 'Открываем конверт…',
  scratch: 'Найдите три одинаковых подарка',
}

export const mechanicLabels = {
  wheel: 'Колесо',
  envelope: 'Конверт',
  scratch: 'Скретч-карта',
}

export const mechanicCopy = {
  wheel: {
    ctaLabel: 'Крутить колесо',
    metaTitle: 'Колесо фортуны — Re’Me Clinic',
    metaDescription: 'Крутите колесо и узнайте, какой подарок можно получить в Re’Me Clinic.',
  },
  envelope: {
    ctaLabel: 'Открыть конверт',
    metaTitle: 'Конверт с подарком — Re’Me Clinic',
    metaDescription: 'Откройте конверт и узнайте, какой подарок вас ждёт в Re’Me Clinic.',
  },
  scratch: {
    ctaLabel: 'Узнать подарок',
    metaTitle: 'Скретч-карта с подарком — Re’Me Clinic',
    metaDescription: 'Сотрите золотой слой, найдите три одинаковых и узнайте свой подарок.',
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
  appearance: typeof mechanicCopy.wheel & { mechanic: Mechanic },
  next: Mechanic
) {
  for (const key of ['ctaLabel', 'metaTitle', 'metaDescription'] as const) {
    if (appearance[key] === mechanicCopy[appearance.mechanic][key])
      appearance[key] = mechanicCopy[next][key]
  }
  appearance.mechanic = next
}
