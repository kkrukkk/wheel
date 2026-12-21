# AGENTS.md — Re'Me Clinic Wheel of Fortune

Single-clinic, reusable Wheel of Fortune platform for Re'Me Clinic (`wheel.reme-clinic.ru`).

## Source of Truth

- **Product rules & invariants:** `docs/product.md` (`DEC-01`–`DEC-14`, `INV-1.1`–`INV-10.3`, `AT-01`–`AT-15`)
- **Architecture, ADRs & backend rules:** `docs/architecture.md` (`ADR-001`–`ADR-010`, `A1`–`A16`)
- **Operations & launch inputs:** `docs/operations.md` (deploy, backups, bots, Tilda, `UR-1`–`UR-4`)
- **Launch walkthrough:** [docs/guide.md](docs/guide.md) (installation, campaign, reception and recovery)

## Approved Architecture (Do Not Drift)

- **Single full-stack app, single deployable process, no monorepo:** Nuxt 4 + Vue 3 + Nitro (`node-server`) + TypeScript + `pnpm` on Node.js 24 LTS (`engines ^24.15.0`).
- **Structure:** `app/` (Vue/Nuxt frontend), `server/` (Nitro API, SQLite DB, Better Auth, outbox), `shared/` (pure TS schemas & domain math shared client/server), `drizzle/` (SQL migrations), `tests/` (Vitest + Playwright), `infra/` (portable Caddy/backup scripts).
- **Database & Auth:** SQLite WAL via `better-sqlite3` + Drizzle ORM + Zod v4; **Better Auth** (email+password only; public sign-up disabled; OAuth/magic-link/org/cookieCache off).
- **UI:** project-owned `Ui*` components with Reka UI primitives + Tailwind CSS v4 (`@theme inline` CSS custom properties) + custom `<svg>` wheel animated on an HTML `<div>` wrapper via WAAPI.
- **Hard Cost Constraint:** **Zero additional recurring costs.** Never introduce paid managed DBs, staging servers, paid S3/monitoring/CAPTCHA/SMS/proxies, Redis, or enterprise sprawl.

## Non-Negotiable Product & Security Invariants

1. **Server-Authoritative CSPRNG Draw (`INV-1.1`–`1.3`):** Never draw client-side; never expose `weight`, `stock_cap`, `remaining_stock`, or unissued codes in public HTML/JSON; land inside `[12%, 88%]` of winning wedge (zero near-misses).
2. **Atomic Inventory & Cooldown (`INV-3.1`–`3.5`, `A1`, `A2`):** Run spin draw, cross-campaign cooldown check, stock decrement, and idempotency re-read inside one synchronous SQLite `BEGIN IMMEDIATE` transaction.
3. **Bounded Recovery (`INV-5.1`–`5.4`, `A3`):** Never store eternal bearer tokens in `localStorage` or pass recovery tokens in query strings/logs. Use an `HttpOnly` bounded recovery cookie (hashed in DB, `410` on `VOIDED`/erasure) + tab `sessionStorage` `idempotencyKey` for short POST retries.
4. **Guaranteed Prize & Honest Depletion (`INV-2.1`–`2.4`, `INV-6.1`–`6.4`):** Block active `weight = 0` and blocking/capping the last unlimited sector when `is_guaranteed_prize = true`; `AUTO_HIDE` falls back to `MARK_DEPLETED` at `|E| == 1`.
5. **MSK Expiry & Frozen Snapshots (`INV-7.1`–`8.3`, `A8`):** Anchor all dates to `Europe/Moscow (UTC+3)` inclusive `23:59:59.999`; compute `EXPIRED` deterministically; `EXTEND`/`VOID` only on unredeemed `ISSUED`; `UNREDEEM` clears `redeemed_*` and logs audit.
6. **Zero Medical Data & Complete 152-FZ Erasure (`DEC-13`, `A4`, `A5`):** Never store EHR/clinical records. Erasure atomically voids open entitlements, nulls lead PII & identifying attribution, cancels/scrubs `telegram_deliveries`, scrubs notes/reasons, revokes recovery, and never treats ordinary phone hashes as anonymization.
7. **Zero PII in Logs & Default Alerts (`A6`, `DEC-08`):** Pino must redact phones, names, emails, cookies, secrets, tokens. Default Telegram alerts are PII-free and decoupled from prize issuance.
8. **Upload, Export & Test-Spin Safety (`INV-10.1`–`10.3`):** Hard-reject SVG uploads by magic bytes before `sharp`; neutralize CSV/XLSX formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`); ban `TEST-*` prefixes in production and reject `TEST-*` at `/admin/redeem`.

## Engineering & Quality Discipline

- Read [frontend rules](DESIGN.md) for frontend changes and [backend rules](docs/architecture.md#правила-для-серверного-кода) for server and database changes.
- Review substantial frontend changes in the running app with synthetic data and validate shared controls in the development-only `/design-gallery` route.

- **Reuse before building:** Use existing tokens, `shared/domain/*` helpers, and `app/components/ui/*` primitives. Extract a new shared component only when used ≥2 times; avoid pointless wrapper layers.
- **Strict typing & boundaries:** Validate all untrusted inputs at API and form boundaries with Zod v4. Return uniform `{ error: { code, message, details?, requestId } }` responses; never leak stack traces or SQL errors.
- **Continuous improvement:** Fix genuine bugs, security flaws, or visual/technical debt in files you touch — never preserve poor earlier decisions out of inertia. Avoid speculative refactoring, unrequested abstractions, or redundant tests.
- **Self-review & verification:** Before completing any task, inspect your diff against these rules, remove dead code/debug logs, and run `pnpm check` (`typecheck` + `lint` + `format:check` + `test`) and `pnpm knip`. For UI milestones, run `pnpm build` and `pnpm test:e2e` (Playwright + `@axe-core/playwright` at `360×640`, `390×844`, `1440×900`).
- **Selective subagents:** Main agent owns architecture and implementation. Use subagents only for genuinely independent reviews (security/integrity, competing visual concepts, browser visual QA) — never for routine edits.
- **Docs & Git:** Keep `docs/` synchronized when contracts or ADRs change; never duplicate product specs. Write concise Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`).
- **Language & honesty:** Write explanations and reports in Russian (keep code symbols, paths, and technical terms in English). Never omit blockers or skipped checks — explicitly list anything not verified live in a dedicated "Риски и непроверенное" section.
- **Autonomous local checks:** Running `pnpm check`, dev server, and headless Playwright/axe-core is safe locally — execute them, fix regressions from your edits, and re-verify without pausing for confirmation.
- **Cleanup:** Before finishing, stop any background dev servers/browsers you started and delete temporary screenshots or scratch files.
