<?php
// Copy this file to config.php and fill it in. Never share config.php.
return [
    // Database (cPanel -> MySQL Databases). Host is almost always "localhost".
    'db_dsn'  => 'mysql:host=localhost;dbname=CPANELUSER_lexibox;charset=utf8mb4',
    'db_user' => 'CPANELUSER_lexibox',
    'db_pass' => 'THE_DATABASE_PASSWORD',

    // A long random text only you know. It is the password of the admin panel (the admin/ folder).
    'setup_key' => 'CHANGE_THIS_TO_A_LONG_RANDOM_TEXT',
    // Optional: a different password for the admin panel (then setup_key no longer opens it).
    'admin_password' => '',

    // Who may sign up. true = anyone, false = nobody new (existing users keep working).
    'allow_registration' => true,

    // The settings below can also be changed later in the admin panel, which then takes priority.
    // Payment (Zarinpal). Leave merchant_id empty to switch payments off.
    'zarinpal_merchant_id' => '',
    // Prices in Toman. Plans not listed here cannot be bought.
    'prices' => ['pro' => ['month' => 49000, 'year' => 490000]], // optional: quarter (90 days) and max
    'ai' => ['endpoint'=>'https://api.openai.com/v1/chat/completions','key'=>getenv('LEXIBOX_AI_KEY') ?: '', 'model'=>'gpt-4o-mini','monthly'=>['free'=>0,'pro'=>0,'max'=>100]],
    // Sync is part of the paid plan. Set to false to let everybody sync.
    'require_plan_for_sync' => true,
    // Optional: the address of this folder (https://example.com/lexibox-api). Worked out automatically when empty.
    'public_url' => '',
    // Optional: where the "back to the app" link on the payment result page goes (the web version).
    'app_url' => '',

    // Optional: the folder of the store files (dictionaries and books). Default: library/ next to this file.
    // 'library_dir' => __DIR__ . '/library',

    // Limits
    'max_entries_per_user' => 50000,
    'max_entries_per_request' => 1000,
];
