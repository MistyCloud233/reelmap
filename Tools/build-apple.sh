#!/bin/bash
# Optional local build for Apple silicon. No separate application or background service.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)-$(uname -m)" = Darwin-arm64 ]] || { echo '需要 Apple 芯片的 Mac。' >&2;exit 1; }
for item in .local/Toolchain/libjjtokens.a .local/Models/{Vision.mlmodelc,Tokens.mlmodelc,vocab.txt,Context/{Vision.mlmodelc,Tokens.mlmodelc,query.spm.fb}}; do
  [[ -e "$item" ]] || { echo "请先准备 $item" >&2;exit 1; }
done
dest=.local/Toolchain/ReelmapEngine
xcrun swiftc -swift-version 5 -import-objc-header Sources/Native/Tokens.h .local/Toolchain/libjjtokens.a \
    -lc++ -Xcc -DACCELERATE_NEW_LAPACK -target arm64-apple-macosx15.0 -O -whole-module-optimization \
    Sources/Core/*.swift Sources/Plugin/*.swift -o "$dest"
codesign --force --timestamp=none --identifier app.reelmap.eagle.engine -s - "$dest"
codesign --verify --strict "$dest"
if [[ "${1-}" != --engine-only ]];then
  python3 -B Tools/package-plugin.py --apple
fi
