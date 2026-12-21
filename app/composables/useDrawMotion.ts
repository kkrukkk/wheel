/** Carry the physical card between its resting place, the reveal and the reservation.
 * Measure the actual layout on either side of the Vue update. The preview has its own scale.
 * No transition owns a timer, a claim or a focus change. */
export function useDrawMotion(
  spinning: Ref<boolean>,
  root: Ref<HTMLElement | null>,
  stage: Ref<HTMLElement | null>
) {
  watch(spinning, async (opening) => {
    const page = root.value
    const region = stage.value
    if (
      !page ||
      !region?.animate ||
      document.hidden ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const paper = region.querySelector<HTMLElement>('[data-mechanic]')
    if (opening && !paper) return

    const area = page.getBoundingClientRect()
    const scale = area.width / page.offsetWidth
    if (!scale) return
    const insert = !opening && paper?.querySelector<HTMLElement>('.insert, .gilt')
    const before = (insert || paper)?.getBoundingClientRect()
    await nextTick()
    if (!page.isConnected || spinning.value !== opening) return
    const timing = { duration: 360, easing: 'cubic-bezier(.22,.72,.24,1)' }
    if (opening) {
      // Repeated attempts start from the choice screen, where the paper was hidden.
      if (!before?.width) {
        region.animate([{ opacity: 0 }, { opacity: 1 }], timing)
        return
      }
      const after = region.getBoundingClientRect()
      const dy = (before.top - area.top - (after.top - page.getBoundingClientRect().top)) / scale
      if (Math.abs(dy) > 1) {
        region.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], timing)
      }
      return
    }

    const ticket = page.querySelector<HTMLElement>(
      '[data-contact-form].campaign-ticket, .prize-comparison'
    )
    if (!ticket) return
    const face = ticket.querySelector<HTMLElement>('.gift-face')
    const target = face?.getBoundingClientRect()
    const carry = before?.width && target?.width
    const from = carry
      ? {
          transform: `translate(${(before.left - target.left) / scale}px, ${(before.top - target.top) / scale}px) scale(${before.width / target.width})`,
        }
      : { opacity: 0, transform: 'translateY(14px) scale(.97)' }
    ticket.animate(
      [
        { ...from, transformOrigin: 'top left' },
        { opacity: 1, transform: 'none', transformOrigin: 'top left' },
      ],
      timing
    )
    const actions = ticket.querySelector<HTMLElement>('.ticket-actions.campaign-actions')
    if (actions && face) {
      const horizontal = actions.offsetLeft !== face.offsetLeft
      actions.animate(
        [
          { opacity: 0, transform: horizontal ? 'translateX(-80%)' : 'translateY(-65%)' },
          { opacity: 1, transform: 'none' },
        ],
        { ...timing, delay: 120, fill: 'backwards' }
      )
    }
  })
}
