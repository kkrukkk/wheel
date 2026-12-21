CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_account_user_id` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`category` text NOT NULL,
	`action` text NOT NULL,
	`actor_user_id` text,
	`actor_role` text,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`reason` text,
	`diff_json` text,
	`created_at_ms` integer NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_audit_category" CHECK("audit_logs"."category" IN ('CONFIG','ENTITLEMENT','ACCESS','AUTH'))
);
--> statement-breakpoint
CREATE INDEX `idx_audit_category_created` ON `audit_logs` (`category`,`created_at_ms`);--> statement-breakpoint
CREATE INDEX `idx_audit_entity` ON `audit_logs` (`entity_type`,`entity_id`,`created_at_ms`);--> statement-breakpoint
CREATE TABLE `campaign_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`campaign_id` text NOT NULL,
	`event_type` text NOT NULL,
	`device_type` text,
	`ready_ms` integer,
	`created_at_ms` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_events_type" CHECK("campaign_events"."event_type" IN ('wheel_open','wheel_lead_submit','wheel_spin','sqns_booking_click')),
	CONSTRAINT "chk_events_device" CHECK("campaign_events"."device_type" IS NULL OR "campaign_events"."device_type" IN ('mobile','tablet','desktop'))
);
--> statement-breakpoint
CREATE INDEX `events_retention` ON `campaign_events` (`created_at_ms`);--> statement-breakpoint
CREATE INDEX `idx_events_campaign_type_created` ON `campaign_events` (`campaign_id`,`event_type`,`created_at_ms`);--> statement-breakpoint
CREATE TABLE `campaign_sectors` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`display_order` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	`short_label` text NOT NULL,
	`full_title` text NOT NULL,
	`color_hex` text NOT NULL,
	`icon_path` text,
	`prize_type` text NOT NULL,
	`prize_payload_json` text DEFAULT '{}' NOT NULL,
	`offer_rules_json` text DEFAULT '{}' NOT NULL,
	`weight` integer DEFAULT 10 NOT NULL,
	`stock_cap` integer,
	`issued_count` integer DEFAULT 0 NOT NULL,
	`code_mode` text DEFAULT 'AUTO_GENERATED' NOT NULL,
	`code_prefix` text DEFAULT 'REME-' NOT NULL,
	`static_code` text,
	`low_stock_threshold` integer DEFAULT 5 NOT NULL,
	`low_stock_alerted` integer DEFAULT false NOT NULL,
	`depleted_alerted` integer DEFAULT false NOT NULL,
	`result_override_json` text,
	`created_at_ms` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_sectors_status" CHECK("campaign_sectors"."status" IN ('ACTIVE','ARCHIVED')),
	CONSTRAINT "chk_sectors_prize_type" CHECK("campaign_sectors"."prize_type" IN ('FIXED_DISCOUNT','PERCENT_DISCOUNT','FREE_SERVICE_OR_GIFT')),
	CONSTRAINT "chk_sectors_weight" CHECK("campaign_sectors"."weight" BETWEEN 1 AND 9999),
	CONSTRAINT "chk_sectors_stock_cap" CHECK("campaign_sectors"."stock_cap" IS NULL OR "campaign_sectors"."stock_cap" >= 1),
	CONSTRAINT "chk_sectors_issued_bounds" CHECK("campaign_sectors"."issued_count" >= 0 AND ("campaign_sectors"."stock_cap" IS NULL OR "campaign_sectors"."issued_count" <= "campaign_sectors"."stock_cap")),
	CONSTRAINT "chk_sectors_code_mode" CHECK("campaign_sectors"."code_mode" IN ('AUTO_GENERATED','STATIC')),
	CONSTRAINT "chk_sectors_no_test_prefix" CHECK(UPPER("campaign_sectors"."code_prefix") NOT LIKE 'TEST%'),
	CONSTRAINT "chk_sectors_no_test_static" CHECK("campaign_sectors"."static_code" IS NULL OR UPPER("campaign_sectors"."static_code") NOT LIKE 'TEST%')
);
--> statement-breakpoint
CREATE INDEX `idx_sectors_campaign_order` ON `campaign_sectors` (`campaign_id`,`status`,`display_order`);--> statement-breakpoint
CREATE TABLE `campaign_versions` (
	`campaign_id` text NOT NULL,
	`revision` integer NOT NULL,
	`published_ms` integer NOT NULL,
	`payload_json` text NOT NULL,
	PRIMARY KEY(`campaign_id`, `revision`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'DRAFT' NOT NULL,
	`is_archived` integer DEFAULT false NOT NULL,
	`is_guaranteed_prize` integer DEFAULT true NOT NULL,
	`starts_at_ms` integer,
	`ends_at_ms` integer,
	`show_countdown` integer DEFAULT true NOT NULL,
	`exhausted_sector_mode` text DEFAULT 'MARK_DEPLETED' NOT NULL,
	`exhausted_alerted` integer DEFAULT false NOT NULL,
	`cooldown_mode` text DEFAULT 'INDEPENDENT' NOT NULL,
	`cooldown_days` integer,
	`validity_mode` text DEFAULT 'RELATIVE_DAYS' NOT NULL,
	`validity_fixed_date` text,
	`validity_relative_days` integer,
	`redemption_hard_cutoff_date` text,
	`theme_preset` text DEFAULT 'brandbook-olive' NOT NULL,
	`appearance_config_json` text DEFAULT '{}' NOT NULL,
	`form_config_json` text DEFAULT '{}' NOT NULL,
	`legal_config_json` text DEFAULT '{}' NOT NULL,
	`result_config_json` text DEFAULT '{}' NOT NULL,
	`edit_revision` integer DEFAULT 1 NOT NULL,
	`offer_revision` integer DEFAULT 1 NOT NULL,
	`pending_draft_json` text,
	`published_at_ms` integer,
	`created_by_user_id` text,
	`created_at_ms` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_campaigns_status" CHECK("campaigns"."status" IN ('DRAFT','ACTIVE','PAUSED','ENDED')),
	CONSTRAINT "chk_campaigns_exhausted_mode" CHECK("campaigns"."exhausted_sector_mode" IN ('MARK_DEPLETED','AUTO_HIDE')),
	CONSTRAINT "chk_campaigns_cooldown_mode" CHECK("campaigns"."cooldown_mode" IN ('INDEPENDENT','CLINIC_COOLDOWN_DAYS')),
	CONSTRAINT "chk_campaigns_validity_mode" CHECK("campaigns"."validity_mode" IN ('FIXED_DATE','RELATIVE_DAYS')),
	CONSTRAINT "chk_campaigns_schedule" CHECK("campaigns"."starts_at_ms" IS NULL OR "campaigns"."ends_at_ms" IS NULL OR "campaigns"."ends_at_ms" > "campaigns"."starts_at_ms")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaigns_slug_unique` ON `campaigns` (`slug`);--> statement-breakpoint
CREATE TABLE `clinic_settings` (
	`id` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`telegram_enabled` integer DEFAULT false NOT NULL,
	`telegram_chat_ids_json` text DEFAULT '[]' NOT NULL,
	`last_telegram_test_at_ms` integer,
	`last_telegram_test_status` text,
	`yandex_metrica_id` text DEFAULT '' NOT NULL,
	`vk_pixel_id` text DEFAULT '' NOT NULL,
	`default_sqns_booking_url` text DEFAULT '' NOT NULL,
	`clinic_ip_allowlist` text DEFAULT '' NOT NULL,
	`data_retention_days` integer DEFAULT 365 NOT NULL,
	`updated_at_ms` integer NOT NULL,
	CONSTRAINT "chk_clinic_settings_singleton" CHECK("clinic_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `entitlements` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text NOT NULL,
	`campaign_id` text NOT NULL,
	`sector_id` text NOT NULL,
	`idempotency_key_hash` text NOT NULL,
	`idempotency_expires_at_ms` integer NOT NULL,
	`recovery_token_hash` text,
	`recovery_expires_at_ms` integer,
	`opaque_lookup_token` text NOT NULL,
	`code` text NOT NULL,
	`code_mode` text NOT NULL,
	`status` text DEFAULT 'ISSUED' NOT NULL,
	`expires_at_ms` integer NOT NULL,
	`terms_snapshot_json` text NOT NULL,
	`redeemed_at_ms` integer,
	`redeemed_by_user_id` text,
	`redemption_note` text,
	`voided_at_ms` integer,
	`voided_by_user_id` text,
	`void_reason` text,
	`created_at_ms` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`sector_id`) REFERENCES `campaign_sectors`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`redeemed_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`voided_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_entitlements_code_mode" CHECK("entitlements"."code_mode" IN ('AUTO_GENERATED','STATIC')),
	CONSTRAINT "chk_entitlements_status" CHECK("entitlements"."status" IN ('ISSUED','REDEEMED','VOIDED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entitlements_lead_id_unique` ON `entitlements` (`lead_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `entitlements_opaque_lookup_token_unique` ON `entitlements` (`opaque_lookup_token`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_entitlements_campaign_idempotency` ON `entitlements` (`campaign_id`,`idempotency_key_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_entitlements_auto_code` ON `entitlements` (UPPER("code")) WHERE "entitlements"."code_mode" = 'AUTO_GENERATED';--> statement-breakpoint
CREATE UNIQUE INDEX `uq_entitlements_recovery` ON `entitlements` (`campaign_id`,`recovery_token_hash`) WHERE "entitlements"."recovery_token_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `entitlements_campaign_period` ON `entitlements` (`campaign_id`,`created_at_ms`);--> statement-breakpoint
CREATE INDEX `entitlements_period` ON `entitlements` (`created_at_ms`);--> statement-breakpoint
CREATE INDEX `idx_entitlements_code_upper` ON `entitlements` (UPPER("code"));--> statement-breakpoint
CREATE INDEX `idx_entitlements_redeemed_by` ON `entitlements` (`redeemed_by_user_id`,`redeemed_at_ms`) WHERE "entitlements"."redeemed_by_user_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `follow_up_calls` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` text NOT NULL,
	`actor_id` text,
	`outcome` text NOT NULL,
	`called_ms` integer NOT NULL,
	`next_contact_ms` integer,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "call_outcome" CHECK("follow_up_calls"."outcome" IN ('NO_ANSWER','CONTACTED','BOOKED','LOST'))
);
--> statement-breakpoint
CREATE INDEX `calls_lead` ON `follow_up_calls` (`lead_id`,`called_ms`);--> statement-breakpoint
CREATE TABLE `gift_deliveries` (
	`lead_id` text PRIMARY KEY NOT NULL,
	`account_hash` text NOT NULL,
	`channel` text NOT NULL,
	`recipient` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_ms` integer NOT NULL,
	`sent_ms` integer,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `gift_account` ON `gift_deliveries` (`account_hash`);--> statement-breakpoint
CREATE INDEX `gift_pending` ON `gift_deliveries` (`next_ms`) WHERE "gift_deliveries"."recipient" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `gift_links` (
	`hold_hash` text PRIMARY KEY NOT NULL,
	`start_hash` text NOT NULL,
	`channel` text NOT NULL,
	`account_hash` text,
	`context_json` text NOT NULL,
	`recovery_hash` text NOT NULL,
	`created_ms` integer NOT NULL,
	FOREIGN KEY (`hold_hash`) REFERENCES `spin_holds`(`token_hash`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gift_links_start_hash_unique` ON `gift_links` (`start_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `gift_links_account_hash_unique` ON `gift_links` (`account_hash`);--> statement-breakpoint
CREATE TABLE `journeys` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`mode` text NOT NULL,
	`started_ms` integer NOT NULL,
	`comparison_revision` integer,
	`focused_ms` integer,
	`input_ms` integer,
	`error_ms` integer,
	`spin_ms` integer,
	`respin_ms` integer,
	`issued_ms` integer,
	`landed_ms` integer,
	`shown_ms` integer,
	`copied_ms` integer,
	`downloaded_ms` integer,
	`clicked_ms` integer,
	`booked_ms` integer,
	`visited_ms` integer,
	`visited_by` text,
	`visited_source` text,
	`contacted_ms` integer,
	`bot_link_ms` integer,
	`bot_channel` text,
	`untracked` integer DEFAULT false NOT NULL,
	`error_kind` text,
	`rejection` text,
	`lead_id` text,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "journey_mode" CHECK("journeys"."mode" IN ('form_first','spin_first'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `journeys_lead_id_unique` ON `journeys` (`lead_id`);--> statement-breakpoint
CREATE INDEX `journeys_period` ON `journeys` (`started_ms`,`campaign_id`);--> statement-breakpoint
CREATE INDEX `journeys_campaign_period` ON `journeys` (`campaign_id`,`started_ms`);--> statement-breakpoint
CREATE TABLE `leads` (
	`id` text PRIMARY KEY NOT NULL,
	`opaque_id` text NOT NULL,
	`campaign_id` text NOT NULL,
	`canonical_phone` text,
	`display_name` text,
	`email` text,
	`custom_fields_json` text,
	`follow_up_status` text DEFAULT 'NEW' NOT NULL,
	`next_contact_ms` integer,
	`contact_attempts` integer DEFAULT 0 NOT NULL,
	`follow_up_note` text,
	`attribution_json` text DEFAULT '{}' NOT NULL,
	`consent_snapshot_json` text NOT NULL,
	`marketing_consent` integer DEFAULT false NOT NULL,
	`erased_at_ms` integer,
	`erased_by_user_id` text,
	`created_at_ms` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`erased_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_leads_followup_status" CHECK("leads"."follow_up_status" IN ('NEW','CONTACTED','BOOKED','WON','LOST'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `leads_opaque_id_unique` ON `leads` (`opaque_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_leads_campaign_phone` ON `leads` (`campaign_id`,`canonical_phone`) WHERE "leads"."canonical_phone" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_leads_phone_created` ON `leads` (`canonical_phone`,`created_at_ms`) WHERE "leads"."canonical_phone" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `leads_retention` ON `leads` (`created_at_ms`) WHERE "leads"."erased_at_ms" IS NULL;--> statement-breakpoint
CREATE INDEX `idx_leads_campaign_created` ON `leads` (`campaign_id`,`created_at_ms`);--> statement-breakpoint
CREATE TABLE `policy_editions` (
	`sha256` text PRIMARY KEY NOT NULL,
	`content_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`last_activity_at` integer,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `idx_session_user_id` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `spin_holds` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`revision` integer NOT NULL,
	`sector_id` text NOT NULL,
	`landing` real NOT NULL,
	`respun` integer DEFAULT 0 NOT NULL,
	`first_sector_id` text,
	`first_landing` real,
	`expires_ms` integer NOT NULL,
	`contact_tag` text,
	`attempt_hash` text,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "hold_landing" CHECK("spin_holds"."landing" BETWEEN 0.12 AND 0.88),
	CONSTRAINT "hold_retry" CHECK("spin_holds"."respun" IN (0,1)),
	CONSTRAINT "hold_first_prize" CHECK(("spin_holds"."first_sector_id" IS NULL AND "spin_holds"."first_landing" IS NULL) OR
      ("spin_holds"."respun"=1 AND "spin_holds"."first_sector_id" IS NOT NULL AND "spin_holds"."first_sector_id"<>"spin_holds"."sector_id"
      AND "spin_holds"."first_landing" IS NOT NULL AND "spin_holds"."first_landing" BETWEEN 0.12 AND 0.88))
);
--> statement-breakpoint
CREATE INDEX `hold_inventory` ON `spin_holds` (`campaign_id`,`sector_id`,`expires_ms`);--> statement-breakpoint
CREATE INDEX `hold_first_inventory` ON `spin_holds` (`campaign_id`,`first_sector_id`,`expires_ms`) WHERE "spin_holds"."first_sector_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `hold_expiry` ON `spin_holds` (`expires_ms`);--> statement-breakpoint
CREATE UNIQUE INDEX `hold_attempt` ON `spin_holds` (`attempt_hash`);--> statement-breakpoint
CREATE TABLE `telegram_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`event_type` text NOT NULL,
	`lead_id` text,
	`campaign_id` text,
	`chat_id` text NOT NULL,
	`payload_text` text NOT NULL,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 5 NOT NULL,
	`next_attempt_at_ms` integer NOT NULL,
	`sent_at_ms` integer,
	`last_http_status` integer,
	`last_error` text,
	`created_at_ms` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_tg_event_type" CHECK("telegram_deliveries"."event_type" IN ('LEAD_WON','LOW_STOCK','EXHAUSTED','TEST','OPS_ALERT')),
	CONSTRAINT "chk_tg_status" CHECK("telegram_deliveries"."status" IN ('PENDING','SENT','FAILED','CANCELLED'))
);
--> statement-breakpoint
CREATE INDEX `idx_tg_outbox_pending` ON `telegram_deliveries` (`next_attempt_at_ms`) WHERE "telegram_deliveries"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX `idx_tg_outbox_retention` ON `telegram_deliveries` (`updated_at_ms`) WHERE "telegram_deliveries"."status" IN ('SENT','FAILED','CANCELLED');--> statement-breakpoint
CREATE INDEX `idx_tg_outbox_lead` ON `telegram_deliveries` (`lead_id`);--> statement-breakpoint
CREATE INDEX `outbox_failed_campaign` ON `telegram_deliveries` (`campaign_id`) WHERE "telegram_deliveries"."status" = 'FAILED';--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`role` text DEFAULT 'reception' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer,
	`updated_at` integer
);
--> statement-breakpoint
CREATE INDEX `idx_verification_identifier` ON `verification` (`identifier`);