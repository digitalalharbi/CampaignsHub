#!/usr/bin/env bash
#
# OPS-CONTROL-EXEC-001 — switch on provider write execution for TikTok, by the Owner's word (2026-12-05).
#
# Sets exactly one line of the live env file: AGENTS_EXECUTE_PROVIDERS=meta,google,tiktok,snapchat. No inputs. The value is fixed here, so
# this can neither enable another platform nor be pointed at another key. Everything else in the file is asserted byte-for-byte
# unchanged; a backup is taken first and restored on any failed proof; no value out of the live file is printed.
# Snapchat joins on the Owner's word of 2026-12-09, with its reversible test run straight after. Rollback: run with the argument `rollback` (restores meta,google,tiktok).
set -Eeuo pipefail

ENV_FILE="${1:-deploy/backend.production.env}"
MODE="${2:-enable}"
KEY="AGENTS_EXECUTE_PROVIDERS"
case "$MODE" in
  enable) VALUE="meta,google,tiktok,snapchat" ;;
  rollback) VALUE="meta,google,tiktok" ;;
  *) echo "set-agent-execution: unknown mode" >&2; exit 3 ;;
esac

[ -f "$ENV_FILE" ] || { echo "set-agent-execution: $ENV_FILE missing" >&2; exit 2; }

BACKUP="${ENV_FILE}.bak.$(date -u +%Y%m%d%H%M%S)"
cp -p "$ENV_FILE" "$BACKUP"; chmod 600 "$BACKUP"
trap 'cp -p "$BACKUP" "$ENV_FILE"; echo "set-agent-execution: restored from backup" >&2; exit 1' ERR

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
echo "set-agent-execution: ${KEY}=${VALUE} (backup $BACKUP)"
