export interface ContrastResult {
  ratio: number
  passesAA: boolean
  passesAALarge: boolean
  passesAAA: boolean
}

function normalizeHex(hex: string): string | null {
  const clean = hex.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return clean
      .split('')
      .map((ch) => ch + ch)
      .join('')
      .toUpperCase()
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return clean.toUpperCase()
  }
  return null
}

function channelToLinear(byte: number): number {
  const s = byte / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

/**
 * Computes WCAG 2.1 relative luminance in [0, 1] for a 3- or 6-digit hex color.
 */
function relativeLuminance(hex: string): number {
  const norm = normalizeHex(hex)
  if (!norm) return 0
  const r = parseInt(norm.slice(0, 2), 16)
  const g = parseInt(norm.slice(2, 4), 16)
  const b = parseInt(norm.slice(4, 6), 16)
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b)
}

/**
 * Computes WCAG 2.1 contrast ratio in [1, 21].
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

export function evaluateContrast(fgHex: string, bgHex: string): ContrastResult {
  const ratio = Math.round(contrastRatio(fgHex, bgHex) * 100) / 100
  return {
    ratio,
    passesAA: ratio >= 4.5,
    passesAALarge: ratio >= 3.0,
    passesAAA: ratio >= 7.0,
  }
}

/**
 * Picks the higher-contrast accessible ink color for any surface or wheel wedge fill.
 */
export function pickAccessibleInk(
  bgHex: string,
  darkInk = '#222222',
  lightInk = '#FFFFFF'
): string {
  const darkRatio = contrastRatio(darkInk, bgHex)
  const lightRatio = contrastRatio(lightInk, bgHex)
  if (Math.max(darkRatio, lightRatio) < 4.5)
    return contrastRatio('#000000', bgHex) >= 4.5 ? '#000000' : '#FFFFFF'
  return darkRatio >= lightRatio ? darkInk : lightInk
}

/**
 * Evaluates visual separation between two neighboring wheel wedges.
 * Ratios < 1.5:1 (e.g., #D6CCA6 vs #CFB87C = 1.21:1) require a high-contrast divider or alternate color.
 */
export function hasLowAdjacentSeparation(colorA: string, colorB: string): boolean {
  return contrastRatio(colorA, colorB) < 1.5
}

/** `share` of `b` over `a`, both six-digit hex. */
export function mixHex(a: string, b: string, share: number): string {
  const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16)
  return (
    '#' +
    [1, 3, 5]
      .map((at) => Math.round(channel(a, at) * (1 - share) + channel(b, at) * share))
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}
