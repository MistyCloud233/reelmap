#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
out="$1"
[[ -n "$out" && "$out" == /*.noindex ]] || { echo "Use an absolute temporary .noindex path"; exit 2; }
mkdir -p "$out"
engine="$out/ReelmapEngine"
xcrun swiftc -import-objc-header Sources/Native/Tokens.h .local/Toolchain/libjjtokens.a -lc++ -swift-version 5 -Xcc -DACCELERATE_NEW_LAPACK -target arm64-apple-macosx15.0 -D QA \
    -O -whole-module-optimization Sources/Core/*.swift Sources/Plugin/*.swift -o "$engine"
export REELMAP_QA_ENGINE="$engine" REELMAP_BROWSER_PROBE="$out"
node Tests/Plugin/Run.cjs
