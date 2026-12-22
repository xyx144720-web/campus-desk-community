#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p toolchain
cd toolchain
fetch() {
  local url="$1" file="$2" sum="$3"
  if ! test -f "$file" || ! printf '%s  %s\n' "$sum" "$file" | sha256sum -c --status; then
    curl -fL --retry 2 --max-time 600 "$url" -o "$file.tmp"
    printf '%s  %s\n' "$sum" "$file.tmp" | sha256sum -c -
    mv "$file.tmp" "$file"
  fi
}
# Official Google repository artifacts; SHA-1 in repository2-1.xml were also checked.
fetch https://dl.google.com/android/repository/platform-35_r02.zip platform.zip 0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0
fetch https://dl.google.com/android/repository/build-tools_r35_linux.zip build-tools.zip bd3a4966912eb8b30ed0d00b0cda6b6543b949d5ffe00bea54c04c81e1561d88
fetch https://repo.maven.apache.org/maven2/org/eclipse/jdt/ecj/3.40.0/ecj-3.40.0.jar ecj.jar 05cc22a24e7982970f63a405fc6c820bc80b806f27f3c5a6236fc475f8f7152b
test -f platform/android-35/android.jar || unzip -q platform.zip -d platform
test -f build-tools/android-15/aapt2 || unzip -q build-tools.zip -d build-tools
