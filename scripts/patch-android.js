/* Run once after `tauri android init`: adds LexiBox to the Android text-selection menu
   and the Cafe Bazaar purchase library.
   Safe to run twice. Usage: node scripts/patch-android.js */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'src-tauri');
const main = path.join(root, 'gen', 'android', 'app', 'src', 'main');
const manifestPath = path.join(main, 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) { console.error('Run "npx tauri android init" first.'); process.exit(1); }

let m = fs.readFileSync(manifestPath, 'utf8');
if (!m.includes('.ProcessTextActivity')) {
  const activity = `        <activity
            android:name=".ProcessTextActivity"
            android:label="LexiBox"
            android:exported="true"
            android:excludeFromRecents="true"
            android:taskAffinity=""
            android:theme="@android:style/Theme.NoDisplay">
            <intent-filter>
                <action android:name="android.intent.action.PROCESS_TEXT" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
        </activity>
    </application>`;
  if (!m.includes('</application>')) { console.error('Unexpected AndroidManifest.xml'); process.exit(1); }
  m = m.replace('    </application>', '</application>').replace('</application>', activity);
  fs.writeFileSync(manifestPath, m);
}
const pkg = path.join(main, 'java', 'app', 'lexibox', 'desktop');
if (!fs.existsSync(pkg)) { console.error('Package folder not found: ' + pkg); process.exit(1); }
// Cafe Bazaar purchases (Poolakey, served by JitPack).
const android = path.join(root, 'gen', 'android');
function edit(file, marker, find, add) {
  let s = fs.readFileSync(file, 'utf8');
  if (s.includes(marker)) return;
  if (!find.test(s)) { console.error('Unexpected ' + file); process.exit(1); }
  s = s.replace(find, add);
  fs.writeFileSync(file, s);
}
edit(path.join(android, 'build.gradle.kts'), 'jitpack.io', /mavenCentral\(\)/g,
  'mavenCentral()\n        maven { url = uri("https://jitpack.io") }');
const settings = ['settings.gradle', 'settings.gradle.kts'].map(f => path.join(android, f))
  .find(f => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('dependencyResolutionManagement'));
if (settings) edit(settings, 'jitpack.io', /mavenCentral\(\)/g, 'mavenCentral()\n        maven { url = uri("https://jitpack.io") }');
const appGradle = path.join(android, 'app', 'build.gradle.kts');
edit(appGradle, 'Poolakey', /^dependencies \{/m, 'dependencies {\n    implementation("com.github.cafebazaar.Poolakey:poolakey:2.2.0")');
fs.writeFileSync(path.join(android, 'app', 'lexibox-proguard.pro'),
  '-keep class ir.cafebazaar.poolakey.** { *; }\n-keep class com.android.vending.billing.** { *; }\n');
for (const f of ['MainActivity.kt', 'ProcessTextActivity.kt', 'BazaarBilling.kt']) fs.copyFileSync(path.join(root, 'android-overrides', f), path.join(pkg, f));
console.log('Android project patched');
