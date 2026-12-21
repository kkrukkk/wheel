import { errorFields, logger } from './logger'

/** Finish the current batch before shutdown and never start a second one concurrently. */
export function startOutboxPoller(
  intervalMs: number,
  task: (signal: AbortSignal) => Promise<unknown>,
  failure: string
) {
  let running: Promise<unknown> | undefined
  const controller = new AbortController()
  const timer = setInterval(() => {
    if (running) return
    running = Promise.resolve()
      .then(() => task(controller.signal))
      .catch((err) => logger.warn(errorFields(err), failure))
      .finally(() => {
        running = undefined
      })
  }, intervalMs)
  timer.unref()
  return async () => {
    clearInterval(timer)
    controller.abort()
    await running
  }
}
