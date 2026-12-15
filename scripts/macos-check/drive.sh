#!/usr/bin/env bash
# Drives the RIM desktop app on a macOS runner: signs up a new account through the app's own
# screens, then checks on screen and in the server's database whether the app's requests carry
# the session.
#
#   drive.sh <signed-in|cookie-bug> <path to RIM.app> <artifacts dir>
#
# signed-in: the app reaches a workspace screen, never shows "Failed to load workspaces", the
# newest session's last_seen_at is set, and after a restart the app opens signed in with
# last_seen_at advancing.
# cookie-bug: the account is created, then the app shows "Failed to load workspaces" or the newest
# session's last_seen_at stays NULL; the run passes when that happens.
#
# Needs DATABASE_URL and PG_BIN, which setup-server.sh exports. Every wait is bounded; a failure
# names its step. Screenshots go to <artifacts>/screens, accessibility text to <artifacts>/ax.
set -euo pipefail

expect=$1
app=$(cd "$2" && pwd)
out=$3
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

case $expect in
  signed-in | cookie-bug) ;;
  *)
    echo "::error::expect is $expect, not signed-in or cookie-bug"
    exit 2
    ;;
esac

mkdir -p "$out/screens" "$out/ax"
bundle_id=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Contents/Info.plist")

# Text on the screens that follow a sign-in: the workspace shell, the workspace chooser and the
# screen of an account without a workspace.
ready_markers=(
  "Add workspace"
  "Open navigation"
  "Top bar"
  "Choose a workspace"
  "You don't belong to any workspaces yet"
)
# Text of the sign-in page, which a signed-out app opens on.
signed_out_markers=("Sign in to your workspace" "Choose how to start" "Sign in with this device")
failed_text="Failed to load workspaces"

step="start"
pid=""
shot_count=0
dump_count=0
dump_file=""
found=""
# Set once a sign-in completed in the signed-in leg: from then on the failure text fails the run.
forbid_failure=0
username="ci$(date +%s)"
passphrase="correct horse battery staple"

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }

# Runs a command, killed after the given number of seconds.
bounded() {
  local seconds=$1
  shift
  perl -e 'alarm shift; exec @ARGV' "$seconds" "$@"
}

# A screenshot of the whole screen, numbered in the order taken.
shot() {
  shot_count=$((shot_count + 1))
  local file
  file=$(printf '%s/screens/%02d-%s.png' "$out" "$shot_count" "$1")
  bounded 30 screencapture -x "$file" || log "screencapture failed for $file"
}

ax() {
  local command=$1
  shift
  bounded 90 osascript -l JavaScript "$here/ax.js" "$command" "$pid" "$@"
}

# The app window's accessibility text, written to a numbered file that dump_file then names.
dump() {
  dump_count=$((dump_count + 1))
  dump_file=$(printf '%s/ax/%03d-%s.txt' "$out" "$dump_count" "$1")
  if ! ax dump >"$dump_file" 2>"$dump_file.err"; then
    log "dump $1 failed: $(tr '\n' ' ' <"$dump_file.err")"
    return 1
  fi
  rm -f "$dump_file.err"
}

has() { [[ -n $dump_file && -f $dump_file ]] && grep -qF -- "$1" "$dump_file"; }

fail() {
  echo "::error title=macOS check ($expect), step: $step::$*"
  log "FAILED in step '$step': $*"
  shot "failed"
  dump "failed" || true
  exit 1
}

# Waits up to the given number of seconds for any of the texts; found names the one seen.
wait_for() {
  local limit=$1
  shift
  local deadline=$((SECONDS + limit)) text
  found=""
  while ((SECONDS < deadline)); do
    if dump "${step// /-}"; then
      if ((forbid_failure)) && has "$failed_text"; then
        fail "the app shows \"$failed_text\""
      fi
      for text in "$@"; do
        if has "$text"; then
          found=$text
          log "step '$step': sees \"$text\""
          return 0
        fi
      done
    fi
    sleep 2
  done
  return 1
}

press() {
  log "press $1 $2"
  ax press "$1" "$2" >/dev/null || fail "could not press $1 $2"
}

# Focuses a text field and types into it.
type_into() {
  log "type into $1 $2"
  ax focus "$1" "$2" >/dev/null || fail "could not focus $1 $2"
  sleep 0.5
  ax type "$3" >/dev/null || fail "could not type into $1 $2"
  sleep 0.5
}

sql() { "$PG_BIN/psql" "$DATABASE_URL" -AtX -v ON_ERROR_STOP=1 -c "$1"; }

# The newest session's last_seen_at as epoch seconds; empty while it is NULL.
last_seen() {
  sql "SELECT coalesce(extract(epoch FROM last_seen_at)::text, '') FROM session
       ORDER BY created_at DESC LIMIT 1"
}

newest_session() {
  sql "SELECT 'id=' || id || ' kept=' || kept || ' created_at=' || created_at
         || ' last_seen_at=' || coalesce(last_seen_at::text, 'NULL')
       FROM session ORDER BY created_at DESC LIMIT 1"
}

record_sessions() {
  sql "SELECT id, user_id, kept, created_at, last_seen_at, revoked_at, user_agent
       FROM session ORDER BY created_at" >"$out/sessions.txt" 2>&1 || true
}
trap record_sessions EXIT

# Waits up to the given number of seconds for the newest session's last_seen_at to be set and
# later than the second argument (epoch seconds, or 0).
wait_last_seen_after() {
  local limit=$1 after=$2 deadline=$((SECONDS + $1)) seen
  while ((SECONDS < deadline)); do
    seen=$(last_seen)
    if [[ -n $seen ]] && perl -e 'exit !($ARGV[0] > $ARGV[1])' "$seen" "$after"; then
      return 0
    fi
    sleep 2
  done
  return 1
}

launch() {
  local tag=$1 window=0
  log "launch $app ($tag)"
  open -n -F --env RIM_LOG=debug \
    --stdout "$out/app-$tag.stdout.log" --stderr "$out/app-$tag.stderr.log" "$app"
  pid=""
  for _ in $(seq 1 60); do
    pid=$(pgrep -n -f "$app/Contents/MacOS/" || true)
    [[ -n $pid ]] && break
    sleep 1
  done
  [[ -n $pid ]] || fail "the app's process did not start within 60 s"
  log "app pid $pid"
  for _ in $(seq 1 60); do
    if ax front >/dev/null 2>&1 && dump "launch-$tag"; then
      window=1
      break
    fi
    sleep 1
  done
  ((window)) || fail "the app opened no window within 60 s"
  shot "launched-$tag"
}

gone() { ! kill -0 "$pid" 2>/dev/null; }

# Waits up to the given number of seconds for the app's process to exit.
wait_gone() {
  for _ in $(seq 1 "$1"); do
    gone && return 0
    sleep 1
  done
  gone
}

# Quits the app as a person would, from its menu, then with Command-Q; the quit Apple event and
# SIGTERM follow with a warning when neither worked.
quit_app() {
  local how="nothing" item
  if item=$(ax menu-quit 2>&1); then
    how="the menu item \"$item\""
    log "chose $how"
  else
    log "the menu's Quit item could not be chosen: $item"
  fi
  if ! wait_gone 20; then
    shot "still-running-after-menu-quit"
    how="Command-Q"
    ax key-quit >/dev/null 2>&1 || log "Command-Q could not be sent"
  fi
  if ! wait_gone 20; then
    shot "still-running-after-command-q"
    echo "::warning title=macOS check ($expect)::neither the Quit menu item nor Command-Q quit the app within 20 s each"
    how="the quit Apple event"
    bounded 20 osascript -e "tell application id \"$bundle_id\" to quit" || true
    wait_gone 20 || true
  fi
  if ! gone; then
    how="SIGTERM"
    kill -TERM "$pid" 2>/dev/null || true
    wait_gone 10 || true
  fi
  gone || fail "the app did not exit"
  log "the app exited after $how"
}

sign_up() {
  step="open the sign-in page"
  wait_for 180 "Create account" || fail "the sign-in page did not offer Create account in 180 s"
  shot "sign-in-page"

  step="open the sign-up form"
  ax press AXLink "Create account" >/dev/null 2>&1 || press "*" "Create account"
  # The sign-up form of this release shows More options; the older app the cookie-bug leg builds
  # shows the device name instead.
  wait_for 60 "More options" "Name of this device" || fail "the sign-up form did not open in 60 s"
  shot "sign-up-form"

  step="fill in the sign-up form"
  type_into AXTextField "yourname" "$username"
  type_into AXTextField "Passphrase" "$passphrase"
  type_into AXTextField "Passphrase again" "$passphrase"
  dump "form-filled" || true
  local keep
  keep=$(ax value AXCheckBox "^Keep me signed in") || fail "no Keep me signed in checkbox"
  if [[ $keep != 1 ]]; then
    press AXCheckBox "^Keep me signed in"
    keep=$(ax value AXCheckBox "^Keep me signed in") || fail "no Keep me signed in checkbox"
  fi
  [[ $keep == 1 ]] || fail "Keep me signed in is not ticked (value $keep)"
  shot "sign-up-filled"

  step="create the account"
  press AXButton "Create account"
  wait_for 300 "Save your recovery kit" "${ready_markers[@]}" "$failed_text" ||
    fail "no recovery kit and no workspace screen within 300 s of Create account"
  shot "account-created"

  if [[ $found == "Save your recovery kit" ]]; then
    step="confirm the recovery kit"
    press AXButton "I saved it"
    if wait_for 30 "Recovery kit saved"; then
      shot "recovery-kit-saved"
      press AXButton "Done"
    else
      press AXButton "Later"
    fi
  fi
  log "signed up as $username"
}

check_signed_in() {
  forbid_failure=1
  step="reach a workspace screen"
  wait_for 120 "${ready_markers[@]}" "${signed_out_markers[@]}" ||
    fail "no workspace screen within 120 s of signing up"
  for text in "${signed_out_markers[@]}"; do
    [[ $found == "$text" ]] && fail "the app is back on the sign-in page (\"$found\")"
  done
  shot "signed-in"

  step="session seen by the server"
  wait_last_seen_after 60 0 ||
    fail "the newest session's last_seen_at is still NULL 60 s after sign-up: $(newest_session)"
  log "newest session: $(newest_session)"

  # The workspace list retries a failed request before it shows the failure.
  step="stay signed in"
  sleep 15
  wait_for 30 "${ready_markers[@]}" || fail "the workspace screen went away"
  shot "still-signed-in"

  step="quit the app"
  local before
  before=$(last_seen)
  quit_app
  sleep 3

  step="restart signed in"
  launch second
  wait_for 180 "${ready_markers[@]}" "${signed_out_markers[@]}" ||
    fail "no workspace screen within 180 s of the restart"
  for text in "${signed_out_markers[@]}"; do
    [[ $found == "$text" ]] && fail "the app opened signed out (\"$found\")"
  done
  shot "restarted-signed-in"

  step="session seen after the restart"
  wait_last_seen_after 60 "$before" ||
    fail "last_seen_at did not advance past $before within 60 s of the restart: $(newest_session)"
  log "newest session after the restart: $(newest_session)"
  sleep 10
  wait_for 30 "${ready_markers[@]}" || fail "the workspace screen went away after the restart"
  shot "restarted-still-signed-in"
  echo "::notice title=macOS check (signed-in)::signed in, last_seen_at set and advancing across a restart: $(newest_session)"
}

check_cookie_bug() {
  step="reproduce the dropped cookie"
  local signed_up_at=$SECONDS
  if wait_for 120 "$failed_text" "${ready_markers[@]}" "${signed_out_markers[@]}" &&
    [[ $found == "$failed_text" ]]; then
    shot "cookie-bug"
    echo "::notice title=macOS check (cookie-bug)::reproduced: the app shows \"$failed_text\"; $(newest_session)"
    return 0
  fi
  shot "after-sign-up"
  while ((SECONDS - signed_up_at < 60)); do sleep 2; done
  if [[ -z $(last_seen) ]]; then
    echo "::notice title=macOS check (cookie-bug)::reproduced: the newest session's last_seen_at is NULL 60 s after sign-up (screen: \"$found\"); $(newest_session)"
    return 0
  fi
  fail "not reproduced: the app shows \"${found:-nothing known}\" and $(newest_session)"
}

step="launch"
launch first
sign_up
if [[ $expect == signed-in ]]; then
  check_signed_in
else
  check_cookie_bug
fi
shot "done"
log "passed: $expect"
