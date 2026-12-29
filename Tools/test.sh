#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
models="${1:-$PWD/.local/Models}"
library="${2:-${REELMAP_LIBRARY:?Pass a read-only example .library as argument 2 or REELMAP_LIBRARY}}"
stage="$(mktemp -d "${TMPDIR:-/tmp}/ReelmapCheck.noindex.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
xcrun swiftc -import-objc-header Sources/Native/Tokens.h .local/Toolchain/libjjtokens.a -lc++ -swift-version 5 -Xcc -DACCELERATE_NEW_LAPACK -O -whole-module-optimization -target arm64-apple-macosx15.0 Sources/Core/*.swift Tests/CoreChecks.swift Tests/OtherChecks.swift -o "$stage/check"
"$stage/check" "$models" "$stage" "$library"
