#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
SDK_ROOT="${SDK_ROOT:-$PWD/toolchain}"
PLATFORM="$SDK_ROOT/platform/android-35/android.jar"
BT="$SDK_ROOT/build-tools/android-15"
ECJ="$SDK_ROOT/ecj.jar"
: "${SIGNING_KEYSTORE:?Set SIGNING_KEYSTORE to your retained PKCS12 key file}"
: "${SIGNING_PASSWORD_FILE:?Set SIGNING_PASSWORD_FILE to a private password file}"
test -f "$SIGNING_KEYSTORE"
test -f "$SIGNING_PASSWORD_FILE"
rm -rf build
mkdir -p build/{classes,tests,dex} dist
JAVA_FILES=()
while IFS= read -r -d '' f; do JAVA_FILES+=("$f"); done < <(find app/src/main/java -name '*.java' -print0)
java -jar "$ECJ" -proc:none -source 11 -target 11 -encoding UTF-8 -d build/tests \
    app/src/main/java/io/github/campusdesk/community/NoticeClassifier.java app/src/main/java/io/github/campusdesk/community/NoticePayloadPolicy.java app/src/main/java/io/github/campusdesk/community/ServerOrigin.java tests/NoticeClassifierTest.java tests/NoticePayloadPolicyTest.java tests/ServerOriginTest.java
java -cp build/tests io.github.campusdesk.community.NoticeClassifierTest
java -cp build/tests io.github.campusdesk.community.NoticePayloadPolicyTest
java -cp build/tests io.github.campusdesk.community.ServerOriginTest
java -jar "$ECJ" -proc:none -source 8 -target 8 -bootclasspath "$PLATFORM:$BT/core-lambda-stubs.jar" \
    -encoding UTF-8 -d build/classes "${JAVA_FILES[@]}"
"$BT/aapt2" compile --dir app/src/main/res -o build/resources.zip
"$BT/aapt2" link -I "$PLATFORM" --manifest app/src/main/AndroidManifest.xml \
    -o build/resource.apk build/resources.zip
python3 - <<'PY'
import zipfile,pathlib
with zipfile.ZipFile('build/classes.jar','w',compression=zipfile.ZIP_DEFLATED) as z:
    for f in sorted(pathlib.Path('build/classes').rglob('*.class')):
        z.write(f,f.relative_to('build/classes').as_posix())
PY
"$BT/d8" --release --min-api 30 --lib "$PLATFORM" --output build/dex build/classes.jar
cp build/resource.apk build/unsigned.apk
python3 - <<'PY'
import zipfile,pathlib
with zipfile.ZipFile('build/unsigned.apk','a',compression=zipfile.ZIP_DEFLATED) as z:
    for f in sorted(pathlib.Path('build/dex').glob('classes*.dex')):
        z.write(f,f.name)
PY
"$BT/zipalign" -f -p 4 build/unsigned.apk build/aligned.apk
"$BT/apksigner" sign --ks "$SIGNING_KEYSTORE" --ks-key-alias campus-community \
    --ks-pass "file:$SIGNING_PASSWORD_FILE" --v2-signing-enabled true --v3-signing-enabled true \
    --out dist/CampusDesk-Community-Android-1.0.0.apk build/aligned.apk
"$BT/apksigner" verify --verbose --print-certs dist/CampusDesk-Community-Android-1.0.0.apk | tee dist/signature-verification.txt
"$BT/zipalign" -c -p 4 dist/CampusDesk-Community-Android-1.0.0.apk
"$BT/aapt2" dump badging dist/CampusDesk-Community-Android-1.0.0.apk > dist/apk-badging.txt
sha256sum dist/CampusDesk-Community-Android-1.0.0.apk | tee dist/apk-sha256.txt
