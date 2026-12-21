#!/usr/bin/env bash
set -euo pipefail

# Switch a prepared release and verify its health after restart.
#
# Deploy a newly built release directory (containing .output, drizzle, scripts, server, shared, infra, package.json, node_modules):
#   sudo ./infra/scripts/deploy-release.sh /opt/reme-wheel/releases/20261202T150000Z
#
# Roll back to a previous release directory:
#   sudo ./infra/scripts/deploy-release.sh --rollback /opt/reme-wheel/releases/20261120T120000Z

APP_ROOT="${APP_ROOT:-/opt/reme-wheel}"
CURRENT_LINK="${APP_ROOT}/current"
ENV_FILE="${ENV_FILE:-/etc/reme-wheel/reme-wheel.env}"
SERVICE_NAME="${SERVICE_NAME:-reme-wheel}"
SERVICE_USER="${SERVICE_USER:-remewheel}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/healthz}"

# Read plain KEY=VALUE lines (optionally quoted) without executing the file as shell code.
load_env_file() {
  local line key value
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
    key="${BASH_REMATCH[1]}"
    value="${BASH_REMATCH[2]}"
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then
      value="${BASH_REMATCH[1]}"
    fi
    export "$key=$value"
  done <"$1"
}

if [[ -f "$ENV_FILE" ]]; then
  load_env_file "$ENV_FILE"
fi

DB_PATH="${DATABASE_PATH:-/var/lib/reme-wheel/wheel.db}"
export DATABASE_PATH="$DB_PATH"

rollback=false
if [[ "${1:-}" == "--rollback" ]]; then
  rollback=true
  shift
fi

if [[ $# -ne 1 || ! -f "$1/.output/server/index.mjs" ]]; then
  echo "Usage: $0 [--rollback] /opt/reme-wheel/releases/<timestamp>" >&2
  exit 1
fi
TARGET_RELEASE="$(realpath "$1")"
RELEASE_ROOT="$(realpath "$APP_ROOT/releases")"
if [[ "$TARGET_RELEASE" != "$RELEASE_ROOT/"* ]]; then
  echo "ERROR: Release must be inside $RELEASE_ROOT." >&2
  exit 1
fi

if [[ ! -s "$DB_PATH" ]]; then
  echo "ERROR: Existing database required. Use the provisioning procedure for first install." >&2
  exit 1
fi

PREVIOUS_RELEASE="$(readlink -f "$CURRENT_LINK" || true)"

if [[ "${NODE_ENV:-}" != production ]]; then
  echo "ERROR: Set NODE_ENV=production in $ENV_FILE before deployment." >&2
  exit 1
fi
# Leave room on the database volume for migration writes and the WAL.
if (( $(df -Pk -- "$DB_PATH" | awk 'END {print $4}') < $(du -k -- "$DB_PATH" | cut -f1) + 65536 )); then
  echo "ERROR: Insufficient space for database migration." >&2
  exit 1
fi

# No old writer may commit after the pre-deploy snapshot or during migration.
systemctl stop "$SERVICE_NAME"
if [[ "$rollback" == false ]]; then
  # Nothing has changed yet if the snapshot fails: bring the current release back up.
  if ! BACKUP_HEARTBEAT_URL="" BACKUP_DIR="${BACKUP_DIR:-/var/backups/reme-wheel}/pre-deploy" \
    runuser -u "$SERVICE_USER" -- bash "$TARGET_RELEASE/infra/scripts/backup.sh"; then
    systemctl start "$SERVICE_NAME"
    echo "ERROR: Pre-deploy backup failed; the current release was started again." >&2
    exit 1
  fi
  # A failed migration leaves the service stopped: the schema may be ahead of the old code.
  if ! (cd "$TARGET_RELEASE" && runuser -u "$SERVICE_USER" -- node scripts/db-migrate.mjs); then
    echo "ERROR: Migration failed; $SERVICE_NAME is stopped." >&2
    echo "Restore the pre-deploy backup (infra/scripts/restore.sh), then start $SERVICE_NAME." >&2
    exit 1
  fi
fi

LINK_STAGE="$(mktemp -d "$APP_ROOT/.release-link.XXXXXX")"
trap 'rm -f -- "$LINK_STAGE/current"; rmdir -- "$LINK_STAGE"' EXIT
ln -s -- "$TARGET_RELEASE" "$LINK_STAGE/current"
mv -Tf -- "$LINK_STAGE/current" "$CURRENT_LINK"
systemctl restart "$SERVICE_NAME"

for _ in {1..15}; do
  if curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; then
    echo "Release active & healthy: ${TARGET_RELEASE}"
    exit 0
  fi
  sleep 1
done

echo "ERROR: Health check failed at ${HEALTH_URL}. Check: journalctl -u ${SERVICE_NAME} -n 100" >&2
if [[ -n "$PREVIOUS_RELEASE" && "$PREVIOUS_RELEASE" != "$TARGET_RELEASE" ]]; then
  echo "To return to the previous code: $0 --rollback $PREVIOUS_RELEASE" >&2
  echo "If this release applied new migrations, restore the pre-deploy backup instead." >&2
fi
exit 1
