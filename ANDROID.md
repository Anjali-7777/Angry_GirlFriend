# Android preparation

The web app is prepared for a Capacitor wrapper with `capacitor.config.json` and application ID `com.loveledger.app`.

After the web app is hosted over HTTPS:

```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init LoveLedger com.loveledger.app --web-dir=.
npx cap add android
npx cap sync android
npx cap open android
```

Before release, configure notification permissions, deep links, app icons, splash assets, signing keys, privacy policy, data safety declarations, and test on a physical Android device. A signed AAB and Play Store publication have not been claimed.
