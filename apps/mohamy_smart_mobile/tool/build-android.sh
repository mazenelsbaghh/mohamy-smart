#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Homebrew installs apkanalyzer outside the SDK. Give it a physical tools
# directory next to the actual build-tools without changing the user's SDK.
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [[ -n "$sdk" && -L "$sdk/cmdline-tools/latest" && -d "$sdk/build-tools" ]]; then
  layout=$(mktemp -d)
  cleanup_layout() {
    if [[ -L "$layout/build-tools" ]]; then unlink "$layout/build-tools"; fi
    if [[ -f "$layout/.knownPackages" ]]; then unlink "$layout/.knownPackages"; fi
    rmdir "$layout/cmdline-tools/latest" "$layout/cmdline-tools" "$layout"
  }
  trap cleanup_layout EXIT
  mkdir -p "$layout/cmdline-tools/latest"
  ln -s "$sdk/build-tools" "$layout/build-tools"
  export APKANALYZER_OPTS="${APKANALYZER_OPTS:-} -Dcom.android.sdklib.toolsdir=$layout/cmdline-tools/latest"
fi
flutter build appbundle --release --no-pub "$@"
flutter build apk --release --no-pub "$@"
