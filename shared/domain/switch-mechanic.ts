import type { QuizQuestion } from '../schemas/campaign'
import { matchEventCopy } from './invite'
import { changeMechanic, type Mechanic } from './mechanic'
import { starterQuiz } from './quiz'

/** Everything a draft needs to work with another mechanic. Its own words and settings stay. */
export function switchMechanic(
  draft: Parameters<typeof matchEventCopy>[0] & {
    appearance: Parameters<typeof changeMechanic>[0] & { quiz: QuizQuestion[] }
  },
  next: Mechanic
) {
  // The words of an event leave with it, so that the next mechanic finds a stock text to replace.
  if (next !== 'invite') matchEventCopy(draft, null)
  changeMechanic(draft.appearance, next)
  matchEventCopy(draft)
  if (next === 'quiz' && !draft.appearance.quiz.length) draft.appearance.quiz = starterQuiz()
}
