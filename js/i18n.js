/*!
 * i18n.js - Persian interface.
 * The app is written in English; this file translates what is on screen, both the fixed page and what the
 * code writes later (watched with a MutationObserver). Only known interface texts are replaced, and the
 * user's own content (dictionary entries, books, cards, titles) is skipped completely.
 */
(function (root) {
  'use strict';

  // Exact texts (white space collapsed).
  var FA = {
    'Dictionary Notebook': 'دفترچه‌ی لغت', 'Keep on top': 'همیشه رو', 'Pin': 'سنجاق', 'Open the main window': 'باز کردن پنجره‌ی اصلی', 'Open app': 'باز کردن برنامه',
    'Hide (Esc)': 'بستن (Esc)', 'Choose a dictionary': 'انتخاب دیکشنری',
    'Storage is unavailable in this browser mode: your notebook will not be saved. Export a backup often.': 'در این حالت مرورگر چیزی ذخیره نمی‌شود. زیاد پشتیبان بگیرید.',
    'Take your notebook everywhere': 'با یک حساب رایگان', 'Sign in to sync your cards between your phone and other devices.': 'دیکشنری و کتاب رایگان دریافت کنید.',
    'Sign in': 'ورود', 'Not now': 'فعلاً نه', 'Search a word': 'جستجوی لغت', 'Go': 'برو', 'Contents': 'فهرست', 'Text': 'متن',
    'Open a file or paste text': 'باز کردن فایل یا چسباندن متن', 'Open': 'باز کردن', 'Library': 'کتابخانه', 'Close book': 'بستن کتاب', 'Open or paste text': 'باز کردن یا چسباندن متن',
    'Try the demo': 'نمایش آزمایشی', 'Show search and options': 'نمایش جستجو و گزینه‌ها', 'Search & options': 'جستجو و گزینه‌ها', 'Book text': 'متن کتاب', 'Hide dictionary': 'بستن دیکشنری',
    'Choose a dictionary file (.mdx)': 'انتخاب فایل دیکشنری (mdx.)',
    'Type a word above. Tap a paragraph of a definition to pick it, or long-press to select your own text, then add it to your notebook.': 'بالا یک لغت بنویسید. روی یک بند از معنی بزنید (یا متن دلخواه را با نگه‌داشتن انتخاب کنید) و به دفترچه اضافه کنید.',
    '＋ Add to notebook': '＋ افزودن به دفترچه', 'Raw entry source': 'کد خام مدخل',
    'Review': 'مرور', 'Start review': 'شروع مرور', 'End session': 'پایان', 'Show answer': 'نمایش پاسخ', 'Forgot': 'فراموش کردم', 'Hard': 'سخت', 'Remembered': 'یادم بود', 'Easy': 'آسان',
    'Session finished': 'مرور تمام شد', 'Done': 'تمام', 'Notebook': 'دفترچه', 'Download backup (JSON)': 'دریافت پشتیبان (JSON)', 'Export for Anki': 'خروجی برای Anki', 'Restore backup': 'بازیابی پشتیبان',
    'Filter cards': 'جستجو در کارت‌ها', 'Settings': 'تنظیمات', 'Dictionaries': 'دیکشنری‌ها', 'Add a dictionary (.mdx)': 'افزودن دیکشنری (mdx.)', 'Use the bundled dictionary': 'استفاده از دیکشنری همراه برنامه',
    'Add media files (.mdd)': 'افزودن فایل‌های رسانه (mdd.)', 'Remove media files': 'حذف فایل‌های رسانه', 'Use the dictionary’s own colours, fonts and images': 'رنگ، قلم و تصویر خود دیکشنری استفاده شود',
    'Quick lookup bar': 'نوار جستجوی سریع', 'Open the bar': 'باز کردن نوار',
    'Account': 'حساب کاربری', 'Keep your notebook and review progress on all your devices, with an automatic backup.': 'دفترچه و پیشرفت مرور را روی همه‌ی دستگاه‌ها داشته باشید.',
    'Sign in or create an account': 'ورود یا ساخت حساب', 'Free': 'رایگان', 'Upgrade': 'ارتقا', 'Renew': 'تمدید', 'Last sync:': 'آخرین همگام‌سازی:', 'never': 'هرگز', 'Sync now': 'همگام‌سازی', 'Sign out': 'خروج',
    'Delete my account': 'حذف حساب من', 'This permanently deletes your account and the cards stored on the server. Cards on this device stay.': 'حساب و کارت‌های روی سرور برای همیشه پاک می‌شوند. کارت‌های این دستگاه می‌مانند.', 'Delete account…': 'حذف حساب…',
    'Keyboard': 'صفحه‌کلید', 'Show keyboard shortcuts': 'نمایش میان‌برها', 'How should reviews work?': 'روش مرور', 'Review method': 'روش مرور',
    'Boxes': 'جعبه‌ای', 'Default': 'پیش‌فرض', 'Smart (FSRS)': 'هوشمند (FSRS)',
    'Simple and predictable. A card you remember moves up a box and returns after a longer gap. Forgetting sends it back to box 1.': 'ساده و قابل پیش‌بینی: کارتی که یادتان باشد به جعبه‌ی بعد می‌رود و دیرتر برمی‌گردد؛ اگر فراموش کنید به جعبه‌ی ۱ برمی‌گردد.',
    'Adapts to each card. You rate it Forgot, Hard, Remembered or Easy, and the next date is worked out from how well you remember it. Usually fewer reviews.': 'با هر کارت سازگار می‌شود. شما می‌گویید فراموش، سخت، خوب یا آسان، و تاریخ بعدی از روی آن حساب می‌شود. معمولاً مرور کمتر.',
    'Simple and predictable. Remember a card and it moves up a box.': 'ساده: کارتی که یادتان باشد یک جعبه بالا می‌رود.',
    'Adapts to each card from how well you remember it. Usually fewer reviews.': 'با هر کارت سازگار می‌شود. معمولاً مرور کمتر.',
    'You can switch at any time. Your cards keep their place.': 'هر وقت بخواهید عوضش کنید؛ کارت‌ها سر جایشان می‌مانند.',
    'Target recall with FSRS (%)': 'درصد یادآوری هدف در FSRS', 'The chance of remembering a card on the day it comes due. 90 is a good start; higher means more reviews.': 'احتمال به‌یادآوردن در روز مرور. ۹۰ خوب است؛ عدد بالاتر یعنی مرور بیشتر.',
    'Box intervals in days': 'فاصله‌ی جعبه‌ها (روز)', 'One number per box. A correct answer moves a card up one box; a wrong answer sends it back to box 1. Correct in the last box means learned.': 'برای هر جعبه یک عدد. پاسخ درست کارت را بالا می‌برد و پاسخ غلط به جعبه‌ی ۱ برمی‌گرداند. درست در آخرین جعبه یعنی یاد گرفتید.',
    'Cards per session (0 = no limit)': 'تعداد کارت در هر نوبت (۰ = بی‌حد)', 'Show the context sentence on the front of cards (review and Anki)': 'جمله‌ی نمونه روی کارت دیده شود',
    'Anki export': 'خروجی Anki', 'Deck name': 'نام دسته', 'Tag added to every card': 'برچسب کارت‌ها', 'App': 'برنامه', 'Install app': 'نصب برنامه', 'Delete all my notebook data': 'حذف همه‌ی داده‌های دفترچه',
    'About': 'درباره', 'Developer': 'سازنده', 'Website': 'وب‌سایت', 'Show the tutorial': 'نمایش آموزش', 'Select one paragraph less': 'یک بند کمتر', 'Select one more paragraph': 'یک بند بیشتر',
    'Add': 'افزودن', 'Clear selection': 'لغو انتخاب', 'Sections': 'بخش‌ها', 'Dictionary': 'دیکشنری',
    'Add to notebook': 'افزودن به دفترچه', 'Edit card': 'ویرایش کارت', 'Word': 'لغت', 'Definition (the part you want to remember)': 'معنی (آنچه می‌خواهید یادتان بماند)',
    'Select text in the entry first, or type here': 'در معنی متنی انتخاب کنید یا اینجا بنویسید', 'Context sentence': 'جمله‌ی نمونه', 'The sentence where you met the word (optional)': 'جمله‌ای که لغت را در آن دیدید (اختیاری)',
    'Paste context': 'چسباندن جمله', 'Delete': 'حذف', 'Reset progress': 'از نو', 'Cancel': 'انصراف', 'Save': 'ذخیره',
    'Choose an EPUB, DOCX, Markdown, HTML or text file, or paste text below.': 'یک فایل EPUB، Word، HTML یا متن انتخاب کنید، یا متن را پایین بچسبانید.',
    'Choose a file…': 'انتخاب فایل…', 'Or paste text here': 'یا متن را اینجا بچسبانید', 'Paste an article, a chapter, a message…': 'یک مقاله، فصل یا پیام را بچسبانید…', 'Paste from clipboard': 'چسباندن از حافظه', 'Read': 'خواندن',
    'Keyboard shortcuts': 'میان‌برهای صفحه‌کلید', 'Anywhere': 'همه‌جا', 'or': 'یا', 'Dictionary, Review, Notebook, Settings': 'دیکشنری، مرور، دفترچه، تنظیمات', 'Library of books': 'کتابخانه', 'Switch dictionary': 'تعویض دیکشنری', 'then': 'سپس',
    'Add the word to the notebook': 'افزودن لغت به دفترچه', 'Choose a suggestion while typing': 'انتخاب پیشنهاد هنگام تایپ', 'This list': 'همین فهرست', 'Next page': 'صفحه‌ی بعد', 'Previous page': 'صفحه‌ی قبل',
    'Close the sheet or search': 'بستن', 'Reviewing': 'مرور', 'Show the answer': 'نمایش پاسخ', 'Forgot, Hard, Remembered, Easy (Boxes: 1 forgot, 2 remembered)': 'فراموش، سخت، یادم بود، آسان (جعبه‌ای: ۱ و ۲)', 'Windows app': 'نسخه‌ی ویندوز', 'Quick lookup bar, from any program': 'نوار جستجوی سریع از هر برنامه',
    'Choose your plan': 'انتخاب اشتراک', 'Syncing between devices is part of Pro. Everything else keeps working for free.': 'همگام‌سازی بین دستگاه‌ها در Pro است. بقیه‌ی امکانات رایگان می‌ماند.',
    'Monthly': 'ماهانه', 'Yearly': 'سالانه', 'Dictionary, reader and notebook': 'دیکشنری، کتاب‌خوان و دفترچه', 'Leitner boxes and FSRS reviews': 'مرور لایتنر و FSRS', 'Backup to a file (JSON, Anki)': 'پشتیبان فایل (JSON، Anki)',
    'Current plan': 'پلن فعلی', 'Free plan': 'پلن رایگان', 'Toman / month': 'تومان / ماه', 'Toman / year': 'تومان / سال', 'Everything in Free': 'همه‌ی امکانات رایگان', 'Sync on all your devices': 'همگام‌سازی همه‌ی دستگاه‌ها',
    'Web version with the same account': 'نسخه‌ی وب با همان حساب', 'Automatic server backup': 'پشتیبان خودکار روی سرور', 'Pay with Zarinpal': 'پرداخت با زرین‌پال', 'Buy with Cafe Bazaar': 'خرید با کافه‌بازار', 'Renew with Cafe Bazaar': 'تمدید با کافه‌بازار', 'Not available yet': 'هنوز فعال نیست', 'Buy in the Android app': 'خرید از برنامه‌ی اندروید',
    '/ month': '/ ماه', '/ year': '/ سال', '/ 3 months': '/ سه ماه', 'Cafe Bazaar is not available here.': 'کافه‌بازار اینجا در دسترس نیست.', 'Install Cafe Bazaar to buy.': 'برای خرید، برنامه‌ی کافه‌بازار را نصب کنید.', 'Update Cafe Bazaar to buy.': 'برای خرید، کافه‌بازار را به‌روز کنید.',
    'Cafe Bazaar could not finish this. Open Bazaar, sign in there and try again.': 'کافه‌بازار نتوانست کار را تمام کند. بازار را باز کنید، وارد حساب شوید و دوباره امتحان کنید.', 'Renew with Zarinpal': 'تمدید با زرین‌پال', 'Coming soon': 'به‌زودی',
    'Payments open soon': 'پرداخت به‌زودی', 'Loading…': 'در حال دریافت…', 'Everything in Pro': 'همه‌ی امکانات Pro', 'AI': 'هوش مصنوعی', 'AI word explanations in context': 'توضیح لغت در جمله با هوش مصنوعی', 'Example sentences and translations': 'جمله‌ی نمونه و ترجمه',
    'Close': 'بستن', 'I have paid - check again': 'پرداخت کردم؛ دوباره بررسی کن',
    'Your account': 'حساب شما', 'Create account': 'ساخت حساب', 'Email': 'ایمیل', 'Password': 'رمز عبور', 'Show password': 'نمایش رمز', 'Show': 'نمایش', 'Hide': 'پنهان', 'At least 8 characters.': 'حداقل ۸ نویسه.',
    'Sync cards and progress across devices': 'همگام‌سازی کارت‌ها (Pro)', 'Automatic backup on the server': 'پشتیبان خودکار روی سرور (Pro)', 'Works offline, syncs when online': 'بدون اینترنت هم کار می‌کند',
    'Free dictionaries and books': 'دیکشنری و کتاب رایگان',
    'Your dictionaries': 'دیکشنری‌های شما', 'Add a dictionary': 'افزودن دیکشنری', 'Your books': 'کتاب‌های شما', 'No books yet. Open a file or paste text and it appears here, with your place saved.': 'هنوز کتابی ندارید. هر فایل یا متنی که باز کنید اینجا می‌ماند و جای خواندن ذخیره می‌شود.',
    'Open or paste…': 'باز کردن یا چسباندن…', 'Reading text': 'متن خواندن', 'Text size': 'اندازه‌ی متن', 'Smaller text': 'متن کوچک‌تر', 'Larger text': 'متن بزرگ‌تر', 'Typeface': 'قلم', 'Serif': 'سریف', 'Sans': 'ساده',
    'End demo': 'پایان نمایش', 'Next': 'بعدی', 'Skip': 'رد کردن', 'Back': 'قبلی', 'Skip step': 'رد کردن مرحله', 'Preparing dictionary': 'آماده‌سازی دیکشنری', 'Preparing media': 'آماده‌سازی رسانه', 'Downloading dictionary': 'دریافت دیکشنری', 'Opening book': 'باز کردن کتاب',
    'Starting...': 'شروع…', 'Only needed the first time.': 'فقط بار اول.',
    'No dictionary is loaded yet.': 'هنوز دیکشنری‌ای ندارید.', 'Choose a dictionary file to get started.': 'برای شروع یک دیکشنری اضافه کنید.',
    'Paragraph selected': 'یک بند انتخاب شد', 'Learned': 'یادگرفته', 'learned ✓': 'یادگرفته ✓', 'Card saved': 'کارت ذخیره شد', 'Added to notebook': 'به دفترچه اضافه شد', 'Card deleted': 'کارت حذف شد', 'Progress reset: back to box 1': 'از نو: جعبه‌ی ۱',
    'The clipboard is empty.': 'حافظه خالی است.', 'Please enter the word.': 'لغت را بنویسید.', 'Please add a definition: select text in the entry first, or type it here.': 'معنی را اضافه کنید: متنی انتخاب کنید یا اینجا بنویسید.',
    'No cards yet. Look up a word and add it.': 'هنوز کارتی ندارید. یک لغت جستجو و اضافه کنید.', 'No backup yet. Your notebook is stored only on this device, so download a backup now and then.': 'هنوز پشتیبان نگرفته‌اید. دفترچه فقط روی این دستگاه است؛ گاهی پشتیبان بگیرید.',
    'There are no cards to back up yet.': 'کارتی برای پشتیبان نیست.', 'There are no cards to export yet.': 'کارتی برای خروجی نیست.', 'Backup saved in your Downloads folder.': 'پشتیبان در پوشه‌ی دانلود ذخیره شد.', 'Backup saved': 'پشتیبان ذخیره شد', 'Could not read this file.': 'این فایل خوانده نشد.',
    'Your notebook is empty. Add words from the Dictionary tab.': 'دفترچه خالی است. از بخش دیکشنری لغت اضافه کنید.', 'Nothing is due today.': 'امروز مروری ندارید.', 'All cards are learned.': 'همه‌ی کارت‌ها را یاد گرفته‌اید.', 'Second look: this will not change the schedule.': 'مرور دوباره: برنامه تغییر نمی‌کند.',
    'Syncing…': 'در حال همگام‌سازی…', 'Synced': 'همگام شد', 'Synced.': 'همگام شد.', 'Sync needs the Pro plan': 'همگام‌سازی نیاز به Pro دارد', 'Signing in…': 'در حال ورود…', 'Creating…': 'در حال ساخت…',
    'Signed in.': 'وارد شدید.', 'Signed in. Your notebook is syncing.': 'وارد شدید. دفترچه همگام می‌شود.', 'Account created. Your cards are being uploaded.': 'حساب ساخته شد. کارت‌ها فرستاده می‌شوند.', 'Account created.': 'حساب ساخته شد.',
    'Signing out…': 'در حال خروج…', 'Signed out.': 'خارج شدید.', 'Deleting the account…': 'در حال حذف حساب…', 'Account deleted.': 'حساب حذف شد.', 'All notebook data deleted.': 'همه‌ی داده‌های دفترچه پاک شد.',
    'Could not load the prices. Check your connection.': 'قیمت‌ها دریافت نشد. اینترنت را بررسی کنید.', 'No payment found yet. If you just paid, wait a few seconds and try again.': 'هنوز پرداختی ثبت نشده. اگر پرداخت کرده‌اید چند ثانیه بعد دوباره بزنید.',
    'The payment page opened in your browser. When you are done, come back here.': 'صفحه‌ی پرداخت در مرورگر باز شد. بعد از پرداخت به اینجا برگردید.',
    'This sound could not be played.': 'صدا پخش نشد.', 'Media files removed.': 'فایل‌های رسانه حذف شد.', 'Finished': 'تمام شد', 'Press back again to exit': 'برای خروج دوباره بازگشت را بزنید',
    'Could not reach the server. Check the address and your connection.': 'به سرور وصل نشد. اینترنت را بررسی کنید.', 'Your sign-in expired. Please sign in again.': 'دوباره وارد شوید.',
    'Wrong email or password.': 'ایمیل یا رمز اشتباه است.', 'This email already has an account. Sign in instead.': 'این ایمیل قبلاً ثبت شده؛ وارد شوید.', 'Enter a valid email address.': 'ایمیل درست وارد کنید.', 'The password must be at least 8 characters.': 'رمز باید حداقل ۸ نویسه باشد.',
    'Too many attempts. Try again in a few minutes.': 'تلاش زیاد بود؛ چند دقیقه بعد دوباره امتحان کنید.', 'Sign-up is closed.': 'ثبت‌نام بسته است.', 'This account is blocked.': 'این حساب مسدود است.', 'Payments are not set up yet.': 'پرداخت هنوز فعال نشده است.',
    'This EPUB has no readable chapters.': 'این EPUB فصل خواندنی ندارد.', 'This file could not be opened.': 'فایل باز نشد.', 'This file is too large to open (limit 40 MB).': 'فایل خیلی بزرگ است (حداکثر ۴۰ مگابایت).', 'This file has no readable text.': 'این فایل متن خواندنی ندارد.', 'This file is empty.': 'فایل خالی است.',
    // first-run tutorial
    'Local recovery': 'بازیابی محلی',
    'Up to five snapshots of cards and settings, saved here after changes. Clearing app data removes them. Keep a downloaded backup too.': 'تا پنج نسخه از کارت‌ها و تنظیمات روی همین دستگاه ذخیره می‌شود. با پاک کردن داده‌های برنامه حذف می‌شوند. خروجی جداگانه بگیرید.',
    'Sync study settings (Pro)': 'همگام‌سازی تنظیمات مرور (Pro)',
    'Sync reading positions (Pro)': 'همگام‌سازی موقعیت کتاب‌ها (Pro)',
    'Sync bookmarks, notes & highlighted excerpts (Pro)': 'ارسال نشانک‌ها، یادداشت‌ها و متن برجسته به سرور (Pro)',
    'Optional per device. No book files sent. Turning off stops exchange but does not erase server copies.': 'اختیاری برای هر دستگاه. فایل کتاب ارسال نمی‌شود. خاموش کردن گزینه‌ها نسخهٔ سرور را حذف نمی‌کند.',
    'Saved on this device': 'روی همین دستگاه ذخیره شده',
    'No snapshots yet.': 'هنوز نسخه‌ای ذخیره نشده.',
    'Restore': 'بازیابی',
    'Not synced — fix these items and retry:': 'همگام نشد؛ این موارد را درست کنید و دوباره امتحان کنید:',
    '3 months': 'سه‌ماهه',
    'Highlight': 'برجسته‌سازی',
    'Welcome': 'خوش آمدید', 'Look up a word': 'جستجوی لغت', 'Read your books': 'خواندن کتاب', 'Save what matters': 'ذخیره‌ی آنچه مهم است', 'How do you want to review?': 'چطور مرور کنیم؟', 'Keep it safe': 'امن نگه دارید',
    'Title': 'عنوان', 'Entries': 'تعداد مدخل', 'Format': 'قالب', 'File': 'فایل', 'Source': 'منبع', 'Media': 'رسانه', 'Status': 'وضعیت', 'none': 'ندارد', '(none)': 'ندارد',
    'chosen by you': 'افزوده‌ی شما', 'bundled with the app': 'همراه برنامه', 'No dictionary loaded': 'دیکشنری‌ای باز نیست', 'Reading': 'خواندن', 'Book': 'کتاب',
    'Storage is marked persistent: the browser will not clear it automatically.': 'ذخیره‌سازی ماندگار است و مرورگر آن را خودکار پاک نمی‌کند.',
    'The browser may clear stored data if the phone runs very low on space, so keep a backup.': 'اگر حافظه‌ی گوشی خیلی کم شود مرورگر ممکن است داده‌ها را پاک کند؛ پشتیبان داشته باشید.',
    'Storage is NOT available in this mode.': 'در این حالت ذخیره‌سازی ممکن نیست.',
    'Get free dictionaries and books.': 'دیکشنری و کتاب رایگان دریافت کنید.', 'Create a free account': 'یک حساب رایگان بسازید',
    'With a free account you get the free dictionaries and books. Pro also syncs your notebook.': 'با حساب رایگان، دیکشنری و کتاب رایگان می‌گیرید. Pro دفترچه را هم همگام می‌کند.',
    'Sync cards and progress across devices (Pro)': 'همگام‌سازی کارت‌ها (Pro)', 'Automatic backup on the server (Pro)': 'پشتیبان خودکار روی سرور (Pro)',
    // guided demo
    'Tap any word in the text to look it up.': 'روی هر لغت در متن بزنید تا معنی‌اش بیاید.', 'Demo complete': 'نمایش تمام شد',
    'The definition rises from the bottom. Drag the handle at its top to change its height, or press the arrow to hide it.': 'معنی از پایین بالا می‌آید. دستگیره را بکشید تا اندازه‌اش عوض شود، یا با فلش ببندید.',
    'Tap “Add to notebook”. The sentence you tapped is saved as the card’s context. You can Cancel if you don’t want this card.': '«افزودن به دفترچه» را بزنید. جمله‌ای که در آن بودید هم ذخیره می‌شود. اگر نمی‌خواهید، انصراف بزنید.',
    'Need another word? Swipe down, or tap the tab at the top, to show the search box and options.': 'لغت دیگری می‌خواهید؟ به پایین بکشید تا جستجو بیاید.',
    'Swipe sideways, or tap the empty edges of the page, to turn it.': 'برای ورق‌زدن به پهلو بکشید یا لبه‌ی خالی صفحه بزنید.',
    'That’s it! Use Open in the search panel to read your own file or pasted text, and Clear to empty the reader.': 'همین! با «باز کردن» فایل یا متن خودتان را بخوانید.',
    // store and intro
    'Store': 'فروشگاه', 'Books': 'کتاب‌ها', 'All': 'همه', 'Recommended for your level': 'پیشنهاد برای سطح شما', 'More': 'بقیه', 'Download': 'دریافت', 'Downloaded': 'دریافت شده', 'Use': 'استفاده', 'Read now': 'خواندن', 'Buy': 'خرید',
    'Create a free account to download': 'برای دریافت، حساب رایگان بسازید', 'Downloading': 'در حال دریافت', 'The store is empty for now.': 'فعلاً چیزی در فروشگاه نیست.', 'Could not load the store. Check your connection.': 'فروشگاه باز نشد. اینترنت را بررسی کنید.',
    'You are offline. Showing the last list.': 'آفلاین هستید؛ آخرین فهرست نشان داده می‌شود.', 'Get dictionaries and books': 'دریافت دیکشنری و کتاب', 'Get a free dictionary': 'دریافت دیکشنری رایگان',
    'A free account is enough for the free ones. Paid items are bought once and stay yours.': 'برای موارد رایگان یک حساب رایگان کافی است. موارد پولی یک بار خریده می‌شوند و مال شما می‌مانند.',
    'Language and level': 'زبان و سطح', 'Interface language': 'زبان برنامه', 'Your English level': 'سطح انگلیسی شما', 'Used to suggest dictionaries and books.': 'برای پیشنهاد دیکشنری و کتاب.',
    'Beginner': 'مبتدی', 'Intermediate': 'متوسط', 'Advanced': 'پیشرفته', 'Every level': 'همه‌ی سطح‌ها', 'Not set': 'تعیین نشده',
    'What is your English level?': 'سطح انگلیسی شما چقدر است؟', 'We suggest dictionaries and books that fit you. You can change it later.': 'دیکشنری و کتاب مناسب پیشنهاد می‌دهیم. بعداً قابل تغییر است.',
    'A1-A2: I know basic words and short sentences': 'A1-A2: لغت‌های ساده و جمله‌های کوتاه', 'B1-B2: I can read simple texts': 'B1-B2: متن‌های ساده را می‌خوانم', 'C1-C2: I read real books and articles': 'C1-C2: کتاب و مقاله‌ی اصلی می‌خوانم',
    'With an account you get the free dictionaries and books. You can also use the app without one, with your own files.': 'با حساب، دیکشنری و کتاب‌های رایگان را دریافت می‌کنید. بدون حساب هم می‌توانید با فایل‌های خودتان کار کنید.',
    'I already have an account': 'حساب دارم', 'Continue without an account': 'ادامه بدون حساب', 'You are signed in.': 'وارد شده‌اید.', 'Continue': 'ادامه',
    'You are ready': 'آماده‌اید', 'Choose your first dictionary and book in the store.': 'اولین دیکشنری و کتاب خود را از فروشگاه بردارید.', 'Add your own dictionary file, or create an account later to get the free ones.': 'فایل دیکشنری خودتان را اضافه کنید، یا بعداً برای موارد رایگان حساب بسازید.',
    'Open the store': 'باز کردن فروشگاه', 'Start': 'شروع', 'Show me how it works': 'نشانم بده چطور کار می‌کند'
  };

  // Paragraphs with bold words or keys inside: matched by their whole text, replaced as HTML.
  var BLOCKS = {
    'Pick an .mdx file from your phone. It is copied into the app and works offline. If it has resource files (.mdd: styles, images, pronunciation audio), select them together with the .mdx.':
      'یک فایل <b>mdx.</b> از گوشی انتخاب کنید. داخل برنامه کپی می‌شود و بدون اینترنت کار می‌کند. اگر فایل‌های <b>mdd.</b> (ظاهر، تصویر، تلفظ) دارد، همراهش انتخاب کنید.',
    'A small window that stays on top of other programs. Copy a word anywhere, press Ctrl + Alt + Space, and its definition appears. Press Esc to hide it.':
      'پنجره‌ی کوچکی که روی برنامه‌های دیگر می‌ماند. لغتی را کپی کنید و <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>Space</kbd> را بزنید. با <kbd>Esc</kbd> بسته می‌شود.',
    'Work faster with the keyboard. Press ? anywhere to see the list.': 'با صفحه‌کلید سریع‌تر کار کنید. برای دیدن فهرست <kbd>?</kbd> را بزنید.',
    'In AnkiDroid: open the side menu → Import (or ⋮ → Import), choose the exported .txt file, check the note type is Basic and the first column is mapped to GUID. Importing the same file again updates cards instead of duplicating them.':
      'در AnkiDroid: منوی کناری ← <b>Import</b>، فایل txt. را انتخاب کنید؛ نوع یادداشت <b>Basic</b> و ستون اول <b>GUID</b> باشد. وارد کردن دوباره کارت تکراری نمی‌سازد.',
    'Look up words in your own dictionary, save the ones you want to learn, and review them at the right time.': 'لغت‌ها را <b>جستجو</b> کنید، آن‌هایی را که می‌خواهید <b>ذخیره</b> کنید و سر وقت <b>مرور</b> کنید.',
    'Everything stays on your phone and works offline.': 'همه‌چیز روی گوشی می‌ماند و <b>بدون اینترنت</b> کار می‌کند.',
    'Type in the search box, or tap any word while reading.': 'در کادر جستجو <b>بنویسید</b> یا هنگام خواندن <b>روی هر لغت بزنید</b>.',
    'Forms like ran or running find their base word. In other apps, select a word and choose Dictionary Notebook.': 'شکل‌هایی مثل <i>ran</i> ریشه را پیدا می‌کنند. در برنامه‌های دیگر هم لغت را <b>انتخاب</b> کنید.',
    'Open an EPUB, DOCX, Markdown, HTML or text file, or paste text.': 'فایل <b>EPUB، Word، HTML</b> یا متن باز کنید، یا متن را <b>بچسبانید</b>.',
    'Every book is kept in your Library with your place saved. Swipe or tap the page edges to turn pages.': 'هر کتاب در <b>کتابخانه</b> می‌ماند و <b>جای خواندن</b> ذخیره می‌شود. برای ورق‌زدن بکشید یا لبه‌ی صفحه بزنید.',
    'Tap a paragraph of the definition to pick it. + ¶ adds the next paragraph.': 'روی یک بند معنی بزنید تا <b>انتخاب</b> شود. <b>+ ¶</b> بند بعدی را اضافه می‌کند.',
    'Tap Add. The sentence you were reading becomes the card’s context.': '<b>افزودن</b> را بزنید. جمله‌ای که می‌خواندید <b>جمله‌ی نمونه</b>‌ی کارت می‌شود.',
    'Pick one now. You can change it any time in Settings.': 'یکی را انتخاب کنید. <b>هر وقت</b> در تنظیمات قابل تغییر است.',
    'Your notebook lives on this device. Download a backup now and then, or sign in to sync it between devices.': 'دفترچه روی همین دستگاه است. گاهی <b>پشتیبان</b> بگیرید یا <b>وارد شوید</b> تا همگام شود.'
  };

  // Texts with numbers or names in them.
  var RULES = [
    [/^(\d+) cards? · (\d+) due today · (\d+) learned$/, function (m) { return m[1] + ' کارت · ' + m[2] + ' برای امروز · ' + m[3] + ' یادگرفته'; }],
    [/^(\d+) cards? due today(?: \((\d+) in this session\))?\.$/, function (m) { return m[1] + ' کارت برای امروز' + (m[2] ? ' (' + m[2] + ' در این نوبت)' : '') + '.'; }],
    [/^(\d+) days?$/, function (m) { return m[1] + ' روز'; }],
    [/^App version (.*)$/, function (m) { return 'نسخه‌ی ' + m[1]; }],
    [/^overdue$/, function () { return 'عقب‌افتاده'; }],
    [/^tomorrow$/, function () { return 'فردا'; }],
    [/^in (\d+) days$/, function (m) { return m[1] + ' روز دیگر'; }],
    [/^Next cards are due (.*) \((.*)\)\.$/, function (m) { return 'مرور بعدی: ' + (tr(m[1]) || m[1]) + ' (' + m[2] + ')'; }],
    [/^Last backup: (\S+?)(?: \((\d+) cards? changed since\)\.|\. Nothing changed since\.)$/, function (m) { return 'آخرین پشتیبان: ' + m[1] + (m[2] ? ' (' + m[2] + ' کارت تغییر کرده)' : ' (بدون تغییر)'); }],
    [/^Showing the newest (\d+) of (\d+) cards\..*$/, function (m) { return m[1] + ' کارت تازه‌تر از ' + m[2] + '. برای بقیه جستجو کنید.'; }],
    [/^You went through (\d+) cards?: (\d+) remembered first time(?:, (\d+) to practise again(?: \(back in box 1\))?)?\.(?: (\d+) more still due today\.)?$/, function (m) { return m[1] + ' کارت مرور شد: ' + m[2] + ' بار اول یادتان بود' + (m[3] ? '، ' + m[3] + ' تا دوباره تمرین می‌خواهد' : '') + '.' + (m[4] ? ' ' + m[4] + ' کارت دیگر مانده.' : ''); }],
    [/^Card (\d+) of (\d+)( · again)?$/, function (m) { return 'کارت ' + m[1] + ' از ' + m[2] + (m[3] ? ' · دوباره' : ''); }],
    [/^Demo · step (\d+) of (\d+)$/, function (m) { return 'آموزش · مرحله‌ی ' + m[1] + ' از ' + m[2]; }],
    [/^Exported (\d+) cards\..*$/, function (m) { return m[1] + ' کارت خروجی گرفته شد. در AnkiDroid گزینه‌ی Import را بزنید.'; }],
    [/^Remove “(.*)” from your library\?.*$/, function (m) { return '«' + m[1] + '» از کتابخانه حذف شود؟ جای خواندن هم پاک می‌شود.'; }],
    [/^Remove “(.*)” from this device\?.*$/, function (m) { return '«' + m[1] + '» از این دستگاه حذف شود؟ دفترچه دست نمی‌خورد.'; }],
    [/^Delete the card “(.*)”.*$/, function (m) { return 'کارت «' + m[1] + '» حذف شود؟'; }],
    [/^Sign out on this device\?.*$/, function () { return 'از حساب روی این دستگاه خارج می‌شوید؟ کارت‌ها می‌مانند.'; }],
    [/^This permanently deletes your account and all cards.*$/, function () { return 'حساب و همه‌ی کارت‌های روی سرور برای همیشه پاک می‌شوند. برای تأیید رمز را بنویسید:'; }],
    [/^Delete ALL cards and settings.*$/, function () { return 'همه‌ی کارت‌ها و تنظیمات این دستگاه پاک شود (و خروج از حساب)؟ اول پشتیبان بگیرید.'; }],
    [/^(\d+)% read( · open now)?$/, function (m) { return m[1] + '٪ خوانده شده' + (m[2] ? ' · باز است' : ''); }],
    [/^Finished · open now$/, function () { return 'تمام شد · باز است'; }],
    [/^until (.+)$/, function (m) { return 'تا ' + m[1]; }],
    [/^Box (\d+)( · (.*))?$/, function (m) { return 'جعبه‌ی ' + m[1] + (m[3] ? ' · ' + (tr(m[3]) || m[3]) : ''); }],
    [/^due today$/, function () { return 'امروز'; }],
    [/^due tomorrow$/, function () { return 'فردا'; }],
    [/^due in (\d+) days$/, function (m) { return m[1] + ' روز دیگر'; }],
    [/^(\d+) paragraphs selected$/, function (m) { return m[1] + ' بند انتخاب شد'; }],
    [/^Selected text \((\d+).*\)$/, function (m) { return 'متن انتخاب‌شده (' + m[1] + ')'; }],
    [/^Dictionary ready: (.*)$/, function (m) { return 'دیکشنری آماده است: ' + m[1]; }],
    [/^Showing “(.*)$/, function (m) { return 'نمایش “' + m[1]; }],
    [/^No entry found for “(.*)”.*$/, function (m) { return '«' + m[1] + '» پیدا نشد.'; }],
    [/^No exact match for “(.*)”\. Showing the closest entry\.$/, function (m) { return '«' + m[1] + '» دقیقاً پیدا نشد؛ نزدیک‌ترین مدخل:'; }],
    [/^Your (\w+) plan is active\. Thank you!$/, function (m) { return 'اشتراک ' + m[1] + ' فعال شد. ممنون!'; }],
    [/^save (\d+)%$/, function (m) { return m[1] + '٪ تخفیف'; }],
    [/^(.+) · (\d+) cards$/, function (m) { return m[1] + ' · ' + m[2] + ' کارت'; }],
    [/^(\d+)% off$/, function (m) { return m[1] + '٪ تخفیف'; }],
    [/^(.*) - this happens only once\.$/, function (m) { return (tr(m[1]) || m[1]) + ' (فقط یک بار)'; }],
    [/^([\d,]+) Toman$/, function (m) { return m[1] + ' تومان'; }],
    [/^Buy · ([\d,]+) Toman$/, function (m) { return 'خرید · ' + m[1] + ' تومان'; }],
    [/^Buy · (.+)$/, function (m) { return 'خرید · ' + m[1]; }]
  ];

  // The user's own content and the book / dictionary text are never touched.
  var SKIP = '#entry-view,#entry-word,#raw-source,#rd-flow,#rd-title,#suggest,#dict-title,.lib-name,.shop-name,.shop-desc,' +
    '.snip,.rv-word,.rv-def,.rv-ctx,.rv-back-ctx,#nb-list .row > :first-child,#toc-list,#cd-word,#cd-def,#cd-ctx,#od-text,#acc-who,#acc-avatar,#ab-text,textarea,kbd,script,style,[data-noi18n]';
  var ATTRS = ['placeholder', 'title', 'aria-label'];

  var lang = 'en', observer = null;

  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function tr(text) {
    var k = norm(text);
    if (!k) return null;
    if (Object.prototype.hasOwnProperty.call(FA, k)) return FA[k];
    for (var i = 0; i < RULES.length; i++) { var m = RULES[i][0].exec(k); if (m) return RULES[i][1](m); }
    return null;
  }
  function skipped(el) { return !!(el && el.closest && el.closest(SKIP)); }

  function textNode(n) {
    if (skipped(n.parentNode)) return;
    if (n.__fa === n.nodeValue) return;                  // already ours
    var fa = tr(n.nodeValue);
    if (fa == null) return;
    n.__en = n.nodeValue;
    var lead = /^\s*/.exec(n.nodeValue)[0], tail = /\s*$/.exec(n.nodeValue)[0];
    n.__fa = n.nodeValue = lead + fa + tail;
  }
  function attributes(el) {
    if (skipped(el) && el.tagName !== 'TEXTAREA') return;
    ATTRS.forEach(function (a) {
      var v = el.getAttribute(a);
      if (!v) return;
      var fa = tr(v);
      if (fa == null || fa === v) return;
      el['__en_' + a] = v;
      el.setAttribute(a, fa);
    });
  }
  function walk(node) {
    if (node.nodeType === 3) { textNode(node); return; }
    if (node.nodeType !== 1) return;
    attributes(node);
    if (node.matches(SKIP)) return;
    if (node.tagName === 'P') {
      var k = norm(node.textContent);
      if (Object.prototype.hasOwnProperty.call(BLOCKS, k)) { node.__enHTML = node.innerHTML; node.innerHTML = BLOCKS[k]; return; }
    }
    for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
  }
  function restore(node) {
    if (node.nodeType === 3) { if (node.__fa === node.nodeValue) node.nodeValue = node.__en; delete node.__fa; return; }
    if (node.nodeType !== 1) return;
    ATTRS.forEach(function (a) { if (node['__en_' + a] != null) { node.setAttribute(a, node['__en_' + a]); delete node['__en_' + a]; } });
    if (node.__enHTML != null) { node.innerHTML = node.__enHTML; delete node.__enHTML; return; }
    for (var c = node.firstChild; c; c = c.nextSibling) restore(c);
  }

  function apply(next) {
    lang = next === 'fa' ? 'fa' : 'en';
    var html = document.documentElement;
    html.lang = lang;
    html.dir = lang === 'fa' ? 'rtl' : 'ltr';
    if (observer) { observer.disconnect(); observer = null; }
    if (lang === 'en') { restore(document.body); return; }
    walk(document.body);
    observer = new MutationObserver(function (list) {
      list.forEach(function (m) {
        if (m.type === 'childList') Array.prototype.forEach.call(m.addedNodes, function (n) { if (!skipped(m.target)) walk(n); });
        else if (m.type === 'characterData') textNode(m.target);
        else attributes(m.target);
      });
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  var saved = null;
  try { saved = localStorage.getItem('lx-lang'); } catch (e) { /* private mode */ }

  root.I18N = {
    get lang() { return lang; },
    chosen: function () { return saved; },
    set: function (l) { saved = l; try { localStorage.setItem('lx-lang', l); } catch (e) { /* not fatal */ } apply(l); },
    // for window.confirm / window.prompt, which are not part of the page
    t: function (s) { return lang === 'fa' ? (tr(s) || s) : s; }
  };
  if (saved === 'fa') apply('fa');
})(typeof self !== 'undefined' ? self : this);
