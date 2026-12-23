#!/usr/bin/env bash
#
# REPORT-LINK-INSTANT-001 — switch the live-link answer store on or off (PERF-RECOVERY-001, built ahead by `reports:warm-live-links`).
#
# Sets exactly one line of the live env file: REPORTS_LIVE_CACHE_ENABLED=true (enable) or =false (rollback). No other input: the key
# and the two values are fixed here, so this can be pointed at nothing else. Everything else in the file is asserted byte-for-byte
# unchanged; a backup is taken first and restored on any failed proof; no value out of the live file is printed.
set -Eeuo pipefail

ENV_FILE="${1:-deploy/backend.production.env}"
MODE="${2:-enable}"
KEY="REPORTS_LIVE_CACHE_ENABLED"
case "$MODE" in
  enable) VALUE="true" ;;
  rollback) VALUE="false" ;;
  *) echo "set-live-cache: unknown mode" >&2; exit 3 ;;
esac

[ -f "$ENV_FILE" ] || { echo "set-live-cache: $ENV_FILE missing" >&2; exit 2; }

BACKUP="${ENV_FILE}.bak.$(date -u +%Y%m%d%H%M%S)"
cp -p "$ENV_FILE" "$BACKUP"; chmod 600 "$BACKUP"
trap 'cp -p "$BACKUP" "$ENV_FILE"; echo "set-live-cache: restored from backup" >&2; exit 1' ERR

if [ -s "$ENV_FILE" ] && [ "$(tail -c1 "$ENV_FILE" | wc -l)" -eq 0 ]; then printf '\n' >> "$ENV_FILE"; fi
if grep -qE "^[[:space:]]*${KEY}[[:space:]]*=" "$ENV_FILE"; then
  TMP="$(mktemp)"
  awk -v k="$KEY" -v v="$VALUE" '$0 ~ "^[[:space:]]*" k "[[:space:]]*=" { print k "=" v; next } { print }' "$ENV_FILE" > "$TMP"
  cat "$TMP" > "$ENV_FILE"; rm -f "$TMP"
else
  printf '%s=%s\n' "$KEY" "$VALUE" >> "$ENV_FILE"
fi

# Proof: the key reads the fixed value once, and every other line is exactly as it was.
[ "$(grep -cE "^[[:space:]]*${KEY}[[:space:]]*=" "$ENV_FILE")" -eq 1 ]
[ "$(grep -E "^[[:space:]]*${KEY}[[:space:]]*=" "$ENV_FILE")" = "${KEY}=${VALUE}" ]
diff <(grep -vE "^[[:space:]]*${KEY}[[:space:]]*=" "$BACKUP") <(grep -vE "^[[:space:]]*${KEY}[[:space:]]*=" "$ENV_FILE") >/dev/null
trap - ERR
echo "set-live-cache: ${KEY}=${VALUE} (backup $BACKUP)"
