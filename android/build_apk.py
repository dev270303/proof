"""Builds a signed APK from a web app folder, without Gradle or Android Studio.

usage: python build_apk.py <android-dir>
The folder holds android.json (see below). "web" in it points at the web app folder (default "www").

android.json:
  {"package": "com.dev270303.proof", "name": "Proof", "version": "1.0.0", "code": 1,
   "bar": "#101418", "barLight": false, "iconBg": "#101418", "iconFg": "#ffffff",
   "icon": "<svg path data in a 24x24 box>", "permissions": ["CAMERA"], "web": ".."}

Needs ANDROID_HOME (platforms;android-35 and build-tools;35.0.0) and a JDK on PATH.
"""
import json, os, shutil, subprocess, sys, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SDK = Path(os.environ.get("ANDROID_HOME", r"C:\Users\hp\android-sdk"))
BT = SDK / "build-tools" / "35.0.0"
JAR = SDK / "platforms" / "android-35" / "android.jar"
EXE = ".exe" if os.name == "nt" else ""
BAT = ".bat" if os.name == "nt" else ""


def run(*args):
    r = subprocess.run([str(a) for a in args], capture_output=True, text=True, shell=False)
    if r.returncode:
        print(r.stdout, r.stderr)
        raise SystemExit(f"failed: {args[0]}")
    return r.stdout


def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace("'", "\\'").replace('"', '\\"')


def main(proj):
    proj = Path(proj).resolve()
    cfg = json.loads((proj / "android.json").read_text(encoding="utf8"))
    pkg = cfg["package"]
    out = proj / "build" / "android"
    if out.exists():
        shutil.rmtree(out)
    res = out / "res"
    for d in ["values", "drawable", "mipmap-anydpi-v26"]:
        (res / d).mkdir(parents=True)

    (res / "values" / "strings.xml").write_text(f"""<resources>
  <string name="app_name">{esc(cfg['name'])}</string>
  <string name="bar_color">{cfg['bar']}</string>
  <string name="bar_light">{'1' if cfg.get('barLight') else '0'}</string>
  <string name="version">{cfg['version']}</string>
  <color name="icon_bg">{cfg['iconBg']}</color>
  <color name="window_bg">{cfg['bar']}</color>
  <style name="AppTheme" parent="@android:style/Theme.Material{'.Light' if cfg.get('barLight') else ''}.NoActionBar">
    <item name="android:windowBackground">@color/window_bg</item>
    <item name="android:statusBarColor">@color/window_bg</item>
  </style>
</resources>""", encoding="utf8")
    path = cfg["icon"]
    (res / "drawable" / "ic_fg.xml").write_text(f"""<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
  <group android:translateX="30" android:translateY="30" android:scaleX="2" android:scaleY="2">
    <path android:fillColor="{cfg['iconFg']}" android:pathData="{path}"/>
  </group>
</vector>""", encoding="utf8")
    (res / "drawable" / "ic_stat.xml").write_text(f"""<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
  <path android:fillColor="#FFFFFFFF" android:pathData="{path}"/>
</vector>""", encoding="utf8")
    (res / "mipmap-anydpi-v26" / "ic_launcher.xml").write_text("""<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/icon_bg"/>
  <foreground android:drawable="@drawable/ic_fg"/>
  <monochrome android:drawable="@drawable/ic_fg"/>
</adaptive-icon>""", encoding="utf8")

    perms = "".join(f'  <uses-permission android:name="android.permission.{p}"/>\n' for p in
                    ["POST_NOTIFICATIONS", "VIBRATE", "RECEIVE_BOOT_COMPLETED"] + cfg.get("permissions", []))
    features = '  <uses-feature android:name="android.hardware.camera" android:required="false"/>\n' if "CAMERA" in cfg.get("permissions", []) else ""
    (out / "AndroidManifest.xml").write_text(f"""<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="{pkg}">
{perms}{features}  <queries>
    <intent><action android:name="android.intent.action.TTS_SERVICE"/></intent>
    <intent><action android:name="android.intent.action.VIEW"/><data android:mimeType="text/calendar"/></intent>
  </queries>
  <application android:label="@string/app_name" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher"
      android:theme="@style/AppTheme" android:allowBackup="true" android:hardwareAccelerated="true" android:supportsRtl="true">
    <activity android:name=".MainActivity" android:exported="true" android:launchMode="singleTask"
        android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|keyboard|uiMode|smallestScreenSize|density"
        android:windowSoftInputMode="adjustResize">
      <intent-filter>
        <action android:name="android.intent.action.MAIN"/>
        <category android:name="android.intent.category.LAUNCHER"/>
      </intent-filter>
    </activity>
    <receiver android:name=".MainActivity$ReminderReceiver" android:exported="false"/>
    <receiver android:name=".MainActivity$BootReceiver" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.BOOT_COMPLETED"/>
        <action android:name="android.intent.action.MY_PACKAGE_REPLACED"/>
      </intent-filter>
    </receiver>
  </application>
</manifest>""", encoding="utf8")

    # web app -> assets/www
    web = (proj / cfg.get("web", "www")).resolve()
    shutil.copytree(web, out / "assets" / "www", ignore=shutil.ignore_patterns(
        "android", ".git", ".github", "*.apk", "*.md", "LICENSE", ".gitignore", "build", "dist", "screenshots"))

    run(BT / f"aapt2{EXE}", "compile", "--dir", res, "-o", out / "res.zip")
    run(BT / f"aapt2{EXE}", "link", "-I", JAR, "--manifest", out / "AndroidManifest.xml", "-o", out / "base.apk",
        "--java", out / "gen", "-A", out / "assets", out / "res.zip", "--min-sdk-version", "26", "--target-sdk-version", "34",
        "--version-code", str(cfg["code"]), "--version-name", cfg["version"], "--auto-add-overlay")

    src = out / "src"
    src.mkdir()
    (src / "MainActivity.java").write_text((HERE / "MainActivity.java" if (HERE / "MainActivity.java").exists() else HERE / "src" / "MainActivity.java").read_text(encoding="utf8").replace("APP_PACKAGE", pkg), encoding="utf8")
    javas = [src / "MainActivity.java"] + list((out / "gen").rglob("*.java"))
    run("javac", "--release", "11", "-nowarn", "-cp", JAR, "-d", out / "classes", *javas)
    classes = list((out / "classes").rglob("*.class"))
    (out / "dex").mkdir()
    run(BT / f"d8{BAT}", "--release", "--min-api", "26", "--lib", JAR, "--output", out / "dex", *classes)

    with zipfile.ZipFile(out / "base.apk", "a", zipfile.ZIP_DEFLATED) as z:
        z.write(out / "dex" / "classes.dex", "classes.dex")
    run(BT / f"zipalign{EXE}", "-f", "-p", "4", out / "base.apk", out / "aligned.apk")

    # Signing key: kept outside the repo. Set APK_KEYSTORE / APK_KEYPASS, or a key is made on first build.
    keys = Path(os.environ.get("APK_KEYS_DIR", Path.home() / ".apk-keys"))
    if (SDK / "keys" / "dev270303-apps.jks").exists() and "APK_KEYS_DIR" not in os.environ:
        keys = SDK / "keys"
    keys.mkdir(parents=True, exist_ok=True)
    ks = Path(os.environ.get("APK_KEYSTORE", keys / "dev270303-apps.jks"))
    pw_file = keys / "password.txt"
    pw = os.environ.get("APK_KEYPASS") or (pw_file.read_text().strip() if pw_file.exists() else None)
    if not ks.exists():
        import secrets
        pw = pw or secrets.token_urlsafe(18)
        pw_file.write_text(pw)
        run("keytool", "-genkeypair", "-keystore", ks, "-alias", "apps", "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
            "-storepass", pw, "-keypass", pw, "-dname", "CN=Dev Agarwal, O=dev270303, C=IN")
    name = cfg["name"].lower().replace(" ", "-")
    final = proj / "dist" / f"{name}.apk"
    final.parent.mkdir(exist_ok=True)
    run(BT / f"apksigner{BAT}", "sign", "--ks", ks, "--ks-key-alias", "apps", "--ks-pass", f"pass:{pw}",
        "--key-pass", f"pass:{pw}", "--out", final, out / "aligned.apk")
    run(BT / f"apksigner{BAT}", "verify", final)
    print(f"built {final} ({final.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main(sys.argv[1])
