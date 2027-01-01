# Building the Windows and Android apps (LexiBox)

The apps are the same web app wrapped by Tauri 2. Nothing in `js/` changes between web, Windows and Android.

## Easiest: let GitHub build them (no installs on your computer)
1. Push this branch to GitHub.
2. Open the repository -> **Actions** -> **Build apps** -> **Run workflow**.
3. Wait about 15 minutes. Open the finished run and download from **Artifacts**:
   - `lexibox-windows`: an `.msi` and an `.exe` installer. Double-click one to install.
   - `lexibox-android`: an `.apk`. Copy it to the phone, open it, allow "install unknown apps".
   The Android file is a release build for 64-bit ARM phones (most phones since ~2017) and is published **unsigned**. Sign it with the private release key, which is kept by the owner and is never committed:
   `apksigner sign --ks lexibox-release.keystore --ks-key-alias lexibox --out LexiBox-android.apk LexiBox-android-unsigned.apk`
   Every update on Cafe Bazaar must be signed with this same key; keep a backup of it. Raise `version` in `src-tauri/tauri.conf.json` for each store update.

## Cafe Bazaar purchases
The Android app sells only through Cafe Bazaar (`BazaarBilling.kt`, Poolakey). The server checks each purchase (`lx_bazaar`) with the token entered in the admin panel (Settings). Create these products in the Bazaar panel: `lexibox_pro_month`, `lexibox_pro_quarter`, `lexibox_pro_year`, `lexibox_item_<number>` for each paid store item.

## On your own Windows computer
Install once: Node.js 22, Rust (https://rustup.rs), and "Microsoft C++ Build Tools" (choose "Desktop development with C++").
Then, in the project folder:

    npm install
    npx tauri dev        # opens the app in a window; edit js/ files, run again to see changes
    npx tauri build      # makes the installers in src-tauri/target/release/bundle/

## Android on your own computer
Also install Android Studio (SDK + NDK), JDK 17, and set `ANDROID_HOME` and `NDK_HOME`. Then:

    rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
    npx tauri android init     # once
    npx tauri android dev      # runs on a connected phone (USB debugging on)
    npx tauri android build --apk --debug

## What to test first (the open questions from the plan)
- Choose a big `.mdx` (200 MB+) and its `.mdd`: does indexing finish, does search stay fast?
- Open an EPUB and tap words: does the selection work on Android?
- Close and reopen the app: are words, dictionary and book still there?
- Settings -> backup JSON: does the file download work in the app?

## Android extras (added by `scripts/patch-android.js`)
After `npx tauri android init`, run `node scripts/patch-android.js`. It adds LexiBox to the text-selection menu of
other apps (select a word anywhere, tap the three dots or "More", choose LexiBox). The GitHub workflow does this for you.

## Saving files in the app
Backup and Anki export open the system "Save as" screen (pick Downloads or any folder).

## Where the data lives in the installed app
The notebook and settings are in a SQLite file (`lexibox.db`, in the app's private data folder). The first time the
new version starts, cards and settings are copied there from the old storage; the old copy is not deleted.
Dictionary files and the open book stay in the web storage (they are large).
