// Only called inside the private restore transaction. The latest database is read-only.
function syncAccess(db, source) {
  const clearedSessions = db.prepare('DELETE FROM session').run().changes
  db.exec(`
    DELETE FROM verification;
    DELETE FROM account;
    -- Free addresses before upserting. Staff can exchange addresses or reuse a retired one.
    UPDATE user SET is_active=0,email='archived-' || lower(hex(randomblob(16))) || '@restore.invalid',
      email_verified=0;
  `)
  // Retain archived actors for audit references, but only current staff have credentials.
  const saveUser = db.prepare(`
    INSERT INTO user(id,name,email,email_verified,role,is_active,created_at,updated_at)
    VALUES(@id,@name,@email,@email_verified,@role,@is_active,@created_at,@updated_at)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,
      email_verified=excluded.email_verified,role=excluded.role,is_active=excluded.is_active,
      updated_at=excluded.updated_at`)
  for (const row of source
    .prepare(`SELECT id,name,email,email_verified,role,is_active,created_at,updated_at FROM user`)
    .iterate())
    saveUser.run(row)

  const saveCredential = db.prepare(`INSERT INTO account
    (id,account_id,provider_id,user_id,password,created_at,updated_at)
    VALUES (@id,@account_id,'credential',@user_id,@password,@created_at,@updated_at)`)
  for (const row of source
    .prepare(
      `SELECT id,account_id,user_id,password,created_at,updated_at
    FROM account WHERE provider_id='credential'`
    )
    .iterate())
    saveCredential.run(row)
  return clearedSessions
}

function syncSettings(db, source, now) {
  const settings = source.prepare('SELECT * FROM clinic_settings WHERE id=1').get()
  if (
    !settings ||
    !Number.isSafeInteger(settings.data_retention_days) ||
    settings.data_retention_days < 1
  )
    throw new Error('Invalid settings in the latest database.')
  db.prepare(
    `UPDATE clinic_settings SET clinic_ip_allowlist=@clinic_ip_allowlist,
    data_retention_days=@data_retention_days, telegram_enabled=@telegram_enabled,
    telegram_chat_ids_json=@telegram_chat_ids_json,
    last_telegram_test_status=NULL, last_telegram_test_at_ms=NULL,
    yandex_metrica_id=@yandex_metrica_id,vk_pixel_id=@vk_pixel_id,
    default_sqns_booking_url=@default_sqns_booking_url,
    review_links_json=coalesce(@review_links_json,review_links_json),
    updated_at_ms=@now WHERE id=1`
    // The latest database may still be on the release before this column.
  ).run({ review_links_json: null, ...settings, now })
}

function suppressStaleReminders(db, source, now) {
  // Do not requeue a call already made, withdrawn or rescheduled after the backup.
  // A fresh opt-in in the source alone cannot add permission to the restored copy.
  db.exec('CREATE TEMP TABLE confirmed_reminders (id TEXT PRIMARY KEY) WITHOUT ROWID')
  const confirm = db.prepare(`INSERT INTO confirmed_reminders SELECT id FROM leads
    WHERE id=@id AND canonical_phone=@canonical_phone AND erased_at_ms IS NULL
      AND marketing_consent=1 AND consent_snapshot_json=@consent_snapshot_json
      AND next_contact_ms IS @next_contact_ms AND contact_attempts=@contact_attempts
      AND follow_up_status=@follow_up_status`)
  for (const row of source
    .prepare(
      `SELECT id,canonical_phone,consent_snapshot_json,next_contact_ms,
      contact_attempts,follow_up_status FROM leads
      WHERE erased_at_ms IS NULL AND marketing_consent=1`
    )
    .iterate())
    confirm.run(row)
  const changed = db
    .prepare(
      `UPDATE leads SET marketing_consent=0,next_contact_ms=NULL,
    consent_snapshot_json=json_set(consent_snapshot_json,'$.marketingAccepted',json('false'),
      '$.marketingSuppressedAtMs',?)
    WHERE marketing_consent=1 AND id NOT IN (SELECT id FROM confirmed_reminders)`
    )
    .run(now).changes
  db.exec('DROP TABLE confirmed_reminders')
  return changed
}

// A restore may pass through a snapshot older than the certificate itself.
// Keep only the last known state, never the code, notes or guest contact details.
function* latestRights(source) {
  yield* source
    .prepare(
      `SELECT id,lead_id,campaign_id,status,expires_at_ms,redeemed_at_ms,
    redeemed_by_user_id,voided_at_ms,voided_by_user_id FROM entitlements`
    )
    .iterate()
  const retained = source.prepare(`SELECT diff_json FROM audit_logs WHERE id IN (
    SELECT max(id) FROM audit_logs WHERE action='RESTORE_RIGHT_RETAINED' AND entity_type='entitlement'
      AND NOT EXISTS (SELECT 1 FROM entitlements WHERE id=audit_logs.entity_id)
    GROUP BY entity_id)`)
  for (const row of retained.iterate()) yield JSON.parse(row.diff_json)
}

function reconcileRights(db, source, now) {
  // Codes issued after the backup have no lead here. Never recreate that personal data
  // implicitly, or reopen cross-campaign issuance with incomplete cooldown and stock.
  let missingRights = 0
  const incomplete = new Set()
  let closedRights = 0
  let extensions = 0
  let reversed = 0
  const lookup = db.prepare(
    'SELECT status,expires_at_ms,redeemed_at_ms FROM entitlements WHERE id=? AND lead_id=? AND campaign_id=?'
  )
  const reversals = `SELECT entity_id, json_extract(diff_json,'$.prevRedeemedAtMs') AS redeemed_at
    FROM audit_logs WHERE entity_type='entitlement' AND action IN ('UNREDEEMED','RESTORE_UNREDEEMED')`
  const hasReversal = `${reversals} AND entity_id=? AND redeemed_at=? LIMIT 1`
  const reversal = source.prepare(hasReversal)
  const proof =
    db.prepare(`INSERT INTO audit_logs(category,action,actor_role,entity_type,entity_id,diff_json,created_at_ms)
    VALUES('ENTITLEMENT',?,'system','entitlement',?,?,?)`)
  // An intermediate snapshot can predate the redemption or even the original issue.
  // Preserve the exact evidence of each undo, without carrying over any staff notes.
  const alreadyRecorded = db.prepare(hasReversal)
  for (const { entity_id, redeemed_at } of source.prepare(reversals).iterate()) {
    if (Number.isSafeInteger(redeemed_at) && !alreadyRecorded.get(entity_id, redeemed_at))
      proof.run(
        'RESTORE_UNREDEEMED',
        entity_id,
        JSON.stringify({ prevRedeemedAtMs: redeemed_at }),
        now
      )
  }
  const extend = db.prepare('UPDATE entitlements SET expires_at_ms=? WHERE id=?')
  const close = db.prepare(`UPDATE entitlements SET status=@status,
    redeemed_at_ms=@redeemed_at_ms, redeemed_by_user_id=@redeemed_by_user_id, redemption_note=NULL,
    voided_at_ms=@voided_at_ms, voided_by_user_id=@voided_by_user_id, void_reason=NULL
    WHERE id=@id`)
  const previous = db
    .prepare(
      `SELECT diff_json FROM audit_logs WHERE entity_type='entitlement'
    AND entity_id=? AND action='RESTORE_RIGHT_RETAINED' ORDER BY id DESC LIMIT 1`
    )
    .pluck()
  let verified = 0
  for (const current of latestRights(source)) {
    const archived = lookup.get(current.id, current.lead_id, current.campaign_id)
    if (!archived) {
      const state = JSON.stringify(current)
      if (previous.get(current.id) !== state)
        proof.run('RESTORE_RIGHT_RETAINED', current.id, state, now)
      incomplete.add(current.campaign_id)
      missingRights++
      continue
    }
    verified++
    // Never reopen a voided certificate or infer a reversal from an older source.
    if (archived.status === 'VOIDED') continue
    if (current.expires_at_ms > archived.expires_at_ms) {
      extensions += extend.run(current.expires_at_ms, current.id).changes
      proof.run(
        'RESTORE_EXTENDED',
        current.id,
        JSON.stringify({ expiresAtMs: current.expires_at_ms }),
        now
      )
    }
    if (current.status === 'ISSUED' && archived.status === 'REDEEMED') {
      if (!reversal.get(current.id, archived.redeemed_at_ms))
        throw new Error('Unverified redemption reversal. Reconcile certificates offline.')
      reversed += close.run(current).changes
    } else if (
      current.status !== 'ISSUED' &&
      (current.status !== archived.status || current.redeemed_at_ms !== archived.redeemed_at_ms)
    )
      closedRights += close.run(current).changes
  }

  if (verified !== db.prepare('SELECT count(*) FROM entitlements').pluck().get())
    throw new Error('Unverified certificates in archive. Reconcile certificates offline.')

  const campaigns = db
    .prepare(
      "SELECT id,status,offer_revision FROM campaigns WHERE status IN ('ACTIVE','PAUSED','DRAFT')"
    )
    .all()
  const lastReview = db
    .prepare(
      `SELECT action FROM audit_logs WHERE entity_type='campaign'
    AND entity_id=? AND action IN ('RESTORE_PAUSED','CAMPAIGN_RESUME') ORDER BY id DESC LIMIT 1`
    )
    .pluck()
  const stillLive = source.prepare(
    "SELECT 1 FROM campaigns WHERE status='ACTIVE' AND id=? AND offer_revision=?"
  )
  const pause = db.prepare(
    "UPDATE campaigns SET status='PAUSED',edit_revision=edit_revision+1,updated_at_ms=? WHERE id=?"
  )
  // INV-8.2: the pause is a state change, so it is logged; resuming then asks for reconciliation.
  const pauseProof =
    db.prepare(`INSERT INTO audit_logs(category,action,actor_role,entity_type,entity_id,diff_json,created_at_ms)
    VALUES('CONFIG','RESTORE_PAUSED','system','campaign',?,?,?)`)
  let paused = 0
  for (const row of campaigns) {
    // Publishing a draft bypasses the audited resume step. Never reopen a draft that
    // already issued certificates after the snapshot was taken.
    if (row.status === 'DRAFT') {
      if (incomplete.has(row.id))
        throw new Error('Restored draft has later certificates. Reconcile certificates offline.')
      continue
    }
    const offerChanged = row.status === 'ACTIVE' && !stillLive.get(row.id, row.offer_revision)
    if (!missingRights && !offerChanged) continue
    if (row.status === 'PAUSED' && lastReview.get(row.id) === 'RESTORE_PAUSED') continue
    if (row.status === 'ACTIVE') paused += pause.run(now, row.id).changes
    pauseProof.run(row.id, JSON.stringify({ missingRights, offerChanged }), now)
  }
  return { closedRights, missingRights, paused, extensions, reversed }
}

export function reconcileRestore(db, source, now) {
  const clearedSessions = syncAccess(db, source)
  syncSettings(db, source, now)
  // Chat links belong to holds. Do not rely on foreign key cascades in the staging copy.
  db.prepare('DELETE FROM gift_links').run()
  const clearedHolds = db.prepare('DELETE FROM spin_holds').run().changes
  // Restoring a snapshot must never message guests from a stale queue.
  db.prepare('UPDATE gift_deliveries SET recipient=NULL WHERE recipient IS NOT NULL').run()
  db.exec(`UPDATE entitlements SET recovery_token_hash=NULL,recovery_expires_at_ms=NULL,
    idempotency_expires_at_ms=0`)
  const cancelled = db
    .prepare(
      `UPDATE telegram_deliveries SET status='CANCELLED',
    payload_text='[CANCELLED]',last_error=NULL,updated_at_ms=? WHERE status IN ('PENDING','FAILED')`
    )
    .run(now).changes
  const suppressed = suppressStaleReminders(db, source, now)
  return {
    clearedSessions,
    clearedHolds,
    cancelled,
    suppressed,
    ...reconcileRights(db, source, now),
  }
}
