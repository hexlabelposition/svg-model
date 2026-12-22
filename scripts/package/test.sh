#!/bin/sh
# Installs the package in an empty project, as a user does, and runs
# smoke.mjs there on each runtime, Node.js by default.
#
#   sh scripts/package/test.sh [--tarball <file>] [node] [bun] [deno]
#
# Without --tarball, the package is built and packed first.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [ "${1:-}" = --tarball ]; then
  tarball=$(realpath "$2")
  shift 2
else
  # The prepack script builds dist/.
  (cd "$here/../.." && npm pack --silent --pack-destination "$work" >/dev/null)
  tarball=$(echo "$work"/*.tgz)
fi
[ $# -gt 0 ] || set -- node

mkdir "$work/project"
cp "$here/smoke.mjs" "$work/project/"
cd "$work/project"
echo '{ "private": true, "type": "module" }' >package.json
npm install --silent --no-audit --no-fund --ignore-scripts "$tarball"

for runtime in "$@"; do
  case $runtime in
    node | bun) "$runtime" smoke.mjs ;;
    # Only the files of the project: the library needs no permissions.
    deno) deno run --no-prompt --node-modules-dir=manual smoke.mjs ;;
    *)
      echo "Unknown runtime: $runtime" >&2
      exit 1
      ;;
  esac
  echo "ok  $runtime $("$runtime" --version | head -n 1)"
done
