import type { ValidationIssue, ValidationTab } from './campaign-validation'

/** Constructor tabs as the tab bar names them. */
const EDITOR_TAB_LABELS: Record<ValidationTab, string> = {
  campaign: 'Предложение',
  sectors: 'Подарки',
  appearance: 'Оформление',
  form: 'Предложение',
  result: 'Проверка',
}

/** Where each constructor field lives and the label staff see on it (list positions dropped). */
const EDITOR_FIELDS: Record<string, { tab: ValidationTab; label: string }> = {
  name: { tab: 'campaign', label: 'Название акции' },
  slug: { tab: 'campaign', label: 'Короткий адрес страницы' },
  startsAtDate: { tab: 'campaign', label: 'Дата начала' },
  endsAtDate: { tab: 'campaign', label: 'Дата окончания' },
  validityFixedDate: { tab: 'campaign', label: 'Действует до' },
  validityRelativeDays: { tab: 'campaign', label: 'Сколько дней действует' },
  redemptionHardCutoffDate: { tab: 'campaign', label: 'Крайняя дата погашения' },
  cooldownDays: { tab: 'campaign', label: 'Пауза между акциями' },
  'appearance.event.date': { tab: 'campaign', label: 'Дата мероприятия' },
  'appearance.event.time': { tab: 'campaign', label: 'Начало' },
  'appearance.event.place': { tab: 'campaign', label: 'Место' },
  'appearance.quiz': { tab: 'campaign', label: 'Вопросы' },
  'appearance.quiz.text': { tab: 'campaign', label: 'Текст вопроса' },
  'appearance.quiz.answers': { tab: 'campaign', label: 'Ответы' },
  'appearance.quiz.answers.label': { tab: 'campaign', label: 'Ответ' },
  'appearance.metaTitle': { tab: 'appearance', label: 'Заголовок при отправке ссылки' },
  'appearance.metaDescription': { tab: 'appearance', label: 'Описание при отправке ссылки' },
  'appearance.headline': { tab: 'campaign', label: 'Заголовок страницы' },
  'appearance.subtitle': { tab: 'appearance', label: 'Подпись на картинке' },
  'appearance.giftMethod': { tab: 'campaign', label: 'Получение подарка' },
  'appearance.pageLayout': { tab: 'campaign', label: 'Первый экран' },
  'appearance.ctaLabel': { tab: 'campaign', label: 'Текст кнопки' },
  'form.fields.label': { tab: 'form', label: 'Название поля' },
  'form.fields.options': { tab: 'form', label: 'Варианты ответа' },
  'legal.pdnConsentUrl': {
    tab: 'form',
    label: 'Ссылка на согласие об обработке персональных данных',
  },
  'legal.privacyPolicyUrl': { tab: 'form', label: 'Ссылка на политику конфиденциальности' },
  'legal.rulesUrl': { tab: 'form', label: 'Ссылка на полные правила акции' },
  'legal.pdnDocument': { tab: 'form', label: 'Согласие на обработку данных' },
  'legal.privacyDocument': { tab: 'form', label: 'Политика конфиденциальности' },
  'legal.rulesDocument': { tab: 'form', label: 'Правила акции' },
  'legal.rulesSummaryText': { tab: 'form', label: 'Коротко об условиях акции' },
  'legal.organizerLegalLine': { tab: 'form', label: 'Реквизиты оператора ПДн' },
  'result.resultHeadline': { tab: 'result', label: 'Надзаголовок сертификата' },
  'result.resultDescription': { tab: 'result', label: 'Как воспользоваться подарком' },
  'result.sqnsBookingUrl': { tab: 'result', label: 'Ссылка на онлайн-запись SQNS' },
  sectors: { tab: 'sectors', label: 'Подарки' },
  'sectors.shortLabel': { tab: 'sectors', label: 'Надпись на колесе' },
  'sectors.valuationRub': { tab: 'sectors', label: 'Оценочная стоимость' },
  'sectors.prizeValue': { tab: 'sectors', label: 'Размер скидки или название подарка' },
  'sectors.fullTitle': { tab: 'sectors', label: 'Полное описание подарка' },
  'sectors.eligibleServices': { tab: 'sectors', label: 'На какие услуги действует' },
  'sectors.minCheckRub': { tab: 'sectors', label: 'Минимальный чек' },
  'sectors.maxDiscountRub': { tab: 'sectors', label: 'Максимальная скидка' },
  'sectors.weight': { tab: 'sectors', label: 'Частота (вес)' },
  'sectors.stockCap': { tab: 'sectors', label: 'Количество' },
  'sectors.shortSublabel': { tab: 'sectors', label: 'Вторая строка на колесе' },
  'sectors.serviceLine': { tab: 'sectors', label: 'Подзаголовок на сертификате' },
  'sectors.codePrefix': { tab: 'sectors', label: 'Префикс кода' },
  'sectors.staticCode': { tab: 'sectors', label: 'Общий промокод' },
  'sectors.resultHeadlineOverride': { tab: 'sectors', label: 'Свой надзаголовок сертификата' },
  'sectors.resultDescriptionOverride': { tab: 'sectors', label: 'Своё описание сертификата' },
  'sectors.bookingLabel': { tab: 'sectors', label: 'Текст кнопки записи' },
  'sectors.sqnsUrlOverride': { tab: 'sectors', label: 'Отдельная ссылка онлайн-записи' },
  'sectors.lowStockThreshold': { tab: 'sectors', label: 'Предупреждать об остатке' },
}

interface EditorFieldRef {
  /** Payload path without list positions: `legal.rulesUrl`, `sectors.shortLabel`. */
  field: string
  /** The `data-field` the constructor puts on the control: form fields keep their position. */
  target: string
  tab: ValidationTab
  label: string
  sectorIndex?: number
  formFieldIndex?: number
  questionIndex?: number
}

/** The constructor field a payload path points at, or null for paths staff never edit. */
function describeEditorPath(path: ReadonlyArray<PropertyKey>): EditorFieldRef | null {
  let keys = path.filter((part): part is string => typeof part === 'string')
  while (keys.length && !EDITOR_FIELDS[keys.join('.')]) keys = keys.slice(0, -1)
  const field = keys.join('.')
  const meta = EDITOR_FIELDS[field]
  if (!meta) return null
  const sectorIndex =
    path[0] === 'sectors' && typeof path[1] === 'number' ? (path[1] as number) : undefined
  const formFieldIndex =
    path[0] === 'form' && path[1] === 'fields' && typeof path[2] === 'number'
      ? (path[2] as number)
      : undefined
  const questionIndex =
    path[1] === 'quiz' && typeof path[2] === 'number' ? (path[2] as number) : undefined
  const target =
    questionIndex !== undefined
      ? path.join('.')
      : formFieldIndex === undefined
        ? field
        : `form.fields.${formFieldIndex}.${keys.slice(2).join('.')}`
  return {
    field,
    target,
    tab: meta.tab,
    label: meta.label,
    sectorIndex,
    formFieldIndex,
    questionIndex,
  }
}

/** «Подарки → подарок 2 → Надпись на колесе»: the way to the field from the tab bar. */
function editorFieldPath(ref: EditorFieldRef, sectorName?: string) {
  const parts = [EDITOR_TAB_LABELS[ref.tab]]
  if (ref.sectorIndex !== undefined) {
    parts.push(sectorName?.trim() ? `«${sectorName.trim()}»` : `подарок ${ref.sectorIndex + 1}`)
  }
  if (ref.formFieldIndex !== undefined) parts.push(`поле анкеты ${ref.formFieldIndex + 1}`)
  if (ref.questionIndex !== undefined) parts.push(`вопрос ${ref.questionIndex + 1}`)
  if (ref.field !== 'sectors') parts.push(ref.label)
  return parts
}

/** The structural part of a Zod v4 issue this module reads. */
export interface FieldIssueLike {
  code: string
  path: ReadonlyArray<PropertyKey>
  message: string
  minimum?: number | bigint
  maximum?: number | bigint
  origin?: string
  format?: string
  expected?: string
}

const CYRILLIC = /[А-Яа-яЁё]/

function symbols(count: number) {
  return count % 10 === 1 && count % 100 !== 11 ? 'символа' : 'символов'
}

/**
 * What to fix in one field, in Russian and without saying where: it is shown under the field.
 * A schema's own Russian message wins; the English defaults of Zod are never passed on.
 */
export function describeIssueRu(issue: FieldIssueLike): string {
  if (CYRILLIC.test(issue.message)) return issue.message
  const key = [...issue.path].reverse().find((part) => typeof part === 'string') ?? ''
  if (/url$/i.test(String(key)) && issue.code !== 'too_big') {
    return 'Укажите полную ссылку, начиная с https://.'
  }
  const min = Number(issue.minimum)
  const max = Number(issue.maximum)
  switch (issue.code) {
    case 'too_small':
      if (issue.origin === 'number') return `Укажите число не меньше ${min}.`
      if (issue.origin === 'array') return `Нужно не меньше ${min}.`
      return min > 1 ? `Нужно не меньше ${min} ${symbols(min)}.` : 'Заполните поле.'
    case 'too_big':
      if (issue.origin === 'number') return `Укажите число не больше ${max}.`
      if (issue.origin === 'array') return `Нужно не больше ${max}.`
      return `Не длиннее ${max} ${symbols(max)}.`
    case 'invalid_format':
      return issue.format === 'email' ? 'Проверьте адрес почты.' : 'Проверьте формат значения.'
    case 'invalid_type':
      return issue.expected === 'number' ? 'Укажите число.' : 'Заполните поле.'
    case 'invalid_value':
      return 'Выберите вариант из списка.'
    default:
      return 'Проверьте значение.'
  }
}

/** Lowercases a leading sentence word so it can follow «Место:»; acronyms keep their case. */
export function lowerFirst(text: string): string {
  return /^[А-ЯЁ][а-яё]/.test(text) ? text[0]!.toLowerCase() + text.slice(1) : text
}

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** A problem the constructor can open: its field when it has one, otherwise its tab. */
export interface EditorIssue {
  code: string
  tab: ValidationTab
  /** What to fix, shown under the field. */
  text: string
  /** Where, then what: for a toast or a list. */
  place: string
  summary: string
  /** The `data-field` of the control to focus. */
  target?: string
  sectorIndex?: number
  formFieldIndex?: number
}

type SectorNameOf = (sectorIndex: number) => string | undefined

/** Builds an issue from a payload path such as `['sectors', 2, 'weight']`. */
export function editorIssueAt(
  code: string,
  path: ReadonlyArray<PropertyKey> | null,
  tab: ValidationTab,
  text: string,
  sectorNameOf?: SectorNameOf
): EditorIssue {
  const ref = path ? describeEditorPath(path) : null
  const parts = ref
    ? editorFieldPath(
        ref,
        ref.sectorIndex === undefined ? undefined : sectorNameOf?.(ref.sectorIndex)
      )
    : [EDITOR_TAB_LABELS[tab]]
  return {
    code,
    tab: ref?.tab ?? tab,
    text,
    place: upperFirst(parts.slice(1).join(' · ')) || parts[0]!,
    summary: `${parts.join(' → ')}: ${lowerFirst(text)}`,
    target: ref?.target,
    sectorIndex: ref?.sectorIndex,
    formFieldIndex: ref?.formFieldIndex,
  }
}

/** The prize fields are named after the wheel; an envelope or a card calls them by what they hold. */
const PAPER_WORDING: ReadonlyArray<[RegExp, string]> = [
  [/Вторая строка на колесе/g, 'Вторая строка названия'],
  [/вторая строка на колесе/g, 'вторая строка названия'],
  [/Надпись на колесе/g, 'Короткое название подарка'],
  [/надпись на колесе/g, 'короткое название подарка'],
]

export function issueForMechanic(issue: EditorIssue, mechanic: string): EditorIssue {
  if (mechanic === 'wheel') return issue
  const say = (text: string) => PAPER_WORDING.reduce((t, [from, to]) => t.replace(from, to), text)
  return { ...issue, text: say(issue.text), place: say(issue.place), summary: say(issue.summary) }
}

/** A dotted path from a server response (`sectors.2.weight`) back to its parts. */
export function parseEditorPath(path: string): PropertyKey[] {
  return path.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
}

export function editorIssueFromZod(issue: FieldIssueLike, sectorNameOf?: SectorNameOf) {
  return editorIssueAt('SCHEMA', issue.path, 'campaign', describeIssueRu(issue), sectorNameOf)
}

export function editorIssueFromValidation(issue: ValidationIssue, sectorNameOf?: SectorNameOf) {
  let path: PropertyKey[] | null = null
  if (issue.field) {
    const keys = issue.field.split('.')
    if (keys[0] === 'sectors' && issue.sectorIndex !== undefined) {
      path = ['sectors', issue.sectorIndex, ...keys.slice(1)]
    } else if (keys[0] === 'form' && issue.formFieldIndex !== undefined) {
      path = ['form', 'fields', issue.formFieldIndex, ...keys.slice(2)]
    } else {
      path = parseEditorPath(issue.field)
    }
  }
  return editorIssueAt(
    issue.code,
    path,
    issue.tab,
    issue.fieldMessage ?? issue.message,
    sectorNameOf
  )
}

/** One line for a toast or a list: where the field is, then what to fix. */
export function summarizeEditorIssue(issue: FieldIssueLike): string {
  return editorIssueFromZod(issue).summary
}
