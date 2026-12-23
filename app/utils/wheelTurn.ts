/** The angle of the wheel over time, in degrees and milliseconds. It ends at rest. */
export interface WheelTurn {
  duration: number
  at: (ms: number) => number
}

const RUN_UP = 220
const RUN_DOWN = 1650
const SETTLE = 180
/** 2 would be plain friction and stop short; a larger number crawls over the last divider. */
const SOFTNESS = 2.5
/** How far past its mark the wheel rolls before it settles back, as a share of a wedge. */
const ROLL_PAST = 0.018

/**
 * Let go: a run-up, a long run-down and a soft settle. The last divider passes while the wheel is
 * still turning, and the settle stays deep inside the wedge, so no other prize looks nearly won.
 */
export function letGo(from: number, to: number, wedge: number): WheelTurn {
  const past = wedge * ROLL_PAST
  const speed = (to + past - from) / (RUN_UP / 2 + RUN_DOWN / SOFTNESS)
  return {
    duration: RUN_UP + RUN_DOWN + SETTLE,
    at(ms) {
      if (ms <= 0) return from
      if (ms < RUN_UP) {
        const x = ms / RUN_UP
        return from + speed * RUN_UP * (x ** 3 - x ** 4 / 2)
      }
      const x = (ms - RUN_UP) / RUN_DOWN
      if (x < 1)
        return from + speed * (RUN_UP / 2 + (RUN_DOWN / SOFTNESS) * (1 - (1 - x) ** SOFTNESS))
      const back = Math.min(1, (ms - RUN_UP - RUN_DOWN) / SETTLE)
      return to + (past * (1 + Math.cos(Math.PI * back))) / 2
    },
  }
}

/** Pulled back by hand and held: a quick start, then hardly any motion while the server answers. */
export function pullBack(from: number): WheelTurn {
  return {
    duration: 6000,
    at: (ms) => from - 11 * (1 - (1 - Math.min(1, ms / PULL_MS)) ** 3) - 3 * Math.min(1, ms / 6000),
  }
}
export const PULL_MS = 140

/** The short way to a near angle, without a flourish. */
export function ease(from: number, to: number, duration: number): WheelTurn {
  return { duration, at: (ms) => to + (from - to) * (1 - Math.min(1, ms / duration)) ** 3 }
}

/** Frames for the compositor: close enough together that straight lines between them look curved. */
export function turnFrames({ duration, at }: WheelTurn, sign = 1): Keyframe[] {
  const count = Math.max(2, Math.ceil(duration / 32))
  return Array.from({ length: count + 1 }, (_, i) => ({
    transform: `rotate(${(sign * at((duration * i) / count)).toFixed(3)}deg)`,
  }))
}
