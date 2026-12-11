# Proof

**Stop going back to check the lock.**

You leave home, get to the end of the road, and the doubt hits: *did I lock the door? Is the gas off? Did I unplug the iron?* So you go back. Again.

Proof fixes that in ten seconds. Before you leave, it walks you through your checklist one item at a time, and you snap a photo of each thing: the locked door, the gas knob, the unplugged iron. Each photo is stamped with the time. When the doubt hits later, you look at your phone instead of turning around.

- **Use it in the browser:** https://dev270303.github.io/proof/
- **Android app (APK):** [proof.apk](https://dev270303.github.io/proof/proof.apk), about 40 KB

## What it does

- **Guided check:** one item at a time, big shutter button, a "PROOF" stamp and a buzz after each photo. Skip anything you can't snap.
- **Last check on top:** the home screen shows your latest check, when you did it and the photos, so the answer is one glance away.
- **Your own checklists:** comes with *Leaving home*, *Before bed* and *Where I parked*. Rename them, reorder items, add your own (window AC, the dog's water, the tap on the terrace).
- **Time-stamped photos:** each photo has the item name, date and time burned into it.
- **Nightly nudge (Android app):** a reminder at a time you choose to do your before-bed check.
- **Clears itself:** checks older than 1, 3, 7 or 30 days are deleted automatically, so photos don't pile up.
- **Private by design:** photos never leave the phone. No account, no server, no analytics.

## Install the APK

1. On your Android phone, open https://dev270303.github.io/proof/proof.apk
2. When Android asks, allow your browser to install apps.
3. Open **Proof** and allow the camera.

Needs Android 8.0 or newer.

## How it's built

| Part | Details |
|---|---|
| App | Plain HTML, CSS and JavaScript. No framework, no build step. |
| Camera | `getUserMedia` with the back camera, frames drawn to a canvas and saved as JPEG (about 100–200 KB each). Falls back to the phone's camera app when live camera isn't available. |
| Storage | IndexedDB (`proof` database, `checks` store). Each check holds its photos as Blobs. Settings and checklists live in `localStorage`. |
| Offline | Service worker caches the app shell. |
| Android | A small WebView shell (`android/MainActivity.java`, about 300 lines, no libraries). Serves the web app from inside the APK over `https://app.local/` so the camera and storage work offline. Adds alarms (`AlarmManager`, re-armed after reboot), notifications, vibration and sharing through a JavaScript bridge. |
| Permissions | Camera, notifications, vibrate, run-at-boot (to restore reminders). No internet permission is needed for anything that matters. |
| APK build | `android/build_apk.py` builds and signs the APK with only the Android SDK command-line tools: `aapt2`, `javac`, `d8`, `zipalign` and `apksigner`. No Gradle and no Android Studio. |

### Build the APK yourself

You need a JDK 17 or newer, and the Android SDK packages `platforms;android-35` and `build-tools;35.0.0` (set `ANDROID_HOME`).

```sh
cd android
python build_apk.py .
# -> android/dist/proof.apk
```

The first build creates a signing key in `~/.apk-keys/`. Keep it to publish updates.

## Licence

MIT. Made by [Dev Agarwal](https://dev270303.github.io/).
