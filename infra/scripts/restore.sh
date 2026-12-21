#!/usr/bin/env bash
set -euo pipefail
umask 077

# Verified restoration & non-destructive integrity drill script for Re'Me Wheel archives.
#
# Non-destructive verification drill (does NOT touch live DB):
#   AGE_IDENTITY_FILE=/path/to/key.txt ./infra/scripts/restore.sh --verify-only /var/backups/reme-wheel/reme-wheel-....tar.gz.age
#
# Full restoration (service MUST be stopped first):
#   sudo systemctl stop reme-wheel
#   AGE_IDENTITY_FILE=/path/to/key.txt ./infra/scripts/restore.sh /var/backups/reme-wheel/reme-wheel-....tar.gz.age
#   sudo systemctl start reme-wheel

# Rehearse migrations and privacy reconciliation on a private copy:
#   AGE_IDENTITY_FILE=... ERASURE_SOURCE_DB=... ./infra/scripts/restore.sh --drill <archive>
MODE=install
case "${1:-}" in
  --verify-only) MODE=verify; shift ;;
  --drill) MODE=drill; shift ;;
esac

ARCHIVE_PATH="${1:-}"
if [[ "$#" -ne 1 || ! -s "$ARCHIVE_PATH" || ! -f "$ARCHIVE_PATH" ]]; then
  echo "Usage: AGE_IDENTITY_FILE=/path/to/key.txt $0 [--verify-only|--drill] <archive.tar.gz.age>" >&2
  exit 1
fi
if [[ -z "${AGE_IDENTITY_FILE:-}" || ! -f "$AGE_IDENTITY_FILE" || ! -r "$AGE_IDENTITY_FILE" ]]; then
  echo "ERROR: AGE_IDENTITY_FILE must point to a readable age private key file." >&2
  exit 1
fi

DB_PATH="${DATABASE_PATH:-/var/lib/reme-wheel/wheel.db}"
UPLOADS_DIR="${UPLOADS_DIR:-/var/lib/reme-wheel/uploads}"
SERVICE_USER="${SERVICE_USER:-remewheel}"
SERVICE_GROUP="${SERVICE_GROUP:-remewheel}"
RELEASE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
TMP_DIR="$(mktemp -d "${TMPDIR:-/var/tmp}/reme-restore.XXXXXX")"
DB_STAGE=''
UPLOAD_STAGE=''

cleanup() {
  rm -rf -- "$TMP_DIR"
  if [[ -n "$DB_STAGE" && -f "$DB_STAGE/new" ]]; then
    # The database rename is the commit point. Put sidecars and media back on failure.
    for suffix in -wal -shm -journal; do
      if [[ -e "$DB_STAGE/old$suffix" ]]; then
        mv -T -- "$DB_STAGE/old$suffix" "$DB_PATH$suffix"
      fi
    done
    if [[ -n "$UPLOAD_STAGE" && -f "$UPLOAD_STAGE/swapping" ]]; then
      if [[ ! -e "$UPLOAD_STAGE/new" ]]; then
        mv -T -- "$UPLOADS_DIR" "$UPLOAD_STAGE/new"
      fi
      if [[ -d "$UPLOAD_STAGE/old" ]]; then
        mv -T -- "$UPLOAD_STAGE/old" "$UPLOADS_DIR"
      fi
    fi
  fi
  if [[ -n "$DB_STAGE" ]]; then rm -rf -- "$DB_STAGE"; fi
  if [[ -n "$UPLOAD_STAGE" ]]; then rm -rf -- "$UPLOAD_STAGE"; fi
}
trap cleanup EXIT

age -d -i "$AGE_IDENTITY_FILE" -o "$TMP_DIR/snapshot.tar.gz" "$ARCHIVE_PATH"
# Only regular files and directories. Do not follow links from a supplied archive.
if ! tar -tvzf "$TMP_DIR/snapshot.tar.gz" | awk 'substr($0,1,1)!~/[-d]/{bad=1} END{exit bad}'; then
  echo 'ERROR: Unexpected archive entry type.' >&2
  exit 1
fi
mkdir "$TMP_DIR/archive"
tar -xzf "$TMP_DIR/snapshot.tar.gz" --no-same-owner --no-same-permissions --keep-old-files -C "$TMP_DIR/archive"
SNAPSHOT="$TMP_DIR/archive/wheel.db"
UPLOAD_SNAPSHOT="$TMP_DIR/archive/uploads"
# Legacy archives used the basename of the configured uploads directory.
if [[ ! -d "$UPLOAD_SNAPSHOT" ]]; then
  UPLOAD_SNAPSHOT="$TMP_DIR/archive/$(basename "$UPLOADS_DIR")"
fi
shopt -s dotglob
for entry in "$TMP_DIR/archive/"*; do
  if [[ -e "$entry" && "$entry" != "$SNAPSHOT" && "$entry" != "$UPLOAD_SNAPSHOT" ]]; then
    echo 'ERROR: Unexpected archive contents.' >&2
    exit 1
  fi
done
shopt -u dotglob
node "$RELEASE_ROOT/scripts/check-snapshot.mjs" "$SNAPSHOT" "$UPLOAD_SNAPSHOT"
if [[ "$MODE" == verify ]]; then
  echo "Verify-only drill succeeded; live database was not modified."
  exit 0
fi

if [[ "$MODE" == install ]] && command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet "${SERVICE_NAME:-reme-wheel}"; then
  echo "ERROR: Stop the wheel service before restoring." >&2
  exit 1
fi

ERASURE_SOURCE_DB="${ERASURE_SOURCE_DB:-$DB_PATH}"
if [[ ! -f "$ERASURE_SOURCE_DB" || ! -s "$ERASURE_SOURCE_DB" ]]; then
  echo "ERROR: Provide the latest database via ERASURE_SOURCE_DB before restoring." >&2
  exit 1
fi
node "$RELEASE_ROOT/scripts/restore-erasures.mjs" "$SNAPSHOT" "$ERASURE_SOURCE_DB"
node "$RELEASE_ROOT/scripts/check-snapshot.mjs" "$SNAPSHOT" "$UPLOAD_SNAPSHOT"
if [[ "$MODE" == drill ]]; then
  echo "Restore rehearsal succeeded; live files were not replaced."
  exit 0
fi

if [[ -L "$DB_PATH" || -L "$UPLOADS_DIR" || ( -e "$DB_PATH" && ! -f "$DB_PATH" ) ||
      ( -e "$UPLOADS_DIR" && ! -d "$UPLOADS_DIR" ) ]]; then
  echo 'ERROR: Invalid restore destinations.' >&2
  exit 1
fi
DB_PATH="$(realpath -m -- "$DB_PATH")"
UPLOADS_DIR="$(realpath -m -- "$UPLOADS_DIR")"
if [[ "$UPLOADS_DIR" == / || "$DB_PATH" == "$UPLOADS_DIR" || "$DB_PATH" == "$UPLOADS_DIR/"* ]]; then
  echo 'ERROR: Uploads must use a separate, dedicated directory.' >&2
  exit 1
fi
if [[ -d "$UPLOADS_DIR" ]]; then
  # Refuse a misconfigured destination instead of retiring unrelated files with it.
  shopt -s dotglob nullglob
  for entry in "$UPLOADS_DIR/"*; do
    if [[ ! -d "$UPLOAD_SNAPSHOT" || ! -f "$entry" || -L "$entry" ||
          ! "${entry##*/}" =~ ^[a-f0-9]{32,64}\.(webp|png|jpg)$ ]]; then
      echo 'ERROR: Check the dedicated uploads directory and archived media before replacing files.' >&2
      exit 1
    fi
  done
  shopt -u dotglob nullglob
fi

mkdir -p -- "$(dirname "$DB_PATH")" "$(dirname "$UPLOADS_DIR")"
DB_STAGE="$(mktemp -d "$(dirname "$DB_PATH")/.restore-wheel.XXXXXX")"
install -m 600 -o "$SERVICE_USER" -g "$SERVICE_GROUP" "$SNAPSHOT" "$DB_STAGE/new"
UPLOAD_STAGE="$(mktemp -d "$(dirname "$UPLOADS_DIR")/.restore-uploads.XXXXXX")"
mkdir "$UPLOAD_STAGE/new"
chown "$SERVICE_USER:$SERVICE_GROUP" "$UPLOAD_STAGE/new"
chmod 750 "$UPLOAD_STAGE/new"
if [[ -d "$UPLOAD_SNAPSHOT" ]]; then
  for image in "$UPLOAD_SNAPSHOT/"*; do
    if [[ -f "$image" ]]; then
      install -m 640 -o "$SERVICE_USER" -g "$SERVICE_GROUP" "$image" "$UPLOAD_STAGE/new/"
    fi
  done
fi
touch "$UPLOAD_STAGE/swapping"
if [[ -e "$UPLOADS_DIR" ]]; then mv -T -- "$UPLOADS_DIR" "$UPLOAD_STAGE/old"; fi
mv -T -- "$UPLOAD_STAGE/new" "$UPLOADS_DIR"
for suffix in -wal -shm -journal; do
  if [[ -e "$DB_PATH$suffix" ]]; then mv -T -- "$DB_PATH$suffix" "$DB_STAGE/old$suffix"; fi
done
mv -fT -- "$DB_STAGE/new" "$DB_PATH"
echo "Restore complete: ${DB_PATH}"
