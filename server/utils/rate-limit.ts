/**
 * Zero-cost in-memory rate limiters aligned with A7 (CGNAT-safe spin limit)
 * and A13 (per-(account + IP) progressive auth backoff — never global admin DoS lock).
 */

interface SlidingEntry {
  timestamps: number[]
}

interface SlidingResult {
  allowed: boolean
  retryAfterSec: number
}

const HOUR_MS = 60 * 60 * 1000
/** Above this many keys a map is swept for stale entries, at most once a minute. */
const SWEEP_ABOVE_KEYS = 5000
const SWEEP_INTERVAL_MS = 60 * 1000
/** Hard ceiling: past it the oldest keys are evicted, so a flood of unique keys cannot grow memory. */
const MAX_TRACKED_KEYS = 50_000

const lastSweepMs = new WeakMap<Map<string, unknown>, number>()

/**
 * Keeps a limiter map bounded without scanning it on every request: a full sweep runs at most once
 * per interval, and the oldest keys go first once the hard ceiling is reached.
 */
function pruneMap<V>(map: Map<string, V>, isStale: (value: V) => boolean, nowMs: number) {
  if (map.size <= SWEEP_ABOVE_KEYS) return
  if (nowMs - (lastSweepMs.get(map) ?? -Infinity) >= SWEEP_INTERVAL_MS) {
    lastSweepMs.set(map, nowMs)
    for (const [key, value] of map) if (isStale(value)) map.delete(key)
  }
  if (map.size <= MAX_TRACKED_KEYS) return
  for (const key of map.keys()) {
    map.delete(key)
    if (map.size <= MAX_TRACKED_KEYS) break
  }
}

function checkSlidingWindow(
  buckets: Map<string, SlidingEntry>,
  key: string,
  maxPerWindow: number,
  windowMs: number,
  nowMs: number
): SlidingResult {
  const cutoff = nowMs - windowMs
  let entry = buckets.get(key)
  if (!entry) {
    entry = { timestamps: [] }
    buckets.set(key, entry)
  }

  entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff)

  if (entry.timestamps.length >= maxPerWindow) {
    const oldest = entry.timestamps[0] ?? nowMs
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000))
    return { allowed: false, retryAfterSec }
  }

  entry.timestamps.push(nowMs)

  pruneMap(buckets, (val) => (val.timestamps[val.timestamps.length - 1] ?? 0) <= cutoff, nowMs)

  return { allowed: true, retryAfterSec: 0 }
}

const spinBuckets = new Map<string, SlidingEntry>()
const burstBuckets = new Map<string, SlidingEntry>()

export function checkSpinIpRateLimit(
  ip: string,
  maxPerHour: number,
  nowMs: number = Date.now(),
  maxPer30Seconds = 5
): SlidingResult {
  const burst = checkSlidingWindow(burstBuckets, ip, maxPer30Seconds, 30_000, nowMs)
  if (!burst.allowed) return burst
  return checkSlidingWindow(spinBuckets, ip, maxPerHour, HOUR_MS, nowMs)
}

const eventBuckets = new Map<string, SlidingEntry>()
/** A real visit sends a handful of funnel events; this only stops scripted inflation. */
export const PUBLIC_EVENTS_PER_HOUR_PER_IP = 240

export function checkPublicEventRateLimit(ip: string, nowMs: number = Date.now()): boolean {
  return checkSlidingWindow(eventBuckets, ip, PUBLIC_EVENTS_PER_HOUR_PER_IP, HOUR_MS, nowMs).allowed
}

const redeemLookupBuckets = new Map<string, SlidingEntry>()
/** A desk serves a guest a minute at most; this only stops a staff account paging through suffixes. */
export const REDEEM_LOOKUPS_PER_10_MIN_PER_STAFF = 120

export function checkRedeemLookupRateLimit(
  staffUserId: string,
  nowMs: number = Date.now()
): SlidingResult {
  return checkSlidingWindow(
    redeemLookupBuckets,
    staffUserId,
    REDEEM_LOOKUPS_PER_10_MIN_PER_STAFF,
    10 * 60 * 1000,
    nowMs
  )
}

interface AuthBackoffEntry {
  failures: number
  lockedUntilMs: number
  lastAttemptMs: number
}

const authBackoffMap = new Map<string, AuthBackoffEntry>()
const AUTH_BACKOFF_SCHEDULE_SEC = [0, 0, 0, 0, 15, 30, 60, 120, 300, 900] as const

function authKey(accountIdOrEmail: string, ip: string): string {
  return `${accountIdOrEmail.trim().toLowerCase()}|${ip.trim()}`
}

/**
 * Checks per-(account + IP) progressive backoff (A13).
 * Never locks out an account from another legitimate IP.
 */
export function checkAuthBackoff(
  accountKey: string,
  ip: string,
  nowMs: number = Date.now()
): { allowed: boolean; retryAfterSec: number } {
  const entry = authBackoffMap.get(authKey(accountKey, ip))
  if (!entry) return { allowed: true, retryAfterSec: 0 }
  if (nowMs - entry.lastAttemptMs > 60 * 60 * 1000) {
    authBackoffMap.delete(authKey(accountKey, ip))
    return { allowed: true, retryAfterSec: 0 }
  }
  if (entry.lockedUntilMs > nowMs) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntilMs - nowMs) / 1000)),
    }
  }
  return { allowed: true, retryAfterSec: 0 }
}

export function recordAuthFailure(
  accountKey: string,
  ip: string,
  nowMs: number = Date.now()
): void {
  const k = authKey(accountKey, ip)
  const existing = authBackoffMap.get(k)
  const failures = (existing?.failures ?? 0) + 1
  const idx = Math.min(failures - 1, AUTH_BACKOFF_SCHEDULE_SEC.length - 1)
  const delaySec = AUTH_BACKOFF_SCHEDULE_SEC[idx] ?? 900
  authBackoffMap.set(k, {
    failures,
    lockedUntilMs: delaySec > 0 ? nowMs + delaySec * 1000 : 0,
    lastAttemptMs: nowMs,
  })
  // A stuffing run with many distinct emails must not grow the map or stall the event loop.
  pruneMap(
    authBackoffMap,
    (val) => nowMs - val.lastAttemptMs > HOUR_MS && val.lockedUntilMs <= nowMs,
    nowMs
  )
}

export function clearAuthBackoff(accountKey: string, ip: string): void {
  authBackoffMap.delete(authKey(accountKey, ip))
}

export function resetRateLimitersForTest(): void {
  spinBuckets.clear()
  burstBuckets.clear()
  eventBuckets.clear()
  redeemLookupBuckets.clear()
  authBackoffMap.clear()
  lastSweepMs.delete(spinBuckets)
  lastSweepMs.delete(burstBuckets)
  lastSweepMs.delete(eventBuckets)
  lastSweepMs.delete(redeemLookupBuckets)
  lastSweepMs.delete(authBackoffMap)
}
