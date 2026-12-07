#!/bin/sh
# Local tududi for busyboy. Does not modify the tududi checkout's source.
# See busyboy/README.md for the full Mac setup.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
TUDUDI_DIR=${BUSYBOY_TUDUDI_DIR:-"$HOME/code/tududi"}
PROJECT=${BUSYBOY_PROJECT:-"$ROOT"}
HOST=${BUSYBOY_TUDUDI_HOST:-127.0.0.1}
PORT=${BUSYBOY_TUDUDI_PORT:-3002}
ORIGIN="http://${HOST}:${PORT}"

# The dev runner's home for a linked worktree is <worktree>/.t3, not ~/.t3.
resolve_t3_home() {
  if [ -n "${T3CODE_HOME:-}" ]; then
    printf '%s\n' "$T3CODE_HOME"
    return
  fi
  dir=$ROOT
  while [ "$dir" != "/" ]; do
    if [ -f "$dir/.git" ] && grep -q 'gitdir:.*[/\\]worktrees[/\\]' "$dir/.git"; then
      printf '%s\n' "$dir/.t3"
      return
    fi
    if [ -e "$dir/.git" ]; then
      break
    fi
    next=$(dirname "$dir")
    if [ "$next" = "$dir" ]; then
      break
    fi
    dir=$next
  done
  printf '%s\n' "$HOME/.t3"
}

T3_HOME=$(resolve_t3_home)
DATABASE_URL=${BUSYBOY_TUDUDI_DATABASE_URL:-"postgres://localhost:5432/tududi_dev"}
CONFIG="$T3_HOME/busyboy/tududi.json"
WORKFLOW_SRC="$ROOT/busyboy/workflows/develop-todo.ts"
WORKFLOW_DEST="$T3_HOME/workflows/develop-todo.ts"

usage() {
  cat <<EOF
Usage: busyboy/scripts/tududi.sh <command>

  setup             build the frontend, write env and <t3-home>/busyboy/tududi.json, link the workflow
  build             npm ci && frontend:build, copy dist/ to backend/dist
  env               ensure backend/.env has the local production settings
  config            write $CONFIG
  install-workflow  symlink the develop-todo workflow into \$T3CODE_HOME/workflows
  start             run tududi on $ORIGIN (foreground, production, no webpack)
  launchd           install a Mac login agent that runs start (macOS only)
  status            curl $ORIGIN/api/health

Environment:
  BUSYBOY_TUDUDI_DIR            tududi checkout (default: \$HOME/code/tududi)
  BUSYBOY_PROJECT               T3 project folder (default: this busyboy checkout)
  BUSYBOY_TUDUDI_DATABASE_URL   Postgres URL (default: postgres://localhost:5432/tududi_dev)
  BUSYBOY_TUDUDI_HOST           bind address (default: 127.0.0.1)
  BUSYBOY_TUDUDI_PORT           port (default: 3002)
  T3CODE_HOME                   T3 home (default: this checkout's .t3 when it is a linked worktree, otherwise \$HOME/.t3)
EOF
}

ensure_dir() {
  if [ ! -f "$TUDUDI_DIR/package.json" ] || [ ! -f "$TUDUDI_DIR/backend/cmd/start.sh" ]; then
    echo "tududi checkout not found at $TUDUDI_DIR" >&2
    echo "Clone it with: git clone https://github.com/chrisvel/tududi.git \"$TUDUDI_DIR\"" >&2
    exit 1
  fi
}

cmd_build() {
  ensure_dir
  cd "$TUDUDI_DIR"
  if [ -f package-lock.json ]; then
    npm ci
  else
    npm install
  fi
  npm run frontend:build
  rm -rf backend/dist
  mkdir -p backend/dist
  cp -R dist/. backend/dist/
  test -f backend/dist/index.html
  echo "Built frontend is in $TUDUDI_DIR/backend/dist"
}

ensure_line() {
  key=$1
  value=$2
  file=$3
  if grep -q "^${key}=" "$file" 2>/dev/null; then
    return 0
  fi
  printf '%s=%s\n' "$key" "$value" >>"$file"
}

cmd_env() {
  ensure_dir
  file="$TUDUDI_DIR/backend/.env"
  if [ ! -f "$file" ]; then
    secret=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
    touch "$file"
    ensure_line TUDUDI_SESSION_SECRET "$secret" "$file"
  fi
  ensure_line DATABASE_URL "$DATABASE_URL" "$file"
  ensure_line HOST "$HOST" "$file"
  ensure_line PORT "$PORT" "$file"
  ensure_line NODE_ENV production "$file"
  ensure_line BASE_URL "$ORIGIN" "$file"
  ensure_line FRONTEND_URL "$ORIGIN" "$file"
  ensure_line BACKEND_URL "$ORIGIN" "$file"
  ensure_line TUDUDI_ALLOWED_ORIGINS "$ORIGIN" "$file"
  ensure_line COOKIE_SECURE false "$file"
  ensure_line CALDAV_ALLOW_PRIVATE_HOSTS true "$file"
  chmod 600 "$file"
  echo "Updated $file (existing keys were left as they are)"
}

cmd_config() {
  mkdir -p "$T3_HOME/busyboy"
  BUSYBOY_CONFIG_PATH="$CONFIG" \
    BUSYBOY_CONFIG_DIR="$TUDUDI_DIR" \
    BUSYBOY_CONFIG_PROJECT="$PROJECT" \
    BUSYBOY_CONFIG_HOST="$HOST" \
    BUSYBOY_CONFIG_PORT="$PORT" \
    BUSYBOY_CONFIG_DATABASE_URL="$DATABASE_URL" \
    node --input-type=module <<'EOF'
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const path = process.env.BUSYBOY_CONFIG_PATH;
let current = {};
try {
  current = JSON.parse(readFileSync(path, "utf8"));
} catch {
  current = {};
}
const next = {
  ...current,
  enabled: true,
  dir: process.env.BUSYBOY_CONFIG_DIR,
  host: process.env.BUSYBOY_CONFIG_HOST,
  port: Number(process.env.BUSYBOY_CONFIG_PORT),
  databaseUrl: process.env.BUSYBOY_CONFIG_DATABASE_URL,
  project: process.env.BUSYBOY_CONFIG_PROJECT,
  allowedProjects: [process.env.BUSYBOY_CONFIG_PROJECT],
  url: `http://${process.env.BUSYBOY_CONFIG_HOST}:${process.env.BUSYBOY_CONFIG_PORT}`,
  webhookSecret: current.webhookSecret || randomBytes(32).toString("hex"),
};
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`);
chmodSync(path, 0o600);
console.log(path);
console.log(`webhookSecret=${next.webhookSecret}`);
EOF
}

cmd_install_workflow() {
  mkdir -p "$T3_HOME/workflows"
  ln -sfn "$WORKFLOW_SRC" "$WORKFLOW_DEST"
  echo "Linked $WORKFLOW_DEST -> $WORKFLOW_SRC"
}

cmd_start() {
  ensure_dir
  cd "$TUDUDI_DIR/backend"
  if [ -f .env ]; then
    set -a
    # shellcheck disable=SC1091
    . ./.env
    set +a
  fi
  export NODE_ENV=production
  export HOST PORT
  export BASE_URL="$ORIGIN"
  export FRONTEND_URL="$ORIGIN"
  export BACKEND_URL="$ORIGIN"
  export TUDUDI_ALLOWED_ORIGINS="$ORIGIN"
  export COOKIE_SECURE=false
  export CALDAV_ALLOW_PRIVATE_HOSTS="${CALDAV_ALLOW_PRIVATE_HOSTS:-true}"
  if [ -n "${BUSYBOY_TUDUDI_DATABASE_URL:-}" ]; then
    export DATABASE_URL="$BUSYBOY_TUDUDI_DATABASE_URL"
  fi
  echo "Starting tududi at $ORIGIN"
  exec sh cmd/start.sh
}

cmd_launchd() {
  if [ "$(uname -s)" != "Darwin" ]; then
    echo "launchd is only for macOS. On this machine run: busyboy/scripts/tududi.sh start" >&2
    exit 1
  fi
  plist="$HOME/Library/LaunchAgents/com.devjiwonchoi.busyboy.tududi.plist"
  log_dir="$HOME/Library/Logs/busyboy"
  mkdir -p "$log_dir" "$(dirname "$plist")"
  cat >"$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.devjiwonchoi.busyboy.tududi</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>$ROOT/busyboy/scripts/tududi.sh</string>
    <string>start</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>BUSYBOY_TUDUDI_DIR</key>
    <string>$TUDUDI_DIR</string>
    <key>BUSYBOY_TUDUDI_DATABASE_URL</key>
    <string>$DATABASE_URL</string>
    <key>BUSYBOY_TUDUDI_HOST</key>
    <string>$HOST</string>
    <key>BUSYBOY_TUDUDI_PORT</key>
    <string>$PORT</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$log_dir/tududi.log</string>
  <key>StandardErrorPath</key>
  <string>$log_dir/tududi.log</string>
</dict>
</plist>
EOF
  launchctl bootout "gui/$(id -u)/com.devjiwonchoi.busyboy.tududi" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$plist"
  echo "Installed $plist"
}

cmd_status() {
  curl -fsS "$ORIGIN/api/health"
  echo
}

command=${1:-}
case "$command" in
  setup)
    cmd_build
    cmd_env
    cmd_config
    cmd_install_workflow
    ;;
  build) cmd_build ;;
  env) cmd_env ;;
  config) cmd_config ;;
  install-workflow) cmd_install_workflow ;;
  start) cmd_start ;;
  launchd) cmd_launchd ;;
  status) cmd_status ;;
  *)
    usage
    exit 1
    ;;
esac
