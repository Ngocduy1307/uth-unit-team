#!/usr/bin/env bash
# Coordinated cold/quiesced domain backup. Existing backup_postgres.sh requires verified TLS.
set -euo pipefail
umask 077
: "${BACKUP_DIR:?Use KMS-encrypted backup volume}"
: "${STORAGE_DIR:?Absolute persistent evidence root}"
: "${BACKUP_ENCRYPTION_KEY_REFERENCE:?Use key-reference only, never key bytes}"
: "${WRITES_PAUSED_CONFIRM:?Stop API/BE/worker writes before invoking}"
[[ "$WRITES_PAUSED_CONFIRM" == "ALL_DOMAIN_WRITES_PAUSED" ]] || { echo "Refusing inconsistent backup"; exit 64; }
[[ "$STORAGE_DIR" = /* && -d "$STORAGE_DIR" ]] || { echo "STORAGE_DIR must be an absolute directory"; exit 64; }
[[ "$BACKUP_DIR" = /* ]] || { echo "BACKUP_DIR must be absolute"; exit 64; }
if [[ -n "$(find "$STORAGE_DIR" -type l -print -quit)" ]]; then echo "Refusing symlink in evidence root"; exit 64; fi
case "$(realpath "$BACKUP_DIR")/" in "$(realpath "$STORAGE_DIR")/"*) echo "Backup directory must be outside evidence tree"; exit 64;; esac
mkdir -p "$BACKUP_DIR"
bundle="$(mktemp -d "$BACKUP_DIR/week9_$(date -u +%Y%m%dT%H%M%SZ)_XXXXXX")"
trap 'echo "Incomplete backup: do not restore $bundle" >&2' ERR
export BACKUP_DIR="$bundle"
bash "$(dirname "$0")/backup_postgres.sh"
tar -C "$STORAGE_DIR" -czf "$bundle/evidence.tar.gz" .
tar -tzf "$bundle/evidence.tar.gz" >/dev/null
(cd "$bundle" && sha256sum ./*.dump ./evidence.tar.gz > BUNDLE.sha256)
printf 'COMPLETE\n' > "$bundle/STATUS"
printf 'Coordinated backup complete: %s\n' "$bundle"
