<?php
// Copy this file to config.php and fill it in. Never share config.php.
return [
    // Database (cPanel -> MySQL Databases). Host is almost always "localhost".
    'db_dsn'  => 'mysql:host=localhost;dbname=CPANELUSER_lexibox;charset=utf8mb4',
    'db_user' => 'CPANELUSER_lexibox',
    'db_pass' => 'THE_DATABASE_PASSWORD',

    // A long random text only you know. install.php asks for it, and it is needed to run install.php again.
    'setup_key' => 'CHANGE_THIS_TO_A_LONG_RANDOM_TEXT',

    // Who may sign up. true = anyone, false = nobody new (existing users keep working).
    'allow_registration' => true,

    // Payment (Zarinpal). Leave merchant_id empty to switch payments off.
    'zarinpal_merchant_id' => '',
    // Prices in Toman. Plans not listed here cannot be bought.
    'prices' => ['pro' => ['month' => 49000, 'year' => 490000]],
    // Sync is part of the paid plan. Set to false to let everybody sync.
    'require_plan_for_sync' => true,
    // Optional: the address of this folder (https://example.com/lexibox-api). Worked out automatically when empty.
    'public_url' => '',
    // Optional: where the "back to the app" link on the payment result page goes (the web version).
    'app_url' => '',

    // Limits
    'max_entries_per_user' => 50000,
    'max_entries_per_request' => 1000,
];
