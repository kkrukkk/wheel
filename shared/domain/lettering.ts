import { TITLE_WIDTHS } from '../constants/title-widths'

/**
 * Lettering for a wedge of the wheel: which words share a line and how large they can be. Widths come
 * from the font files, so the server, the browser and the tests agree without a canvas or a loaded font.
 */

type WidthTable = ReadonlyArray<readonly [width: number, characters: string]>

/** Golos Text 500 in steps of 60/1000 em: enough to choose between one line and two for a note. */
const GOLOS_WIDTHS: WidthTable = [
  [240, ' '],
  [300, 'ijlI.,’'],
  [360, 'f-'],
  [420, 'rt'],
  [480, 'гт1₽'],
  [540, 'зсхчьэГcsxzJ7+«»'],
  [660, 'АБВЗРТУХЧЬЯABPRSTVXY0'],
  [720, 'мыДКЛСЪЭCDGKU'],
  [780, 'фюИЙНОПЦHNOQ'],
  [840, 'жшщw%'],
  [900, 'МФЫmM'],
  [960, 'ЖШЮW'],
  [1020, 'Щ'],
]

function measure(table: WidthTable, other: number) {
  const widths = new Map<string, number>()
  for (const [width, characters] of table)
    for (const character of characters) widths.set(character, width)
  return (line: string) => {
    let total = 0
    for (const character of line) {
      const known = /\s/u.test(character) ? ' ' : character === '\u2011' ? '-' : character
      total += widths.get(known) ?? other
    }
    return total / 1000
  }
}

/** The width of a line in em. */
export const titleWidth = measure(TITLE_WIDTHS, 620)
export const noteWidth = measure(GOLOS_WIDTHS, 600)

/** One line of lettering: its box in em, and where the capitals start and stand inside it. */
export const TITLE_LINE = { height: 1.05, top: 0.02, baseline: 0.84 }
export const NOTE_LINE = { height: 1.2, top: 0.24, baseline: 0.94 }

const VOWEL = '[аеёиоуыэюя]'
const CONSONANT = '[бвгджзклмнпрстфхцчшщ]'
/** P. Khristov's rules for Russian hyphenation. */
const SYLLABLE_BREAKS = [
  '([йьъ])(?=[а-яё]{2})',
  `(${VOWEL})(?=${VOWEL}[а-яё])`,
  `(${VOWEL}${CONSONANT})(?=${CONSONANT}${VOWEL})`,
  `(${CONSONANT}${VOWEL})(?=${CONSONANT}${VOWEL})`,
  `(${VOWEL}${CONSONANT})(?=${CONSONANT}{2}${VOWEL})`,
  `(${VOWEL}${CONSONANT}{2})(?=${CONSONANT}{2}${VOWEL})`,
].map((rule) => new RegExp(rule, 'giu'))

/** Every place where a Russian word may break, as pairs without the hyphen. */
function wordBreaks(word: string): Array<[string, string]> {
  const soft = '\u00ad'
  const marked = SYLLABLE_BREAKS.reduce((text, rule) => text.replace(rule, '$1' + soft), word)
  const parts = marked.split(soft)
  return parts
    .slice(1)
    .map((_, i): [string, string] => [parts.slice(0, i + 1).join(''), parts.slice(i + 1).join('')])
    .filter(([head, tail]) => head.length >= 3 && tail.length >= 3)
}

/** Every way to set the words in at most `max` lines, in reading order. */
function linings(words: string[], max: number): string[][] {
  if (max <= 1 || words.length <= 1) return [[words.join(' ')]]
  const all = [[words.join(' ')]]
  for (let first = 1; first < words.length; first++)
    for (const rest of linings(words.slice(first), max - 1))
      all.push([words.slice(0, first).join(' '), ...rest])
  return all
}

interface Note {
  lines: string[]
  size: number
}

/** Whether a line `width` wide between `top` and `bottom`, measured from the centre, has room. */
export type Inside = (width: number, top: number, bottom: number) => boolean

/** The same room at every angle. */
export const circle =
  (radius: number): Inside =>
  (width, top, bottom) =>
    Math.hypot(width / 2, Math.max(Math.abs(top), Math.abs(bottom))) <= radius

interface Room {
  inside: Inside
  max: number
  /** Height kept above the title for a picture. */
  above?: number
  note?: Note
}

/** Whether the centred block keeps every corner of its letters inside the room. */
function hasRoom(lines: string[], size: number, { inside, above = 0, note }: Room) {
  const height =
    above +
    lines.length * TITLE_LINE.height * size +
    (note ? note.lines.length * NOTE_LINE.height * note.size : 0)
  let y = above - height / 2
  for (const line of lines) {
    const { top, baseline } = TITLE_LINE
    if (!inside(titleWidth(line) * size, y + top * size, y + baseline * size)) return false
    y += TITLE_LINE.height * size
  }
  for (const line of note?.lines ?? []) {
    const { top, baseline } = NOTE_LINE
    if (!inside(noteWidth(line) * note!.size, y + top * note!.size, y + baseline * note!.size))
      return false
    y += NOTE_LINE.height * note!.size
  }
  return true
}

function largest(lines: string[], room: Room) {
  if (hasRoom(lines, room.max, room)) return room.max
  let low = 0
  let high = room.max
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2
    if (hasRoom(lines, middle, room)) low = middle
    else high = middle
  }
  return low
}

export interface WedgeLabel {
  lines: string[]
  /** In the units of the room. */
  size: number
  note?: Note
}

/**
 * Sets `title`, with an optional note under it, as large as the room allows. A word is broken only when it would be too small to read in one piece.
 */
export function wedgeLabel(title: string, room: Room & { readable: number }): WedgeLabel {
  const { max, readable, note } = room
  const words = title.split(' ')
  let best: WedgeLabel = { lines: [title], size: 0, note }
  const consider = (lines: string[]) => {
    const size = largest(lines, room)
    if (size > best.size * 1.02) best = { lines, size, note }
  }
  for (const lines of linings(words, 3)) consider(lines)

  // A long single word («Биоревитализация») reads better in two lines than in tiny type.
  if (best.size < Math.min(max, readable)) {
    const whole = best.size
    let split = best
    const index = words.reduce((at, word, i) => (word.length > words[at]!.length ? i : at), 0)
    for (const [head, tail] of wordBreaks(words[index]!))
      for (const above of linings([...words.slice(0, index), head + '-'], 2))
        for (const below of linings([tail, ...words.slice(index + 1)], 2)) {
          const lines = [...above, ...below]
          if (lines.length > 3) continue
          const size = largest(lines, room)
          if (size > split.size) split = { lines, size, note }
        }
    if (split.size > whole * 1.12) best = split
  }
  return best
}

/** How large the note may grow under a title that keeps its size, without leaving the room. */
export function noteRoom({ lines, size, note }: WedgeLabel, inside: Inside) {
  if (!note) return 0
  let low = note.size
  let high = note.size * 2
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2
    if (hasRoom(lines, size, { inside, max: size, note: { ...note, size: middle } })) low = middle
    else high = middle
  }
  return low
}

/** A note in one line, or in two balanced ones. */
export function noteLinings(text: string): string[][] {
  const longest = (lines: string[]) => Math.max(...lines.map(noteWidth))
  const [whole, ...split] = linings(text.split(' '), 2)
  const balanced = split.sort((a, b) => longest(a) - longest(b))[0]
  return balanced ? [whole!, balanced] : [whole!]
}
