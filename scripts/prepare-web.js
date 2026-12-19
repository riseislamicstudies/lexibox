/* Copies the web app into dist-app/, the folder Tauri packs into the installable app. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'dist-app');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of ['index.html', 'manifest.webmanifest']) fs.copyFileSync(path.join(root, f), path.join(out, f));
for (const d of ['css', 'js', 'icons']) fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true });
// An optional bundled dictionary (dict/) is included when present.
if (fs.existsSync(path.join(root, 'dict'))) fs.cpSync(path.join(root, 'dict'), path.join(out, 'dict'), { recursive: true });
// The service worker is for the browser version only; the installed app already has its files.
console.log('dist-app ready');
