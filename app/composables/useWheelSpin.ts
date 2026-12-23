import type { Ref } from 'vue'
import { computeTargetRotationDeg } from '~~/shared/domain/wheel'
import { ease, letGo, pullBack, PULL_MS, turnFrames, type WheelTurn } from '~/utils/wheelTurn'

interface WheelSpinOptions {
  /** The wheel. Its `--wheel-angle` places the disc and keeps level labels level at rest. */
  root: Ref<HTMLElement | null>
  pointer: Ref<HTMLElement | null>
  sliceCount: () => number
  /** The wedge that rests under the pointer before any spin. */
  initialIndex: number
}

interface Run {
  turn: WheelTurn
  to: number
  animations: Animation[]
  release: () => void
  onEnd?: () => void
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)')

function buzz(ms: number) {
  if (document.hidden || reducedMotion().matches || !navigator.maxTouchPoints) return
  try {
    navigator.vibrate?.(ms)
  } catch {
    // Some embedded browsers expose the API but forbid using it.
  }
}

/**
 * Turns the wheel on the compositor. Labels that lie on their wedge turn with the disc; level ones
 * turn the other way on the same clock and stay level at any speed. The angle is known at every
 * moment, so a turn can finish early (a hidden tab, reduced motion) or stop where it is (the offer
 * changed under the guest).
 */
export function useWheelSpin({ root, pointer, sliceCount, initialIndex }: WheelSpinOptions) {
  const angle = ref(-((initialIndex + 0.5) * 360) / Math.max(1, sliceCount()))
  /** Where the wheel stands or is about to stop: labels are turned over for this angle. */
  const settled = ref(angle.value)
  let turnOver: number | undefined
  let launch: number | undefined
  let run: Run | undefined
  /** Pulled back and held: where it was taken from, and when. */
  let held: { from: number; since: number } | undefined

  const wedge = () => 360 / Math.max(1, sliceCount())

  function angleNow() {
    if (!run) return angle.value
    return run.turn.at(Number(run.animations[0]?.currentTime ?? run.turn.duration))
  }

  /** Rest at `degrees`. The style is set at once, so dropping the animations never shows a jump. */
  function rest(degrees: number) {
    const current = run
    run = undefined
    held = undefined
    window.clearTimeout(turnOver)
    angle.value = degrees
    settled.value = degrees
    root.value?.style.setProperty('--wheel-angle', `${degrees}deg`)
    current?.release()
    current?.animations.forEach((animation) => animation.cancel())
  }

  /** Freeze where the wheel is now. Whoever asked for the turn is not told that it ended. */
  function stop() {
    // Only an explicit stop cancels the pending launch. Finishing the pull on a hidden
    // tab must still deliver the server result when the launch timer fires.
    window.clearTimeout(launch)
    if (run) rest(angleNow())
    held = undefined
  }

  /** Jump to the end of the turn, exactly as if it had played. */
  function settle() {
    if (!run) return
    const { to, onEnd } = run
    rest(to)
    onEnd?.()
  }

  const still = () =>
    !root.value?.querySelector('.wheel-disc')?.animate || reducedMotion().matches || document.hidden

  function start(turn: WheelTurn, onEnd?: () => void) {
    stop()
    const to = turn.at(turn.duration)
    if (still()) {
      rest(to)
      onEnd?.()
      return
    }
    const disc = root.value!.querySelector<HTMLElement>('.wheel-disc')!
    const labels = root.value!.querySelectorAll<HTMLElement>('.wheel-label-level')
    const timing: KeyframeAnimationOptions = { duration: turn.duration, fill: 'forwards' }
    const back = labels.length ? turnFrames(turn, -1) : []
    const animations = [
      disc.animate(turnFrames(turn), timing),
      ...Array.from(labels, (label) => label.animate(back, timing)),
    ]
    const now = document.timeline.currentTime
    if (now !== null) {
      for (const animation of animations) animation.startTime = now
    }

    const motion = reducedMotion()
    const interrupted = () => {
      if (document.hidden || motion.matches) settle()
    }
    document.addEventListener('visibilitychange', interrupted)
    motion.addEventListener('change', interrupted)
    run = {
      turn,
      to,
      animations,
      onEnd,
      release: () => {
        document.removeEventListener('visibilitychange', interrupted)
        motion.removeEventListener('change', interrupted)
      },
    }
    animations[0]!.onfinish = () => {
      if (run?.animations === animations) settle()
    }
  }

  /**
   * The drop hangs from its bead. The rim drags it along at speed; as the wheel slows down every
   * divider pushes it aside and lets it swing back.
   */
  let swinging = 0
  function swing() {
    cancelAnimationFrame(swinging)
    let lean = 0
    let speed = 0
    let before = angleNow()
    let at = performance.now()
    let passed = Math.floor(before / wedge())
    const follow = () => {
      const now = performance.now()
      const seconds = Math.min(0.032, (now - at) / 1000) || 0.016
      const angleAt = angleNow()
      const pace = Math.max(0, (angleAt - before) / seconds)
      const step = wedge()
      // The next divider comes from the left and touches the tip a few degrees early.
      const near = 1 - (step - (((angleAt % step) + step) % step)) / Math.min(7, step / 3)
      const drag = Math.min(1, pace / 900)
      const target = run ? -(drag * 9 + (1 - drag) * Math.max(0, near) * (pace > 4 ? 12 : 0)) : 0
      if (Math.floor(angleAt / step) !== passed) {
        passed = Math.floor(angleAt / step)
        speed += drag * 90
      }
      speed += (target - lean) * 620 * seconds - speed * 15 * seconds
      lean += speed * seconds
      before = angleAt
      at = now
      if (!run && Math.abs(lean) < 0.05 && Math.abs(speed) < 1) {
        pointer.value?.style.removeProperty('transform')
        return
      }
      pointer.value?.style.setProperty('transform', `rotate(${lean.toFixed(2)}deg)`)
      swinging = requestAnimationFrame(follow)
    }
    swinging = requestAnimationFrame(follow)
  }

  function target(winIndex: number, landingOffsetRatio: number, fullTurns: number) {
    return computeTargetRotationDeg({
      currentDeg: angle.value,
      winIndex,
      sliceCount: sliceCount(),
      landingOffsetRatio,
      fullTurns,
    })
  }

  onScopeDispose(() => {
    stop()
    cancelAnimationFrame(swinging)
  })

  return {
    angle: readonly(angle),
    settled: readonly(settled),
    stop,
    /** The guest has pressed the button: draw the wheel back and hold it until the server answers. */
    brace() {
      if (still()) return
      stop()
      const hold = { from: angle.value, since: performance.now() }
      start(pullBack(hold.from), () => (held = hold))
      held = hold
    },
    /** No draw after all: the wheel goes back to where it was taken from. */
    relax() {
      if (!held) return
      const { from } = held
      held = undefined
      stop()
      start(ease(angle.value, from, 250))
    },
    spinTo(winIndex: number, onFinish: () => void, landingOffsetRatio: number) {
      const go = () => {
        stop()
        held = undefined
        // Many narrow wedges would flicker backwards at full speed: fewer turns keep them legible.
        const to = target(winIndex, landingOffsetRatio, sliceCount() > 8 ? 2 : 3)
        start(letGo(angle.value, to, wedge()), () => {
          buzz(8)
          onFinish()
        })
        if (!run) return
        swing()
        // Labels turn over at full speed, where nobody can see it, never on a wheel that stands still.
        turnOver = window.setTimeout(() => (settled.value = to), 330)
      }
      // A quick answer waits for the end of the pull, so the wheel is always seen being let go.
      const rests = held ? PULL_MS - (performance.now() - held.since) : 0
      if (rests <= 0 || still()) return go()
      window.clearTimeout(launch)
      launch = window.setTimeout(go, rests)
    },
    /** Put the wheel where a saved draw left it. */
    restore(winIndex: number, landingOffsetRatio: number) {
      stop()
      rest(target(winIndex, landingOffsetRatio, 0))
    },
    /** Bring a wedge under the pointer the short way round. */
    align(index: number) {
      stop()
      const middle = target(index, 0.5, 0)
      const ahead = middle - angle.value
      start(ease(angle.value, ahead > 180 ? middle - 360 : middle, 260))
      settled.value = middle
    },
  }
}
