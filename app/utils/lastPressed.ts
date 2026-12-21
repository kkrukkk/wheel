// Safari does not focus a button on click, so activeElement is <body> when a dialog opens.
// One capture listener per page remembers the last pressed control as the opener fallback.
// The press only counts briefly, so a dialog opened later by code does not jump to an old button.
const FRESH_MS = 3000
let lastPressed: HTMLElement | null = null
let pressedAt = 0
let listening = false

export function trackLastPressed(): void {
  if (listening || typeof document === 'undefined') return
  listening = true
  document.addEventListener(
    'keydown',
    () => {
      lastPressed = null
    },
    true
  )
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target instanceof Element ? event.target : null
      lastPressed = target?.closest<HTMLElement>('button, a[href], [role="menuitem"]') ?? null
      pressedAt = performance.now()
    },
    true
  )
}

export function getLastPressed(): HTMLElement | null {
  if (performance.now() - pressedAt > FRESH_MS) return null
  return lastPressed?.isConnected ? lastPressed : null
}
