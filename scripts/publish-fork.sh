#!/usr/bin/env bash
# Publish this fork's CLI to npm under a scoped name (default @kaseru/9router).
# The bin stays `9router`; the in-app update check follows the scoped package,
# so "Update" in the menu installs the next fork release, not upstream.
#
#   npm run cli:publish-fork                      # publish cli/package.json version
#   VERSION=0.5.124 npm run cli:publish-fork      # publish an explicit version
#   DRY_RUN=1 npm run cli:publish-fork            # build + pack check, no upload
#   NPM_NAME=@other/9router npm run cli:publish-fork
#   OTP=123456 SKIP_BUILD=1 npm run cli:publish-fork   # retry with 2FA code, no rebuild
#
# Install on any machine (remove the unscoped one first: same `9router` bin):
#   npm rm -g 9router; npm i -g @kaseru/9router
#
# Versions must be plain x.y.z: cli.js compareVersions() can't read prereleases.
set -euo pipefail

cd "$(dirname "$0")/.."
NPM_NAME="${NPM_NAME:-@kaseru/9router}"
VERSION="${VERSION:-$(node -p "require('./cli/package.json').version")}"

if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "VERSION must be x.y.z (got: $VERSION)" >&2; exit 1
fi

if [[ -z "${DRY_RUN:-}" ]]; then
  npm whoami >/dev/null 2>&1 || { echo "Not logged in to npm — run: npm login" >&2; exit 1; }
  if npm view "$NPM_NAME@$VERSION" version >/dev/null 2>&1; then
    echo "$NPM_NAME@$VERSION is already published — set VERSION=x.y.z to a new one" >&2; exit 1
  fi
fi

echo "==> Installing build deps (root + cli/)"
npm install --no-audit --no-fund
npm install --prefix cli --no-audit --no-fund --ignore-scripts

# Rename/version only for the publish; both package.json files are restored
# afterwards (build-cli.js syncs the cli version into the root one) so the repo
# keeps upstream's name/version and merges stay clean.
cp cli/package.json cli/package.json.bak
cp package.json package.json.bak
trap 'mv -f cli/package.json.bak cli/package.json; mv -f package.json.bak package.json' EXIT
(cd cli && npm pkg set name="$NPM_NAME" version="$VERSION")

# Never ship build-time state (jwt-secret, sqlite db) or a .env file.
check_no_secrets() {
  local tgz leaked
  tgz="$(cd cli && npm pack --pack-destination "$TMPDIR" --ignore-scripts --silent | tail -1)"
  leaked="$(tar tzf "$TMPDIR/$tgz" | grep -iE '(^|/)\.env($|\.)|jwt-secret|\.sqlite|\.build-home/' || true)"
  rm -f "$TMPDIR/$tgz"
  if [[ -n "$leaked" ]]; then echo "Refusing to publish, package contains:" >&2; echo "$leaked" >&2; exit 1; fi
}

if [[ -n "${SKIP_BUILD:-}" && -d cli/app ]]; then
  echo "==> SKIP_BUILD: reusing existing cli/app"
else
  echo "==> Building CLI package"
  npm --prefix cli run build
fi
check_no_secrets

# --ignore-scripts: already built + checked above, don't let prepublishOnly rebuild.
# OTP=123456 passes the 2FA code (npm requires 2FA or a bypass-2FA token to publish).
PUBLISH_ARGS=(--access public --ignore-scripts)
[[ -n "${OTP:-}" ]] && PUBLISH_ARGS+=(--otp "$OTP")
[[ -n "${DRY_RUN:-}" ]] && PUBLISH_ARGS+=(--dry-run)
echo "==> Publishing $NPM_NAME@$VERSION"
(cd cli && npm publish "${PUBLISH_ARGS[@]}")
