# LexiBox server (accounts and sync)

Plain PHP 8 + MySQL. Works on ordinary cPanel shared hosting. No Composer, no framework.

## Install on cPanel

1. **Database.** cPanel → *MySQL Databases*: create a database and a user, add the user to the database with *All privileges*. Write down the full names (they start with your cPanel user name, for example `abc_lexibox`) and the password.
2. **Upload.** cPanel → *File Manager* → open `public_html` → *Upload* `lexibox-server.zip` → right-click it → *Extract*. You get a folder, for example `public_html/lexibox-api/`. Your site must use **https** (cPanel → *SSL/TLS Status* → *Run AutoSSL*), because Android refuses plain http.
3. **Config.** In that folder, copy `config.sample.php` to `config.php` and edit it: database name, user, password, and a long random `setup_key`.
4. **Create the tables.** Open `https://YOUR-DOMAIN/lexibox-api/install.php?key=YOUR_SETUP_KEY` in a browser. It says "Done". Then **delete `install.php`** in File Manager.
5. **Check.** Open `https://YOUR-DOMAIN/lexibox-api/index.php?r=ping`. You should see `{"ok":true,...}`.
6. **In the app:** Settings → Account and sync → Server address `https://YOUR-DOMAIN/lexibox-api` → email, password → *Create account*. On the other devices use *Sign in*.

To stop new sign-ups later, set `'allow_registration' => false` in `config.php`.

## What it stores

Per user: the email, a password hash (bcrypt), sign-in tokens (only their SHA-256 hash), and the notebook cards as JSON. No dictionary, no books, no settings.

## How sync works

`POST index.php?r=sync` with `{cursor, entries, deleted}`. The server merges each card with its copy (newer `updated` wins, review history is the union of both), remembers deletions, and returns everything that changed since `cursor`. Wrong passwords are throttled (10 tries per 15 minutes per address and per email).

## Not included yet

Password reset and email confirmation (they need outgoing mail). Payment and plans.

## Tests

`php server/tests/run.php` (SQLite). To run on MySQL: `LEXIBOX_TEST_MYSQL='mysql:host=127.0.0.1;dbname=test|user|pass' php server/tests/run.php`.
`node tests/test-sync.js` runs two simulated devices against a real server (`php -S`).

## Plans and payment

- Free accounts can sign in but cannot sync (the server answers `402`). Pro unlocks sync. Max (AI) is not on sale yet.
- Prices (Toman) are in `config.php` under `prices`. To switch payments on, put your Zarinpal merchant id in `zarinpal_merchant_id`.
  Until then the Pay button says "Payments open soon".
- To give a plan by hand (for yourself or a tester): send a POST to `index.php?r=grant` with JSON
  `{"key":"<setup_key>","email":"user@example.com","plan":"pro","days":365}` (`plan` can be `free` to take it back).
- Updating an old install: upload the new files, keep your `config.php`, and open `install.php?key=...` once. It adds the new columns/tables.
- To let everybody sync for free (for example while testing), set `'require_plan_for_sync' => false`.
