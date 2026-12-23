#!/usr/bin/env bash
# Measures total memory (RSS / physical footprint where available) and CPU usage
# of zlocalhost on macOS, including the Tauri app, WebKit helper processes
# (WebContent / GPU / Networking), and the shared background daemon.
#
# Targets:
#   - Window open (normal use): <= 250 MB
#   - Window closed (menu bar icon only): <= 100 MB
#   - Idle CPU: <= 1%

set -euo pipefail

PIDS=$(pgrep -f 'zlocalhost-app|zlocalhost daemon|zlocalhost\.app.*WebKit' || true)
if [ -z "$PIDS" ]; then
  echo "No running zlocalhost processes found. Start zlocalhost first." >&2
  exit 1
fi

printf "%-32s %7s %10s %8s\n" "Process" "PID" "RSS MB" "CPU %"
printf "%s\n" "--------------------------------------------------------------"

TOTAL_KB=0
TOTAL_CPU=0

while read -r pid rss cpu comm; do
  [ -z "${pid:-}" ] && continue
  rss_mb=$(awk -v kb="$rss" 'BEGIN { printf "%.1f", kb / 1024 }')
  TOTAL_KB=$((TOTAL_KB + rss))
  TOTAL_CPU=$(awk -v a="$TOTAL_CPU" -v b="$cpu" 'BEGIN { printf "%.2f", a + b }')
  printf "%-32s %7s %10s %8s\n" "$(basename "$comm")" "$pid" "$rss_mb" "$cpu"
done < <(ps -o pid=,rss=,%cpu=,comm= -p "$(echo "$PIDS" | tr '\n' ',' | sed 's/,$//')")

TOTAL_MB=$(awk -v kb="$TOTAL_KB" 'BEGIN { printf "%.1f", kb / 1024 }')
printf "%s\n" "--------------------------------------------------------------"
printf "%-32s %7s %10s %8s\n" "TOTAL" "" "$TOTAL_MB" "$TOTAL_CPU"
echo ""
echo "Targets: window open <= 250 MB | tray only <= 100 MB | idle CPU <= 1%"
