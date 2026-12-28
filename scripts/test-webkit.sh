#!/bin/sh
# Runs the browser tests in WebKit inside the Playwright image that CI uses.
# Playwright's WebKit needs Ubuntu's system libraries, which other Linux
# distributions usually lack. The image is read from the workflow, so both use
# the same one (docs/TOOLING.md#dependency-policy).
set -eu

workflow=.github/workflows/checks.yml
image=$(sed -n 's/^ *image: *\(mcr\.microsoft\.com\/playwright:[^ ]*\).*/\1/p' "$workflow")
if [ -z "$image" ]; then
  echo "No Playwright image in $workflow" >&2
  exit 1
fi

# The user and HOME keep files the tests write, such as node_modules/.vite,
# owned by you. Bun is installed from npm in the version from packageManager,
# as in CI.
exec docker run --rm --ipc=host \
  --user "$(id -u):$(id -g)" --env HOME=/tmp \
  --volume "$PWD:/work" --workdir /work \
  "$image" \
  sh -c 'version=$(node -p "require(\"./package.json\").packageManager.split(\"@\")[1]") &&
    npm install --silent --global --prefix /tmp/bun "bun@$version" &&
    /tmp/bun/bin/bun run test:browser --browser webkit'
