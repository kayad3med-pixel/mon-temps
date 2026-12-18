# Fabriquer l'APK Android (Capacitor)

Prérequis : Node 20+, Java 21, Android SDK (platform 36, build-tools 35).

```bash
mkdir mon-temps-apk && cd mon-temps-apk
npm init -y
npm i @capacitor/core@8 @capacitor/cli@8 @capacitor/android@8 @capacitor/local-notifications@8 @capacitor/filesystem@8 @capacitor/share@8
mkdir www && cp -r ../index.html ../style.css ../app.js ../sounds.js ../manifest.webmanifest ../sw.js ../icons www/
cp ../android-build/capacitor.config.json .
npx cap add android
node ../android-build/make-sounds.js android/app/src/main/res/raw   # fabrique les sonneries
node ../android-build/install-widget.js android   # widget de l'écran d'accueil
echo "sdk.dir=$ANDROID_HOME" > android/local.properties
npx cap sync android
cd android && ./gradlew assembleDebug
# APK : android/app/build/outputs/apk/debug/app-debug.apk
```
L'APK « debug » est signé automatiquement avec une clé de test locale (jamais dans ce dépôt).
Garde le même ordinateur / la même clé (`~/.android/debug.keystore`) pour pouvoir mettre à jour l'appli par-dessus.
