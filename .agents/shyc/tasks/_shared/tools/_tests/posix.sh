#!/bin/sh
set -eu
case "${1-}:$(uname -s):$(uname -m)" in
  linux-x64:Linux:x86_64|mac-x64:Darwin:x86_64) arch=x64 ;;
  mac-arm64:Darwin:arm64) arch=arm64 ;;
  *) printf 'Unexpected host for %s.\n' "${1-}" >&2; exit 1 ;;
esac
# Avoid runner-specific PATH additions and force portable installs even if /usr/bin has Node.
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH
skill=.agents/shyc
[ ! -e "$skill/.tools" ] || { printf 'This test requires a fresh checkout.\n' >&2; exit 1; }
sh shyc help/en
[ ! -e "$skill/.tools" ]
sh shyc base/node/ensure --force
node=$skill/.tools/node/bin/node
[ "$("$node" -p process.arch)" = "$arch" ]
for tool in git go hugo pagefind bun gh; do
  sh shyc "base/$tool/ensure" --force
done
"$node" --input-type=module -e '
  import assert from "node:assert/strict";
  import {inspectBinding} from "./.agents/shyc/tasks/_shared/tools/selection.mjs";
  for(const name of ["node","git","go","hugo","pagefind","bun","gh"]) {
    const binding=await inspectBinding(name);
    assert.equal(binding.source,"managed",name);
  }
'
sh shyc base/hugo/check
sh shyc base/packages/ensure
SHYC_TEST_DEV=1 "$node" --test "$skill"/tasks/_shared/tools/_tests/linux*.test.mjs \
  "$skill"/tasks/_shared/tools/_tests/mac.test.mjs \
  "$skill"/tasks/help/_tests/help.test.mjs \
  "$skill"/tasks/_cli/_tests/*.test.mjs \
  "$skill"/tasks/build/_tests/*.test.mjs \
  "$skill"/tasks/server/_tests/*.test.mjs
sh shyc base/node/ensure --force
sh shyc base/node/npm --version
HUGO_MODULE_WORKSPACE=hugo.work sh shyc doctor
output=${RUNNER_TEMP:?}/shycomet-$1-output
sh shyc dev/build --destination "$output"
sh shyc dev/build --destination "$output"
sh shyc check/csp "$output"
sh shyc check/delivery "$output"
