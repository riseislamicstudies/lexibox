# LexiBox server (accounts and sync)

Plain PHP 8 + MySQL. Works on ordinary cPanel shared hosting. No Composer, no framework.

## Install on cPanel

1. **Database.** cPanel → *MySQL Databases*: create a database and a user, add the user to the database with *All privileges*. Write down the full names (they start with your cPanel user name, for example `abc_lexibox`) and the password.
2. **Upload.** cPanel → *File Manager* → open `public_html` → *Upload* `lexibox-server.zip` → right-click it → *Extract*. You get a folder, for example `public_html/lexibox-api/`. Your site must use **https** (cPanel → *SSL/TLS Status* → *Run AutoSSL*), because Android refuses plain http.
3. **Config.** In that folder, copy `config.sample.php` to `config.php` and edit it: database name, user, password, and a long random `setup_key`.
4. **Create the tables.** Open `https://YOUR-DOMAIN/lexibox-api/admin/`, sign in with the `setup_key`, and press **نصب آپدیت‌ها** (install updates).
5. **Check.** Open `https://YOUR-DOMAIN/lexibox-api/index.php?r=ping`. You should see `{"ok":true,...}`.
6. **In the app:** Settings → Account → *Sign in or create an account*. The server address is set in `js/config.js` of the app.

## Admin panel

`.../admin/` (in Persian). Sign in with `admin_password` from `config.php`, or `setup_key` when that is empty.

- **Stats:** users, new and active users, subscriptions, income, sign-ups of the last 14 days.
- **Users:** search and filter; give or take a plan, sign devices out, set a new password, block, delete. Card contents are never shown.
- **Payments:** list, and "check again" for a pending one.
- **Settings:** open/close sign-up, free sync for everybody, Pro prices, Zarinpal merchant id, web app address.
- **Updates:** installs database updates with one button.

## Updating

Back up the database (cPanel → phpMyAdmin → Export), upload the new files over the old ones (keep `config.php`), open the admin panel and press the install button.
A new update is a new file in `migrations/` (e.g. `004_name.php`), returning `['title' => ..., 'run' => function (PDO $pdo, string $driver) {...}]`.
It must be safe to run twice.

## What it stores

Per user: the email, a password hash (bcrypt), sign-in tokens (only their SHA-256 hash), and the notebook cards as JSON. No dictionary, no books, no settings.

## How sync works

`POST index.php?r=sync` with `{cursor, entries, deleted}`. The server merges each card with its copy (newer `updated` wins, review history is the union of both), remembers deletions, and returns everything that changed since `cursor`. Wrong passwords are throttled (10 tries per 15 minutes per address and per email).

## Not included yet

Password reset by email and email confirmation (they need outgoing mail); the admin can set a new password in the panel.

## Tests

`php server/tests/run.php` (SQLite). To run on MySQL: `LEXIBOX_TEST_MYSQL='mysql:host=127.0.0.1;dbname=test|user|pass' php server/tests/run.php`.
`node tests/test-sync.js` runs two simulated devices against a real server (`php -S`).

## Plans and payment

- Free accounts can sign in but cannot sync (the server answers `402`). Pro unlocks sync. Max (AI) is not on sale yet.
- Prices and the Zarinpal merchant id are set in the admin panel (or `config.php`). Until the merchant id is set the Pay button says "Payments open soon".
- Plans can be given by hand in the panel.

## Store (dictionaries and books)

- Files live in `library/` (never served directly). Upload them in the panel (**فروشگاه**) or, for big ones, with cPanel File Manager.
  A dictionary's `.mdd` files must have the same name as its `.mdx` (`oxford.mdx`, `oxford.mdd`, `oxford.1.mdd`); add them before creating the item.
- Each item has a title, description, level and price (0 = free). Every download needs an account; paid items are bought once through Zarinpal.
- A downloaded file stays on the user's device; there is no copy protection.

## Uploads and discounts

- The store page uploads large files in 1 MB pieces with a progress bar (`admin/admin.js`), so the host upload limit does not apply.
- Settings: set a discount per Pro period as a percent or as a final price; the other number is computed, and checkout charges the discounted price.

## Study tools release (2.0)

- Run the updates in the admin panel after uploading (adds `005_sync_extra` and `006_ai`).
- AI tutor (Max plan) stays "coming soon" until `config.php` has an `ai` block (see `config.sample.php`: an HTTPS chat-completions address, key, model, monthly quota) **and** a Max price is set in the panel.
- `extension/` is a Chrome/Edge extension (load unpacked) that sends a selected word to the web app.
