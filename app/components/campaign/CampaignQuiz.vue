<script setup lang="ts">
import type { QuizQuestion } from '~~/shared/schemas/campaign'
import { typo } from '~~/shared/domain/typography'
import { revealInFrame } from '~/utils/fullyVisible'

/** One question on the sheet of the ticket, its answers on the stub: later the gift and the form. */
const props = defineProps<{
  questions: readonly QuizQuestion[]
  answers: readonly string[]
  headingTag: 'h2' | 'h3'
  hint: string
  busy: boolean
  error: string | null
}>()
const emit = defineEmits<{ answer: [index: number, id: string] }>()

const index = ref(0)
/** Which side the next question comes from. The first one is simply there. */
const turn = ref(0)
const question = computed(() => props.questions[index.value])
const heading = useTemplateRef<HTMLElement>('heading')
/** The next answers stand where the last one was: a double tap must not answer for them. */
const settling = ref(false)
let timer: number | undefined
onBeforeUnmount(() => window.clearTimeout(timer))

function go(step: 1 | -1) {
  turn.value = step
  index.value += step
  settling.value = true
  window.clearTimeout(timer)
  timer = window.setTimeout(() => (settling.value = false), 300)
  void nextTick(() => {
    const title = heading.value
    title?.focus({ preventScroll: true })
    if (window.self === window.top) title?.scrollIntoView({ block: 'nearest' })
    else if (title) revealInFrame(title)
  })
}
function choose(id: string) {
  if (props.busy) return
  emit('answer', index.value, id)
  if (index.value < props.questions.length - 1) go(1)
}
</script>

<template>
  <section
    v-if="question"
    class="campaign-ticket campaign-quiz"
    :class="{ 'quiz-turning': turn }"
    :style="{ '--turn': turn }"
    aria-labelledby="campaign-question"
  >
    <div class="gift-face campaign-paper">
      <div :key="index" class="quiz-turn">
        <p class="gift-kicker">Вопрос {{ index + 1 }} из {{ questions.length }}</p>
        <component
          :is="headingTag"
          id="campaign-question"
          ref="heading"
          tabindex="-1"
          class="reme-display quiz-question"
          :class="{ 'quiz-question--long': question.text.length > 44 }"
        >
          {{ typo(question.text) }}
        </component>
      </div>
    </div>
    <div
      class="campaign-actions ticket-actions campaign-deep"
      :class="{ 'pointer-events-none': settling }"
      :aria-busy="busy || undefined"
    >
      <ul :key="index" class="quiz-answers quiz-turn">
        <li v-for="answer in question.answers" :key="answer.id">
          <button
            type="button"
            class="quiz-answer"
            :aria-pressed="answers[index] === answer.id"
            :aria-disabled="busy || undefined"
            @click="choose(answer.id)"
          >
            {{ typo(answer.label) }}
          </button>
        </li>
      </ul>
      <p v-if="error" role="alert" class="campaign-error">{{ error }}</p>
      <button
        v-if="index"
        type="button"
        class="campaign-text-link quiz-foot"
        :aria-disabled="busy || undefined"
        @click="busy || go(-1)"
      >
        Назад
      </button>
      <p v-else class="campaign-hint quiz-foot">{{ typo(hint) }}</p>
    </div>
  </section>
</template>
