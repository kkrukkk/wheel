import type { QuizQuestion } from '../schemas/campaign'

export const QUIZ_LIMITS = {
  questions: { min: 2, max: 5 },
  answers: { min: 2, max: 4 },
  text: 90,
  label: 48,
} as const

/** A gift lists the answers it suits. */
interface Suits {
  quizAnswers?: readonly string[]
}
export const suits = (gift: Suits, answer: string) => !!gift.quizAnswers?.includes(answer)

/**
 * The gift that suits most of the answers. There is no chance in it: equal gifts go in the order of
 * the list, and the first one also stands for answers that lead nowhere.
 */
export function suitableGift<T extends Suits>(gifts: readonly T[], answers: readonly string[]) {
  let best: T | undefined
  let points = -1
  for (const gift of gifts) {
    const count = answers.filter((answer) => suits(gift, answer)).length
    if (count > points) {
      best = gift
      points = count
    }
  }
  return best
}

/** One answer to every question, each from its own question. */
export function completeAnswers(
  questions: readonly QuizQuestion[],
  answers: readonly string[] | undefined
): answers is readonly string[] {
  return (
    answers?.length === questions.length &&
    questions.every((question, i) => question.answers.some((answer) => answer.id === answers[i]))
  )
}

/**
 * The clinic never asks about health on a promotion page (DEC-13). Stems of words that can only be
 * about it: «больше» and «здорово» must stay possible.
 */
const HEALTH =
  /[а-яё]*(?:диагноз|болезн|заболев|лекарств|беремен|аллерги|противопоказ|хроничес|симптом)[а-яё]*/iu
export const healthWord = (text: string) => HEALTH.exec(text)?.[0]

const question = (text: string, answers: Record<string, string>): QuizQuestion => ({
  text,
  answers: Object.entries(answers).map(([id, label]) => ({ id, label })),
})
/** Works out of the box with the starter gifts, which list these answers. */
export const starterQuiz = (): QuizQuestion[] => [
  question('Чего вам сейчас хочется?', {
    rest: 'Отдохнуть и выдохнуть',
    care: 'Порадовать кожу уходом',
    new: 'Попробовать что-то новое',
  }),
  question('Что вам ближе?', {
    hands: 'Тишина и руки мастера',
    doctor: 'Приём у косметолога',
    device: 'Современный аппарат',
  }),
  question('Когда хотели бы прийти?', {
    soon: 'На этой неделе',
    month: 'В течение месяца',
    later: 'Пока присматриваюсь',
  }),
]
