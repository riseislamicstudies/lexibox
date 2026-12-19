/* Run once after `tauri android init`: adds LexiBox to the Android text-selection menu.
   Safe to run twice. Usage: node scripts/patch-android.js */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'src-tauri');
const main = path.join(root, 'gen', 'android', 'app', 'src', 'main');
const manifestPath = path.join(main, 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) { console.error('Run "npx tauri android init" first.'); process.exit(1); }

let m = fs.readFileSync(manifestPath, 'utf8');
if (!m.includes('android.intent.action.PROCESS_TEXT')) {
  const filter = `            <intent-filter>
                <action android:name="android.intent.action.PROCESS_TEXT" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
        </activity>`;
  if (!m.includes('</activity>')) { console.error('Unexpected AndroidManifest.xml'); process.exit(1); }
  m = m.replace('</activity>', filter);
  fs.writeFileSync(manifestPath, m);
}
const dest = path.join(main, 'java', 'app', 'lexibox', 'desktop', 'MainActivity.kt');
if (!fs.existsSync(path.dirname(dest))) { console.error('Package folder not found: ' + dest); process.exit(1); }
fs.copyFileSync(path.join(root, 'android-overrides', 'MainActivity.kt'), dest);
console.log('Android project patched');
