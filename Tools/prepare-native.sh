#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
cache="$PWD/.local/Sources"
mkdir -p .local/Toolchain "$cache"
work="$(mktemp -d -t ReelmapTokens)"
trap 'rm -rf -- "$work"' EXIT
download() {
    local key="$1" address="$2" sum="$3"
    if [[ ! -s "$cache/$key.tar.gz" ]]; then
        curl -fsSL --proto '=https' --retry 3 --max-time 600 "$address" -o "$work/$key.tar.gz"
        echo "$sum  $work/$key.tar.gz" | shasum -a 256 -c -
        mv "$work/$key.tar.gz" "$cache/"
    fi
    echo "$sum  $cache/$key.tar.gz" | shasum -a 256 -c -
    mkdir "$work/$key"
    tar xzf "$cache/$key.tar.gz" -C "$work/$key" --strip-components=1
}
download spm https://codeload.github.com/google/sentencepiece/tar.gz/refs/tags/v0.2.3 \
  aeabf9b2ae1a77cda6e721ab1fb9f6e44b8ba4ddb8d7343dc5b02aec70fab324
download flatbuffers https://codeload.github.com/google/flatbuffers/tar.gz/refs/tags/v25.12.19-2026-02-06-03fffb2 \
  ccbce58684691de1e7d51f5e87786266b37d06ab66e9dfe2d0ec106fe50aace0
flat="$work/flatbuffers"
sp="$work/spm/lite"
if command -v flatc > /dev/null && flatc --version | grep -q '25.12.19'; then
    compiler="$(command -v flatc)"
else
    cmake -S "$flat" -B "$work/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DFLATBUFFERS_BUILD_TESTS=OFF \
      -DFLATBUFFERS_BUILD_FLATLIB=OFF -DFLATBUFFERS_BUILD_GRPCTEST=OFF
    cmake --build "$work/build" --target flatc --parallel 3
    compiler="$work/build/flatc"
fi
"$compiler" -o "$work/" --cpp "$sp/sentencepiece_lite.fbs"
flags=(-target arm64-apple-macosx15.0 -O3 -std=c++20 -I"$sp" -I"$flat/include" -I"$work")
xcrun clang++ "${flags[@]}" -c "$sp/sentencepiece_lite.cc" -o "$work/spm.o"
xcrun clang++ "${flags[@]}" -c Sources/Native/Tokens.cpp -o "$work/wrapper.o"
xcrun libtool -static -o "$work/libjjtokens.a" "$work/spm.o" "$work/wrapper.o"
mv "$work/libjjtokens.a" .local/Toolchain/
