import { parentPort, workerData } from 'node:worker_threads'
import '../../scripts/application-imports.mjs'

const { createDatabaseHandle } = await import('../../server/db/client.ts')
const { executeAtomicSpin } = await import('../../server/utils/spin-engine.ts')
const { holdPrize } = await import('../../server/utils/spin-holds.ts')
const { redeemEntitlementAtomic } = await import('../../server/utils/entitlement-service.ts')
const { sqlite } = createDatabaseHandle(workerData)
parentPort.on('message', (payload) => {
  if (!payload) {
    sqlite.close()
    parentPort.close()
    return
  }
  if (payload.hold) return parentPort.postMessage(holdPrize(sqlite, payload.hold))
  if (payload.redeem) return parentPort.postMessage(redeemEntitlementAtomic(sqlite, payload.redeem))
  parentPort.postMessage(executeAtomicSpin(sqlite, payload))
})
parentPort.postMessage('ready')
