#!/bin/zsh
# Zinuk for the iOS Simulator (not Expo Go): Release build with its own icon and embedded JS bundle.
#   apps/app/scripts/build-ios-sim.sh   (needs EXPO_PUBLIC_ZINUK_API: a hosted apps/api the simulator can reach;
#                                        EXPO_PUBLIC_APP_URL: the hosted web app, for Zinuk's art files)
# Arm64 simulator only, ad-hoc signed ("-") so expo-secure-store's keychain works. Build products stay on the SSD
# (ios/build); CocoaPods home is CP_HOME_DIR (defaults to the SSD). One Xcode build at a time on this Mac: it takes
# grokbot/orchestration/.xcode-lock and frees it after.
set -euo pipefail
export LANG=en_US.UTF-8
APP=${0:A:h:h}
LOCK="${APP:h:h:h:h}/orchestration/.xcode-lock"
export CP_HOME_DIR=${CP_HOME_DIR:-"/Volumes/Extreme SSD/cocoapods-home"}
export EXPO_NO_DOTENV=1
export EXPO_PUBLIC_ZINUK_API=${EXPO_PUBLIC_ZINUK_API:-http://127.0.0.1:8787}
export EXPO_PUBLIC_APP_URL=${EXPO_PUBLIC_APP_URL:-}

if [[ -d "$LOCK" && "$(cat "$LOCK/owner" 2>/dev/null)" == juno-stellar* ]]; then :; else
  until mkdir "$LOCK" 2>/dev/null; do echo "waiting for the Xcode lock ($(cat "$LOCK/owner" 2>/dev/null))"; sleep 30; done
  echo "juno-stellar $(date -u +%FT%TZ)" > "$LOCK/owner"
  trap 'rm -rf "$LOCK"' EXIT
fi

cd "$APP"
[[ -d ios ]] || npx expo prebuild --platform ios --no-install
[[ -d ios/Pods ]] || (cd ios && pod install)
(cd ios && nice -n 10 xcodebuild -workspace Zinuk.xcworkspace -scheme Zinuk -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath build ARCHS=arm64 ONLY_ACTIVE_ARCH=YES \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= -jobs 4 | grep -E "error:|BUILD (SUCCEEDED|FAILED)" | head -40)

OUT="$APP/ios/build/Build/Products/Release-iphonesimulator/Zinuk.app"
[[ -f "$OUT/main.jsbundle" ]] || { echo "Zinuk.app has no embedded JS bundle"; exit 1; }
echo "Built $OUT"
echo "Install: xcrun simctl install <device> \"$OUT\" && xcrun simctl launch <device> app.launch.junostellar"
