#!/usr/bin/env bash
set -euo pipefail
umask 077

# Zero-cost atomic SQLite WAL backup + asymmetric age encryption.
# Usage: AGE_PUBLIC_KEY="age1..." ./infra/scripts/backup.sh
# Requires: the release's Node runtime and dependencies, tar, age (private key stays offline).

DB_PATH="${DATABASE_PATH:-/var/lib/reme-wheel/wheel.db}"
UPLOADS_DIR="${UPLOADS_DIR:-/var/lib/reme-wheel/uploads}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/reme-wheel}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

if [[ -z "${AGE_PUBLIC_KEY:-}" ]]; then
  echo "ERROR: AGE_PUBLIC_KEY must be set" >&2
  exit 1
fi
if [[ ! "$RETENTION_DAYS" =~ ^[1-9][0-9]*$ || ! -f "$DB_PATH" || ! -s "$DB_PATH" ]]; then
  echo "ERROR: A nonempty database and a positive backup retention period are required." >&2
  exit 1
fi
RELEASE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"

mkdir -p "$BACKUP_DIR"
# Snapshot and encrypted archive coexist until the atomic link succeeds.
sources=("$DB_PATH")
if [[ -d "$UPLOADS_DIR" ]]; then sources+=("$UPLOADS_DIR"); fi
size_kb="$(du -sk -- "${sources[@]}" | awk '{sum += $1} END {printf "%.0f", sum}')"
free_kb="$(df -Pk -- "$BACKUP_DIR" | awk 'END {print $4}')"
if (( free_kb < 2 * size_kb + 65536 )); then
  echo "ERROR: Insufficient space for snapshot and encrypted archive." >&2
  exit 1
fi
TMP_DIR="$(mktemp -d "$BACKUP_DIR/.backup.XXXXXX")"
trap 'rm -rf "$TMP_DIR"' EXIT

# VACUUM INTO from a read-only connection, followed by database and media checks.
node "$RELEASE_ROOT/scripts/check-snapshot.mjs" "$TMP_DIR/wheel.db" "$TMP_DIR/uploads" "$DB_PATH" "$UPLOADS_DIR"

ARCHIVE_PATH="${BACKUP_DIR}/reme-wheel-${STAMP}.tar.gz.age"
PENDING_ARCHIVE="$TMP_DIR/backup.age"
tar -czf - -C "$TMP_DIR" wheel.db uploads | age -r "$AGE_PUBLIC_KEY" -o "$PENDING_ARCHIVE"
[[ -s "$PENDING_ARCHIVE" ]]
# Same filesystem. A racing backup must not overwrite an existing recovery point.
ln -- "$PENDING_ARCHIVE" "$ARCHIVE_PATH"
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'reme-wheel-*.tar.gz.age' -mtime "+${RETENTION_DAYS}" -delete
if [[ -d "$BACKUP_DIR/pre-deploy" ]]; then
  find "$BACKUP_DIR/pre-deploy" -maxdepth 1 -type f -name 'reme-wheel-*.tar.gz.age' -mtime "+${RETENTION_DAYS}" -delete
fi

if [[ -n "${BACKUP_HEARTBEAT_URL:-}" ]]; then
  curl -fsS -m 10 "$BACKUP_HEARTBEAT_URL" >/dev/null || true
fi

echo "Encrypted backup created: ${ARCHIVE_PATH}"
