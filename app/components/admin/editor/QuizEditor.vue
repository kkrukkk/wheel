<script setup lang="ts">
import { Check, ChevronDown, Plus, Trash2, X } from '@lucide/vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiInput from '~/components/ui/UiInput.vue'
import { sectorKey, toolButton } from '~/utils/editorControls'
import { pluralRu } from '~~/shared/domain/typography'
import { QUIZ_LIMITS, suits } from '~~/shared/domain/quiz'
import type { CampaignEditorPayload, SectorEditorInput } from '~~/shared/schemas/campaign'

/** The questions of «Подбор» and, under every answer, the gifts it speaks for. */
const draft = defineModel<CampaignEditorPayload>({ required: true })
const open = defineModel<number | null>('open', { required: true })
defineProps<{ fieldError: (target: string) => string | null }>()

const quiz = computed(() => draft.value.appearance.quiz)
const gifts = computed(() => draft.value.sectors.filter((sector) => sector.status === 'ACTIVE'))
const list = useTemplateRef<HTMLElement>('list')
const newAnswer = () => ({ id: crypto.randomUUID(), label: '' })

function toggle(gift: SectorEditorInput, id: string) {
  const listed = gift.quizAnswers ?? []
  gift.quizAnswers = listed.includes(id) ? listed.filter((one) => one !== id) : [...listed, id]
}
/** A removed answer leaves the gifts too, archived ones included. */
function forget(ids: readonly string[]) {
  for (const gift of draft.value.sectors)
    if (gift.quizAnswers) gift.quizAnswers = gift.quizAnswers.filter((id) => !ids.includes(id))
}
/** The pressed button is gone with its row: the keyboard goes on from the question itself. */
function focusQuestion(index: number) {
  void nextTick(() => list.value?.querySelectorAll<HTMLElement>('[aria-expanded]')[index]?.focus())
}
function removeAnswer(question: number, answer: number) {
  forget(quiz.value[question]!.answers.splice(answer, 1).map((one) => one.id))
  focusQuestion(question)
}
function addQuestion() {
  open.value = quiz.value.push({ text: '', answers: [newAnswer(), newAnswer()] }) - 1
}
function removeQuestion(index: number) {
  forget(quiz.value.splice(index, 1)[0]!.answers.map((one) => one.id))
  open.value = null
  focusQuestion(Math.max(0, index - 1))
}
</script>

<template>
  <section class="space-y-3 border-t border-border pt-4" aria-labelledby="quiz-questions">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 id="quiz-questions" class="text-body font-semibold">Вопросы</h3>
      <UiButton
        v-if="quiz.length < QUIZ_LIMITS.questions.max"
        variant="secondary"
        @click="addQuestion"
      >
        <Plus class="size-4" aria-hidden="true" />
        <span>Добавить вопрос</span>
      </UiButton>
    </div>
    <p class="text-label text-pretty text-ink-secondary">
      Гость получит подарок, который подходит к большинству ответов. Случайности нет, поэтому для
      дорогого подарка поставьте лимит.
    </p>
    <p
      v-if="fieldError('appearance.quiz')"
      role="alert"
      class="text-label font-medium text-status-danger"
    >
      {{ fieldError('appearance.quiz') }}
    </p>

    <ol
      v-if="quiz.length"
      ref="list"
      class="ui-list divide-y divide-border"
      data-field="appearance.quiz"
    >
      <li v-for="(question, i) in quiz" :key="question.answers[0]?.id ?? i">
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          :aria-expanded="open === i"
          :aria-controls="open === i ? `quiz-question-${i}` : undefined"
          @click="open = open === i ? null : i"
        >
          <span class="w-4 shrink-0 text-ink-muted tabular-nums">{{ i + 1 }}</span>
          <span class="min-w-0 flex-1 wrap-anywhere">
            <span class="font-medium" :class="question.text ? 'text-ink' : 'text-ink-muted'">
              {{ question.text || 'Новый вопрос' }}
            </span>
            <span class="block text-label text-ink-secondary">
              {{ question.answers.length }}
              {{ pluralRu(question.answers.length, 'ответ', 'ответа', 'ответов') }}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            class="size-4 shrink-0 text-ink-muted motion-safe:transition-transform"
            :class="{ 'rotate-180': open === i }"
          />
        </button>

        <div v-if="open === i" :id="`quiz-question-${i}`" class="space-y-4 px-3 pt-1 pb-3">
          <UiInput
            v-model="question.text"
            :data-field="`appearance.quiz.${i}.text`"
            label="Текст вопроса"
            :maxlength="QUIZ_LIMITS.text"
            :error="fieldError(`appearance.quiz.${i}.text`)"
          />
          <ul class="space-y-4" :data-field="`appearance.quiz.${i}.answers`">
            <li v-for="(answer, j) in question.answers" :key="answer.id" class="space-y-2">
              <div class="flex items-end gap-1">
                <UiInput
                  v-model="answer.label"
                  :data-field="`appearance.quiz.${i}.answers.${j}.label`"
                  :label="`Ответ ${j + 1}`"
                  :maxlength="QUIZ_LIMITS.label"
                  :error="fieldError(`appearance.quiz.${i}.answers.${j}.label`)"
                />
                <button
                  v-if="question.answers.length > QUIZ_LIMITS.answers.min"
                  type="button"
                  :class="toolButton"
                  :aria-label="`Удалить ответ ${j + 1}`"
                  @click="removeAnswer(i, j)"
                >
                  <X class="size-4" aria-hidden="true" />
                </button>
              </div>
              <div
                class="flex flex-wrap gap-1.5"
                role="group"
                :aria-label="`Подарки для ответа ${j + 1}`"
              >
                <button
                  v-for="gift in gifts"
                  :key="sectorKey(gift)"
                  type="button"
                  class="quiz-gift"
                  :aria-pressed="suits(gift, answer.id)"
                  @click="toggle(gift, answer.id)"
                >
                  <Check v-if="suits(gift, answer.id)" class="size-3.5" aria-hidden="true" />
                  {{ gift.shortLabel }}
                  <span v-if="gift.shortSublabel" class="sr-only">{{ gift.shortSublabel }}</span>
                </button>
              </div>
            </li>
          </ul>
          <p
            v-if="fieldError(`appearance.quiz.${i}.answers`)"
            role="alert"
            class="text-label font-medium text-status-danger"
          >
            {{ fieldError(`appearance.quiz.${i}.answers`) }}
          </p>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <UiButton
              v-if="question.answers.length < QUIZ_LIMITS.answers.max"
              variant="secondary"
              @click="question.answers.push(newAnswer())"
            >
              <Plus class="size-4" aria-hidden="true" />
              <span>Добавить ответ</span>
            </UiButton>
            <UiButton
              v-if="quiz.length > QUIZ_LIMITS.questions.min"
              variant="ghost"
              @click="removeQuestion(i)"
            >
              <Trash2 class="size-4" aria-hidden="true" />
              <span>Удалить вопрос</span>
            </UiButton>
          </div>
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
@reference '~/assets/css/main.css';
.quiz-gift {
  @apply inline-flex min-h-target items-center gap-1 rounded-control border border-control-border bg-surface px-2.5 text-label text-ink-secondary transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus dense:min-h-8;
}
.quiz-gift:hover {
  @apply border-ink-muted text-ink;
}
.quiz-gift[aria-pressed='true'] {
  @apply border-accent font-semibold text-accent;
}
</style>
