import type { MaybeRefOrGetter, Ref } from 'vue'
import { toValue } from 'vue'
import { computeTargetRotationDeg, cubicBezierY } from '~~/shared/domain/wheel'

interface WheelSpinOptions {
  rotorRef: Ref<HTMLElement | null>
  pointerRef?: Ref<HTMLElement | null>
  pointerDeg?: MaybeRefOrGetter<number>
  initialDeg?: number
}

interface SpinRequest {
  winIndex: number
  sliceCount: number
  landingOffsetRatio: number
  onFinish: () => void
}

const SPIN_DURATION_MS = 2400
const SPIN_EASING = [0.12, 0.85, 0.18, 1] as const
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'

/**
 * WebKit-safe WAAPI wheel spin controller.
 * - Rotates an HTML <div> wrapper (never SVG <g> transform-origin).
 * - Syncs stationary pointer ticks in rAF via anim.currentTime + cubicBezierY (zero layout flush).
 * - Explicitly honors prefers-reduced-motion: reduce (WAAPI ignores CSS animation-duration rules).
 */
export function useWheelSpin(options: WheelSpinOptions) {
  const isSpinning = ref(false)
  const currentDeg = ref(options.initialDeg ?? 0)
  const labelDeg = ref(currentDeg.value)

  let activeAnim: Animation | null = null
  let alignment: { animation: Animation; startDeg: number; targetDeg: number } | undefined
  let pointerAnim: Animation | null = null
  let rafId: number | null = null
  let stopWatchingMotion: (() => void) | undefined

  function prefersReducedMotion() {
    return import.meta.client && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  function cancelAlignment() {
    if (!alignment) return
    const { animation, startDeg, targetDeg } = alignment
    const progress = animation.effect?.getComputedTiming().progress ?? 0
    applyStaticDeg(startDeg + (targetDeg - startDeg) * progress)
    animation.cancel()
    alignment = undefined
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
  }

  function cancelActive() {
    stopWatchingMotion?.()
    stopWatchingMotion = undefined
    stopLoop()
    cancelAlignment()
    if (activeAnim) {
      activeAnim.cancel()
      activeAnim = null
    }
    if (pointerAnim) {
      pointerAnim.cancel()
      pointerAnim = null
    }
    isSpinning.value = false
  }

  function applyStaticDeg(deg: number) {
    currentDeg.value = deg
    labelDeg.value = deg
    const el = options.rotorRef.value
    if (el) {
      el.style.transform = `rotate(${deg}deg)`
      el.style.willChange = 'auto'
    }
  }

  function triggerPointerTick(angularSpeedDegPerMs: number) {
    const pointerEl = options.pointerRef?.value
    if (!pointerEl || typeof pointerEl.animate !== 'function') return

    // Fast spin -> light quick flutter; slow final pegs -> deeper tactile deflection
    const isSlow = angularSpeedDegPerMs < 0.14
    const amp = isSlow ? 10 : 5
    const tickMs = isSlow ? 150 : 75

    pointerAnim?.cancel()
    pointerAnim = pointerEl.animate(
      [
        { transform: 'rotate(0deg)' },
        { transform: `rotate(-${amp}deg)`, offset: 0.25 },
        { transform: 'rotate(0deg)' },
      ],
      {
        duration: tickMs,
        easing: EASE_OUT,
      }
    )
  }

  function spinTo(req: SpinRequest) {
    if (isSpinning.value) return
    cancelAlignment()

    const pointerDeg = toValue(options.pointerDeg) ?? 0

    const targetDeg = computeTargetRotationDeg({
      currentDeg: currentDeg.value,
      winIndex: req.winIndex,
      sliceCount: req.sliceCount,
      landingOffsetRatio: req.landingOffsetRatio,
      pointerDeg,
      fullTurns: 3,
    })

    const el = options.rotorRef.value
    if (prefersReducedMotion() || !el || typeof el.animate !== 'function') {
      applyStaticDeg(targetDeg)
      req.onFinish()
      return
    }

    const startDeg = currentDeg.value
    const sliceDeg = 360 / Math.max(1, req.sliceCount)
    isSpinning.value = true
    el.style.willChange = 'transform'

    const [x1, y1, x2, y2] = SPIN_EASING
    const animation = el.animate(
      [{ transform: `rotate(${startDeg}deg)` }, { transform: `rotate(${targetDeg}deg)` }],
      {
        duration: SPIN_DURATION_MS,
        easing: `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`,
        fill: 'forwards',
      }
    )
    activeAnim = animation

    let lastPeg = Math.floor((startDeg - pointerDeg) / sliceDeg)
    let prevDeg = startDeg
    let prevTimeMs = 0
    let lastTickTimestamp = 0

    const tick = (now: number) => {
      if (activeAnim !== animation) return
      const curTime = Number(animation.currentTime ?? 0)
      // Orient the lettering for the landing during the fastest turn. Changing it when
      // the pointer stops would visibly flip half the labels on an otherwise still wheel.
      if (curTime >= 80 && labelDeg.value !== targetDeg) labelDeg.value = targetDeg
      const u = Math.min(1, Math.max(0, curTime / SPIN_DURATION_MS))
      const deg = startDeg + (targetDeg - startDeg) * cubicBezierY(u, x1, y1, x2, y2)
      const peg = Math.floor((deg - pointerDeg) / sliceDeg)
      const dt = Math.max(1, curTime - prevTimeMs)
      const speed = Math.abs(deg - prevDeg) / dt

      if (peg !== lastPeg && now - lastTickTimestamp >= 46) {
        lastPeg = peg
        lastTickTimestamp = now
        triggerPointerTick(speed)
      }

      prevDeg = deg
      prevTimeMs = curTime

      if (u < 1) {
        rafId = requestAnimationFrame(tick)
      }
    }

    rafId = requestAnimationFrame(tick)

    const finish = () => {
      if (activeAnim !== animation) return
      applyStaticDeg(targetDeg)
      cancelActive()
      if (!document.hidden && !prefersReducedMotion() && navigator.maxTouchPoints > 0) {
        try {
          navigator.vibrate?.(8)
        } catch {
          // Some embedded browsers expose the API but forbid using it.
        }
      }
      req.onFinish()
    }
    animation.onfinish = finish

    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) finish()
    }
    motionPreference.addEventListener('change', onMotionChange)
    const hidden = () => {
      if (document.hidden) finish()
    }
    document.addEventListener('visibilitychange', hidden)
    stopWatchingMotion = () => {
      motionPreference.removeEventListener('change', onMotionChange)
      document.removeEventListener('visibilitychange', hidden)
    }
    hidden()
  }

  function focusSector(sectorIndex: number, sliceCount: number) {
    if (isSpinning.value) return
    cancelAlignment()
    const pointerDeg = toValue(options.pointerDeg) ?? 0
    const sliceDeg = 360 / Math.max(1, sliceCount)
    const midLocal = (sectorIndex + 0.5) * sliceDeg
    const targetMod = (((pointerDeg - midLocal) % 360) + 360) % 360
    const currentMod = ((currentDeg.value % 360) + 360) % 360
    const targetDeg = currentDeg.value + ((targetMod - currentMod + 540) % 360) - 180
    const el = options.rotorRef.value
    if (!prefersReducedMotion() && el && typeof el.animate === 'function') {
      const startDeg = currentDeg.value
      const animation = el.animate(
        [{ transform: `rotate(${startDeg}deg)` }, { transform: `rotate(${targetDeg}deg)` }],
        { duration: 220, easing: EASE_OUT, fill: 'forwards' }
      )
      alignment = { animation, startDeg, targetDeg }
      animation.onfinish = () => {
        if (alignment?.animation === animation) cancelAlignment()
      }
    } else {
      applyStaticDeg(targetDeg)
    }
  }

  onScopeDispose(() => {
    cancelActive()
  })

  return {
    currentDeg: readonly(currentDeg),
    labelDeg: readonly(labelDeg),
    spinTo,
    restore(winIndex: number, sliceCount: number, landingOffsetRatio: number) {
      if (isSpinning.value) return
      cancelAlignment()
      applyStaticDeg(
        computeTargetRotationDeg({
          currentDeg: currentDeg.value,
          winIndex,
          sliceCount,
          landingOffsetRatio,
          pointerDeg: toValue(options.pointerDeg) ?? 0,
          fullTurns: 0,
        })
      )
    },
    focusSector,
  }
}
