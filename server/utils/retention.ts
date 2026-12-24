import type { SqliteClient } from '../db/client'
import { eraseLeadsPiiAtomic } from './entitlement-service'
import {
  campaignEndMs,
  campaignRetentionDays,
  getClinicSettingsRow,
  type DbCampaignRow,
} from './campaign-mapper'

/** Check outstanding rights and campaigns before shortening the time available for redemption. */
export function retentionConflict(db: SqliteClient, days: number, now = Date.now()) {
  const outstanding = db
    .prepare(
      `SELECT 1 FROM entitlements e JOIN leads l ON l.id=e.lead_id
     WHERE l.erased_at_ms IS NULL AND e.status IN ('ISSUED','REDEEMED') AND e.expires_at_ms>=?
       AND e.expires_at_ms>l.created_at_ms+? LIMIT 1`
    )
    .get(now, days * 86_400_000)
  if (outstanding)
    return 'При таком сроке данные будут удалены раньше, чем истекут действующие сертификаты. Выберите более долгий срок хранения.'
  const active = db
    .prepare(
      `SELECT name, cooldown_mode, cooldown_days, starts_at_ms, ends_at_ms, validity_mode, validity_fixed_date,
    validity_relative_days, redemption_hard_cutoff_date, appearance_config_json FROM campaigns WHERE status='ACTIVE'`
    )
    .iterate() as Iterable<DbCampaignRow>
  for (const row of active) {
    const end = campaignEndMs(row)
    if (end !== null && end < now) continue
    if (campaignRetentionDays(row, now) > days)
      return `Срок сертификата или пауза между участиями в акции «${row.name}» превышает срок хранения. Сначала измените условия акции или поставьте её на паузу.`
  }
  return null
}

/** Keep the write lock bounded. Large backlogs are picked up by subsequent runs. */
export function runRetentionBatch(db: SqliteClient, now = Date.now()) {
  // These independent deletes commit separately. Only erasure and its lead selection need
  // a shared write transaction. Do not retain expired staff IPs and user agents.
  db.prepare(
    'DELETE FROM session WHERE id IN (SELECT id FROM session WHERE expires_at<=? LIMIT 1000)'
  ).run(now)
  db.prepare(
    'DELETE FROM verification WHERE id IN (SELECT id FROM verification WHERE expires_at<=? LIMIT 1000)'
  ).run(now)
  const cutoff = now - getClinicSettingsRow(db).data_retention_days * 86_400_000
  db.prepare(
    'DELETE FROM spin_holds WHERE token_hash IN (SELECT token_hash FROM spin_holds WHERE expires_ms<=? LIMIT 1000)'
  ).run(now)
  db.prepare(
    'DELETE FROM journeys WHERE id IN (SELECT id FROM journeys WHERE started_ms<? AND lead_id IS NULL LIMIT 1000)'
  ).run(cutoff)
  db.prepare(
    'DELETE FROM campaign_events WHERE id IN (SELECT id FROM campaign_events WHERE created_at_ms<? LIMIT 1000)'
  ).run(cutoff)
  // Finished notifications are not needed past the retention period; pending ones still go out.
  db.prepare(
    "DELETE FROM telegram_deliveries WHERE id IN (SELECT id FROM telegram_deliveries WHERE status IN ('SENT','FAILED','CANCELLED') AND updated_at_ms<? LIMIT 1000)"
  ).run(cutoff)
  return db
    .transaction(() => {
      const leadIds = db
        .prepare(
          'SELECT id FROM leads WHERE erased_at_ms IS NULL AND created_at_ms<? ORDER BY created_at_ms LIMIT 100'
        )
        .pluck()
        .all(cutoff) as string[]
      return eraseLeadsPiiAtomic(db, {
        leadIds,
        actorRole: 'system',
        actorUserId: null,
        nowMs: now,
      })
    })
    .immediate()
}
