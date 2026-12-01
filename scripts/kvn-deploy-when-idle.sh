#!/usr/bin/env bash
# Deploys a prebuilt checkout of this fork without cutting off a chat that is
# mid-reply. A restart kills the `claude` processes of running sessions, so
# this waits until none has run for IDLE_SECONDS, then fast-forwards the live
# checkout to the prebuilt commit, copies its dist/ and dist-server/ over, and
# restarts the service. Run it detached (systemd-run), never from inside the
# service, or the restart kills it too:
#
#   systemd-run --user --unit=ccui-deploy -p RuntimeMaxSec=1d \
#     bash ~/server/claudecodeui/scripts/kvn-deploy-when-idle.sh ~/server/ccui-merge
set -euo pipefail

SRC="$(realpath "${1:?usage: kvn-deploy-when-idle.sh <prebuilt worktree>}")"
LIVE="${LIVE:-$HOME/server/claudecodeui}"
IDLE_SECONDS="${IDLE_SECONDS:-60}"
SERVICE=claudecodeui.service
log() { echo "[$(date -u +%H:%M:%S)] $*"; }

busy() {
  local cg
  cg="$(systemctl --user show "$SERVICE" -p ControlGroup --value)"
  for pid in $(cat "/sys/fs/cgroup${cg}/cgroup.procs" 2>/dev/null); do
    case "$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null)" in
      claude\ *--output-format* | */claude\ *--output-format*) return 0 ;;
    esac
  done
  return 1
}

wait_idle() {
  local quiet=0
  while [ "$quiet" -lt "$IDLE_SECONDS" ]; do
    if busy; then quiet=0; else quiet=$((quiet + 5)); fi
    sleep 5
  done
}

commit="$(git -C "$SRC" rev-parse HEAD)"
[ -d "$SRC/dist" ] && [ -d "$SRC/dist-server" ] || { log "no build in $SRC"; exit 1; }
log "waiting for no session to be mid-reply for ${IDLE_SECONDS}s (deploying ${commit:0:8})"
wait_idle

cp "$HOME/.cloudcli/auth.db" "$HOME/.cloudcli/auth.db.bak-$(date -u +%Y%m%d-%H%M%S)"
old="$(git -C "$LIVE" rev-parse HEAD)"
git -C "$LIVE" merge --ff-only "$commit"
rsync -a --delete "$SRC/dist/" "$LIVE/dist/"
rsync -a --delete "$SRC/dist-server/" "$LIVE/dist-server/"
if ! git -C "$LIVE" diff --quiet "$old" "$commit" -- package-lock.json; then
  (cd "$LIVE" && npm install --no-audit --no-fund)
fi

# Something may have started while files were copied; never restart under it.
wait_idle
log "restarting $SERVICE"
systemctl --user restart "$SERVICE"
git -C "$LIVE" push origin HEAD || log "warning: push failed"
log "deployed $(git -C "$LIVE" log --oneline -1)"
