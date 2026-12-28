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

# Prints "reply" when a chat is mid-reply, "background" when a chat has answered
# but still has something running (a watcher, a background command), else nothing.
activity() {
  local cg cmd id file state=""
  cg="$(systemctl --user show "$SERVICE" -p ControlGroup --value)"
  for pid in $(cat "/sys/fs/cgroup${cg}/cgroup.procs" 2>/dev/null); do
    cmd="$(tr '\0' ' ' 2>/dev/null <"/proc/$pid/cmdline" || true)"
    case "$cmd" in
      claude\ *--output-format* | */claude\ *--output-format*) ;;
      *) continue ;;
    esac
    id="$(grep -oP -- '--(resume|session-id)[= ]\K[0-9a-f-]{36}' <<<"$cmd" | head -1 || true)"
    file="$(ls "$HOME"/.claude/projects/*/"${id:-none}.jsonl" 2>/dev/null | head -1 || true)"
    if [ -n "$file" ] && turn_finished "$file"; then state=background; else echo reply; return; fi
  done
  echo "$state"
}

# The last message in the transcript is Claude's final answer.
turn_finished() {
  tail -c 2000000 "$1" | python3 -I -c '
import json, sys
last = None
for line in sys.stdin:
    try: event = json.loads(line)
    except ValueError: continue
    if event.get("type") in ("user", "assistant") and not event.get("isSidechain"): last = event
sys.exit(0 if last and last["type"] == "assistant" and last["message"].get("stop_reason") == "end_turn" else 1)'
}

# Never cuts off a reply. Background work only holds the deploy for a while:
# a watcher that runs for hours would otherwise block it for hours.
BACKGROUND_WAIT_SECONDS="${BACKGROUND_WAIT_SECONDS:-1800}"
started=$SECONDS
wait_idle() {
  local quiet=0 now
  while [ "$quiet" -lt "$IDLE_SECONDS" ]; do
    now="$(activity)"
    if [ "$now" = reply ] || { [ "$now" = background ] && [ $((SECONDS - started)) -lt "$BACKGROUND_WAIT_SECONDS" ]; }; then
      quiet=0
    else
      quiet=$((quiet + 5))
    fi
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
if ! git -C "$LIVE" diff --quiet "$old" "$commit" -- package-lock.json; then
  (cd "$LIVE" && npm install --no-audit --no-fund)
fi

# Something may have started during the install; never restart under it.
wait_idle
# Only now: a new page on the old server shows settings the server then drops.
rsync -a --delete "$SRC/dist/" "$LIVE/dist/"
rsync -a --delete "$SRC/dist-server/" "$LIVE/dist-server/"
log "restarting $SERVICE"
systemctl --user restart "$SERVICE"
git -C "$LIVE" push origin HEAD || log "warning: push failed"
log "deployed $(git -C "$LIVE" log --oneline -1)"
