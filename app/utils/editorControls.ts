// Small square tools beside a field or in the preview bar.
export const toolButton =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-secondary transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-45 dense:size-9 hover:bg-surface-elevated hover:text-ink'

export function updateIntField(
  raw: string,
  min: number,
  max: number,
  apply: (val: number) => void
) {
  if (raw.trim() === '') return
  const parsed = Math.round(Number(raw))
  if (Number.isFinite(parsed)) {
    apply(Math.max(min, Math.min(max, parsed)))
  }
}

export function syncNumberInput(e: FocusEvent, value: number | null | undefined) {
  // A clamped value can be equal to the old model. Vue won't patch the DOM in that case.
  if (e.target instanceof HTMLInputElement) e.target.value = value == null ? '' : String(value)
}

// The upload control is a label around a hidden file input: it looks like a secondary button.
export const uploadButton =
  'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-control-border bg-surface px-3 text-data font-medium text-ink transition-[background-color,border-color] duration-[var(--duration-fast)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus dense:min-h-9 has-disabled:cursor-not-allowed has-disabled:border-border has-disabled:bg-control-disabled has-disabled:text-control-disabled-ink not-has-disabled:hover:border-ink-muted not-has-disabled:hover:bg-surface-elevated'

/** A prize is addressed by its id; one added in this session has none yet and uses its label. */
export function sectorKey(sector: { id?: string | null; shortLabel: string }): string {
  return sector.id || sector.shortLabel
}
