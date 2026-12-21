import type { PresetId } from '../constants/presets'
export const mechanics = ['wheel', 'envelope', 'scratch'] as const
export type Mechanic = (typeof mechanics)[number]

export const revealLabels: Record<Mechanic, string> = {
  wheel: 'Колесо вращается…',
  envelope: 'Открываем конверт…',
  scratch: 'Открываем подарок…',
}

export const mechanicLabels = {
  wheel: 'Колесо',
  envelope: 'Конверт',
  scratch: 'Открытка',
}

/** The quiet way past the foil: scratching stays the main gesture, the skip works from a keyboard. */
export const SCRATCH_SKIP_LABEL = 'Открыть без стирания'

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
    ctaLabel: 'Получить открытку',
    metaTitle: 'Подарочная открытка — Re’Me Clinic',
    metaDescription: 'Сотрите золотое покрытие и откройте подарок от Re’Me Clinic.',
  },
}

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

export const paperColors: Record<PresetId, string> = {
  'brandbook-olive': '#204035',
  'warm-travertine': '#5E4D36',
  'mineral-fig': '#2B241E',
  'botanical-sage': '#334A3B',
  'warm-terracotta': '#783E2F',
  'new-year-fir': '#6e2333',
}
