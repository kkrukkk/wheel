import { typo } from '~~/shared/domain/typography'
import { WORDMARK_PATH, WORDMARK_VIEW_BOX } from '~~/shared/constants/reme-wordmark'

export const display = '"Geologica Variable", sans-serif'
export const sans = '"Golos Text Variable", sans-serif'

export function paintWordmark(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  width: number,
  ink: string
) {
  ctx.save()
  const [x, y, w] = WORDMARK_VIEW_BOX
  ctx.translate(left, top)
  ctx.scale(width / w, width / w)
  ctx.translate(-x, -y)
  ctx.fillStyle = ink
  ctx.fill(new Path2D(WORDMARK_PATH))
  ctx.restore()
}

export function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PNG unavailable'))),
      'image/png'
    )
  )
}

/** Balance short titles without breaking a name, adding rows or splitting currency. */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, available: number) {
  const words = typo(text.trim().replace(/\s+/g, ' ')).split(' ')
  const lines = fitLines(ctx, words, available)
  if (lines.length < 2 || lines.length > 3) return lines

  const longest = Math.max(...words.map((word) => ctx.measureText(word).width))
  let best = lines
  for (const ratio of [0.9, 0.8, 0.7]) {
    const width = available * ratio
    if (longest > width || ctx.measureText(best.at(-1)!).width >= width * 0.75) break
    const candidate = fitLines(ctx, words, width)
    if (candidate.length !== lines.length) break
    best = candidate
  }
  return best
}

/** Preserve every character, even when a procedure has no spaces. */
function fitLines(ctx: CanvasRenderingContext2D, words: string[], available: number) {
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? line + ' ' + word : word
    if (ctx.measureText(next).width <= available) {
      line = next
      continue
    }
    if (line) lines.push(line)
    line = ''
    for (const char of word) {
      if (line && ctx.measureText(line + char).width > available) {
        lines.push(line)
        line = ''
      }
      line += char
    }
  }
  if (line) lines.push(line)
  return lines
}
